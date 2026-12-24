import { createHash } from "node:crypto";
import path from "node:path";
import { DEVICE_ARCH, type DeviceArch } from "@repo/features/device-agent-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { SANDBOX_IMAGE_REPOSITORY } from "@repo/features/sandbox-request-wire";
import { Duration, Effect, Fiber, Option, Schema, type Scope, Stream } from "effect";
import * as FileSystem from "effect/FileSystem";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import type { ChildProcessSpawner } from "effect/process";
import { Reporter } from "../effect/seams.js";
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

  if (yield* fileSystem.exists(saved)) return;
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

const olderImagesRemoved = Effect.fnUntraced(function* (folder: string) {
  const fileSystem = yield* FileSystem.FileSystem;

  const images = yield* Effect.forEach(yield* fileSystem.readDirectory(folder), (name) => {
    const image = path.join(folder, name);

    return Effect.map(fileSystem.stat(image), ({ mtime }) => ({
      image,
      at: Option.match(mtime, { onNone: () => 0, onSome: (date) => date.getTime() }),
    }));
  });

  for (const { image } of images.sort((a, b) => b.at - a.at).slice(ARCHIVE.KEPT)) {
    yield* fileSystem.remove(image, { recursive: true });
  }
});

const imageSaved = Effect.fnUntraced(function* (
  digest: string,
  archive: string,
  { folder, arch }: AgentImagesOptions,
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const blobs = path.join(folder, nameOf(digest));
  yield* fileSystem.makeDirectory(blobs, { recursive: true });
  const { manifests } = yield* decodeIndex(yield* manifestText(digest));

  const built = manifests.find(
    ({ platform }) => platform.os === IMAGE_OS && platform.architecture === IMAGE_ARCH[arch],
  );

  if (built === undefined) return yield* Effect.fail(`${digest} has no build for ${arch}`);
  const { config, layers } = yield* decodeManifest(yield* manifestText(built.digest));
  yield* Effect.forEach([config, ...layers], (blob) => blobSaved(blob, blobs), { discard: true });

  yield* fileSystem.writeFileString(
    path.join(blobs, ARCHIVE.MANIFEST),
    JSON.stringify([
      {
        Config: nameOf(config.digest),
        RepoTags: [],
        Layers: layers.map((layer) => nameOf(layer.digest)),
      },
    ]),
  );

  const members = new Set([config, ...layers].map((blob) => nameOf(blob.digest)));
  const partial = `${archive}${PARTIAL}`;
  yield* packedArchive(partial, blobs, [ARCHIVE.MANIFEST, ...members]);
  yield* fileSystem.rename(partial, archive);
  yield* fileSystem.remove(blobs, { recursive: true });
  yield* olderImagesRemoved(folder);
});

export const agentImages = Effect.fnUntraced(function* (options: AgentImagesOptions) {
  const fileSystem = yield* FileSystem.FileSystem;
  const { report } = yield* Reporter;
  const services = yield* Effect.context<AgentImagesServices | Scope.Scope>();
  const downloads = new Map<string, Fiber.Fiber<boolean>>();

  const downloaded = (digest: string, archive: string) =>
    imageSaved(digest, archive, options).pipe(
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

  return Effect.fnUntraced(function* (digest: string): Effect.fn.Return<AgentImage> {
    const archive = path.join(options.folder, `${nameOf(digest)}${ARCHIVE.EXTENSION}`);

    if (yield* Effect.orElseSucceed(fileSystem.exists(archive), () => false)) {
      downloads.delete(digest);

      return { state: AGENT_IMAGE.READY, archive };
    }

    const download = downloads.get(digest);

    if (download === undefined) {
      downloads.set(
        digest,
        yield* Effect.provideContext(Effect.forkScoped(downloaded(digest, archive)), services),
      );

      return { state: AGENT_IMAGE.DOWNLOADING };
    }

    if (download.pollUnsafe() === undefined) return { state: AGENT_IMAGE.DOWNLOADING };
    downloads.delete(digest);

    return (yield* Fiber.join(download))
      ? { state: AGENT_IMAGE.READY, archive }
      : { state: AGENT_IMAGE.FAILED };
  });
});
