import { randomUUID } from "node:crypto";
import { cutText, valueKind } from "@repo/wire";
import {
  type CreateInstanceOptions,
  INSTANCE_SIZE_PROFILES,
  type InstanceInfo,
  type InstanceSizeClass,
  InstanceSizeError,
  isInstanceSizeManager,
  type ProcessHandle,
  type Provider,
  type ProviderInstance,
} from "computesdk";
import {
  Data,
  Duration,
  Effect,
  Fiber,
  Layer,
  Option,
  Predicate,
  Schedule,
  Schema,
  Semaphore,
} from "effect";
import {
  type CommandEnv,
  detachedCommandLine,
  detachedRunsInPlace,
  ENV_FOLDER,
  envFileContents,
  hasEnv,
  plainCommandLine,
  shellWord,
} from "./command-line.js";
import {
  type ProviderRefusal,
  REFUSAL,
  type RefusalClassifier,
  type RefusalWait,
  refused,
} from "./refusal.js";
import { BeforeSandboxDelete, Sandbox, type SandboxService } from "./sandbox.js";
import { scrubbedOutput } from "./scrubbed-output.js";
import {
  COMMAND_GONE,
  type CommandAsk,
  type CommandExit,
  type CommandRun,
  type ListedSandbox,
  type OpenedSandbox,
  PUT_AWAY,
  type PutAway,
  SANDBOX_CALL,
  SANDBOX_CAPABILITY,
  SANDBOX_IDS,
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
  SandboxNameTaken,
  SandboxPlanLimit,
  type SandboxStatus,
  type SandboxTarget,
  SandboxUnavailable,
  SandboxUnsupported,
  SnapshotGone,
} from "./vocabulary.js";

const STATUS_OF_INSTANCE = {
  running: SANDBOX_STATUS.RUNNING,
  stopped: SANDBOX_STATUS.STOPPED,
  error: SANDBOX_STATUS.STOPPED,
} as const satisfies Record<InstanceInfo["status"], SandboxStatus>;

const PROCESS_SAID = { MISSING: /not found \(expired or never started\)/u } as const;

const PROCESS_EXITED = "exited";

const SIZE_UNSUPPORTED: ReadonlySet<string> = new Set(["unknown", "unsupported"]);

const UNKNOWN_EXIT = -1;

const takenOf = Schema.decodeUnknownOption(Schema.Struct({ id: Schema.String }));

const COMMAND_WAIT = {
  EXIT: Duration.seconds(2),
  GRACE: Duration.seconds(10),
} as const;

const COMMAND_BOUND = {
  ATTACHED: Duration.seconds(60),
  KILL_AFTER: Duration.seconds(10),
} as const;

const BOUND_PASSED_EXIT = 124;

const WAIT_SLICE = Duration.seconds(30);

const POLL_SHARE = 0.5;

const WAITED_OUT = {
  FIRST: Duration.millis(250),
  RETRIES: 4,
  LONGEST: Duration.seconds(60),
} as const;

const UPLOAD_FOLDER = "/tmp/.sandbox-uploads";

const STALE_SECRETS = {
  OLDER_THAN_MINUTES: 10,
  BOUND: Duration.seconds(10),
} as const;

const UPLOAD = {
  BATCH_BYTES: 4 * 1024 * 1024,
  LINE_CHARS: 76,
  END: "SANDBOX_UPLOAD_END",
  BOUND: Duration.minutes(3),
} as const;

const ENV_FILE_MODE = 0o600;

const OCTAL = 8;

const DETAIL_CHARS = 300;

const STDERR_TAIL_CHARS = 600;

const TOKEN_LIKE = /[A-Za-z0-9._~+-]{20,}=*/gu;

const REDACTED_DETAIL = "[redacted]";

const CAUSE_DEPTH = 3;

const SANDBOX_CALL_SPAN = {
  [SANDBOX_CALL.CREATE]: "web/sandboxCreate",
  [SANDBOX_CALL.GET_OR_CREATE]: "web/sandboxGetOrCreate",
  [SANDBOX_CALL.FS_WRITE]: "web/sandboxWriteFiles",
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
} as const satisfies Record<SandboxCall, string>;

class Refused extends Data.TaggedError("Refused")<{
  readonly call: SandboxCall;
  readonly refusal: ProviderRefusal;
  readonly detail?: string;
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

export function capabilitiesOf(provider: Provider): SandboxCapabilities {
  const snapshots = provider.snapshot;

  return {
    extendTimeout: provider.instances.lifetime?.extendable === true,
    snapshot:
      snapshots !== undefined &&
      (snapshots.capabilities?.readiness !== "eventual" || snapshots.waitUntilReady !== undefined),
    sizes: isInstanceSizeManager(provider.sizes),
    pause: provider.instances.pause !== undefined,
  };
}

function putAwayOf(
  capabilities: SandboxCapabilities,
  preferred: PutAway | undefined,
): PutAway | undefined {
  if (preferred !== undefined) return preferred;

  if (capabilities.snapshot) return PUT_AWAY.SNAPSHOT;

  return capabilities.pause ? PUT_AWAY.PAUSE : undefined;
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

function isGone({ refusal }: Refused): boolean {
  return refusal.code === REFUSAL.GONE;
}

function isSnapshotGone({ refusal }: Refused): boolean {
  return refusal.code === REFUSAL.SNAPSHOT_GONE;
}

function gone(call: SandboxCall, detail: string): Refused {
  return new Refused({ call, refusal: refused(REFUSAL.GONE), detail });
}

function processSaid(refusal: Refused, pattern: RegExp): boolean {
  return pattern.test(refusal.detail ?? "");
}

function sizeClassOf(vcpus: number): InstanceSizeClass | undefined {
  return Object.values(INSTANCE_SIZE_PROFILES).findLast((profile) => profile.vcpus === vcpus)
    ?.sizeClass;
}

function nameOf(target: SandboxTarget): string {
  return Predicate.isString(target) ? target : target.name;
}

function runningOf(info: InstanceInfo): string {
  return String(info.createdAt.getTime());
}

function base64Lines(contents: Uint8Array): string[] {
  const encoded = Buffer.from(contents).toString("base64");
  const lines: string[] = [];

  for (let at = 0; at < encoded.length; at += UPLOAD.LINE_CHARS) {
    lines.push(encoded.slice(at, at + UPLOAD.LINE_CHARS));
  }

  return lines;
}

function uploadScript(files: readonly SandboxFile[]) {
  return [
    "set -e",
    `trap 'rm -f "$0"' EXIT`,
    ...files.flatMap((file) => {
      const to = shellWord(file.path);

      return [
        `mkdir -p "$(dirname ${to})"`,
        `(umask 077 && base64 -d > ${to}) <<'${UPLOAD.END}'`,
        ...base64Lines(file.contents),
        UPLOAD.END,
        `chmod ${file.mode.toString(OCTAL)} ${to}`,
      ];
    }),
  ].join("\n");
}

function uploadBatches(files: readonly SandboxFile[]): readonly (readonly SandboxFile[])[] {
  const batches: SandboxFile[][] = [];
  let bytes = 0;

  for (const file of files) {
    const last = batches.at(-1);

    if (last === undefined || bytes + file.contents.length > UPLOAD.BATCH_BYTES) {
      batches.push([file]);
      bytes = file.contents.length;
    } else {
      last.push(file);
      bytes += file.contents.length;
    }
  }

  return batches;
}

export type SandboxStateReader = (
  instance: ProviderInstance,
  info: InstanceInfo,
) => SandboxStatus | undefined;

export interface SandboxCreateOptions {
  readonly tags: boolean;
  readonly restoreEnv: boolean;
}

const PROVIDER_CREATE_OPTIONS: SandboxCreateOptions = { tags: true, restoreEnv: true };

interface Standing {
  readonly instance: ProviderInstance;
  readonly info: InstanceInfo;
  readonly status: SandboxStatus;
}

export interface ComputeSandboxConfig {
  readonly name?: string;
  readonly createOptions?: SandboxCreateOptions;
  readonly classify: RefusalClassifier;
  readonly stateOf?: SandboxStateReader | undefined;
  readonly vcpus: number;
  readonly ids?: SandboxIds;
  readonly lifetime?: Duration.Duration | undefined;
  readonly putAway?: PutAway | undefined;
  readonly callBound?: number | undefined;
}

function secondsOf(duration: Duration.Duration): string {
  return `${Math.ceil(Duration.toSeconds(duration))}s`;
}

function boundedAsk(ask: CommandAsk, within: Duration.Duration): CommandAsk {
  return {
    ...ask,
    command: "timeout",
    args: ["-k", secondsOf(COMMAND_BOUND.KILL_AFTER), secondsOf(within), ask.command, ...ask.args],
  };
}

export function computeSandbox(provider: Provider, config: ComputeSandboxConfig): SandboxService {
  const providerName = config.name ?? provider.name;
  const capabilities = capabilitiesOf(provider);
  const putAway = putAwayOf(capabilities, config.putAway);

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

  const called = <A>(call: SandboxCall, run: () => Promise<A>): Effect.Effect<A, Refused> =>
    heldToBound(
      Effect.tryPromise({
        try: run,
        catch: (cause) =>
          cause instanceof Refused
            ? cause
            : isSizeUnsupported(cause)
              ? unsupported(call, SANDBOX_CAPABILITY.SIZES)
              : new Refused({ call, refusal: config.classify(cause), detail: causeDetail(cause) }),
      }),
    ).pipe(Effect.withSpan(SANDBOX_CALL_SPAN[call]), Effect.retry(WAITED_OUT_RETRY));

  const instanceOf = (call: SandboxCall, name: string) =>
    Effect.flatMap(
      called(call, () => provider.instances.getById(name)),
      (found) =>
        found === null ? Effect.fail(gone(call, "no such sandbox")) : Effect.succeed(found),
    );

  const statusOf = (instance: ProviderInstance, info: InstanceInfo): SandboxStatus =>
    config.stateOf?.(instance, info) ?? STATUS_OF_INSTANCE[info.status];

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
    vcpus: instance.sizing?.resolved.vcpus,
  });

  const listedOf = (instance: ProviderInstance, info: InstanceInfo): ListedSandbox =>
    statusOf(instance, info) === SANDBOX_STATUS.RUNNING
      ? { ...describedOf(instance, info), running: runningOf(info) }
      : describedOf(instance, info);

  const openedOf = (instance: ProviderInstance, info: InstanceInfo): OpenedSandbox => ({
    ...describedOf(instance, info),
    running: runningOf(info),
  });

  const reached = (call: SandboxCall, target: SandboxTarget) =>
    Effect.gen(function* () {
      const { instance, info, status } = yield* standing(call, nameOf(target));

      if (status !== SANDBOX_STATUS.RUNNING) return yield* gone(call, "the sandbox is not running");

      if (!Predicate.isString(target) && target.running !== runningOf(info)) {
        return yield* gone(call, "the sandbox started again");
      }

      return instance;
    });

  const processOf = (call: SandboxCall, target: SandboxTarget, commandId: string) =>
    Effect.flatMap(reached(call, target), (instance) =>
      instance.attachProcess === undefined
        ? Effect.fail(unsupported(call, SANDBOX_CAPABILITY.REATTACH))
        : called(call, () => instance.attachProcess?.(commandId) ?? Promise.reject()),
    );

  const neutral = <A>(effect: Effect.Effect<A, Refused>): Effect.Effect<A, SandboxError> =>
    Effect.mapError(effect, (refusal) => neutralOf(refusal, providerName));

  const sizeHeld = (sizeClass: InstanceSizeClass, source: CreateInstanceOptions) =>
    !isInstanceSizeManager(provider.sizes) ||
    provider.sizes.resolve(sizeClass, source).status === "supported";

  const createOptions = (ask: SandboxCreate, sizeClass: InstanceSizeClass | undefined) => {
    const source = "snapshotId" in ask.from ? { snapshotId: ask.from.snapshotId } : {};
    const restoring = "snapshotId" in source;
    const sized = sizeClass !== undefined && (!restoring || sizeHeld(sizeClass, source));
    const capped = capabilities.extendTimeout ? undefined : config.lifetime;
    const taken = config.createOptions ?? PROVIDER_CREATE_OPTIONS;

    return {
      name: ask.label,
      ...source,
      ...(restoring && !taken.restoreEnv ? undefined : { envs: { ...ask.env } }),
      ...(taken.tags ? { metadata: { ...ask.tags } } : undefined),
      ...(sized ? { sizeClass } : undefined),
      ...(capped === undefined ? undefined : { timeout: Duration.toMillis(capped) }),
    };
  };

  const created = (call: SandboxCall, ask: SandboxCreate) =>
    Effect.gen(function* () {
      const sizeClass = ask.vcpus === undefined ? undefined : sizeClassOf(ask.vcpus);

      if (ask.vcpus !== undefined && sizeClass === undefined) {
        return yield* unavailable(call, `no size has ${ask.vcpus} vCPUs`);
      }

      if (sizeClass !== undefined && !capabilities.sizes) {
        return yield* unsupported(call, SANDBOX_CAPABILITY.SIZES);
      }

      if ("snapshotId" in ask.from && !capabilities.snapshot) {
        return yield* unsupported(call, SANDBOX_CAPABILITY.SNAPSHOT);
      }

      const instance = yield* called(call, () =>
        provider.instances.create(createOptions(ask, sizeClass)),
      );

      return openedOf(instance, yield* called(call, () => instance.getInfo()));
    });

  const deleted = (name: string) =>
    Effect.gen(function* () {
      const before = yield* BeforeSandboxDelete;
      yield* before({ name, provider: providerName });
      yield* called(SANDBOX_CALL.DELETE, () => provider.instances.destroy(name)).pipe(
        Effect.catchIf(isGone, () => Effect.void),
      );
    });

  const staleSecretsSwept = (instance: ProviderInstance) =>
    called(SANDBOX_CALL.CMD, () =>
      instance.runCommand(
        `find -P ${ENV_FOLDER} ${UPLOAD_FOLDER} -mindepth 1 -maxdepth 1 -type f -mmin +${STALE_SECRETS.OLDER_THAN_MINUTES} -delete || true`,
        { timeout: Duration.toMillis(STALE_SECRETS.BOUND) },
      ),
    ).pipe(Effect.timeout(STALE_SECRETS.BOUND), Effect.ignore);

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

  const upOf = ({ instance, info, status }: Standing) =>
    Effect.gen(function* () {
      if (status === SANDBOX_STATUS.RUNNING) {
        yield* staleSecretsSwept(instance);

        return Option.some(openedOf(instance, info));
      }

      const resumed =
        putAway === PUT_AWAY.PAUSE && instance.resume !== undefined && info.status !== "error"
          ? yield* resumedOf(instance).pipe(
              Effect.map(Option.some),
              Effect.catchIf(isGone, () => Effect.succeed(Option.none())),
            )
          : Option.none();

      if (Option.isSome(resumed)) yield* staleSecretsSwept(instance);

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

  const endedInSlice = (handle: ProcessHandle, within: Duration.Duration) =>
    polled(
      called(SANDBOX_CALL.CMD, () => handle.wait({ timeout: Duration.toMillis(within) })),
    ).pipe(
      Effect.map(({ exitCode, stdout, stderr }) => Option.some({ exitCode, stdout, stderr })),
      Effect.catch(() =>
        Effect.map(
          called(SANDBOX_CALL.CMD, () => handle.status()),
          (read) =>
            read.status === PROCESS_EXITED
              ? Option.some({
                  exitCode: read.exitCode ?? UNKNOWN_EXIT,
                  stdout: read.stdout,
                  stderr: read.stderr,
                })
              : Option.none(),
        ),
      ),
    );

  const endedBySlices = (
    handle: ProcessHandle,
    within: Duration.Duration,
  ): Effect.Effect<Option.Option<CommandRun>, Refused> => {
    const slice = Duration.min(within, WAIT_SLICE);
    const left = Duration.subtract(within, slice);

    return Effect.flatMap(endedInSlice(handle, slice), (ended) =>
      Option.isSome(ended) || Duration.isLessThanOrEqualTo(left, Duration.zero)
        ? Effect.succeed(ended)
        : endedBySlices(handle, left),
    );
  };

  const endedWithin = (handle: ProcessHandle, within: Duration.Duration) =>
    endedBySlices(handle, within).pipe(
      Effect.timeoutOption(Duration.sum(within, COMMAND_WAIT.GRACE)),
      Effect.map(Option.flatten),
    );

  const exitOf = (target: SandboxTarget, commandId: string, within: Duration.Duration) =>
    processOf(SANDBOX_CALL.CMD, target, commandId).pipe(
      Effect.flatMap((handle) => endedWithin(handle, within)),
      Effect.map((ended): CommandExit => (Option.isSome(ended) ? ended.value.exitCode : null)),
      Effect.catchIf(
        (refusal) => isGone(refusal) || processSaid(refusal, PROCESS_SAID.MISSING),
        () => Effect.succeed<CommandExit>(COMMAND_GONE),
      ),
    );

  const batchUploaded = (instance: ProviderInstance, files: readonly SandboxFile[]) =>
    Effect.gen(function* () {
      const script = `${UPLOAD_FOLDER}/${randomUUID()}.sh`;

      yield* called(SANDBOX_CALL.FS_WRITE, () =>
        instance.filesystem.writeFile(script, uploadScript(files)),
      );

      const written = yield* called(SANDBOX_CALL.FS_WRITE, () =>
        instance.runCommand(`sh ${shellWord(script)}`, {
          timeout: Duration.toMillis(UPLOAD.BOUND),
        }),
      );

      if (written.exitCode !== 0) {
        return yield* unavailable(SANDBOX_CALL.FS_WRITE, said(written.stderr));
      }
    });

  const uploadedTo = (instance: ProviderInstance, files: readonly SandboxFile[]) =>
    Effect.forEach(uploadBatches(files), (batch) => batchUploaded(instance, batch), {
      discard: true,
    }).pipe(
      Effect.timeoutOrElse({
        duration: UPLOAD.BOUND,
        orElse: () =>
          Effect.fail(
            unavailable(
              SANDBOX_CALL.FS_WRITE,
              `writing ${files.length} files outlasted ${Duration.format(UPLOAD.BOUND)}`,
            ),
          ),
      }),
    );

  const uploaded = (target: SandboxTarget, files: readonly SandboxFile[]) =>
    Effect.flatMap(reached(SANDBOX_CALL.FS_WRITE, target), (instance) =>
      uploadedTo(instance, files),
    );

  const envHandedTo = (instance: ProviderInstance, env: CommandEnv | undefined) =>
    Effect.gen(function* () {
      if (!hasEnv(env)) return undefined;
      const path = `${ENV_FOLDER}/${randomUUID()}`;

      yield* uploadedTo(instance, [
        {
          path,
          contents: new TextEncoder().encode(envFileContents(env)),
          mode: ENV_FILE_MODE,
        },
      ]);

      return path;
    });

  const envUnhanded = (instance: ProviderInstance, envFile: string | undefined) =>
    envFile === undefined
      ? Effect.void
      : called(SANDBOX_CALL.CMD, () => instance.runCommand(`rm -f ${shellWord(envFile)}`)).pipe(
          Effect.ignore,
        );

  const ranDetached = (
    instance: ProviderInstance,
    ask: CommandAsk,
    within: Duration.Duration,
    envFile: string | undefined,
  ) =>
    Effect.gen(function* () {
      const handle = yield* called(SANDBOX_CALL.CMD, () =>
        instance.startProcess(
          plainCommandLine(boundedAsk(ask, within), envFile),
          ask.cwd === undefined ? {} : { cwd: ask.cwd },
        ),
      );

      const ended = yield* endedWithin(handle, Duration.sum(within, COMMAND_BOUND.KILL_AFTER));

      if (Option.isSome(ended)) return ended.value;

      yield* called(SANDBOX_CALL.KILL, () => handle.kill("SIGKILL")).pipe(Effect.ignore);

      return { exitCode: BOUND_PASSED_EXIT, stdout: "", stderr: "the command outlasted its bound" };
    });

  return {
    provider: providerName,
    namespace: "",
    ids: config.ids ?? SANDBOX_IDS.LABELED,
    defaultVcpus: config.vcpus,
    capabilities,
    putAway:
      putAway === undefined
        ? Effect.fail(
            new SandboxUnsupported({
              capability: SANDBOX_CAPABILITY.PUT_AWAY,
              provider: providerName,
            }),
          )
        : Effect.succeed(putAway),
    lifetime: config.lifetime,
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
      neutral(
        Effect.flatMap(reached(SANDBOX_CALL.ROUTE, target), (instance) =>
          Effect.map(
            called(SANDBOX_CALL.ROUTE, () => instance.getUrl({ port })),
            (url) => ({ port, url }),
          ),
        ),
      ),
    run: (target, ask) =>
      neutral(
        Effect.gen(function* () {
          const instance = yield* reached(SANDBOX_CALL.CMD, target);
          const envFile = yield* envHandedTo(instance, ask.env);

          const within = ask.within ?? COMMAND_BOUND.ATTACHED;

          const ran = Duration.isLessThanOrEqualTo(within, COMMAND_BOUND.ATTACHED)
            ? called(SANDBOX_CALL.CMD, () =>
                instance.runCommand(plainCommandLine(ask, envFile), {
                  ...(ask.cwd === undefined ? undefined : { cwd: ask.cwd }),
                  timeout: Duration.toMillis(within),
                }),
              )
            : ranDetached(instance, ask, within, envFile);

          const { exitCode, stdout, stderr } = yield* ran.pipe(
            Effect.tapError(() => envUnhanded(instance, envFile)),
          );

          return { exitCode, stdout, stderr };
        }),
      ),
    start: (target, ask) =>
      neutral(
        Effect.gen(function* () {
          const instance = yield* reached(SANDBOX_CALL.CMD, target);
          const envFile = yield* envHandedTo(instance, ask.env);

          const handle = yield* called(SANDBOX_CALL.CMD, () =>
            instance.startProcess(
              detachedCommandLine(ask, envFile),
              detachedRunsInPlace(ask) && ask.cwd !== undefined ? { cwd: ask.cwd } : {},
            ),
          ).pipe(Effect.tapError(() => envUnhanded(instance, envFile)));

          return handle.jobId;
        }),
      ),
    commandExit: (target, commandId, within = COMMAND_WAIT.EXIT) =>
      neutral(exitOf(target, commandId, within)),
    commandStderrTail: (target, commandId, secrets = []) =>
      neutral(
        processOf(SANDBOX_CALL.LOGS, target, commandId).pipe(
          Effect.flatMap((handle) => called(SANDBOX_CALL.LOGS, () => handle.status())),
          Effect.timeoutOption(Duration.sum(COMMAND_WAIT.EXIT, COMMAND_WAIT.GRACE)),
          Effect.flatMap((status) =>
            Option.isNone(status)
              ? Effect.fail(unavailable(SANDBOX_CALL.LOGS, "no answer in time"))
              : Effect.succeed(
                  status.value.stderr === "" ? undefined : stderrTail(status.value.stderr, secrets),
                ),
          ),
        ),
      ),
    kill: (target, commandId) =>
      neutral(
        processOf(SANDBOX_CALL.KILL, target, commandId).pipe(
          Effect.flatMap((handle) => called(SANDBOX_CALL.KILL, () => handle.kill("SIGTERM"))),
          Effect.catchIf(
            (refusal) => isGone(refusal) || processSaid(refusal, PROCESS_SAID.MISSING),
            () => Effect.void,
          ),
        ),
      ),
    writeFiles: (target, files) => neutral(uploaded(target, files)),
    snapshot: (target) =>
      neutral(
        Effect.gen(function* () {
          const snapshots = provider.snapshot;

          if (snapshots === undefined || !capabilities.snapshot) {
            return yield* unsupported(SANDBOX_CALL.SNAPSHOT, SANDBOX_CAPABILITY.SNAPSHOT);
          }

          const { waitUntilReady } = snapshots;

          yield* staleSecretsSwept(yield* reached(SANDBOX_CALL.SNAPSHOT, target));

          const taken: unknown = yield* called(SANDBOX_CALL.SNAPSHOT, () =>
            snapshots.create(nameOf(target)),
          );

          const id = Option.getOrUndefined(takenOf(taken))?.id;

          if (id === undefined) {
            return yield* unavailable(SANDBOX_CALL.SNAPSHOT, "the snapshot came back with no id");
          }

          if (snapshots.capabilities?.readiness === "eventual" && waitUntilReady !== undefined) {
            yield* called(SANDBOX_CALL.SNAPSHOT, () => waitUntilReady.call(snapshots, id));
          }

          return id;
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
  };
}

export function computeSandboxLayer(
  provider: Provider,
  config: ComputeSandboxConfig,
): Layer.Layer<Sandbox> {
  return Layer.sync(Sandbox, () => computeSandbox(provider, config));
}
