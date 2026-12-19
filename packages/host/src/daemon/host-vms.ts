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
  Data,
  Duration,
  Effect,
  Exit,
  Option,
  Predicate,
  Schedule,
  Schema,
  Scope,
  Stream,
  SubscriptionRef,
} from "effect";
import * as FileSystem from "effect/FileSystem";
import { ChildProcess, type ChildProcessSpawner } from "effect/process";
import { Reporter } from "../effect/seams.js";
import {
  SMOLVM_EGRESS_ACTION,
  SMOLVM_MACHINE_STATE,
  SMOLVM_TRANSPORT,
  type SmolvmEgressRule,
  type SmolvmFailure,
  type SmolvmMachine,
  smolvmAnyRunning,
  smolvmBootId,
  smolvmCreate,
  smolvmDelete,
  smolvmDeleteForcedOnConflict,
  smolvmDrain,
  smolvmExec,
  smolvmHealth,
  smolvmMachine,
  smolvmMachineNames,
  smolvmMachinesListed,
  smolvmStart,
} from "../node/smolvm/smolvm-client.js";
import {
  type GatewayDecider,
  gatewayDecider,
  HOST_VM_GATEWAY_STAND_IN,
} from "./gateway-decider.js";
import { pruneSmolvmImageSeeds, sweepSmolvmScratch } from "./smolvm-disk.js";
import {
  SMOLVM_SERVE_ROUTE,
  type SmolvmPlaces,
  type SmolvmServeRoute,
  smolvmPlaces,
  smolvmPlacesRead,
  smolvmServeArgs,
  smolvmServeEnvironment,
  smolvmServeFolders,
  smolvmServeInstalled,
  smolvmServeRestarted,
} from "./smolvm-serve.js";

const KVM = "/dev/kvm";

const PROC_VERSION = "/proc/version";

const WSL_KERNEL = /microsoft|wsl/i;

const ROOT_UID = 0;

const SMOLVM_STATE = {
  ROOTFS: "agent-rootfs",
  ROOTFS_PARTIAL: "agent-rootfs.partial",
  ROOTFS_STAMP: "agent-rootfs.version",
  BOOT_PROVEN: "boot-proven.json",
} as const;

const BOOT_PROOF = {
  NAME: "vespin-boot-proof",
  VCPUS: 2,
  MEMORY_MB: 4096,
  COMMAND: ["true"],
  EXEC_SECONDS: 60,
} as const;

const BOOT_PROOF_WITHIN = Duration.minutes(3);

const BootProvenSchema = Schema.Struct({
  smolvm: Schema.String,
  rootfs: Schema.String,
  deniedRanges: Schema.Array(Schema.String),
});

type BootProven = typeof BootProvenSchema.Type;

const decodeBootProven = Schema.decodeUnknownOption(Schema.fromJsonString(BootProvenSchema));

class VmBootFailed extends Data.TaggedError("VmBootFailed")<{ readonly reason: string }> {}

const TIME_MACHINE_EXCLUSION = {
  COMMAND: "/usr/bin/tmutil",
  ADD: "addexclusion",
  UNSTARTED: "tmutil did not start",
  UNFINISHED: "tmutil did not finish in time",
} as const;

const TIME_MACHINE_EXCLUSION_WITHIN = Duration.seconds(10);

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

const HOST_VM_DENIES: readonly SmolvmEgressRule[] = HOST_VM_DENIED_RANGES.map((cidr) => ({
  cidr,
  action: SMOLVM_EGRESS_ACTION.DENY,
}));

export const HOST_VM_EGRESS_RULES: readonly SmolvmEgressRule[] = [
  {
    transport: SMOLVM_TRANSPORT.TCP,
    cidr: `${HOST_VM_GATEWAY_STAND_IN}/32`,
    action: SMOLVM_EGRESS_ACTION.REDIRECT,
  },
  ...HOST_VM_DENIES,
  { action: SMOLVM_EGRESS_ACTION.ALLOW },
];

const egressRulesAre = (machine: SmolvmMachine, kept: readonly SmolvmEgressRule[]) => {
  const rules = machine.egressRules ?? [];

  return (
    rules.length === kept.length &&
    kept.every((each, index) => {
      const rule = rules[index];

      return (
        rule !== undefined &&
        rule.cidr === each.cidr &&
        rule.action === each.action &&
        rule.transport === each.transport &&
        rule.ports === undefined
      );
    })
  );
};

export const hostVmReachesGateways = (machine: SmolvmMachine) =>
  egressRulesAre(machine, HOST_VM_EGRESS_RULES);

export const hostVmEgressRulesKept = (machine: SmolvmMachine) =>
  hostVmReachesGateways(machine) || egressRulesAre(machine, HOST_VM_DENIES);

export const HOST_VM_DISK = {
  STORAGE_GB: 50,
  OVERLAY_GB: 10,
  VOLUMES: ["/var/lib/docker"],
} as const;

export const HOST_VM_GUEST_SUBNET = "203.0.113.0/30";

export const HOST_VM_GUEST_GATEWAY = "203.0.113.1";

const SERVE_UP_WITHIN = Duration.seconds(60);

const HEALTH_EVERY = Duration.millis(250);

const STDERR_TAIL = 2048;

const HEALTH_WATCH_EVERY = Duration.seconds(15);

const SERVE_AGAIN_EVERY = Duration.seconds(1);

const WORKING_READ_EVERY = Duration.seconds(30);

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
}

export type HostVms =
  | {
      readonly unavailable: DeviceVmsUnavailable;
      readonly restarted: boolean;
      readonly serve: Stream.Stream<HostVmsServe>;
    }
  | {
      readonly socket: string;
      readonly decider: GatewayDecider;
      readonly seeds: string;
      readonly machines: string;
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

const linuxUnavailable = Effect.fnUntraced(function* (options: HostVmsOptions) {
  if (options.uid === ROOT_UID) return DEVICE_VMS_UNAVAILABLE.ROOT_LINUX;
  const fileSystem = yield* FileSystem.FileSystem;
  const kernel = yield* Effect.orElseSucceed(fileSystem.readFileString(PROC_VERSION), () => "");

  if (WSL_KERNEL.test(kernel)) return DEVICE_VMS_UNAVAILABLE.UNSUPPORTED_PLATFORM;

  return yield* kvmUnavailable;
});

const machineUnavailable = (options: HostVmsOptions) =>
  options.platform === DEVICE_PLATFORM.DARWIN ? Effect.undefined : linuxUnavailable(options);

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

const exclusionExit = (state: string) =>
  Effect.scoped(
    Effect.flatMap(
      ChildProcess.make(TIME_MACHINE_EXCLUSION.COMMAND, [TIME_MACHINE_EXCLUSION.ADD, state], {
        stdin: "ignore",
        stdout: "ignore",
        stderr: "ignore",
      }),
      (handle) => handle.exitCode,
    ),
  );

const backupExcluded = Effect.fnUntraced(function* (options: HostVmsOptions, state: string) {
  if (options.platform !== DEVICE_PLATFORM.DARWIN) return;
  const { report } = yield* Reporter;

  const reason = yield* exclusionExit(state).pipe(
    Effect.map((code) => (Number(code) === 0 ? undefined : `tmutil exited ${Number(code)}`)),
    Effect.orElseSucceed(() => TIME_MACHINE_EXCLUSION.UNSTARTED),
    Effect.timeoutOrElse({
      duration: TIME_MACHINE_EXCLUSION_WITHIN,
      orElse: () => Effect.succeed(TIME_MACHINE_EXCLUSION.UNFINISHED),
    }),
  );

  if (reason === undefined) return;

  yield* Effect.sync(() =>
    report(
      `${PRODUCT_NAME} host: Time Machine may back up this Mac's VM disks, since tmutil could not exclude them.`,
      { reason },
    ),
  );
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

const startupDiskCleaned = Effect.fnUntraced(function* (places: SmolvmPlaces) {
  const listed = yield* smolvmMachinesListed(places.socket).pipe(
    Effect.orElseSucceed(() => undefined),
  );

  if (listed !== undefined) {
    const pausingVms = new Set(
      listed
        .filter((machine) => machine.state === SMOLVM_MACHINE_STATE.PAUSING)
        .map((machine) => machine.name),
    );

    yield* Effect.ignore(sweepSmolvmScratch(places.machines, { pausingVms }));
  }

  yield* Effect.ignore(pruneSmolvmImageSeeds(places.machines));
});

const served = Effect.fnUntraced(function* (options: HostVmsOptions) {
  const places = yield* smolvmPlacesRead(options.stateRoot);
  yield* smolvmServeFolders(places);
  yield* backupExcluded(options, places.state);

  if (places.vmFiles !== places.state) yield* backupExcluded(options, places.vmFiles);
  yield* rootfsReady(options.smolvm, places.state);
  const first = yield* connected(options, places);
  yield* startupDiskCleaned(places);

  return { places, ...first };
});

const smolvmSaid = (failure: SmolvmFailure) =>
  Predicate.isTagged(failure, "SmolvmRefused")
    ? `smolvm answered ${failure.status}: ${failure.error}`
    : `smolvm did not answer: ${String(failure.cause)}`;

const bootStep = (step: string) => (failure: SmolvmFailure) =>
  new VmBootFailed({ reason: `the test VM's ${step} failed: ${smolvmSaid(failure)}` });

const testVmRan = Effect.fnUntraced(function* (socket: string, decider: GatewayDecider) {
  yield* smolvmCreate(socket, {
    name: BOOT_PROOF.NAME,
    cpus: BOOT_PROOF.VCPUS,
    memoryMb: BOOT_PROOF.MEMORY_MB,
    network: true,
    env: {},
    egressRules: HOST_VM_EGRESS_RULES,
    storageGb: HOST_VM_DISK.STORAGE_GB,
    overlayGb: HOST_VM_DISK.OVERLAY_GB,
    diskVolumes: HOST_VM_DISK.VOLUMES,
    guestSubnet: HOST_VM_GUEST_SUBNET,
  }).pipe(Effect.mapError(bootStep("create")));

  const made = yield* smolvmMachine(socket, BOOT_PROOF.NAME).pipe(
    Effect.mapError(bootStep("read")),
  );

  if (made === undefined) {
    return yield* new VmBootFailed({ reason: "the test VM was gone before it started" });
  }

  if (!hostVmEgressRulesKept(made)) {
    return yield* new VmBootFailed({
      reason: "smolvm did not keep the test VM's egress rules, so its VMs could reach this network",
    });
  }

  const interceptor = yield* decider.interceptorFor(BOOT_PROOF.NAME);

  const started = yield* smolvmStart(socket, BOOT_PROOF.NAME, interceptor).pipe(
    Effect.mapError(bootStep("start")),
  );

  if (started === undefined) {
    return yield* new VmBootFailed({ reason: "the test VM was gone before it started" });
  }

  const ran = yield* smolvmExec(socket, BOOT_PROOF.NAME, {
    command: BOOT_PROOF.COMMAND,
    timeoutSeconds: BOOT_PROOF.EXEC_SECONDS,
  }).pipe(Effect.mapError(bootStep("exec")));

  if (ran.exitCode !== 0) {
    return yield* new VmBootFailed({
      reason: `the test VM's ${BOOT_PROOF.COMMAND.join(" ")} exited ${ran.exitCode}: ${ran.stderr.trim().slice(-STDERR_TAIL)}`,
    });
  }
});

const sameProof = (kept: string, proven: BootProven) =>
  Option.exists(
    decodeBootProven(kept),
    (was) =>
      was.smolvm === proven.smolvm &&
      was.rootfs === proven.rootfs &&
      was.deniedRanges.length === proven.deniedRanges.length &&
      was.deniedRanges.every((cidr, index) => cidr === proven.deniedRanges[index]),
  );

const bootProven = Effect.fnUntraced(function* (places: SmolvmPlaces, decider: GatewayDecider) {
  const fileSystem = yield* FileSystem.FileSystem;
  const record = path.join(places.state, SMOLVM_STATE.BOOT_PROVEN);
  const stamp = path.join(places.state, SMOLVM_STATE.ROOTFS_STAMP);

  const proven: BootProven = {
    smolvm: SMOLVM_VERSION,
    rootfs: yield* fileSystem.readFileString(stamp),
    deniedRanges: HOST_VM_DENIED_RANGES,
  };

  const kept = yield* Effect.orElseSucceed(fileSystem.readFileString(record), () => "");

  if (sameProof(kept, proven)) return;

  const ran = yield* smolvmDelete(places.socket, BOOT_PROOF.NAME).pipe(
    Effect.andThen(testVmRan(places.socket, decider)),
    Effect.timeoutOrElse({
      duration: BOOT_PROOF_WITHIN,
      orElse: () =>
        Effect.fail(
          new VmBootFailed({
            reason: `the test VM did not boot and run ${BOOT_PROOF.COMMAND.join(" ")} in ${Duration.format(BOOT_PROOF_WITHIN)}`,
          }),
        ),
    }),
    Effect.onInterrupt(() => Effect.ignore(smolvmDelete(places.socket, BOOT_PROOF.NAME))),
    Effect.exit,
  );

  const cleaned = yield* Effect.exit(smolvmDelete(places.socket, BOOT_PROOF.NAME));

  if (Exit.isFailure(ran)) return yield* Effect.failCause(ran.cause);

  if (Exit.isFailure(cleaned)) return;

  yield* Effect.ignore(fileSystem.writeFileString(record, JSON.stringify(proven)));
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

  return yield* Effect.all([served(options), gatewayDecider]).pipe(
    Effect.timeoutOrElse({
      duration: SERVE_UP_WITHIN,
      orElse: () =>
        Effect.fail(`smolvm serve did not answer in ${Duration.format(SERVE_UP_WITHIN)}`),
    }),
    Scope.provide(server),
    Effect.tap(([{ places }, decider]) => bootProven(places, decider)),
    Effect.flatMap(([{ places, restarted, exited }, decider]) =>
      Effect.gen(function* () {
        const serve = yield* SubscriptionRef.make(answering(restarted));
        yield* Effect.forkIn(kept(places, exited, serve), server);

        return {
          socket: places.socket,
          decider,
          seeds: places.cacheDisks,
          machines: places.machines,
          restarted,
          serve: SubscriptionRef.changes(serve),
        } satisfies HostVms;
      }),
    ),
    Effect.catchCause((cause) => {
      const bootFailed = Option.filter(Cause.findErrorOption(cause), (failure) =>
        Predicate.isTagged(failure, "VmBootFailed"),
      );

      return Scope.close(server, Exit.failCause(cause)).pipe(
        Effect.andThen(
          Effect.sync(() =>
            Option.match(bootFailed, {
              onNone: () =>
                report(`${PRODUCT_NAME} host: smolvm did not start, so this machine runs no VMs.`, {
                  reason: Cause.pretty(cause),
                }),
              onSome: (failure) =>
                report(
                  `${PRODUCT_NAME} host: smolvm answers but a test VM did not boot, so this machine runs no VMs.`,
                  { reason: failure.reason },
                ),
            }),
          ),
        ),
        Effect.as(
          stays(
            Option.isSome(bootFailed)
              ? DEVICE_VMS_UNAVAILABLE.BOOT_FAILED
              : DEVICE_VMS_UNAVAILABLE.SMOLVM_FAILED,
          ),
        ),
      );
    }),
  );
});

const servedSocket = Effect.fnUntraced(function* (stateRoot: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const places = yield* smolvmPlacesRead(stateRoot);
  const standing = yield* fileSystem.exists(places.socket);

  return { places, standing };
});

const seenForgotten = Effect.fnUntraced(function* (places: SmolvmPlaces) {
  const fileSystem = yield* FileSystem.FileSystem;
  yield* fileSystem.remove(places.serveSeen, { force: true });
});

export const hostVmsBootProofForgotten = Effect.fnUntraced(function* (stateRoot: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const record = path.join(smolvmPlaces(stateRoot).state, SMOLVM_STATE.BOOT_PROVEN);
  yield* fileSystem.remove(record, { force: true });
});

export const hostVmsWorking = (socket: string): Stream.Stream<boolean> =>
  Stream.concat(
    Stream.succeed(false),
    Stream.fromEffectSchedule(
      Effect.result(smolvmAnyRunning(socket)),
      Schedule.spaced(WORKING_READ_EVERY),
    ).pipe(Stream.filterMap((read) => read)),
  ).pipe(Stream.changes);

export const hostVmsStopped = Effect.fnUntraced(function* (stateRoot: string) {
  const { places, standing } = yield* servedSocket(stateRoot);

  if (standing) yield* smolvmDrain(places.socket);
  yield* seenForgotten(places);
});

export class HostVmsStillListed extends Data.TaggedError("HostVmsStillListed")<{
  readonly names: readonly string[];
}> {
  override get message() {
    return `smolVM still lists ${this.names.length} VM${this.names.length === 1 ? "" : "s"}: ${this.names.join(", ")}`;
  }
}

export class HostVmsUnlisted extends Data.TaggedError("HostVmsUnlisted")<{
  readonly machines: string;
}> {
  override get message() {
    return `smolVM is not serving, so the VMs in ${this.machines} cannot be listed`;
  }
}

const unservedStore = Effect.fnUntraced(function* (places: SmolvmPlaces) {
  const fileSystem = yield* FileSystem.FileSystem;

  if (yield* fileSystem.exists(places.machines)) {
    return yield* Effect.fail(new HostVmsUnlisted({ machines: places.machines }));
  }

  return [];
});

export const hostVmsListed = Effect.fnUntraced(function* (stateRoot: string) {
  const { places, standing } = yield* servedSocket(stateRoot);

  return standing ? yield* smolvmMachineNames(places.socket) : yield* unservedStore(places);
});

export const hostVmsNoneListed = Effect.fnUntraced(function* (stateRoot: string) {
  const names = yield* hostVmsListed(stateRoot);

  if (names.length > 0) return yield* Effect.fail(new HostVmsStillListed({ names }));
});

export const hostVmsDeleted = Effect.fnUntraced(function* (stateRoot: string) {
  const { places, standing } = yield* servedSocket(stateRoot);

  if (standing) {
    yield* Effect.ignore(smolvmDrain(places.socket));
    const names = yield* smolvmMachineNames(places.socket);
    yield* Effect.forEach(names, (name) =>
      Effect.ignore(smolvmDeleteForcedOnConflict(places.socket, name)),
    );
    const left = yield* smolvmMachineNames(places.socket);

    if (left.length > 0) return yield* Effect.fail(new HostVmsStillListed({ names: left }));
  } else {
    yield* unservedStore(places);
  }

  yield* seenForgotten(places);
});
