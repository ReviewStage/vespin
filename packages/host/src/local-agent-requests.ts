import { CHECKOUT_DIFF_SCRIPT, checkoutDiffEnv } from "@repo/agent-runner/checkout-diff";
import {
  DEVICE_AGENT_BOUNDS,
  DEVICE_AGENT_REQUEST_KIND,
  type DeviceAgentAnswer,
  type DeviceAgentLayout,
  type DeviceAgentRequest,
  deviceAgentDiffArgsSchema,
  deviceAgentReadArgsSchema,
} from "@repo/features/device-agent-wire";
import { Duration, Effect, Option, Schema, Stream } from "effect";
import * as FileSystem from "effect/FileSystem";
import { ChildProcess, type ChildProcessSpawner } from "effect/process";
import { agentOnBox } from "./local-agent-box.js";

const decodeReadArgs = Schema.decodeUnknownOption(deviceAgentReadArgsSchema);
const decodeDiffArgs = Schema.decodeUnknownOption(deviceAgentDiffArgsSchema);

const DIFF_DEADLINE = Duration.millis(DEVICE_AGENT_BOUNDS.DIFF_WAIT_MS);

const DIFF_KILL_GRACE = Duration.seconds(3);

export interface LocalAgentRequestBox {
  readonly env: Readonly<Record<string, string>>;
  readonly gh: string;
}

export function agentPlaces(layout: DeviceAgentLayout): readonly string[] {
  return [layout.folder, layout.attachments, layout.sharedFiles];
}

export const sharedFilesPrivate = (
  layout: DeviceAgentLayout,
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
    }

    return true;
  }).pipe(Effect.orElseSucceed(() => false));

function within(root: string, path: string): boolean {
  const base = root.replace(/\/+$/u, "");

  return path === base || path.startsWith(`${base}/`);
}

const confinedPath = (
  layout: DeviceAgentLayout,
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
      const root = yield* Effect.option(fileSystem.realPath(place));

      if (Option.isSome(root) && within(root.value, resolved.value)) return resolved;
    }

    return Option.none();
  });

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
  read: Option.Option<typeof deviceAgentReadArgsSchema.Type>,
) =>
  Effect.gen(function* () {
    const answer = (bytes: Uint8Array | null): DeviceAgentAnswer => ({
      kind: DEVICE_AGENT_REQUEST_KIND.READ_FILE,
      bytes,
    });

    if (Option.isNone(read)) return answer(null);
    const path = yield* confinedPath(layout, read.value.path);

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
          cwd: layout.checkoutPath,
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

export const answeredLocalAgentRequest = (
  layout: DeviceAgentLayout,
  box: LocalAgentRequestBox,
  request: Pick<DeviceAgentRequest, "kind" | "args">,
): Effect.Effect<
  DeviceAgentAnswer,
  never,
  FileSystem.FileSystem | ChildProcessSpawner.ChildProcessSpawner
> =>
  request.kind === DEVICE_AGENT_REQUEST_KIND.DIFF_CHECKOUT
    ? answeredDiff(layout, box, decodeDiffArgs(request.args))
    : answeredRead(layout, decodeReadArgs(request.args));
