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
import {
  Cause,
  Duration,
  Effect,
  Exit,
  Option,
  Schedule,
  Scope,
  Stream,
  SubscriptionRef,
} from "effect";
import * as FileSystem from "effect/FileSystem";
import { ChildProcess, type ChildProcessSpawner } from "effect/process";
import { Reporter } from "../effect/seams.js";
import {
  SMOLVM_EGRESS_ACTION,
  SMOLVM_TRANSPORT,
  type SmolvmEgressRule,
  type SmolvmPortRange,
  smolvmBootId,
  smolvmDelete,
  smolvmDrain,
  smolvmHealth,
  smolvmMachineNames,
} from "../node/smolvm-client.js";
import { GATEWAY_RELAY_PORTS, type GatewayRelay, gatewayRelay } from "./gateway-relay.js";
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

const HOST_VM_DENIED_RANGES = [
  "127.0.0.0/8",
  "::1/128",
  "10.0.0.0/8",
  "172.16.0.0/12",
  "192.168.0.0/16",
  "fc00::/7",
  "169.254.0.0/16",
  "fe80::/10",
  "100.64.0.0/10",
  "224.0.0.0/4",
  "ff00::/8",
  "255.255.255.255/32",
] as const;

const HOST_VM_GUEST_GATEWAY = "100.96.0.1";

const HOST_LOOPBACK = "127.0.0.1";

const relayAllowed = (address: string): SmolvmEgressRule => ({
  transport: SMOLVM_TRANSPORT.TCP,
  cidr: `${address}/32`,
  ports: GATEWAY_RELAY_PORTS,
  action: SMOLVM_EGRESS_ACTION.ALLOW,
});

export const HOST_VM_EGRESS_RULES: readonly SmolvmEgressRule[] = [
  relayAllowed(HOST_VM_GUEST_GATEWAY),
  relayAllowed(HOST_LOOPBACK),
  ...HOST_VM_DENIED_RANGES.map((cidr) => ({ cidr, action: SMOLVM_EGRESS_ACTION.DENY })),
];

const SERVE_UP_WITHIN = Duration.seconds(60);

const HEALTH_EVERY = Duration.millis(250);

const STDERR_TAIL = 2048;

const HEALTH_WATCH_EVERY = Duration.seconds(15);

const SERVE_AGAIN_EVERY = Duration.seconds(1);

export const SMOLVM_SERVE_STATE = {
  ANSWERING: "answering",
  UNANSWERED: "unanswered",
} as const;

export type HostVmsServe =
  | { readonly state: typeof SMOLVM_SERVE_STATE.ANSWERING; readonly restarted: boolean }
  | { readonly state: typeof SMOLVM_SERVE_STATE.UNANSWERED };

export interface HostVmsOptions {
  readonly platform: DevicePlatform;
  readonly route: SmolvmServeRoute;
  readonly smolvm: string;
  readonly stateRoot: string;
  readonly home: string;
  readonly uid: number;
  readonly log: string;
  readonly relayPorts: SmolvmPortRange;
}

export type HostVms =
  | {
      readonly unavailable: DeviceVmsUnavailable;
      readonly restarted: boolean;
      readonly serve: Stream.Stream<HostVmsServe>;
    }
  | {
      readonly socket: string;
      readonly relay: GatewayRelay;
      readonly restarted: boolean;
      readonly serve: Stream.Stream<HostVmsServe>;
    };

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

const healthyOf = (places: SmolvmPlaces) =>
  smolvmHealth(places.socket).pipe(
    Effect.mapError((failure) => `smolvm /health unanswered: ${String(failure)}`),
    Effect.filterOrFail(
      (health) => health.version === SMOLVM_VERSION,
      (health) => `smolvm serve answers version ${health.version}, not ${SMOLVM_VERSION}`,
    ),
    Effect.andThen(
      smolvmBootId(places.socket).pipe(
        Effect.mapError((failure) => `smolvm /capacity unanswered: ${String(failure)}`),
      ),
    ),
    Effect.retry({ schedule: Schedule.spaced(HEALTH_EVERY) }),
  );

const connected = Effect.fnUntraced(function* (options: HostVmsOptions, places: SmolvmPlaces) {
  const exited = yield* serveStarted(options, places);
  const bootId = yield* Effect.raceFirst(healthyOf(places), exited);
  const restarted = yield* smolvmServeRestarted(places, bootId);

  return { restarted, exited };
});

const served = Effect.fnUntraced(function* (options: HostVmsOptions) {
  const places = smolvmPlaces(options.stateRoot);
  yield* smolvmServeFolders(places);
  yield* rootfsReady(options.smolvm, places.state);
  const first = yield* connected(options, places);

  return { places, ...first };
});

const answeredWithin = (places: SmolvmPlaces) =>
  healthyOf(places).pipe(
    Effect.timeoutOrElse({
      duration: SERVE_UP_WITHIN,
      orElse: () =>
        Effect.fail(`smolvm serve did not answer /health for ${Duration.format(SERVE_UP_WITHIN)}`),
    }),
    Effect.flatMap((bootId) =>
      smolvmServeRestarted(places, bootId).pipe(
        Effect.mapError((failure) => `smolvm serve-seen unreadable: ${String(failure)}`),
      ),
    ),
  );

const answering = (restarted: boolean): HostVmsServe => ({
  state: SMOLVM_SERVE_STATE.ANSWERING,
  restarted,
});

const UNANSWERED: HostVmsServe = { state: SMOLVM_SERVE_STATE.UNANSWERED };

const watched = (
  places: SmolvmPlaces,
  exited: Effect.Effect<never, string>,
  serve: SubscriptionRef.SubscriptionRef<HostVmsServe>,
) =>
  Effect.raceFirst(
    exited,
    Effect.forever(
      Effect.sleep(HEALTH_WATCH_EVERY).pipe(
        Effect.andThen(answeredWithin(places)),
        Effect.flatMap((restarted) =>
          restarted ? SubscriptionRef.set(serve, answering(true)) : Effect.void,
        ),
      ),
    ),
  );

const stays = (unavailable: DeviceVmsUnavailable): HostVms => ({
  unavailable,
  restarted: false,
  serve: Stream.make(UNANSWERED),
});

export const hostVms = Effect.fnUntraced(function* (
  options: HostVmsOptions,
): Effect.fn.Return<HostVms, never, Scope.Scope | HostVmsServices> {
  const unavailable = yield* machineUnavailable(options);

  if (unavailable !== undefined) return stays(unavailable);
  const { report } = yield* Reporter;

  const relay = yield* Effect.option(
    Effect.tapError(gatewayRelay(options.relayPorts), ({ reason }) =>
      Effect.sync(() =>
        report(
          `${PRODUCT_NAME} host: another program holds a gateway relay port, so this machine runs no VMs.`,
          { reason },
        ),
      ),
    ),
  );

  if (Option.isNone(relay)) return stays(DEVICE_VMS_UNAVAILABLE.RELAY_PORTS_TAKEN);
  const server = yield* Scope.fork(yield* Scope.Scope);

  const lostReported = (reason: string) =>
    Effect.sync(() =>
      report(
        `${PRODUCT_NAME} host: smolvm stopped answering, so this machine's VMs wait until it answers again.`,
        { reason },
      ),
    );

  const kept = (
    places: SmolvmPlaces,
    exited: Effect.Effect<never, string>,
    serve: SubscriptionRef.SubscriptionRef<HostVmsServe>,
  ): Effect.Effect<never, never, HostVmsServices> =>
    Effect.flip(watched(places, exited, serve)).pipe(
      Effect.tap((failure) =>
        Effect.andThen(SubscriptionRef.set(serve, UNANSWERED), lostReported(failure)),
      ),
      Effect.andThen(
        connected(options, places).pipe(
          Effect.retry({ schedule: Schedule.spaced(SERVE_AGAIN_EVERY) }),
          Effect.orDie,
          Scope.provide(server),
        ),
      ),
      Effect.tap((again) => SubscriptionRef.set(serve, answering(again.restarted))),
      Effect.flatMap((again) => kept(places, again.exited, serve)),
    );

  return yield* served(options).pipe(
    Effect.timeoutOrElse({
      duration: SERVE_UP_WITHIN,
      orElse: () =>
        Effect.fail(`smolvm serve did not answer in ${Duration.format(SERVE_UP_WITHIN)}`),
    }),
    Scope.provide(server),
    Effect.flatMap(({ places, restarted, exited }) =>
      Effect.gen(function* () {
        const serve = yield* SubscriptionRef.make(answering(restarted));
        yield* Effect.forkIn(kept(places, exited, serve), server);

        return {
          socket: places.socket,
          relay: relay.value,
          restarted,
          serve: SubscriptionRef.changes(serve),
        } satisfies HostVms;
      }),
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
