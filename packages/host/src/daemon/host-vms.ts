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
import {
  smolvmDelete,
  smolvmDrain,
  smolvmHealth,
  smolvmMachineNames,
} from "../node/smolvm-client.js";
import {
  SMOLVM_SERVE_ROUTE,
  type SmolvmPlaces,
  type SmolvmServeRoute,
  smolvmPlaces,
  smolvmServeArgs,
  smolvmServeEnvironment,
  smolvmServeFolders,
  smolvmServeInstalled,
  smolvmServeRestarted,
} from "./smolvm-serve.js";

const KVM = "/dev/kvm";

const SMOLVM_STATE = {
  ROOTFS: "agent-rootfs",
  ROOTFS_PARTIAL: "agent-rootfs.partial",
  ROOTFS_STAMP: "agent-rootfs.version",
} as const;

const SERVE_UP_WITHIN = Duration.seconds(60);

const HEALTH_EVERY = Duration.millis(250);

const STDERR_TAIL = 2048;

const HEALTH_WATCH_EVERY = Duration.seconds(15);

export interface HostVmsOptions {
  readonly platform: DevicePlatform;
  readonly route: SmolvmServeRoute;
  readonly smolvm: string;
  readonly stateRoot: string;
  readonly home: string;
  readonly uid: number;
  readonly log: string;
}

export interface HostVms {
  readonly unavailable: DeviceVmsUnavailable | undefined;
  readonly restarted: boolean;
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

const serveSpawned = Effect.fnUntraced(function* (options: HostVmsOptions, places: SmolvmPlaces) {
  const server = yield* ChildProcess.make(
    path.join(options.smolvm, HOST_SMOLVM.BINARY),
    [...smolvmServeArgs(places)],
    {
      env: smolvmServeEnvironment({ home: options.home, engine: options.smolvm, places }),
      extendEnv: true,
      stdin: "ignore",
      stdout: "inherit",
      stderr: "inherit",
    },
  );

  return server.exitCode.pipe(
    Effect.mapError((failure) => `smolvm serve exit unreadable: ${failure.message}`),
    Effect.flatMap((code) => Effect.fail(`smolvm serve exited ${Number(code)}`)),
  );
});

const serveStarted = (options: HostVmsOptions, places: SmolvmPlaces) => {
  if (options.route === SMOLVM_SERVE_ROUTE.CHILD) return serveSpawned(options, places);

  if (options.route === SMOLVM_SERVE_ROUTE.APP) return Effect.succeed(Effect.never);

  return Effect.as(
    smolvmServeInstalled({
      route: options.route,
      smolvm: options.smolvm,
      stateRoot: options.stateRoot,
      home: options.home,
      uid: options.uid,
      log: options.log,
    }),
    Effect.never,
  );
};

const served = Effect.fnUntraced(function* (options: HostVmsOptions) {
  const places = smolvmPlaces(options.stateRoot);
  yield* smolvmServeFolders(places);
  yield* rootfsReady(options.smolvm, places.state);
  const exited = yield* serveStarted(options, places);

  const healthy = smolvmHealth(places.socket).pipe(
    Effect.mapError((failure) => `smolvm /health unanswered: ${String(failure)}`),
    Effect.filterOrFail(
      (health) => health.version === SMOLVM_VERSION,
      (health) => `smolvm serve answers version ${health.version}, not ${SMOLVM_VERSION}`,
    ),
    Effect.retry({ schedule: Schedule.spaced(HEALTH_EVERY) }),
  );

  const health = yield* Effect.raceFirst(healthy, exited);
  const restarted = yield* smolvmServeRestarted(places, health.uptime_seconds);

  const answering = healthy.pipe(
    Effect.timeoutOrElse({
      duration: SERVE_UP_WITHIN,
      orElse: () =>
        Effect.fail(`smolvm serve did not answer /health for ${Duration.format(SERVE_UP_WITHIN)}`),
    }),
  );

  return {
    restarted,
    watch: Effect.raceFirst(
      exited,
      Effect.forever(Effect.andThen(Effect.sleep(HEALTH_WATCH_EVERY), answering)),
    ),
  };
});

const stays = (unavailable: DeviceVmsUnavailable | undefined): HostVms => ({
  unavailable,
  restarted: false,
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

  return yield* served(options).pipe(
    Effect.timeoutOrElse({
      duration: SERVE_UP_WITHIN,
      orElse: () =>
        Effect.fail(`smolvm serve did not answer in ${Duration.format(SERVE_UP_WITHIN)}`),
    }),
    Scope.provide(server),
    Effect.flatMap(({ restarted, watch }) =>
      Effect.as(watched(watch), { unavailable: undefined, restarted, lost: Deferred.await(lost) }),
    ),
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

const servedSocket = Effect.fnUntraced(function* (stateRoot: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const places = smolvmPlaces(stateRoot);
  const standing = yield* fileSystem.exists(places.socket);

  return { places, standing };
});

const seenForgotten = Effect.fnUntraced(function* (places: SmolvmPlaces) {
  const fileSystem = yield* FileSystem.FileSystem;
  yield* fileSystem.remove(places.serveSeen, { force: true });
});

export const hostVmsStopped = Effect.fnUntraced(function* (stateRoot: string) {
  const { places, standing } = yield* servedSocket(stateRoot);

  if (standing) yield* smolvmDrain(places.socket);
  yield* seenForgotten(places);
});

export const hostVmsDeleted = Effect.fnUntraced(function* (stateRoot: string) {
  const { places, standing } = yield* servedSocket(stateRoot);

  if (standing) {
    const names = yield* smolvmMachineNames(places.socket);
    yield* Effect.forEach(names, (name) => smolvmDelete(places.socket, name), { discard: true });
  }

  yield* seenForgotten(places);
});
