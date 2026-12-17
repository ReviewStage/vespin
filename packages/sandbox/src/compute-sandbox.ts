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
  Layer,
  Option,
  Predicate,
  Redacted,
  Schema,
} from "effect";
import {
  BOUND_PASSED_EXIT,
  COMMAND_SIGNAL,
  CommandGone,
  type CommandSignal,
  type NativeCommands,
  type NativeProcess,
} from "./native-commands.js";
import { COMPUTE_FILE_BYTES } from "./provider/file-bytes.js";
import {
  createRefusal,
  fileRefusal,
  type ProviderRefusal,
  REFUSAL,
  refused,
  sandboxRefusal,
} from "./refusal.js";
import {
  BeforeSandboxDelete,
  SANDBOX_LEASE_TTL,
  SANDBOX_PUT_AWAY_GRACE,
  SANDBOX_STOP_AFTER,
  Sandbox,
  type SandboxService,
  type TouchBound,
} from "./sandbox.js";
import { scrubbedOutput } from "./scrubbed-output.js";
import { SHELL_TIER_COMMANDS } from "./shell-tier-commands.js";
import {
  COMMAND_GONE,
  type CommandAsk,
  type CommandExit,
  type CommandInput,
  type ListedSandbox,
  type OpenedSandbox,
  PUT_AWAY,
  type PutAway,
  SANDBOX_CALL,
  SANDBOX_CAPABILITY,
  SANDBOX_GIT_CREDENTIAL,
  SANDBOX_IDS,
  SANDBOX_PORT_AUTH,
  SANDBOX_STATUS,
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

const TOUCH = { LEAST: Duration.seconds(30) } as const;

const SHELL_TIER_ENV_FOLDER = "/tmp/.sandbox-env";

const STALE_FILES = {
  OLDER_THAN_MINUTES: 10,
  BOUND: Duration.seconds(10),
} as const;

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

const GET_BOUND = Duration.seconds(8);

const FILE_BYTES_BOUND = Duration.minutes(3);

const REACHED_CACHE = {
  TTL: Duration.seconds(15),
  CAPACITY: 256,
} as const;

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
  [SANDBOX_CALL.TOUCH]: "web/sandboxTouch",
  [SANDBOX_CALL.SNAPSHOT]: "web/sandboxSnapshot",
  [SANDBOX_CALL.ROUTE]: "web/sandboxRoute",
  [SANDBOX_CALL.PAUSE]: "web/sandboxPause",
  [SANDBOX_CALL.NETWORK_POLICY]: "web/sandboxNetworkPolicy",
  [SANDBOX_CALL.RESUME]: "web/sandboxResume",
  [SANDBOX_CALL.VOLUME]: "web/sandboxVolume",
} as const satisfies Record<SandboxCall, string>;

class Refused extends Data.TaggedError("Refused")<{
  readonly call: SandboxCall;
  readonly refusal: ProviderRefusal;
  readonly detail?: string;
}> {}

class LeftBehind extends Data.TaggedError("LeftBehind")<{
  readonly refused: Refused;
  readonly instanceId: string;
}> {}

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

function unavailable(call: SandboxCall, detail: string, retryable = false): Refused {
  return new Refused({ call, refusal: refused(REFUSAL.UNAVAILABLE, retryable), detail });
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

function sizeClassOf(vcpus: number): InstanceSizeClass | undefined {
  return Object.values(INSTANCE_SIZE_PROFILES).findLast((profile) => profile.vcpus === vcpus)
    ?.sizeClass;
}

function statusOf(info: InstanceInfo): SandboxStatus {
  return STATUS_OF_INSTANCE[info.status];
}

function nameOf(target: SandboxTarget): string {
  return Predicate.isString(target) ? target : target.name;
}

export type SandboxSessionReader = (
  instance: ProviderInstance,
  info: InstanceInfo,
) => string | undefined;

export type SandboxEndsByReader = (instance: ProviderInstance) => number | undefined;

export type TakenSnapshot = typeof TakenSnapshotSchema.Type;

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

export type SandboxVolumeReader = (name: string) => Promise<boolean>;

export type SnapshotSourceReader = (instance: ProviderInstance) => string | undefined;

export interface SnapshotProgressRead {
  readonly instance: ProviderInstance | undefined;
  readonly listed: () => Promise<readonly unknown[]>;
  readonly taking: SnapshotTaking;
}

export type SnapshotProgressReader = (read: SnapshotProgressRead) => Promise<SnapshotProgress>;

export type SnapshotCreatedReader = (taken: TakenSnapshot) => boolean;

export type SandboxVcpusReader = (
  instance: ProviderInstance,
  info: InstanceInfo,
) => number | undefined;

interface Standing {
  readonly instance: ProviderInstance;
  readonly info: InstanceInfo;
  readonly status: SandboxStatus;
}

interface ReachedHandle {
  readonly instance: ProviderInstance;
  readonly running: string;
  readonly expiresAt: number;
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
  readonly sessionOf?: SandboxSessionReader | undefined;
  readonly endsByOf?: SandboxEndsByReader | undefined;
  readonly snapshotCreated?: SnapshotCreatedReader | undefined;
  readonly vcpusOf?: SandboxVcpusReader | undefined;
  readonly files?: SandboxFileBytes | undefined;
  readonly snapshotSourceOf?: SnapshotSourceReader | undefined;
  readonly snapshotProgressOf?: SnapshotProgressReader | undefined;
  readonly vcpus: SandboxVcpus;
  readonly ids?: SandboxIds;
  readonly lifetime?: Duration.Duration | undefined;
  readonly putAway?: PutAway | undefined;
  readonly commands?: NativeCommands | undefined;
  readonly portAuth?: SandboxPortAuth;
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
  const lifetime = provider.instances.lifetime;
  const providerName = config.name ?? provider.name;
  const commands = config.commands ?? SHELL_TIER_COMMANDS;
  const fileBytes = config.files ?? COMPUTE_FILE_BYTES;
  const capabilities = capabilitiesOf(provider, commands.stdin);
  const putAway = putAwayOf(capabilities, config.putAway);
  const portAuth = config.portAuth ?? SANDBOX_PORT_AUTH.NONE;

  const pausable = putAway === PUT_AWAY.PAUSE ? provider.instances.pause?.createOptions : undefined;
  const reachedCache = new Map<string, ReachedHandle>();
  const reachedVersions = new Map<string, number>();

  const versionOf = (name: string) => reachedVersions.get(name) ?? 0;

  const forgetReached = (name: string) => {
    reachedCache.delete(name);
    reachedVersions.set(name, versionOf(name) + 1);
  };

  const rememberReached = (
    name: string,
    instance: ProviderInstance,
    running: string,
    version: number,
  ) =>
    Effect.map(Clock.currentTimeMillis, (now) => {
      if (versionOf(name) !== version) return;

      reachedCache.delete(name);
      reachedCache.set(name, {
        instance,
        running,
        expiresAt: now + Duration.toMillis(REACHED_CACHE.TTL),
      });

      if (reachedCache.size > REACHED_CACHE.CAPACITY) {
        const oldest = reachedCache.keys().next().value;

        if (oldest !== undefined) reachedCache.delete(oldest);
      }
    });

  const called = <A>(
    call: SandboxCall,
    run: (signal: AbortSignal) => Promise<A>,
    refusalOf: (cause: unknown) => ProviderRefusal = sandboxRefusal,
  ): Effect.Effect<A, Refused> =>
    Effect.tryPromise({
      try: run,
      catch: (cause) =>
        cause instanceof Refused
          ? cause
          : cause instanceof CommandGone
            ? gone(call, cause.detail)
            : isSizeUnsupported(cause)
              ? unsupported(call, SANDBOX_CAPABILITY.SIZES)
              : new Refused({ call, refusal: refusalOf(cause), detail: causeDetail(cause) }),
    }).pipe(Effect.withSpan(SANDBOX_CALL_SPAN[call]));

  const instanceOf = (call: SandboxCall, name: string) =>
    Effect.flatMap(
      called(call, () => provider.instances.getById(name)),
      (found) =>
        found === null ? Effect.fail(gone(call, "no such sandbox")) : Effect.succeed(found),
    );

  const runningOf = (instance: ProviderInstance, info: InstanceInfo): string =>
    config.sessionOf?.(instance, info) ?? String(info.createdAt.getTime());

  const standing = (call: SandboxCall, name: string): Effect.Effect<Standing, Refused> =>
    Effect.flatMap(instanceOf(call, name), (instance) =>
      Effect.map(
        called(call, () => instance.getInfo()),
        (info) => {
          const status = statusOf(info);
          const cached = reachedCache.get(name);

          if (!UP_STATUSES.has(status)) {
            forgetReached(name);
          } else if (cached !== undefined && cached.running !== runningOf(instance, info)) {
            reachedCache.delete(name);
          }

          return { instance, info, status };
        },
      ),
    ).pipe(
      Effect.tapError((refusal) =>
        isGone(refusal) ? Effect.sync(() => forgetReached(name)) : Effect.void,
      ),
    );

  const endsByOf = (instance: ProviderInstance, info: InstanceInfo): number | undefined => {
    const createdAt = info.createdAt.getTime();

    if (!capabilities.extendTimeout) {
      return config.lifetime === undefined
        ? undefined
        : createdAt + Duration.toMillis(config.lifetime);
    }

    const read = config.endsByOf?.(instance);

    if (read !== undefined) return read;

    return lifetime?.maxMs === undefined ? undefined : createdAt + lifetime.maxMs;
  };

  const describedOf = (instance: ProviderInstance, info: InstanceInfo) => {
    const endsBy = endsByOf(instance, info);

    return {
      name: instance.instanceId,
      status: statusOf(info),
      createdAt: info.createdAt.getTime(),
      vcpus: instance.sizing?.resolved.vcpus ?? config.vcpusOf?.(instance, info) ?? config.vcpus,
      ...(endsBy === undefined ? undefined : { endsBy }),
    };
  };

  const listedOf = (instance: ProviderInstance, info: InstanceInfo): ListedSandbox =>
    UP_STATUSES.has(statusOf(info))
      ? { ...describedOf(instance, info), running: runningOf(instance, info) }
      : describedOf(instance, info);

  const openedOf = (instance: ProviderInstance, info: InstanceInfo): OpenedSandbox => ({
    ...describedOf(instance, info),
    running: runningOf(instance, info),
  });

  const reached = (call: SandboxCall, target: SandboxTarget) =>
    Effect.gen(function* () {
      const name = nameOf(target);
      const now = yield* Clock.currentTimeMillis;
      const cached = reachedCache.get(name);

      if (cached !== undefined && cached.expiresAt > now) {
        if (Predicate.isString(target) || target.running === cached.running) {
          return cached.instance;
        }
      }

      if (cached !== undefined && cached.expiresAt <= now) reachedCache.delete(name);

      const version = versionOf(name);
      const { instance, info, status } = yield* standing(call, name);

      if (!UP_STATUSES.has(status)) return yield* gone(call, "the sandbox is not running");

      const running = runningOf(instance, info);
      yield* rememberReached(name, instance, running, version);

      if (!Predicate.isString(target) && target.running !== running) {
        return yield* gone(call, "the sandbox started again");
      }

      return instance;
    });

  const withReached = <A, R>(
    call: SandboxCall,
    target: SandboxTarget,
    use: (instance: ProviderInstance) => Effect.Effect<A, Refused, R>,
  ): Effect.Effect<A, Refused, R> =>
    Effect.flatMap(reached(call, target), (instance) =>
      use(instance).pipe(Effect.tapError(() => Effect.sync(() => forgetReached(nameOf(target))))),
    );

  const processOf = (call: SandboxCall, target: SandboxTarget, commandId: string) =>
    withReached(call, target, (instance) =>
      called(call, (signal) => commands.attach(instance, commandId, signal)),
    );

  const attached = <A, R>(
    call: SandboxCall,
    target: SandboxTarget,
    commandId: string,
    use: (process: NativeProcess) => Effect.Effect<A, Refused, R>,
  ) =>
    Effect.acquireUseRelease(processOf(call, target, commandId), use, (process) =>
      Effect.sync(() => process.released()),
    ).pipe(Effect.tapError(() => Effect.sync(() => forgetReached(nameOf(target)))));

  const neutral = <A>(
    effect: Effect.Effect<A, Refused | LeftBehind>,
  ): Effect.Effect<A, SandboxError> =>
    Effect.mapError(effect, (failure) => failedOf(failure, providerName));

  const lifetimeAsk = () =>
    lifetime?.extendable === true ? { timeout: Duration.toMillis(SANDBOX_STOP_AFTER) } : undefined;

  const sizeHeld = (sizeClass: InstanceSizeClass, source: CreateInstanceOptions) =>
    isInstanceSizeManager(provider.sizes) &&
    provider.sizes.resolve(sizeClass, source).status === "supported";

  const createOptions = (ask: SandboxCreate, sizeClass: InstanceSizeClass | undefined) => {
    const source = "snapshotId" in ask.from ? { snapshotId: ask.from.snapshotId } : {};
    const restoring = "snapshotId" in source;
    const sized = sizeClass !== undefined && (!restoring || sizeHeld(sizeClass, source));

    const timeout = ask.lifetime ?? (capabilities.extendTimeout ? undefined : config.lifetime);

    return {
      ...pausable,
      name: ask.label,
      ...source,
      envs: { ...ask.env },
      metadata: { ...ask.tags },
      ...(sized ? { sizeClass } : undefined),
      ...(timeout === undefined ? lifetimeAsk() : { timeout: Duration.toMillis(timeout) }),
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

      const sizeClass = capabilities.sizes ? asked : undefined;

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
            called(
              call,
              (signal) => provider.instances.create({ ...createOptions(ask, sizeClass), signal }),
              createRefusal,
            ),
          ),
          (instance) => {
            const version = versionOf(instance.instanceId);

            return restore(called(call, () => instance.getInfo())).pipe(
              Effect.flatMap((info) =>
                Effect.flatMap(
                  Effect.sync(() => openedOf(instance, info)),
                  (opened) =>
                    Effect.as(
                      rememberReached(instance.instanceId, instance, opened.running, version),
                      opened,
                    ),
                ),
              ),
              Effect.onError((cause) =>
                Cause.hasFails(cause) ? Effect.void : unmade(instance.instanceId),
              ),
              Effect.catch((refused) => unmadeOrLeft(instance.instanceId, refused)),
            );
          },
        ),
      );
    });

  const deleted = (name: string) =>
    Effect.gen(function* () {
      forgetReached(name);
      const before = yield* BeforeSandboxDelete;
      yield* before({ name, provider: providerName });
      yield* called(SANDBOX_CALL.DELETE, () => provider.instances.destroy(name)).pipe(
        Effect.catchIf(isGone, () => Effect.void),
      );
    }).pipe(Effect.ensuring(Effect.sync(() => forgetReached(name))));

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
      forgetReached(instance.instanceId);
      const version = versionOf(instance.instanceId);
      yield* called(SANDBOX_CALL.RESUME, () => instance.resume?.() ?? Promise.reject());

      const opened = openedOf(
        instance,
        yield* called(SANDBOX_CALL.RESUME, () => instance.getInfo()),
      );

      yield* rememberReached(instance.instanceId, instance, opened.running, version);

      return opened;
    });

  const paused = (target: SandboxTarget) =>
    withReached(SANDBOX_CALL.PAUSE, target, (instance) =>
      instance.pause === undefined
        ? Effect.fail(unsupported(SANDBOX_CALL.PAUSE, SANDBOX_CAPABILITY.PAUSE))
        : called(SANDBOX_CALL.PAUSE, () => instance.pause?.() ?? Promise.reject()),
    ).pipe(Effect.ensuring(Effect.sync(() => forgetReached(nameOf(target)))));

  const found = (call: SandboxCall, name: string) =>
    standing(call, name).pipe(
      Effect.map(Option.some),
      Effect.catchIf(isGone, () => Effect.succeed(Option.none())),
    );

  const upOf = ({ instance, info, status }: Standing) =>
    Effect.gen(function* () {
      if (UP_STATUSES.has(status)) {
        const version = versionOf(instance.instanceId);

        const kept = yield* extended(SANDBOX_CALL.GET_OR_CREATE, instance, info, {}).pipe(
          Effect.as(true),
          Effect.catchIf(isGone, () => Effect.succeed(false)),
        );

        if (!kept) {
          forgetReached(instance.instanceId);

          return Option.none();
        }

        const opened = openedOf(instance, info);
        yield* rememberReached(instance.instanceId, instance, opened.running, version);

        return Option.some(opened);
      }

      const resumed =
        putAway === PUT_AWAY.PAUSE &&
        instance.resume !== undefined &&
        status !== SANDBOX_STATUS.FAILED
          ? yield* resumedOf(instance).pipe(
              Effect.map(Option.some),
              Effect.catchIf(
                (refusal) => isGone(refusal) || isSnapshotGone(refusal),
                () => Effect.succeed(Option.none()),
              ),
            )
          : Option.none();

      return resumed;
    });

  const resumedById = (name: string) =>
    Effect.gen(function* () {
      const stands = yield* found(SANDBOX_CALL.RESUME, name);

      return Option.isSome(stands) ? Option.getOrUndefined(yield* upOf(stands.value)) : undefined;
    });

  const gotOrCreated = (ask: SandboxGetOrCreate) =>
    Effect.gen(function* () {
      const stands =
        ask.id === undefined ? Option.none() : yield* found(SANDBOX_CALL.GET_OR_CREATE, ask.id);

      if (Option.isSome(stands)) {
        const up = yield* upOf(stands.value);

        if (Option.isSome(up)) return { sandbox: up.value, created: false };

        yield* deleted(stands.value.instance.instanceId);
      }

      return { sandbox: yield* created(SANDBOX_CALL.GET_OR_CREATE, ask), created: true };
    });

  const endedWithin = (process: NativeProcess, within: Duration.Duration) =>
    called(SANDBOX_CALL.CMD, (signal) => process.ended(within, signal)).pipe(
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
      called(SANDBOX_CALL.CMD, (signal) => commands.run(instance, { ask, within }, signal)),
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
    called(
      SANDBOX_CALL.FS_WRITE,
      (signal) => fileBytes.write(instance, files, signal),
      fileRefusal,
    ).pipe(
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
    withReached(SANDBOX_CALL.FS_WRITE, target, (instance) => uploadedTo(instance, files));

  const readOf = (target: SandboxTarget, path: string, maxBytes: number) =>
    withReached(SANDBOX_CALL.FS_READ, target, (instance) =>
      called(
        SANDBOX_CALL.FS_READ,
        (signal) => fileBytes.read(instance, path, maxBytes, signal),
        fileRefusal,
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

  const extended = (
    call: SandboxCall,
    instance: ProviderInstance,
    info: InstanceInfo,
    bound: TouchBound,
  ) =>
    Effect.gen(function* () {
      const extend = instance.extendLifetime;

      if (
        lifetime?.extendable !== true ||
        statusOf(info) !== SANDBOX_STATUS.RUNNING ||
        extend === undefined
      ) {
        return false;
      }

      const now = yield* Clock.currentTimeMillis;
      const startedAt = info.createdAt.getTime();
      const endsAt = startedAt + info.timeout;

      if (bound.endingWithin !== undefined && endsAt - now > bound.endingWithin) return false;

      const wanted =
        Math.max(now + Duration.toMillis(SANDBOX_LEASE_TTL), bound.until ?? now) +
        Duration.toMillis(SANDBOX_PUT_AWAY_GRACE);

      const allowed =
        lifetime.maxMs === undefined ? wanted : Math.min(wanted, startedAt + lifetime.maxMs);

      if (allowed - endsAt <= Duration.toMillis(TOUCH.LEAST)) return false;

      return yield* called(call, () => extend.call(instance, allowed - now)).pipe(Effect.as(true));
    });

  const touched = (name: string, bound: TouchBound) =>
    Effect.gen(function* () {
      if (lifetime?.extendable !== true) return false;

      const found = yield* standing(SANDBOX_CALL.TOUCH, name).pipe(
        Effect.map(Option.some),
        Effect.catchIf(isGone, () => Effect.succeed(Option.none())),
      );

      if (Option.isNone(found)) return false;

      return yield* extended(SANDBOX_CALL.TOUCH, found.value.instance, found.value.info, bound);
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

      return yield* withReached(SANDBOX_CALL.SNAPSHOT, target, (instance) =>
        Effect.gen(function* () {
          yield* staleFilesSwept(instance);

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
        }),
      ).pipe(Effect.ensuring(Effect.sync(() => forgetReached(nameOf(target)))));
    });

  return {
    provider: providerName,
    namespace: "",
    ids: config.ids ?? SANDBOX_IDS.LABELED,
    defaultVcpus: config.vcpus,
    untouchedLifetime: lifetime?.extendable === true ? SANDBOX_STOP_AFTER : config.lifetime,
    capabilities,
    portAuth,
    gitCredential: SANDBOX_GIT_CREDENTIAL.HELPER,
    putAway:
      putAway === undefined
        ? Effect.fail(
            new SandboxUnsupported({
              capability: SANDBOX_CAPABILITY.PUT_AWAY,
              provider: providerName,
            }),
          )
        : Effect.succeed(putAway),
    snapshotRetention: config.snapshotExpiry?.after,
    get: (name) =>
      neutral(
        standing(SANDBOX_CALL.GET, name).pipe(
          Effect.timeoutOrElse({
            duration: GET_BOUND,
            orElse: () =>
              Effect.fail(
                unavailable(
                  SANDBOX_CALL.GET,
                  `reading a sandbox outlasted ${Duration.format(GET_BOUND)}`,
                  true,
                ),
              ),
          }),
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
              withReached(SANDBOX_CALL.ROUTE, target, (instance) =>
                called(SANDBOX_CALL.ROUTE, () => instance.getUrl({ port, newToken: true })),
              ),
            ),
            (tokened) => tokenedRoute(port, tokened),
          )
        : neutral(
            withReached(SANDBOX_CALL.ROUTE, target, (instance) =>
              Effect.map(
                called(SANDBOX_CALL.ROUTE, () => instance.getUrl({ port })),
                (url) => ({ port, url, token: undefined }),
              ),
            ),
          ),
    run: (target, ask) =>
      neutral(
        withReached(SANDBOX_CALL.CMD, target, (instance) =>
          ranOn(instance, ask, ask.within ?? COMMAND_BOUND.RUN),
        ),
      ),
    start: (target, ask) =>
      neutral(
        Effect.gen(function* () {
          if (ask.stdin === true && !capabilities.stdin) {
            return yield* unsupported(SANDBOX_CALL.CMD, SANDBOX_CAPABILITY.STDIN);
          }

          return yield* withReached(SANDBOX_CALL.CMD, target, (instance) =>
            Effect.gen(function* () {
              const process = yield* called(SANDBOX_CALL.CMD, (signal) =>
                commands
                  .start(instance, ask, signal)
                  .then((started) => (signal.aborted ? startedLate(started, signal) : started)),
              );

              process.released();

              return process.id;
            }),
          );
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
    touch: (name, bound = {}) => neutral(touched(name, bound)),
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
