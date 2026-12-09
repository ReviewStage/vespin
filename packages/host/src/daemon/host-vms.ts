import path from "node:path";
import { SMOLVM_VERSION } from "@repo/agent-runner/pins";
import {
  DEVICE_PLATFORM,
  DEVICE_VMS_UNAVAILABLE,
  type DevicePlatform,
  type DeviceVmsUnavailable,
} from "@repo/features/device-agent-wire";
import { HOST_SMOLVM } from "@repo/features/host-release";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { Cause, Deferred, Duration, Effect, Exit, Schedule, Scope, Stream } from "effect";
import * as FileSystem from "effect/FileSystem";
import { ChildProcess, type ChildProcessSpawner } from "effect/process";
import { Reporter } from "../effect/seams.js";
import { smolvmHealth } from "../node/smolvm-client.js";

const KVM = "/dev/kvm";

const SMOLVM_STATE = {
  FOLDER: "smolvm",
  SOCKET_FOLDER: "run",
  SOCKET: "serve.sock",
  MACHINES: "machines",
  ROOTFS: "agent-rootfs",
  ROOTFS_PARTIAL: "agent-rootfs.partial",
  ROOTFS_STAMP: "agent-rootfs.version",
} as const;

const OWNER_ONLY = 0o700;

const SERVE_UP_WITHIN = Duration.seconds(60);

const HEALTH_EVERY = Duration.millis(250);

const STDERR_TAIL = 2048;

const HEALTH_WATCH_EVERY = Duration.seconds(15);

export interface HostVmsOptions {
  readonly platform: DevicePlatform;
  readonly smolvm: string;
  readonly stateRoot: string;
}

export interface HostVms {
  readonly unavailable: DeviceVmsUnavailable | undefined;
  readonly lost: Effect.Effect<void>;
}

export type HostVmsServices =
  | FileSystem.FileSystem
  | ChildProcessSpawner.ChildProcessSpawner
  | Reporter;

const kvmUnavailable = Effect.gen(function* () {
  const fileSystem = yield* FileSystem.FileSystem;

  if (!(yield* Effect.orElseSucceed(fileSystem.exists(KVM), () => false))) {
    return DEVICE_VMS_UNAVAILABLE.NO_KVM;
  }

  const openable = yield* Effect.scoped(fileSystem.open(KVM, { flag: "r+" })).pipe(
    Effect.as(true),
    Effect.orElseSucceed(() => false),
  );

  return openable ? undefined : DEVICE_VMS_UNAVAILABLE.KVM_NOT_OPENABLE;
});

const machineUnavailable = (options: HostVmsOptions) =>
  options.platform === DEVICE_PLATFORM.DARWIN ? Effect.undefined : kvmUnavailable;

const ran = (command: string, args: readonly string[]) =>
  Effect.scoped(
    Effect.flatMap(
      ChildProcess.make(command, [...args], {
        stdin: "ignore",
        stdout: "ignore",
        stderr: "pipe",
      }),
      (handle) =>
        Effect.all(
          [
            handle.exitCode,
            Stream.runFold(
              Stream.decodeText(handle.stderr),
              () => "",
              (kept, text) => (kept + text).slice(-STDERR_TAIL),
            ),
          ],
          { concurrency: 2 },
        ),
    ),
  ).pipe(
    Effect.flatMap(([code, stderr]) =>
      Number(code) === 0
        ? Effect.void
        : Effect.fail(`${command} ${args.join(" ")} exited ${Number(code)}: ${stderr.trim()}`),
    ),
  );

const rootfsReady = Effect.fnUntraced(function* (smolvm: string, state: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const rootfs = path.join(state, SMOLVM_STATE.ROOTFS);
  const stamp = path.join(state, SMOLVM_STATE.ROOTFS_STAMP);
  const kept = yield* Effect.orElseSucceed(fileSystem.readFileString(stamp), () => "");

  if (kept === SMOLVM_VERSION && (yield* fileSystem.exists(rootfs))) return rootfs;
  const partial = path.join(state, SMOLVM_STATE.ROOTFS_PARTIAL);
  yield* fileSystem.remove(rootfs, { recursive: true, force: true });
  yield* fileSystem.remove(partial, { recursive: true, force: true });
  yield* fileSystem.makeDirectory(partial, { recursive: true });
  yield* ran("tar", ["-xf", path.join(smolvm, HOST_SMOLVM.AGENT_ROOTFS), "-C", partial]);
  yield* fileSystem.rename(path.join(partial, SMOLVM_STATE.ROOTFS), rootfs);
  yield* fileSystem.remove(partial, { recursive: true, force: true });
  yield* fileSystem.writeFileString(stamp, SMOLVM_VERSION);

  return rootfs;
});

const served = Effect.fnUntraced(function* (smolvm: string, stateRoot: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const state = path.join(stateRoot, SMOLVM_STATE.FOLDER);
  const socketFolder = path.join(state, SMOLVM_STATE.SOCKET_FOLDER);
  const socket = path.join(socketFolder, SMOLVM_STATE.SOCKET);
  yield* fileSystem.makeDirectory(socketFolder, { recursive: true, mode: OWNER_ONLY });
  yield* fileSystem.chmod(socketFolder, OWNER_ONLY);
  yield* fileSystem.remove(socket, { force: true });
  const rootfs = yield* rootfsReady(smolvm, state);

  const server = yield* ChildProcess.make(
    path.join(smolvm, HOST_SMOLVM.BINARY),
    [
      "serve",
      "start",
      "--listen",
      `unix://${socket}`,
      "--state-dir",
      path.join(state, SMOLVM_STATE.MACHINES),
    ],
    {
      env: {
        SMOLVM_AGENT_ROOTFS: rootfs,
        SMOLVM_LIB_DIR: path.join(smolvm, HOST_SMOLVM.LIB),
      },
      extendEnv: true,
      stdin: "ignore",
      stdout: "inherit",
      stderr: "inherit",
    },
  );

  const healthy = smolvmHealth(socket).pipe(
    Effect.retry({ schedule: Schedule.spaced(HEALTH_EVERY) }),
    Effect.mapError((unanswered) => `smolvm /health unanswered: ${String(unanswered.cause)}`),
  );

  const exited = server.exitCode.pipe(
    Effect.mapError((failure) => `smolvm serve exit unreadable: ${failure.message}`),
    Effect.flatMap((code) => Effect.fail(`smolvm serve exited ${Number(code)}`)),
  );

  yield* Effect.raceFirst(healthy, exited);

  const answering = healthy.pipe(
    Effect.timeoutOrElse({
      duration: SERVE_UP_WITHIN,
      orElse: () =>
        Effect.fail(`smolvm serve did not answer /health for ${Duration.format(SERVE_UP_WITHIN)}`),
    }),
  );

  return Effect.raceFirst(
    exited,
    Effect.forever(Effect.andThen(Effect.sleep(HEALTH_WATCH_EVERY), answering)),
  );
});

const stays = (unavailable: DeviceVmsUnavailable | undefined): HostVms => ({
  unavailable,
  lost: Effect.never,
});

export const hostVms = Effect.fnUntraced(function* (
  options: HostVmsOptions,
): Effect.fn.Return<HostVms, never, Scope.Scope | HostVmsServices> {
  const unavailable = yield* machineUnavailable(options);

  if (unavailable !== undefined) return stays(unavailable);
  const { report } = yield* Reporter;
  const server = yield* Scope.fork(yield* Scope.Scope);
  const lost = yield* Deferred.make<void>();

  const watched = (watch: Effect.Effect<never, string>) =>
    Effect.forkIn(
      Effect.catch(watch, (failure) =>
        Effect.sync(() =>
          report(`${PRODUCT_NAME} host: smolvm stopped, so this machine registers its VMs again.`, {
            reason: failure,
          }),
        ).pipe(Effect.andThen(Deferred.succeed(lost, undefined))),
      ),
      server,
    );

  return yield* served(options.smolvm, options.stateRoot).pipe(
    Effect.timeoutOrElse({
      duration: SERVE_UP_WITHIN,
      orElse: () =>
        Effect.fail(`smolvm serve did not answer in ${Duration.format(SERVE_UP_WITHIN)}`),
    }),
    Scope.provide(server),
    Effect.flatMap(watched),
    Effect.as<HostVms>({ unavailable: undefined, lost: Deferred.await(lost) }),
    Effect.catchCause((cause) =>
      Scope.close(server, Exit.failCause(cause)).pipe(
        Effect.andThen(
          Effect.sync(() =>
            report(`${PRODUCT_NAME} host: smolvm did not start, so this machine runs no VMs.`, {
              reason: Cause.pretty(cause),
            }),
          ),
        ),
        Effect.as(stays(DEVICE_VMS_UNAVAILABLE.SMOLVM_FAILED)),
      ),
    ),
  );
});
