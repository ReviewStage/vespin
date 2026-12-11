import { randomUUID } from "node:crypto";
import { cutText, type SandboxVcpus, valueKind } from "@repo/wire";
import {
  type CreateInstanceOptions,
  INSTANCE_SIZE_PROFILES,
  type InstanceInfo,
  type InstanceSizeClass,
  InstanceSizeError,
  isInstanceSizeManager,
  type Provider,
  type ProviderInstance,
  type SnapshotCapabilities,
} from "computesdk";
import {
  Cause,
  Clock,
  Data,
  Duration,
  Effect,
  Fiber,
  Layer,
  Option,
  Predicate,
  Redacted,
  Schedule,
  Schema,
  Semaphore,
} from "effect";
import {
  BOUND_PASSED_EXIT,
  COMMAND_SIGNAL,
  CommandGone,
  type CommandSignal,
  type NativeCommands,
  type NativeProcess,
} from "./native-commands.js";
import { providerRequestsTraced } from "./provider-requests.js";
import {
  type ProviderRefusal,
  REFUSAL,
  type RefusalClassifier,
  type RefusalWait,
  refused,
} from "./refusal.js";
import { BeforeSandboxDelete, Sandbox, type SandboxService } from "./sandbox.js";
import { scrubbedOutput } from "./scrubbed-output.js";
import { isShellTierJob, shellTierAttached } from "./shell-tier-jobs.js";
import {
  COMMAND_GONE,
  type CommandAsk,
  type CommandExit,
  type CommandInput,
  type ListedSandbox,
  type OpenedSandbox,
  type ProviderActivity,
  PUT_AWAY,
  type PutAway,
  SANDBOX_CALL,
  SANDBOX_CAPABILITY,
  SANDBOX_IDS,
  SANDBOX_PORT_AUTH,
  SANDBOX_STATUS,
  type SandboxActivity,
  type SandboxCall,
  type SandboxCapabilities,
  type SandboxCapability,
  type SandboxCreate,
  SandboxCredentialRefused,
  SandboxEnding,
  type SandboxError,
  type SandboxFile,
  type SandboxGetOrCreate,
  SandboxGone,
  type SandboxIds,
  SandboxLeftBehind,
  SandboxNameTaken,
  SandboxPlanLimit,
  type SandboxPortAuth,
  type SandboxRoute,
  type SandboxRouteHolds,
  type SandboxStatus,
  type SandboxTarget,
  SandboxUnavailable,
  SandboxUnsupported,
  SNAPSHOT_PROGRESS,
  SnapshotGone,
  type SnapshotProgress,
  type SnapshotTaking,
  UP_STATUSES,
} from "./vocabulary.js";

const STATUS_OF_INSTANCE = {
  running: SANDBOX_STATUS.RUNNING,
  stopped: SANDBOX_STATUS.STOPPED,
  error: SANDBOX_STATUS.FAILED,
} as const satisfies Record<InstanceInfo["status"], SandboxStatus>;

const INSTANCE_FAILED = "error" satisfies InstanceInfo["status"];

const SIZE_UNSUPPORTED: ReadonlySet<string> = new Set(["unknown", "unsupported"]);

const UNKNOWN_EXIT = -1;

const TakenSnapshotSchema = Schema.Struct({
  id: Schema.String,
  metadata: Schema.optionalKey(Schema.Record(Schema.String, Schema.Unknown)),
});

const takenOf = Schema.decodeUnknownOption(TakenSnapshotSchema);

const COMMAND_WAIT = {
  EXIT: Duration.seconds(2),
  GRACE: Duration.seconds(10),
  OUTPUT: Duration.seconds(10),
} as const;

const COMMAND_BOUND = {
  RUN: Duration.seconds(60),
  STOP_GRACE: Duration.seconds(10),
  KILL_SETTLE: Duration.seconds(10),
} as const;

const BOUND_PASSED_SAID = "the command outlasted its bound";

const SHELL_TIER_ENV_FOLDER = "/tmp/.sandbox-env";

const WAIT_SLICE = Duration.seconds(30);

const POLL_SHARE = 0.5;

const WAITED_OUT = {
  FIRST: Duration.millis(250),
  RETRIES: 4,
  LONGEST: Duration.seconds(60),
} as const;

const STALE_FILES = {
  OLDER_THAN_MINUTES: 10,
  BOUND: Duration.seconds(10),
} as const;

const SWAP_REMOVAL = {
  STEPS: [
    { command: "sudo", args: ["-n", "swapoff", "-a"] },
    { command: "sudo", args: ["-n", "rm", "-f", "/data/swapfile"] },
    { command: "sudo", args: ["-n", "touch", "/etc/instabox/no-swap"] },
  ],
  BOUND: Duration.minutes(1),
} as const satisfies { readonly STEPS: readonly CommandAsk[]; readonly BOUND: Duration.Duration };

const STALE_FILES_SWEEP: CommandAsk = {
  command: "find",
  args: [
    "-P",
    SHELL_TIER_ENV_FOLDER,
    "-mindepth",
    "1",
    "-maxdepth",
    "1",
    "-type",
    "f",
    "-mmin",
    `+${STALE_FILES.OLDER_THAN_MINUTES}`,
    "-delete",
  ],
};

const UNMADE_BOUND = Duration.seconds(30);

const FILE_BYTES_BOUND = Duration.minutes(3);

const DETAIL_CHARS = 300;

const STDERR_TAIL_CHARS = 600;

const TOKEN_LIKE = /[A-Za-z0-9._~+-]{20,}=*/gu;

const REDACTED_DETAIL = "[redacted]";

const CAUSE_DEPTH = 3;

const SANDBOX_CALL_SPAN = {
  [SANDBOX_CALL.CREATE]: "web/sandboxCreate",
  [SANDBOX_CALL.GET_OR_CREATE]: "web/sandboxGetOrCreate",
  [SANDBOX_CALL.FS_WRITE]: "web/sandboxWriteFiles",
  [SANDBOX_CALL.FS_READ]: "web/sandboxReadFile",
  [SANDBOX_CALL.CMD]: "web/sandboxCommand",
  [SANDBOX_CALL.LOGS]: "web/sandboxCommandLogs",
  [SANDBOX_CALL.KILL]: "web/sandboxKill",
  [SANDBOX_CALL.GET]: "web/sandboxGet",
  [SANDBOX_CALL.DELETE]: "web/sandboxDelete",
  [SANDBOX_CALL.RUN]: "web/sandboxSession",
  [SANDBOX_CALL.SNAPSHOT]: "web/sandboxSnapshot",
  [SANDBOX_CALL.ROUTE]: "web/sandboxRoute",
  [SANDBOX_CALL.PAUSE]: "web/sandboxPause",
  [SANDBOX_CALL.RESUME]: "web/sandboxResume",
  [SANDBOX_CALL.ACTIVITY]: "web/sandboxActivity",
  [SANDBOX_CALL.VOLUME]: "web/sandboxVolume",
} as const satisfies Record<SandboxCall, string>;

const REQUESTS_TRACED: ReadonlySet<SandboxCall> = new Set([
  SANDBOX_CALL.CREATE,
  SANDBOX_CALL.GET_OR_CREATE,
  SANDBOX_CALL.GET,
  SANDBOX_CALL.DELETE,
  SANDBOX_CALL.SNAPSHOT,
  SANDBOX_CALL.PAUSE,
  SANDBOX_CALL.RESUME,
]);

const REQUESTS_UNTRACED = Effect.succeed(<A>(run: () => Promise<A>) => run());

class Refused extends Data.TaggedError("Refused")<{
  readonly call: SandboxCall;
  readonly refusal: ProviderRefusal;
  readonly detail?: string;
}> {}

class LeftBehind extends Data.TaggedError("LeftBehind")<{
  readonly refused: Refused;
  readonly instanceId: string;
}> {}

function waitOf({ refusal }: Refused): RefusalWait | undefined {
  return refusal.code === REFUSAL.UNSUPPORTED ? undefined : refusal.wait;
}

function retriedWithin(refusal: Refused, elapsed: number, backoff: Duration.Duration): boolean {
  const wait = waitOf(refusal);

  return (
    wait !== undefined &&
    Duration.isLessThanOrEqualTo(
      Duration.sum(Duration.millis(elapsed), wait.after ?? backoff),
      WAITED_OUT.LONGEST,
    )
  );
}

const WAITED_OUT_RETRY = Schedule.max([
  Schedule.jittered(Schedule.exponential(WAITED_OUT.FIRST)),
  Schedule.recurs(WAITED_OUT.RETRIES),
]).pipe(
  Schedule.setInputType<Refused>(),
  Schedule.while(({ input, elapsed, duration }) => retriedWithin(input, elapsed, duration)),
  Schedule.modifyDelay(({ input, duration }) => Effect.succeed(waitOf(input)?.after ?? duration)),
);

function said(text: string): string {
  return cutText(
    scrubbedOutput(text).replace(TOKEN_LIKE, REDACTED_DETAIL).replace(/\s+/gu, " ").trim(),
    DETAIL_CHARS,
  );
}

function causeDetail(cause: unknown): string {
  const lines: string[] = [];
  let at: unknown = cause;

  while (at instanceof Error && lines.length < CAUSE_DEPTH) {
    lines.push(`${at.name}: ${at.message}`);
    at = at.cause;
  }

  return said(lines.length === 0 ? valueKind(cause) : lines.join(" <- "));
}

function unavailable(call: SandboxCall, detail: string): Refused {
  return new Refused({ call, refusal: refused(REFUSAL.UNAVAILABLE), detail });
}

function unsupported(call: SandboxCall, capability: SandboxCapability): Refused {
  return new Refused({
    call,
    refusal: { code: REFUSAL.UNSUPPORTED, retryable: false, capability },
  });
}

function neutralOf({ call, refusal, detail }: Refused, provider: string): SandboxError {
  const said = detail === undefined ? undefined : { detail };

  switch (refusal.code) {
    case REFUSAL.GONE:
      return new SandboxGone({ call });
    case REFUSAL.SNAPSHOT_GONE:
      return new SnapshotGone({ call });
    case REFUSAL.NAME_TAKEN:
      return new SandboxNameTaken({ call });
    case REFUSAL.ENDING:
      return new SandboxEnding({ call });
    case REFUSAL.CREDENTIAL:
      return new SandboxCredentialRefused({ call, ...said });
    case REFUSAL.PLAN_LIMIT:
      return new SandboxPlanLimit({ call, code: refusal.limit ?? REFUSAL.PLAN_LIMIT, ...said });
    case REFUSAL.UNAVAILABLE:
      return new SandboxUnavailable({
        call,
        ...(refusal.retryable ? { retryable: true } : undefined),
        ...said,
      });
    case REFUSAL.UNSUPPORTED:
      return new SandboxUnsupported({ call, capability: refusal.capability, provider });
  }
}

function snapshotKeepsSource(declared: SnapshotCapabilities | undefined): boolean {
  if (declared === undefined) return false;

  return (declared.source ?? (declared.destroysSource ? "destroyed" : "kept")) === "kept";
}

export function capabilitiesOf(provider: Provider, stdin: boolean): SandboxCapabilities {
  const snapshots = provider.snapshot;

  return {
    extendTimeout: provider.instances.lifetime?.extendable === true,
    snapshot:
      snapshots !== undefined &&
      (snapshots.capabilities?.readiness !== "eventual" || snapshots.waitUntilReady !== undefined),
    snapshotKeepsSource: snapshotKeepsSource(snapshots?.capabilities),
    snapshotEventual: snapshots?.capabilities?.readiness === "eventual",
    sizes:
      isInstanceSizeManager(provider.sizes) &&
      provider.sizes.list().some((resolution) => resolution.status === "supported"),
    pause: provider.instances.pause !== undefined,
    stdin,
    volumes: provider.volume !== undefined,
  };
}

function putAwayOf(
  capabilities: SandboxCapabilities,
  preferred: PutAway | undefined,
): PutAway | undefined {
  if (preferred !== undefined) return preferred;

  if (capabilities.pause) return PUT_AWAY.PAUSE;

  return capabilities.snapshot ? PUT_AWAY.SNAPSHOT : undefined;
}

function isSizeUnsupported(cause: unknown): boolean {
  return cause instanceof InstanceSizeError && SIZE_UNSUPPORTED.has(cause.code);
}

function stderrTail(stderr: string, secrets: readonly string[]): string {
  const named = secrets
    .filter((secret) => secret.length > 0)
    .reduce((written, secret) => written.split(secret).join(REDACTED_DETAIL), stderr);

  const tail = scrubbedOutput(named)
    .replace(TOKEN_LIKE, REDACTED_DETAIL)
    .replace(/\s+/gu, " ")
    .trim();

  return tail.length > STDERR_TAIL_CHARS ? `…${tail.slice(-STDERR_TAIL_CHARS)}` : tail;
}

function failedOf(failure: Refused | LeftBehind, provider: string): SandboxError {
  if (failure instanceof Refused) return neutralOf(failure, provider);

  return new SandboxLeftBehind({
    call: failure.refused.call,
    provider,
    instanceId: failure.instanceId,
    cause: neutralOf(failure.refused, provider),
  });
}

function isGone({ refusal }: Refused): boolean {
  return refusal.code === REFUSAL.GONE;
}

function isSnapshotGone({ refusal }: Refused): boolean {
  return refusal.code === REFUSAL.SNAPSHOT_GONE;
}

function gone(call: SandboxCall, detail: string): Refused {
  return new Refused({ call, refusal: refused(REFUSAL.GONE), detail });
}

function ending(call: SandboxCall): Refused {
  return new Refused({ call, refusal: refused(REFUSAL.ENDING) });
}

function sizeClassOf(vcpus: number): InstanceSizeClass | undefined {
  return Object.values(INSTANCE_SIZE_PROFILES).findLast((profile) => profile.vcpus === vcpus)
    ?.sizeClass;
}

function nameOf(target: SandboxTarget): string {
  return Predicate.isString(target) ? target : target.name;
}

export type SandboxStateReader = (
  instance: ProviderInstance,
  info: InstanceInfo,
) => SandboxStatus | undefined;

export type SandboxVcpusReader = (
  instance: ProviderInstance,
  info: InstanceInfo,
) => SandboxVcpus | undefined;

export type SandboxSessionReader = (
  instance: ProviderInstance,
  info: InstanceInfo,
) => string | undefined;

export type SandboxSessionKeeper = (
  instance: ProviderInstance,
  now: number,
  least: Duration.Duration,
  signal: AbortSignal,
) => Promise<void>;

export type TakenSnapshot = typeof TakenSnapshotSchema.Type;

export type SnapshotCreatedReader = (taken: TakenSnapshot) => boolean;

export interface SandboxFileBytes {
  readonly write: (
    instance: ProviderInstance,
    files: readonly SandboxFile[],
    signal: AbortSignal,
  ) => Promise<void>;
  readonly read: (
    instance: ProviderInstance,
    path: string,
    maxBytes: number,
    signal: AbortSignal,
  ) => Promise<Uint8Array | undefined>;
}

export type SnapshotSourceReader = (instance: ProviderInstance) => string | undefined;

export interface SnapshotProgressRead {
  readonly instance: ProviderInstance | undefined;
  readonly listed: () => Promise<readonly unknown[]>;
  readonly taking: SnapshotTaking;
}

export type SnapshotProgressReader = (read: SnapshotProgressRead) => Promise<SnapshotProgress>;

export type SandboxVolumeReader = (name: string) => Promise<boolean>;

export interface SandboxCreateOptions {
  readonly tags: boolean;
  readonly restoreEnv: boolean;
  readonly sizes: boolean;
}

const PROVIDER_CREATE_OPTIONS: SandboxCreateOptions = {
  tags: true,
  restoreEnv: true,
  sizes: true,
};

interface Standing {
  readonly instance: ProviderInstance;
  readonly info: InstanceInfo;
  readonly status: SandboxStatus;
}

export type ExpiringSnapshot = TakenSnapshot & { readonly expiresAt: Date | undefined };

export interface SandboxSnapshotExpiry {
  readonly after: Duration.Duration;
  readonly take: (
    instance: Pick<ProviderInstance, "getInstance">,
    after: Duration.Duration,
    name: string | undefined,
  ) => Promise<ExpiringSnapshot>;
}

export interface ComputeSandboxConfig {
  readonly name?: string;
  readonly createOptions?: SandboxCreateOptions;
  readonly classify: RefusalClassifier;
  readonly stateOf?: SandboxStateReader | undefined;
  readonly vcpusOf?: SandboxVcpusReader | undefined;
  readonly sessionOf?: SandboxSessionReader | undefined;
  readonly sessionKept?: SandboxSessionKeeper | undefined;
  readonly sessionLeastLeft?: Duration.Duration | undefined;
  readonly snapshotCreated?: SnapshotCreatedReader | undefined;
  readonly files: SandboxFileBytes;
  readonly snapshotSourceOf?: SnapshotSourceReader | undefined;
  readonly snapshotProgressOf?: SnapshotProgressReader | undefined;
  readonly vcpus: SandboxVcpus;
  readonly ids?: SandboxIds;
  readonly lifetime?: Duration.Duration | undefined;
  readonly lifetimeCap?: Duration.Duration | undefined;
  readonly putAway?: PutAway | undefined;
  readonly swapRemovedForSnapshot?: boolean | undefined;
  readonly activity?: ProviderActivity | undefined;
  readonly commands: NativeCommands;
  readonly callBound?: number | undefined;
  readonly portAuth?: SandboxPortAuth;
  readonly routeHolds?: SandboxRouteHolds | undefined;
  readonly snapshotExpiry?: SandboxSnapshotExpiry | undefined;
  readonly volumeStands?: SandboxVolumeReader | undefined;
}

const ROUTE_TOKEN_PARAMETER = "_token";

function tokenedRoute(port: number, tokened: string): Effect.Effect<SandboxRoute, SandboxError> {
  const url = new URL(tokened);
  const token = url.searchParams.get(ROUTE_TOKEN_PARAMETER);

  if (token === null || token === "") {
    return Effect.fail(
      new SandboxUnavailable({
        call: SANDBOX_CALL.ROUTE,
        detail: "the private route came back without its token",
      }),
    );
  }

  url.searchParams.delete(ROUTE_TOKEN_PARAMETER);

  return Effect.succeed({ port, url: url.href, token: Redacted.make(token) });
}

function progressTakenOr(taking: SnapshotTaking): SnapshotProgress {
  return taking.snapshotId === undefined
    ? { status: SNAPSHOT_PROGRESS.NONE }
    : { status: SNAPSHOT_PROGRESS.TAKEN, snapshotId: taking.snapshotId };
}

function startedLate(started: NativeProcess, signal: AbortSignal): Promise<never> {
  const settling = AbortSignal.timeout(Duration.toMillis(COMMAND_BOUND.KILL_SETTLE));

  return started
    .signaled(COMMAND_SIGNAL.KILL, settling)
    .finally(() => started.released())
    .then(() => Promise.reject(signal.reason));
}

export function computeSandbox(provider: Provider, config: ComputeSandboxConfig): SandboxService {
  const providerName = config.name ?? provider.name;
  const taken = config.createOptions ?? PROVIDER_CREATE_OPTIONS;
  const offered = capabilitiesOf(provider, config.commands.stdin);
  const capabilities = { ...offered, sizes: taken.sizes && offered.sizes };
  const putAway = putAwayOf(capabilities, config.putAway);
  const portAuth = config.portAuth ?? SANDBOX_PORT_AUTH.NONE;

  const pausable = putAway === PUT_AWAY.PAUSE ? provider.instances.pause?.createOptions : undefined;

  const bound = config.callBound === undefined ? undefined : Semaphore.makeUnsafe(config.callBound);

  const pollBound =
    config.callBound === undefined
      ? undefined
      : Semaphore.makeUnsafe(Math.max(1, Math.floor(config.callBound * POLL_SHARE)));

  const heldToBound = <A>(effect: Effect.Effect<A, Refused>) =>
    bound === undefined
      ? effect
      : Effect.uninterruptibleMask((restore) =>
          Effect.andThen(
            restore(bound.take(1)),
            Effect.flatMap(Effect.forkDetach(Effect.ensuring(effect, bound.release(1))), (sent) =>
              restore(Fiber.join(sent)),
            ),
          ),
        );

  const polled = <A>(effect: Effect.Effect<A, Refused>) =>
    pollBound === undefined ? effect : pollBound.withPermit(effect);

  const called = <A>(
    call: SandboxCall,
    run: (signal: AbortSignal) => Promise<A>,
  ): Effect.Effect<A, Refused> =>
    heldToBound(
      Effect.flatMap(
        REQUESTS_TRACED.has(call) ? providerRequestsTraced : REQUESTS_UNTRACED,
        (traced) =>
          Effect.tryPromise({
            try: (signal) => traced(() => run(signal)),
            catch: (cause) =>
              cause instanceof Refused
                ? cause
                : cause instanceof CommandGone
                  ? gone(call, cause.detail)
                  : isSizeUnsupported(cause)
                    ? unsupported(call, SANDBOX_CAPABILITY.SIZES)
                    : new Refused({
                        call,
                        refusal: config.classify(cause),
                        detail: causeDetail(cause),
                      }),
          }),
      ),
    ).pipe(Effect.withSpan(SANDBOX_CALL_SPAN[call]), Effect.retry(WAITED_OUT_RETRY));

  const instanceOf = (call: SandboxCall, name: string) =>
    Effect.flatMap(
      called(call, () => provider.instances.getById(name)),
      (found) =>
        found === null ? Effect.fail(gone(call, "no such sandbox")) : Effect.succeed(found),
    );

  const statusOf = (instance: ProviderInstance, info: InstanceInfo): SandboxStatus =>
    info.status === INSTANCE_FAILED
      ? SANDBOX_STATUS.FAILED
      : (config.stateOf?.(instance, info) ?? STATUS_OF_INSTANCE[info.status]);

  const runningOf = (instance: ProviderInstance, info: InstanceInfo): string =>
    config.sessionOf?.(instance, info) ?? String(info.createdAt.getTime());

  const standing = (call: SandboxCall, name: string): Effect.Effect<Standing, Refused> =>
    Effect.flatMap(instanceOf(call, name), (instance) =>
      Effect.map(
        called(call, () => instance.getInfo()),
        (info) => ({ instance, info, status: statusOf(instance, info) }),
      ),
    );

  const describedOf = (instance: ProviderInstance, info: InstanceInfo) => ({
    name: instance.instanceId,
    status: statusOf(instance, info),
    createdAt: info.createdAt.getTime(),
    vcpus: instance.sizing?.resolved.vcpus ?? config.vcpusOf?.(instance, info) ?? config.vcpus,
  });

  const listedOf = (instance: ProviderInstance, info: InstanceInfo): ListedSandbox =>
    UP_STATUSES.has(statusOf(instance, info))
      ? { ...describedOf(instance, info), running: runningOf(instance, info) }
      : describedOf(instance, info);

  const openedOf = (instance: ProviderInstance, info: InstanceInfo): OpenedSandbox => ({
    ...describedOf(instance, info),
    running: runningOf(instance, info),
  });

  const reached = (call: SandboxCall, target: SandboxTarget) =>
    Effect.gen(function* () {
      const { instance, info, status } = yield* standing(call, nameOf(target));

      if (!UP_STATUSES.has(status)) return yield* gone(call, "the sandbox is not running");

      if (!Predicate.isString(target) && target.running !== runningOf(instance, info)) {
        return yield* gone(call, "the sandbox started again");
      }

      return instance;
    });

  const processOf = (call: SandboxCall, target: SandboxTarget, commandId: string) =>
    Effect.flatMap(reached(call, target), (instance) =>
      called(call, (signal) =>
        isShellTierJob(commandId)
          ? shellTierAttached(instance, commandId)
          : config.commands.attach(instance, commandId, signal),
      ),
    );

  const attached = <A, R>(
    call: SandboxCall,
    target: SandboxTarget,
    commandId: string,
    use: (process: NativeProcess) => Effect.Effect<A, Refused, R>,
  ) =>
    Effect.acquireUseRelease(processOf(call, target, commandId), use, (process) =>
      Effect.sync(() => process.released()),
    );

  const neutral = <A>(
    effect: Effect.Effect<A, Refused | LeftBehind>,
  ): Effect.Effect<A, SandboxError> =>
    Effect.mapError(effect, (failure) => failedOf(failure, providerName));

  const sizeHeld = (sizeClass: InstanceSizeClass, source: CreateInstanceOptions) =>
    isInstanceSizeManager(provider.sizes) &&
    provider.sizes.resolve(sizeClass, source).status === "supported";

  const createOptions = (ask: SandboxCreate, sizeClass: InstanceSizeClass | undefined) => {
    const source = "snapshotId" in ask.from ? { snapshotId: ask.from.snapshotId } : {};
    const restoring = "snapshotId" in source;
    const sized = sizeClass !== undefined && (!restoring || sizeHeld(sizeClass, source));

    const capped =
      ask.lifetime ?? (capabilities.extendTimeout ? config.lifetimeCap : config.lifetime);

    return {
      ...pausable,
      name: ask.label,
      ...source,
      ...(restoring && !taken.restoreEnv ? undefined : { envs: { ...ask.env } }),
      ...(taken.tags ? { metadata: { ...ask.tags } } : undefined),
      ...(sized ? { sizeClass } : undefined),
      ...(capped === undefined ? undefined : { timeout: Duration.toMillis(capped) }),
      ...(ask.volumes === undefined || ask.volumes.length === 0
        ? undefined
        : { volumes: ask.volumes.map(({ volume, at }) => ({ volume, mountPath: at })) }),
    };
  };

  const created = (call: SandboxCall, ask: SandboxCreate) =>
    Effect.gen(function* () {
      const asked = ask.vcpus === undefined ? undefined : sizeClassOf(ask.vcpus);

      if (ask.vcpus !== undefined && asked === undefined) {
        return yield* unavailable(call, `no size has ${ask.vcpus} vCPUs`);
      }

      const sizeClass = taken.sizes ? asked : undefined;

      if (sizeClass !== undefined && !("snapshotId" in ask.from) && !sizeHeld(sizeClass, {})) {
        return yield* unsupported(call, SANDBOX_CAPABILITY.SIZES);
      }

      if ("snapshotId" in ask.from && !capabilities.snapshot) {
        return yield* unsupported(call, SANDBOX_CAPABILITY.SNAPSHOT);
      }

      if (ask.volumes !== undefined && ask.volumes.length > 0 && !capabilities.volumes) {
        return yield* unsupported(call, SANDBOX_CAPABILITY.VOLUMES);
      }

      return yield* Effect.uninterruptibleMask((restore) =>
        Effect.flatMap(
          restore(
            called(call, (signal) =>
              provider.instances.create({ ...createOptions(ask, sizeClass), signal }),
            ),
          ),
          (instance) =>
            restore(called(call, () => instance.getInfo())).pipe(
              Effect.map((info) => openedOf(instance, info)),
              Effect.onError((cause) =>
                Cause.hasFails(cause) ? Effect.void : unmade(instance.instanceId),
              ),
              Effect.catch((refused) => unmadeOrLeft(instance.instanceId, refused)),
            ),
        ),
      );
    });

  const deleted = (name: string) =>
    Effect.gen(function* () {
      const before = yield* BeforeSandboxDelete;
      yield* before({ name, provider: providerName });
      yield* called(SANDBOX_CALL.DELETE, () => provider.instances.destroy(name)).pipe(
        Effect.catchIf(isGone, () => Effect.void),
      );
    });

  const unmade = (name: string) =>
    Effect.interruptible(deleted(name)).pipe(
      Effect.timeout(UNMADE_BOUND),
      Effect.tapError((failure) =>
        Effect.logWarning(
          Cause.isTimeoutError(failure)
            ? `the delete of the sandbox ${name} a failed create made was not confirmed within ${Duration.format(UNMADE_BOUND)}`
            : `the delete of the sandbox ${name} a failed create made was refused: ${neutralOf(failure, providerName).message}`,
        ),
      ),
      Effect.isSuccess,
    );

  const unmadeOrLeft = (instanceId: string, refused: Refused) =>
    Effect.flatMap(unmade(instanceId), (gone) =>
      Effect.fail(gone ? refused : new LeftBehind({ refused, instanceId })),
    );

  const swapRemovalStep = (instance: ProviderInstance, step: CommandAsk) =>
    ranOn(instance, step, SWAP_REMOVAL.BOUND).pipe(
      Effect.flatMap(({ exitCode }) =>
        exitCode === 0
          ? Effect.void
          : Effect.fail(
              unavailable(
                SANDBOX_CALL.SNAPSHOT,
                `removing swap failed: ${[step.command, ...step.args].join(" ")} exited ${exitCode}`,
              ),
            ),
      ),
    );

  const swapRemoved = (instance: ProviderInstance) =>
    config.swapRemovedForSnapshot === true
      ? Effect.forEach(SWAP_REMOVAL.STEPS, (step) => swapRemovalStep(instance, step), {
          discard: true,
        })
      : Effect.void;

  const volumes = Effect.fromNullishOr(provider.volume).pipe(
    Effect.mapError(() => unsupported(SANDBOX_CALL.VOLUME, SANDBOX_CAPABILITY.VOLUMES)),
  );

  const volumeStands = (name: string) =>
    Effect.flatMap(volumes, (manager) => {
      const read = config.volumeStands;

      return read === undefined
        ? called(SANDBOX_CALL.VOLUME, () => manager.get(name)).pipe(
            Effect.map((found) => found !== null),
          )
        : called(SANDBOX_CALL.VOLUME, () => read(name));
    });

  const resumedOf = (instance: ProviderInstance) =>
    Effect.gen(function* () {
      yield* called(SANDBOX_CALL.RESUME, () => instance.resume?.() ?? Promise.reject());

      return openedOf(instance, yield* called(SANDBOX_CALL.RESUME, () => instance.getInfo()));
    });

  const paused = (target: SandboxTarget) =>
    Effect.flatMap(reached(SANDBOX_CALL.PAUSE, target), (instance) =>
      instance.pause === undefined
        ? Effect.fail(unsupported(SANDBOX_CALL.PAUSE, SANDBOX_CAPABILITY.PAUSE))
        : called(SANDBOX_CALL.PAUSE, () => instance.pause?.() ?? Promise.reject()),
    );

  const found = (call: SandboxCall, name: string) =>
    standing(call, name).pipe(
      Effect.map(Option.some),
      Effect.catchIf(isGone, () => Effect.succeed(Option.none())),
    );

  const keptUp = (call: SandboxCall, instance: ProviderInstance) => {
    const keep = config.sessionKept;
    const least = config.sessionLeastLeft;

    return keep === undefined || least === undefined
      ? Effect.void
      : Effect.flatMap(Clock.currentTimeMillis, (now) =>
          called(call, (signal) => keep(instance, now, least, signal)),
        );
  };

  const upOf = (call: SandboxCall, { instance, info, status }: Standing) =>
    Effect.gen(function* () {
      if (UP_STATUSES.has(status)) {
        yield* keptUp(call, instance);

        return Option.some(openedOf(instance, info));
      }

      const resumed =
        putAway === PUT_AWAY.PAUSE &&
        instance.resume !== undefined &&
        status !== SANDBOX_STATUS.FAILED
          ? yield* resumedOf(instance).pipe(
              Effect.map(Option.some),
              Effect.catchIf(isGone, () => Effect.succeed(Option.none())),
            )
          : Option.none();

      return resumed;
    });

  const resumedById = (name: string) =>
    Effect.gen(function* () {
      const stands = yield* found(SANDBOX_CALL.RESUME, name);

      return Option.isSome(stands) ? Option.getOrUndefined(yield* upOf(SANDBOX_CALL.RESUME, stands.value)) : undefined;
    });

  const gotOrCreated = (ask: SandboxGetOrCreate) =>
    Effect.gen(function* () {
      const stands =
        ask.id === undefined ? Option.none() : yield* found(SANDBOX_CALL.GET_OR_CREATE, ask.id);

      if (Option.isSome(stands)) {
        if (stands.value.status === SANDBOX_STATUS.STOPPING) {
          return yield* ending(SANDBOX_CALL.GET_OR_CREATE);
        }

        const up = yield* upOf(SANDBOX_CALL.GET_OR_CREATE, stands.value);

        if (Option.isSome(up)) return { sandbox: up.value, created: false };

        yield* deleted(stands.value.instance.instanceId);
      }

      return { sandbox: yield* created(SANDBOX_CALL.GET_OR_CREATE, ask), created: true };
    });

  const endedInSlice = (process: NativeProcess, within: Duration.Duration) =>
    polled(called(SANDBOX_CALL.CMD, (signal) => process.ended(within, signal)));

  const endedBySlices = (
    process: NativeProcess,
    within: Duration.Duration,
  ): Effect.Effect<Option.Option<number | undefined>, Refused> => {
    const slice = Duration.min(within, WAIT_SLICE);
    const left = Duration.subtract(within, slice);

    return Effect.flatMap(endedInSlice(process, slice), (ended) =>
      Option.isSome(ended) || Duration.isLessThanOrEqualTo(left, Duration.zero)
        ? Effect.succeed(ended)
        : endedBySlices(process, left),
    );
  };

  const endedWithin = (process: NativeProcess, within: Duration.Duration) =>
    endedBySlices(process, within).pipe(
      Effect.timeoutOption(Duration.sum(within, COMMAND_WAIT.GRACE)),
      Effect.map(Option.flatten),
    );

  const signaled = (process: NativeProcess, sent: CommandSignal) =>
    called(SANDBOX_CALL.KILL, (signal) => process.signaled(sent, signal)).pipe(
      Effect.catchIf(isGone, () => Effect.void),
    );

  const stopped = (process: NativeProcess) =>
    Effect.gen(function* () {
      yield* Effect.ignore(signaled(process, COMMAND_SIGNAL.TERM));

      const ended = yield* Effect.orElseSucceed(
        endedWithin(process, COMMAND_BOUND.STOP_GRACE),
        Option.none,
      );

      if (Option.isSome(ended)) return ended.value;
      yield* signaled(process, COMMAND_SIGNAL.KILL);
      const killed = yield* endedWithin(process, COMMAND_BOUND.KILL_SETTLE);

      if (Option.isNone(killed)) {
        return yield* unavailable(SANDBOX_CALL.KILL, "the command outlived SIGKILL");
      }

      return killed.value;
    });

  const outputOf = (call: SandboxCall, process: NativeProcess) =>
    called(call, (signal) => process.output(signal)).pipe(
      Effect.timeoutOption(COMMAND_WAIT.OUTPUT),
    );

  const exitOf = (target: SandboxTarget, commandId: string, within: Duration.Duration) =>
    attached(SANDBOX_CALL.CMD, target, commandId, (process) => endedWithin(process, within)).pipe(
      Effect.map(
        (ended): CommandExit => (Option.isSome(ended) ? (ended.value ?? UNKNOWN_EXIT) : null),
      ),
      Effect.catchIf(isGone, () => Effect.succeed<CommandExit>(COMMAND_GONE)),
    );

  const ranBounded = (process: NativeProcess, within: Duration.Duration) =>
    Effect.gen(function* () {
      const ended = yield* endedWithin(process, within);
      const passed = Option.isNone(ended);

      if (passed) yield* stopped(process);

      const output = passed
        ? yield* Effect.orElseSucceed(outputOf(SANDBOX_CALL.CMD, process), Option.none)
        : yield* outputOf(SANDBOX_CALL.CMD, process);

      if (!passed && Option.isNone(output)) {
        return yield* unavailable(SANDBOX_CALL.CMD, "the command's output was not read in time");
      }

      const written = Option.getOrElse(output, () => ({ stdout: "", stderr: "" }));

      return passed
        ? {
            exitCode: BOUND_PASSED_EXIT,
            stdout: written.stdout,
            stderr: `${written.stderr}${BOUND_PASSED_SAID}`,
          }
        : { exitCode: Option.getOrUndefined(ended) ?? UNKNOWN_EXIT, ...written };
    }).pipe(Effect.onInterrupt(() => Effect.ignore(stopped(process))));

  const ranOn = (instance: ProviderInstance, ask: CommandAsk, within: Duration.Duration) =>
    Effect.acquireUseRelease(
      called(SANDBOX_CALL.CMD, (signal) => config.commands.run(instance, { ask, within }, signal)),
      (process) => ranBounded(process, within),
      (process) => Effect.sync(() => process.released()),
    );

  const staleFilesSwept = (instance: ProviderInstance) =>
    Effect.ignore(ranOn(instance, STALE_FILES_SWEEP, STALE_FILES.BOUND));

  const stdinOf = (process: NativeProcess) =>
    process.stdin === undefined
      ? Effect.fail(unsupported(SANDBOX_CALL.CMD, SANDBOX_CAPABILITY.STDIN))
      : Effect.succeed(process.stdin);

  const inputHanded = (process: NativeProcess, input: CommandInput) =>
    Effect.gen(function* () {
      const stdin = yield* stdinOf(process);
      yield* called(SANDBOX_CALL.CMD, (signal) => stdin.written(input.bytes, signal));

      if (input.close) yield* called(SANDBOX_CALL.CMD, (signal) => stdin.closed(signal));
    });

  const uploadedTo = (instance: ProviderInstance, files: readonly SandboxFile[]) =>
    called(SANDBOX_CALL.FS_WRITE, (signal) => config.files.write(instance, files, signal)).pipe(
      Effect.timeoutOrElse({
        duration: FILE_BYTES_BOUND,
        orElse: () =>
          Effect.fail(
            unavailable(
              SANDBOX_CALL.FS_WRITE,
              `writing ${files.length} files outlasted ${Duration.format(FILE_BYTES_BOUND)}`,
            ),
          ),
      }),
    );

  const uploaded = (target: SandboxTarget, files: readonly SandboxFile[]) =>
    Effect.flatMap(reached(SANDBOX_CALL.FS_WRITE, target), (instance) =>
      uploadedTo(instance, files),
    );

  const readOf = (target: SandboxTarget, path: string, maxBytes: number) =>
    Effect.flatMap(reached(SANDBOX_CALL.FS_READ, target), (instance) =>
      called(SANDBOX_CALL.FS_READ, (signal) =>
        config.files.read(instance, path, maxBytes, signal),
      ).pipe(
        Effect.timeoutOrElse({
          duration: FILE_BYTES_BOUND,
          orElse: () =>
            Effect.fail(
              unavailable(
                SANDBOX_CALL.FS_READ,
                `reading a file outlasted ${Duration.format(FILE_BYTES_BOUND)}`,
              ),
            ),
        }),
      ),
    );

  const activityOver = (activity: ProviderActivity): SandboxActivity => ({
    hold: (name, leaseId, ttl) =>
      neutral(
        Effect.asVoid(
          called(SANDBOX_CALL.ACTIVITY, () =>
            activity.hold(name, leaseId, Math.round(Duration.toSeconds(ttl))),
          ),
        ),
      ),
    release: (name, leaseId) =>
      neutral(Effect.asVoid(called(SANDBOX_CALL.ACTIVITY, () => activity.release(name, leaseId)))),
  });

  const snapshotsOf = () =>
    Effect.suspend(() => {
      const snapshots = provider.snapshot;

      return snapshots === undefined || !capabilities.snapshot
        ? Effect.fail(unsupported(SANDBOX_CALL.SNAPSHOT, SANDBOX_CAPABILITY.SNAPSHOT))
        : Effect.succeed(snapshots);
    });

  const snapshotTaken = (target: SandboxTarget, options: { readonly name?: string }) =>
    Effect.gen(function* () {
      const snapshots = yield* snapshotsOf();
      const instance = yield* reached(SANDBOX_CALL.SNAPSHOT, target);

      yield* staleFilesSwept(instance);

      yield* swapRemoved(instance);
      const expiry = config.snapshotExpiry;

      if (expiry !== undefined) {
        return yield* called(SANDBOX_CALL.SNAPSHOT, () =>
          expiry.take(instance, expiry.after, options.name),
        );
      }

      const taken: unknown = yield* called(SANDBOX_CALL.SNAPSHOT, () =>
        snapshots.create(nameOf(target), options),
      );

      const snapshot = Option.getOrUndefined(takenOf(taken));

      if (snapshot === undefined) {
        return yield* unavailable(SANDBOX_CALL.SNAPSHOT, "the snapshot came back with no id");
      }

      return { ...snapshot, expiresAt: undefined } satisfies ExpiringSnapshot;
    });

  return {
    provider: providerName,
    namespace: "",
    ids: config.ids ?? SANDBOX_IDS.LABELED,
    defaultVcpus: config.vcpus,
    capabilities,
    portAuth,
    routeHolds: (target, port, url) =>
      URL.canParse(url) && (config.routeHolds?.(new URL(url), nameOf(target), port) ?? false),
    putAway:
      putAway === undefined
        ? Effect.fail(
            new SandboxUnsupported({
              capability: SANDBOX_CAPABILITY.PUT_AWAY,
              provider: providerName,
            }),
          )
        : Effect.succeed(putAway),
    activity: config.activity === undefined ? undefined : activityOver(config.activity),
    lifetime: config.lifetime,
    snapshotRetention: config.snapshotExpiry?.after,
    get: (name) =>
      neutral(
        standing(SANDBOX_CALL.GET, name).pipe(
          Effect.map(({ instance, info }) => listedOf(instance, info)),
          Effect.catchIf(isGone, () => Effect.succeed(undefined)),
        ),
      ),
    create: (ask) => neutral(created(SANDBOX_CALL.CREATE, ask)),
    getOrCreate: (ask) => neutral(gotOrCreated(ask)),
    resume: (name) => neutral(resumedById(name)),
    delete: (name) => neutral(deleted(name)),
    pause: (target) => neutral(paused(target)),
    route: (target, port) =>
      portAuth === SANDBOX_PORT_AUTH.TOKEN_RETURNED_ONCE
        ? Effect.flatMap(
            neutral(
              Effect.flatMap(reached(SANDBOX_CALL.ROUTE, target), (instance) =>
                called(SANDBOX_CALL.ROUTE, () => instance.getUrl({ port, newToken: true })),
              ),
            ),
            (tokened) => tokenedRoute(port, tokened),
          )
        : neutral(
            Effect.flatMap(reached(SANDBOX_CALL.ROUTE, target), (instance) =>
              Effect.map(
                called(SANDBOX_CALL.ROUTE, () => instance.getUrl({ port })),
                (url) => ({ port, url, token: undefined }),
              ),
            ),
          ),
    run: (target, ask) =>
      neutral(
        Effect.gen(function* () {
          const instance = yield* reached(SANDBOX_CALL.CMD, target);
          const within = ask.within ?? COMMAND_BOUND.RUN;

          return yield* ranOn(instance, ask, within);
        }),
      ),
    start: (target, ask) =>
      neutral(
        Effect.gen(function* () {
          if (ask.stdin === true && !capabilities.stdin) {
            return yield* unsupported(SANDBOX_CALL.CMD, SANDBOX_CAPABILITY.STDIN);
          }

          const instance = yield* reached(SANDBOX_CALL.CMD, target);

          const process = yield* called(SANDBOX_CALL.CMD, (signal) =>
            config.commands
              .start(instance, ask, signal)
              .then((started) => (signal.aborted ? startedLate(started, signal) : started)),
          );

          process.released();

          return process.id;
        }),
      ),
    commandInput: (target, commandId, input) =>
      neutral(
        attached(SANDBOX_CALL.CMD, target, commandId, (process) => inputHanded(process, input)),
      ),
    commandExit: (target, commandId, within = COMMAND_WAIT.EXIT) =>
      neutral(exitOf(target, commandId, within)),
    commandStderrTail: (target, commandId, secrets = []) =>
      neutral(
        attached(SANDBOX_CALL.LOGS, target, commandId, (process) =>
          outputOf(SANDBOX_CALL.LOGS, process),
        ).pipe(
          Effect.flatMap((output) =>
            Option.isNone(output)
              ? Effect.fail(unavailable(SANDBOX_CALL.LOGS, "no answer in time"))
              : Effect.succeed(
                  output.value.stderr === "" ? undefined : stderrTail(output.value.stderr, secrets),
                ),
          ),
        ),
      ),
    kill: (target, commandId) =>
      neutral(
        attached(SANDBOX_CALL.KILL, target, commandId, stopped).pipe(
          Effect.asVoid,
          Effect.catchIf(isGone, () => Effect.void),
        ),
      ),
    writeFiles: (target, files) => neutral(uploaded(target, files)),
    readFile: (target, path, maxBytes) => neutral(readOf(target, path, maxBytes)),
    snapshot: (target) =>
      neutral(
        Effect.gen(function* () {
          const snapshots = yield* snapshotsOf();
          const { waitUntilReady } = snapshots;
          const snapshot = yield* snapshotTaken(target, {});

          if (config.snapshotCreated?.(snapshot) === false) {
            return yield* unavailable(SANDBOX_CALL.SNAPSHOT, "the snapshot was never created");
          }

          if (snapshots.capabilities?.readiness === "eventual" && waitUntilReady !== undefined) {
            yield* called(SANDBOX_CALL.SNAPSHOT, () => waitUntilReady.call(snapshots, snapshot.id));
          }

          return { id: snapshot.id, expiresAt: snapshot.expiresAt };
        }),
      ),
    snapshotSource: (target) =>
      neutral(
        Effect.map(
          reached(SANDBOX_CALL.SNAPSHOT, target),
          (instance) => config.snapshotSourceOf?.(instance) ?? randomUUID(),
        ),
      ),
    snapshotStarted: (target, source) =>
      neutral(
        Effect.map(snapshotTaken(target, { name: source }), (taken) => ({
          id: taken.id,
          expiresAt: taken.expiresAt,
        })),
      ),
    snapshotProgress: (name, taking) =>
      neutral(
        Effect.gen(function* () {
          const snapshots = yield* snapshotsOf();
          const read = config.snapshotProgressOf;

          if (read === undefined) return progressTakenOr(taking);

          const instance = yield* instanceOf(SANDBOX_CALL.SNAPSHOT, name).pipe(
            Effect.map(Option.some),
            Effect.catchIf(isGone, () => Effect.succeed(Option.none<ProviderInstance>())),
          );

          return yield* called(SANDBOX_CALL.SNAPSHOT, () =>
            read({
              instance: Option.getOrUndefined(instance),
              listed: () => snapshots.list({ instanceId: name }),
              taking,
            }),
          );
        }),
      ),
    deleteSnapshot: (snapshotId) =>
      neutral(
        Effect.flatMap(
          Effect.fromNullishOr(provider.snapshot).pipe(
            Effect.mapError(() => unsupported(SANDBOX_CALL.SNAPSHOT, SANDBOX_CAPABILITY.SNAPSHOT)),
          ),
          (snapshots) => called(SANDBOX_CALL.SNAPSHOT, () => snapshots.delete(snapshotId)),
        ).pipe(
          Effect.catchIf(
            (refusal) => isGone(refusal) || isSnapshotGone(refusal),
            () => Effect.void,
          ),
        ),
      ),
    volumeStands: (name) => neutral(volumeStands(name)),
    deleteVolume: (name) =>
      neutral(
        Effect.flatMap(volumes, (manager) =>
          called(SANDBOX_CALL.VOLUME, () => manager.delete(name)),
        ).pipe(Effect.catchIf(isGone, () => Effect.void)),
      ),
    volumeNames: neutral(
      Effect.flatMap(volumes, (manager) =>
        called(SANDBOX_CALL.VOLUME, () => manager.list()).pipe(
          Effect.map((listed) =>
            listed.flatMap((each) => (each.name === undefined ? [] : [each.name])),
          ),
        ),
      ),
    ),
  };
}

export function computeSandboxLayer(
  provider: Provider,
  config: ComputeSandboxConfig,
): Layer.Layer<Sandbox> {
  return Layer.sync(Sandbox, () => computeSandbox(provider, config));
}
