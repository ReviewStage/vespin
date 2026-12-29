import { createHash } from "node:crypto";
import path from "node:path";
import { DEVICE_ARCH, type DeviceArch } from "@repo/features/device-agent-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { SANDBOX_IMAGE_REPOSITORY } from "@repo/features/sandbox-request-wire";
import { Reporter } from "@repo/host/seams";
import { Duration, Effect, Fiber, Option, Schema, type Scope, Semaphore, Stream } from "effect";
import * as FileSystem from "effect/FileSystem";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import type { ChildProcessSpawner } from "effect/process";
import { packedArchive } from "../staged-fetch.js";

const [REGISTRY_HOST, ...REPOSITORY_PATH] = SANDBOX_IMAGE_REPOSITORY.split("/");

const REPOSITORY = REPOSITORY_PATH.join("/");

const REGISTRY = `https://${REGISTRY_HOST}`;

const TOKEN_URL = `${REGISTRY}/token?scope=repository:${REPOSITORY}:pull`;

const MANIFEST_TYPES = [
  "application/vnd.oci.image.index.v1+json",
  "application/vnd.oci.image.manifest.v1+json",
  "application/vnd.docker.distribution.manifest.list.v2+json",
  "application/vnd.docker.distribution.manifest.v2+json",
].join(", ");

const HTTP = { OK: 200, PARTIAL_CONTENT: 206 } as const;

const IMAGE_OS = "linux";

const IMAGE_ARCH = {
  [DEVICE_ARCH.ARM64]: "arm64",
  [DEVICE_ARCH.X64]: "amd64",
} as const satisfies Record<DeviceArch, string>;

const STALLED_AFTER = Duration.minutes(1);

const ARCHIVE = { EXTENSION: ".tar", MANIFEST: "manifest.json", KEPT: 2 } as const;

const BLOBS = "blobs";

const PARTIAL = ".partial";

const digestSchema = Schema.String.check(Schema.isPattern(/^sha256:[0-9a-f]{64}$/u));

const blobSchema = Schema.Struct({ digest: digestSchema, size: Schema.Int });

type Blob = typeof blobSchema.Type;

const decodeToken = Schema.decodeUnknownEffect(
  Schema.fromJsonString(Schema.Struct({ token: Schema.String })),
);

const decodeIndex = Schema.decodeUnknownEffect(
  Schema.fromJsonString(
    Schema.Struct({
      manifests: Schema.Array(
        Schema.Struct({
          digest: digestSchema,
          platform: Schema.Struct({ os: Schema.String, architecture: Schema.String }),
        }),
      ),
    }),
  ),
);

const decodeManifest = Schema.decodeUnknownEffect(
  Schema.fromJsonString(Schema.Struct({ config: blobSchema, layers: Schema.Array(blobSchema) })),
);

const archiveManifestSchema = Schema.fromJsonString(
  Schema.Tuple([
    Schema.Struct({
      Config: Schema.String,
      RepoTags: Schema.Array(Schema.String),
      Layers: Schema.Array(Schema.String),
    }),
  ]),
);

export const AGENT_IMAGE = {
  READY: "ready",
  DOWNLOADING: "downloading",
  FAILED: "failed",
} as const;

export type AgentImage =
  | { readonly state: typeof AGENT_IMAGE.READY; readonly archive: string }
  | { readonly state: typeof AGENT_IMAGE.DOWNLOADING }
  | { readonly state: typeof AGENT_IMAGE.FAILED };

export interface AgentImagesOptions {
  readonly folder: string;
  readonly arch: DeviceArch;
}

type AgentImagesServices =
  | FileSystem.FileSystem
  | HttpClient.HttpClient
  | ChildProcessSpawner.ChildProcessSpawner
  | Reporter;

const nameOf = (digest: string) => digest.replace(":", "-");

const digestOf = (text: string) => `sha256:${createHash("sha256").update(text).digest("hex")}`;

const fileDigest = Effect.fnUntraced(function* (file: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const hash = createHash("sha256");
  yield* Stream.runForEach(fileSystem.stream(file), (chunk) =>
    Effect.sync(() => hash.update(chunk)),
  );

  return `sha256:${hash.digest("hex")}`;
});

const sizeOf = Effect.fnUntraced(function* (file: string) {
  const fileSystem = yield* FileSystem.FileSystem;

  return (yield* fileSystem.exists(file)) ? Number((yield* fileSystem.stat(file)).size) : 0;
});

const registryAnswer = Effect.fnUntraced(function* (
  route: string,
  headers: Readonly<Record<string, string>>,
  status: number,
) {
  const client = yield* HttpClient.HttpClient;

  const { token } = yield* Effect.flatMap(
    Effect.flatMap(client.get(TOKEN_URL), (response) => response.text),
    decodeToken,
  );

  const response = yield* client.execute(
    HttpClientRequest.get(`${REGISTRY}/v2/${REPOSITORY}/${route}`).pipe(
      HttpClientRequest.setHeaders(headers),
      HttpClientRequest.bearerToken(token),
    ),
  );

  if (response.status !== status) {
    return yield* Effect.fail(`${REGISTRY_HOST} answered ${response.status} for ${route}`);
  }

  return response;
});

const manifestText = Effect.fnUntraced(function* (digest: string) {
  const answer = yield* registryAnswer(`manifests/${digest}`, { accept: MANIFEST_TYPES }, HTTP.OK);
  const text = yield* answer.text;

  if (digestOf(text) !== digest) return yield* Effect.fail(`${digest} did not match its SHA-256`);

  return text;
});

const blobAppended = Effect.fnUntraced(function* (blob: Blob, file: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const held = yield* sizeOf(file);

  if (held < blob.size) {
    const answer = yield* registryAnswer(
      `blobs/${blob.digest}`,
      { range: `bytes=${held}-` },
      HTTP.PARTIAL_CONTENT,
    );

    yield* answer.stream.pipe(
      Stream.timeoutOrElse({
        duration: STALLED_AFTER,
        orElse: () => Stream.fail(`${blob.digest} stalled`),
      }),
      Stream.run(fileSystem.sink(file, { flag: "a" })),
    );

    if ((yield* sizeOf(file)) < blob.size) return yield* Effect.fail(`${blob.digest} ended early`);
  }

  if ((yield* fileDigest(file)) !== blob.digest) {
    yield* fileSystem.remove(file);

    return yield* Effect.fail(`${blob.digest} did not match its SHA-256`);
  }
});

const blobSaved = Effect.fnUntraced(function* (blob: Blob, folder: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const saved = path.join(folder, nameOf(blob.digest));

  if (yield* fileSystem.exists(saved)) {
    if ((yield* fileDigest(saved)) === blob.digest) return;
    yield* fileSystem.remove(saved);
  }

  const partial = `${saved}${PARTIAL}`;

  const appended: Effect.Effect<
    void,
    Effect.Error<ReturnType<typeof blobAppended>>,
    Effect.Services<ReturnType<typeof blobAppended>>
  > = Effect.gen(function* () {
    const before = yield* sizeOf(partial);

    yield* Effect.catch(blobAppended(blob, partial), (failure) =>
      Effect.flatMap(sizeOf(partial), (after) =>
        after > before ? appended : Effect.fail(failure),
      ),
    );
  });

  yield* appended;
  yield* fileSystem.rename(partial, saved);
});

const newestImages = Effect.fnUntraced(function* (folder: string) {
  const fileSystem = yield* FileSystem.FileSystem;

  const archives = (yield* fileSystem.readDirectory(folder)).filter(
    (name) => path.extname(name) === ARCHIVE.EXTENSION,
  );

  const images = yield* Effect.forEach(archives, (archive) =>
    Effect.map(fileSystem.stat(path.join(folder, archive)), ({ mtime }) => ({
      name: path.basename(archive, ARCHIVE.EXTENSION),
      at: Option.match(mtime, { onNone: () => 0, onSome: (date) => date.getTime() }),
    })),
  );

  return images.sort((a, b) => b.at - a.at).map(({ name }) => name);
});

const olderImagesRemoved = Effect.fnUntraced(function* (folder: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const images = (yield* newestImages(folder)).slice(0, ARCHIVE.KEPT);

  const kept = new Set([
    BLOBS,
    ...images.flatMap((image) => [image, `${image}${ARCHIVE.EXTENSION}`]),
  ]);

  for (const name of yield* fileSystem.readDirectory(folder)) {
    if (!kept.has(name)) yield* fileSystem.remove(path.join(folder, name), { recursive: true });
  }
});

const imageBlobs = Effect.fnUntraced(
  function* (image: string) {
    const fileSystem = yield* FileSystem.FileSystem;
    const text = yield* fileSystem.readFileString(path.join(image, ARCHIVE.MANIFEST));
    const [{ Config, Layers }] = yield* Schema.decodeEffect(archiveManifestSchema)(text);

    return [Config, ...Layers];
  },
  Effect.orElseSucceed((): readonly string[] => []),
);

const otherBlobsRemoved = Effect.fnUntraced(function* (blobs: string, kept: ReadonlySet<string>) {
  const fileSystem = yield* FileSystem.FileSystem;

  for (const name of yield* fileSystem.readDirectory(blobs)) {
    if (!kept.has(path.basename(name, PARTIAL))) yield* fileSystem.remove(path.join(blobs, name));
  }
});

const imageSaved = Effect.fnUntraced(function* (
  digest: string,
  archive: string,
  { folder, arch }: AgentImagesOptions,
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const { manifests } = yield* decodeIndex(yield* manifestText(digest));

  const built = manifests.find(
    ({ platform }) => platform.os === IMAGE_OS && platform.architecture === IMAGE_ARCH[arch],
  );

  if (built === undefined) return yield* Effect.fail(`${digest} has no build for ${arch}`);
  const { config, layers } = yield* decodeManifest(yield* manifestText(built.digest));
  const members = new Map([config, ...layers].map((blob) => [nameOf(blob.digest), blob]));

  const blobs = path.join(folder, BLOBS);
  yield* fileSystem.makeDirectory(blobs, { recursive: true });
  const [previous] = yield* newestImages(folder);
  const reusable = previous === undefined ? [] : yield* imageBlobs(path.join(folder, previous));
  yield* otherBlobsRemoved(blobs, new Set([...members.keys(), ...reusable]));
  yield* Effect.forEach(members.values(), (blob) => blobSaved(blob, blobs), { discard: true });

  const image = path.join(folder, nameOf(digest));
  yield* fileSystem.remove(image, { recursive: true, force: true });
  yield* fileSystem.makeDirectory(image);

  yield* fileSystem.writeFileString(
    path.join(image, ARCHIVE.MANIFEST),
    yield* Schema.encodeEffect(archiveManifestSchema)([
      {
        Config: nameOf(config.digest),
        RepoTags: [],
        Layers: layers.map((layer) => nameOf(layer.digest)),
      },
    ]),
  );

  const partial = `${archive}${PARTIAL}`;
  yield* packedArchive(partial, [
    { from: image, members: [ARCHIVE.MANIFEST] },
    { from: blobs, members: [...members.keys()] },
  ]);
  yield* fileSystem.rename(partial, archive);
  yield* olderImagesRemoved(folder);
});

export const agentImages = Effect.fnUntraced(function* (options: AgentImagesOptions) {
  const fileSystem = yield* FileSystem.FileSystem;
  const { report } = yield* Reporter;
  const services = yield* Effect.context<AgentImagesServices | Scope.Scope>();
  const downloads = new Map<string, Fiber.Fiber<boolean>>();
  const oneAtATime = (yield* Semaphore.make(1)).withPermits(1);

  const downloaded = (digest: string, archive: string) =>
    imageSaved(digest, archive, options).pipe(
      oneAtATime,
      Effect.as(true),
      Effect.catch((failure) =>
        Effect.sync(() => {
          report(`${PRODUCT_NAME} host: the agent image could not be downloaded.`, {
            reason: String(failure),
          });

          return false;
        }),
      ),
    );

  const archiveOf = (digest: string) =>
    path.join(options.folder, `${nameOf(digest)}${ARCHIVE.EXTENSION}`);

  const isSaved = (archive: string) =>
    Effect.orElseSucceed(fileSystem.exists(archive), () => false);

  const started = Effect.fnUntraced(function* (
    digest: string,
    download: Effect.Effect<boolean, never, AgentImagesServices>,
  ) {
    downloads.set(digest, yield* Effect.provideContext(Effect.forkScoped(download), services));
  });

  const image = Effect.fnUntraced(function* (digest: string): Effect.fn.Return<AgentImage> {
    const archive = archiveOf(digest);

    if (yield* isSaved(archive)) {
      downloads.delete(digest);

      return { state: AGENT_IMAGE.READY, archive };
    }

    const download = downloads.get(digest);

    if (download === undefined) {
      yield* started(digest, downloaded(digest, archive));

      return { state: AGENT_IMAGE.DOWNLOADING };
    }

    if (download.pollUnsafe() === undefined) return { state: AGENT_IMAGE.DOWNLOADING };
    downloads.delete(digest);

    return (yield* Fiber.join(download))
      ? { state: AGENT_IMAGE.READY, archive }
      : { state: AGENT_IMAGE.FAILED };
  });

  const forgottenIfFailed = (
    digest: string,
    download: Effect.Effect<boolean, never, AgentImagesServices>,
  ) =>
    Effect.tap(download, (saved) =>
      Effect.sync(() => {
        if (!saved) downloads.delete(digest);
      }),
    );

  let prewarmed: string | undefined;

  const prewarm = Effect.fnUntraced(function* (digest: string) {
    if (digest === prewarmed) return;
    prewarmed = digest;
    const archive = archiveOf(digest);

    if ((yield* isSaved(archive)) || downloads.has(digest)) return;

    yield* started(digest, forgottenIfFailed(digest, downloaded(digest, archive)));
  });

  return { image, prewarm };
});
