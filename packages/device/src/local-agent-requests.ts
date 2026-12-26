import { CHECKOUT_DIFF_SCRIPT, checkoutDiffEnv } from "@repo/agent-runner/checkout-diff";
import {
  DEVICE_AGENT_BOUNDS,
  DEVICE_AGENT_REQUEST_KIND,
  type DeviceAgentAnswer,
  type DeviceAgentLayout,
  type DeviceAgentRequest,
  deviceAgentDiffArgsSchema,
  deviceAgentFetchArgsSchema,
  deviceAgentProbeArgsSchema,
  deviceAgentReadArgsSchema,
  deviceAgentRepositoryPath,
  deviceAgentUploadArgsSchema,
} from "@repo/features/device-agent-wire";
import { MAX_MEDIA_FILE_BYTES } from "@repo/features/video-signature";
import type { FreshFileWrite } from "@repo/host/seams";
import { Duration, Effect, Option, Path, Ref, Schema, Stream } from "effect";
import * as FileSystem from "effect/FileSystem";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import type { PlatformError } from "effect/PlatformError";
import { ChildProcess, type ChildProcessSpawner } from "effect/process";
import { agentOnBox } from "./local-agent-box.js";

const decodeReadArgs = Schema.decodeUnknownOption(deviceAgentReadArgsSchema);
const decodeDiffArgs = Schema.decodeUnknownOption(deviceAgentDiffArgsSchema);
const decodeProbeArgs = Schema.decodeUnknownOption(deviceAgentProbeArgsSchema);
const decodeUploadArgs = Schema.decodeUnknownOption(deviceAgentUploadArgsSchema);
const decodeFetchArgs = Schema.decodeUnknownOption(deviceAgentFetchArgsSchema);

const DIFF_DEADLINE = Duration.millis(DEVICE_AGENT_BOUNDS.DIFF_WAIT_MS);

const DIFF_KILL_GRACE = Duration.seconds(3);

const UPLOAD_DEADLINE = Duration.millis(DEVICE_AGENT_BOUNDS.UPLOAD_WAIT_MS);

const FETCH_DEADLINE = Duration.millis(DEVICE_AGENT_BOUNDS.FETCH_WAIT_MS);

const HTTP_OK = 200;

export interface LocalAgentRequestBox {
  readonly env: Readonly<Record<string, string>>;
  readonly gh: string;
}

export function agentPlaces(layout: DeviceAgentLayout): readonly string[] {
  return [layout.folder, layout.attachments, layout.sharedFiles];
}

const sharedFilesHeld = (
  layout: DeviceAgentLayout,
  closed: boolean,
): Effect.Effect<boolean, never, FileSystem.FileSystem> =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const owner = (yield* fileSystem.stat(layout.folder)).uid;

    if (Option.isNone(owner)) return false;
    const root = layout.sharedFiles.slice(0, layout.sharedFiles.lastIndexOf("/"));

    for (const place of [root, layout.sharedFiles]) {
      if (Option.isSome(yield* Effect.option(fileSystem.readLink(place)))) return false;
      const info = yield* fileSystem.stat(place);

      if (info.type !== "Directory" || Option.getOrUndefined(info.uid) !== owner.value) {
        return false;
      }

      if (closed && (info.mode & 0o077) !== 0) return false;
    }

    return true;
  }).pipe(Effect.orElseSucceed(() => false));

export const sharedFilesOwned = (layout: DeviceAgentLayout) => sharedFilesHeld(layout, false);

const sharedFilesPrivate = (layout: DeviceAgentLayout) => sharedFilesHeld(layout, true);

function parentOf(path: string): string {
  return path.slice(0, Math.max(path.lastIndexOf("/"), 1));
}

const isLink = (path: string): Effect.Effect<boolean, never, FileSystem.FileSystem> =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;

    return Option.isSome(yield* Effect.option(fileSystem.readLink(path)));
  });

export type HostAnchors = readonly string[];

function anchorOf(anchors: HostAnchors, folder: string): string | undefined {
  return anchors
    .map((anchor) => anchor.replace(/\/+$/u, ""))
    .filter((anchor) => folder.startsWith(`${anchor}/`))
    .sort((one, other) => other.length - one.length)[0];
}

const folderHeld = (
  folder: string,
  make: boolean,
): Effect.Effect<void, string, FileSystem.FileSystem> =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;

    if (yield* isLink(folder)) return yield* Effect.fail("a link");
    const info = yield* Effect.option(fileSystem.stat(folder));

    if (Option.isNone(info) && !make) return yield* Effect.fail("missing");

    if (Option.isNone(info)) {
      return yield* Effect.mapError(fileSystem.makeDirectory(folder, { mode: 0o700 }), String);
    }

    if (info.value.type !== "Directory") return yield* Effect.fail("no folder");
  });

const walkedFolder = (
  anchors: HostAnchors,
  folder: string,
  make: boolean,
): Effect.Effect<string, string | PlatformError, FileSystem.FileSystem> =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const anchor = anchorOf(anchors, folder);

    if (anchor === undefined) return yield* Effect.fail("under no anchor");
    let real = yield* fileSystem.realPath(anchor);

    for (const step of folder.slice(anchor.length + 1).split("/")) {
      real = `${real}/${step}`;
      yield* folderHeld(real, make);
    }

    return real;
  });

function within(root: string, path: string): boolean {
  const base = root.replace(/\/+$/u, "");

  return path === base || path.startsWith(`${base}/`);
}

const confinedPath = (
  layout: DeviceAgentLayout,
  anchors: HostAnchors,
  target: string,
): Effect.Effect<Option.Option<string>, never, FileSystem.FileSystem> =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;

    if (!target.startsWith("/")) return Option.none();
    const resolved = yield* Effect.option(fileSystem.realPath(target));

    if (Option.isNone(resolved)) return Option.none();
    const sharedPrivate = yield* sharedFilesPrivate(layout);

    for (const place of agentPlaces(layout)) {
      if (place === layout.sharedFiles && !sharedPrivate) continue;
      const root = yield* Effect.option(walkedFolder(anchors, place, false));

      if (Option.isSome(root) && within(root.value, resolved.value)) return resolved;
    }

    return Option.none();
  });

export const writtenAgentFile = (
  layout: DeviceAgentLayout,
  anchors: HostAnchors,
  file: { readonly path: string; readonly mode: number; readonly contents: Uint8Array },
  fresh: { readonly name: string; readonly write: FreshFileWrite },
): Effect.Effect<boolean, never, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;

    if (!file.path.startsWith("/")) return false;
    const target = path.normalize(file.path);
    const place = agentPlaces(layout).find((root) => target.startsWith(`${root}/`));

    if (place === undefined) return false;

    if (place === layout.sharedFiles && !(yield* sharedFilesPrivate(layout))) return false;
    const name = target.slice(target.lastIndexOf("/") + 1);
    const folder = yield* walkedFolder(anchors, parentOf(target), true);

    const written = `${folder}/${name}`;

    if (name === "" || (yield* isLink(written))) return false;
    const staged = `${folder}/.${fresh.name}.vespin-write`;
    yield* fresh.write(staged, file.contents, file.mode);
    yield* fileSystem
      .rename(staged, written)
      .pipe(Effect.tapError(() => Effect.ignore(fileSystem.remove(staged))));

    return true;
  }).pipe(Effect.orElseSucceed(() => false));

const readBounded = (path: string, bound: number) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const info = yield* fileSystem.stat(path);

    if (info.type !== "File") return null;

    if (bound === 0) return new Uint8Array();

    const read = yield* Effect.scoped(
      Effect.flatMap(fileSystem.open(path, { flag: "r" }), (file) => file.readAlloc(bound)),
    );

    return Option.getOrElse(read, () => new Uint8Array());
  }).pipe(Effect.orElseSucceed(() => null));

const answeredRead = (
  layout: DeviceAgentLayout,
  anchors: HostAnchors,
  read: Option.Option<typeof deviceAgentReadArgsSchema.Type>,
) =>
  Effect.gen(function* () {
    const answer = (bytes: Uint8Array | null): DeviceAgentAnswer => ({
      kind: DEVICE_AGENT_REQUEST_KIND.READ_FILE,
      bytes,
    });

    if (Option.isNone(read)) return answer(null);
    const path = yield* confinedPath(layout, anchors, read.value.path);

    if (Option.isNone(path)) return answer(null);

    const bound = Math.max(
      0,
      Math.min(read.value.maxBytes, DEVICE_AGENT_BOUNDS.MAX_ANSWER_BYTES + 1),
    );

    return answer(yield* readBounded(path.value, bound));
  });

const answeredDiff = (
  layout: DeviceAgentLayout,
  box: LocalAgentRequestBox,
  range: Option.Option<typeof deviceAgentDiffArgsSchema.Type>,
) =>
  Effect.gen(function* () {
    const failed: DeviceAgentAnswer = {
      kind: DEVICE_AGENT_REQUEST_KIND.DIFF_CHECKOUT,
      exit: 1,
      diff: "",
    };

    if (Option.isNone(range)) return failed;
    const { repository } = range.value;

    const run = agentOnBox(
      {
        command: "/bin/bash",
        args: ["-c", CHECKOUT_DIFF_SCRIPT],
        env: { ...box.env, ...checkoutDiffEnv(range.value) },
      },
      box.gh,
    );

    return yield* Effect.scoped(
      Effect.gen(function* () {
        const handle = yield* ChildProcess.make(run.command, [...run.args], {
          cwd:
            repository === undefined
              ? layout.checkoutPath
              : deviceAgentRepositoryPath(layout.folder, repository),
          env: run.env,
          extendEnv: false,
          stdin: "ignore",
          stderr: "ignore",
          forceKillAfter: DIFF_KILL_GRACE,
        });

        const [diff, exited] = yield* Effect.all(
          [Stream.mkString(Stream.decodeText(handle.stdout)), handle.exitCode],
          { concurrency: "unbounded" },
        );

        const answer: DeviceAgentAnswer = {
          kind: DEVICE_AGENT_REQUEST_KIND.DIFF_CHECKOUT,
          exit: Number(exited),
          diff: diff.slice(0, DEVICE_AGENT_BOUNDS.MAX_DIFF_CHARS),
        };

        return answer;
      }),
    ).pipe(
      Effect.timeoutOption(DIFF_DEADLINE),
      Effect.map(Option.getOrElse(() => failed)),
      Effect.orElseSucceed(() => failed),
    );
  });

const confinedFile = (layout: DeviceAgentLayout, anchors: HostAnchors, target: string) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* confinedPath(layout, anchors, target);

    if (Option.isNone(path)) return Option.none<{ path: string; size: number }>();
    const info = yield* fileSystem.stat(path.value);

    if (info.type !== "File") return Option.none<{ path: string; size: number }>();

    return Option.some({ path: path.value, size: Number(info.size) });
  }).pipe(Effect.orElseSucceed(() => Option.none<{ path: string; size: number }>()));

const answeredProbe = (
  layout: DeviceAgentLayout,
  anchors: HostAnchors,
  probe: Option.Option<typeof deviceAgentProbeArgsSchema.Type>,
) =>
  Effect.gen(function* () {
    const none: DeviceAgentAnswer = {
      kind: DEVICE_AGENT_REQUEST_KIND.PROBE_FILE,
      size: null,
      head: new Uint8Array(),
    };

    if (Option.isNone(probe)) return none;
    const file = yield* confinedFile(layout, anchors, probe.value.path);

    if (Option.isNone(file)) return none;

    const bound = Math.max(
      0,
      Math.min(probe.value.headBytes, DEVICE_AGENT_BOUNDS.MAX_PROBE_HEAD_BYTES),
    );

    const head = yield* readBounded(file.value.path, bound);

    if (head === null) return none;

    const answer: DeviceAgentAnswer = {
      kind: DEVICE_AGENT_REQUEST_KIND.PROBE_FILE,
      size: file.value.size,
      head,
    };

    return answer;
  });

const putFile = (path: string, upload: typeof deviceAgentUploadArgsSchema.Type) =>
  Effect.gen(function* () {
    const client = yield* HttpClient.HttpClient;

    const request = yield* HttpClientRequest.put(upload.url).pipe(
      HttpClientRequest.setHeaders(upload.headers),
      HttpClientRequest.bodyFile(path),
    );

    const answered = yield* client.execute(request);

    return answered.status >= 200 && answered.status < 300;
  }).pipe(
    Effect.scoped,
    Effect.timeoutOption(UPLOAD_DEADLINE),
    Effect.map(Option.getOrElse(() => false)),
    Effect.orElseSucceed(() => false),
    Effect.provideService(HttpClient.TracerDisabledWhen, () => true),
  );

const answeredUpload = (
  layout: DeviceAgentLayout,
  anchors: HostAnchors,
  upload: Option.Option<typeof deviceAgentUploadArgsSchema.Type>,
) =>
  Effect.gen(function* () {
    const answer = (uploaded: boolean): DeviceAgentAnswer => ({
      kind: DEVICE_AGENT_REQUEST_KIND.UPLOAD_FILE,
      uploaded,
    });

    if (Option.isNone(upload)) return answer(false);
    const file = yield* confinedFile(layout, anchors, upload.value.path);

    if (Option.isNone(file)) return answer(false);

    return answer(yield* putFile(file.value.path, upload.value));
  });

const gotFile = (fetch: typeof deviceAgentFetchArgsSchema.Type, staged: string) =>
  Effect.gen(function* () {
    const client = yield* HttpClient.HttpClient;
    const fileSystem = yield* FileSystem.FileSystem;

    if (fetch.byteCount > MAX_MEDIA_FILE_BYTES) return false;
    const answered = yield* client.execute(HttpClientRequest.get(fetch.url));
    const stated = answered.headers["content-length"];

    if (
      answered.status !== HTTP_OK ||
      (stated !== undefined && Number(stated) !== fetch.byteCount)
    ) {
      return false;
    }

    const received = yield* Ref.make(0);

    const capped = answered.stream.pipe(
      Stream.mapEffect((chunk) =>
        Effect.map(
          Ref.updateAndGet(received, (count) => count + chunk.byteLength),
          (count) => ({ chunk, count }),
        ),
      ),
      Stream.takeWhile(({ count }) => count <= fetch.byteCount),
      Stream.map(({ chunk }) => chunk),
    );

    yield* Stream.run(capped, fileSystem.sink(staged, { flag: "wx", mode: fetch.mode }));

    return (yield* Ref.get(received)) === fetch.byteCount;
  }).pipe(
    Effect.scoped,
    Effect.timeoutOption(FETCH_DEADLINE),
    Effect.map(Option.getOrElse(() => false)),
    Effect.orElseSucceed(() => false),
    Effect.provideService(HttpClient.TracerDisabledWhen, () => true),
  );

const fetchedAgentFile = (
  layout: DeviceAgentLayout,
  anchors: HostAnchors,
  fetch: typeof deviceAgentFetchArgsSchema.Type,
): Effect.Effect<boolean, never, FileSystem.FileSystem | Path.Path | HttpClient.HttpClient> =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;

    if (!fetch.path.startsWith("/")) return false;
    const target = path.normalize(fetch.path);

    if (!target.startsWith(`${layout.attachments}/`)) return false;
    const name = target.slice(target.lastIndexOf("/") + 1);
    const folder = yield* walkedFolder(anchors, parentOf(target), true);
    const written = `${folder}/${name}`;

    if (name === "" || (yield* isLink(written))) return false;
    const staged = `${folder}/.vespin-fetch-${crypto.randomUUID()}`;

    if (!(yield* gotFile(fetch, staged))) {
      yield* Effect.ignore(fileSystem.remove(staged));

      return false;
    }

    yield* fileSystem
      .rename(staged, written)
      .pipe(Effect.tapError(() => Effect.ignore(fileSystem.remove(staged))));

    return true;
  }).pipe(Effect.orElseSucceed(() => false));

const answeredFetch = (
  layout: DeviceAgentLayout,
  anchors: HostAnchors,
  fetch: Option.Option<typeof deviceAgentFetchArgsSchema.Type>,
) =>
  Effect.map(
    Option.isNone(fetch) ? Effect.succeed(false) : fetchedAgentFile(layout, anchors, fetch.value),
    (fetched): DeviceAgentAnswer => ({ kind: DEVICE_AGENT_REQUEST_KIND.FETCH_FILE, fetched }),
  );

export const answeredLocalAgentRequest = (
  layout: DeviceAgentLayout,
  anchors: HostAnchors,
  box: LocalAgentRequestBox,
  request: Pick<DeviceAgentRequest, "kind" | "args">,
): Effect.Effect<
  DeviceAgentAnswer,
  never,
  | FileSystem.FileSystem
  | Path.Path
  | ChildProcessSpawner.ChildProcessSpawner
  | HttpClient.HttpClient
> => {
  if (request.kind === DEVICE_AGENT_REQUEST_KIND.DIFF_CHECKOUT) {
    return answeredDiff(layout, box, decodeDiffArgs(request.args));
  }

  if (request.kind === DEVICE_AGENT_REQUEST_KIND.PROBE_FILE) {
    return answeredProbe(layout, anchors, decodeProbeArgs(request.args));
  }

  if (request.kind === DEVICE_AGENT_REQUEST_KIND.UPLOAD_FILE) {
    return answeredUpload(layout, anchors, decodeUploadArgs(request.args));
  }

  if (request.kind === DEVICE_AGENT_REQUEST_KIND.FETCH_FILE) {
    return answeredFetch(layout, anchors, decodeFetchArgs(request.args));
  }

  return answeredRead(layout, anchors, decodeReadArgs(request.args));
};
