import { randomUUID } from "node:crypto";
import { cutText, valueKind } from "@repo/wire";
import {
  type CreateInstanceOptions,
  INSTANCE_SIZE_PROFILES,
  type InstanceInfo,
  type InstanceSizeClass,
  isInstanceSizeManager,
  type ProcessHandle,
  type Provider,
  type ProviderInstance,
} from "computesdk";
import { Clock, Data, Duration, Effect, Layer, Option, Predicate, Schedule, Schema } from "effect";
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
  BeforeSandboxDelete,
  SANDBOX_IDLE,
  SANDBOX_PUT_AWAY_GRACE,
  SANDBOX_STOP_AFTER,
  Sandbox,
  type SandboxService,
  type TouchBound,
} from "./sandbox.js";
import {
  COMMAND_GONE,
  type CommandAsk,
  type CommandExit,
  type ListedSandbox,
  type OpenedSandbox,
  SANDBOX_CALL,
  SANDBOX_IDS,
  SANDBOX_STATUS,
  type SandboxCall,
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
  SnapshotGone,
} from "./vocabulary.js";

const STATUS_OF_INSTANCE = {
  running: SANDBOX_STATUS.RUNNING,
  stopped: SANDBOX_STATUS.STOPPED,
  error: SANDBOX_STATUS.STOPPED,
} as const satisfies Record<InstanceInfo["status"], SandboxStatus>;

const ANSWERED = {
  MALFORMED: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  NAME_TAKEN: 409,
  GONE: 410,
  ENDING: 422,
  TOO_MANY_REQUESTS: 429,
  SERVER_ERROR: 500,
} as const;

const STATUS_SAID = /\bstatus(?: code)? (\d{3})\b/iu;

const SNAPSHOT_SAID = /snapshot|checkpoint/iu;

const ENDING_SAID = /stopping|snapshotting/iu;

const PROCESS_SAID = { MISSING: /not found \(expired or never started\)/u } as const;

const PROCESS_EXITED = "exited";

const UNKNOWN_EXIT = -1;

const AnsweredSchema = Schema.Struct({
  status: Schema.optional(Schema.Number),
  statusCode: Schema.optional(Schema.Number),
  response: Schema.optional(Schema.Struct({ status: Schema.optional(Schema.Number) })),
});

const answeredOf = Schema.decodeUnknownOption(AnsweredSchema);

const ClassifiedSchema = Schema.Struct({
  code: Schema.optionalKey(Schema.String),
  retryable: Schema.optionalKey(Schema.Boolean),
  body: Schema.optionalKey(
    Schema.Struct({
      error: Schema.optionalKey(
        Schema.Struct({
          code: Schema.optionalKey(Schema.NullOr(Schema.String)),
          type: Schema.optionalKey(Schema.String),
        }),
      ),
    }),
  ),
});

interface Classified {
  readonly code?: string;
  readonly retryable?: boolean;
}

const classifiedOf = Schema.decodeUnknownOption(ClassifiedSchema);

const PLAN_LIMIT_CODES: ReadonlySet<string> = new Set([
  "quota_exceeded",
  "credit_exhausted",
  "spend_limit_reached",
  "subscription_required",
  "payment_method_required",
  "payment_failed",
  "template_limit",
  "template_not_allowed",
  "spec_not_allowed",
  "credits_exhausted",
  "billing_error",
  "quota_exceeded_error",
]);

const NOT_FOUND_CODES: ReadonlySet<string> = new Set(["NotFound", "not_found"]);

const CREDENTIAL_CODE =
  /auth|(?:invalid|expired|revoked|missing)[_-]?(?:api[_-]?)?key|key[_-]?(?:invalid|expired|revoked)/iu;

const CREDENTIAL_NAME = /auth/iu;

const SANDBOX_ACCESS_CODE = "permission_denied";

const MALFORMED_CODES: ReadonlySet<string> = new Set(["InvalidArgument", "invalid_argument"]);

const takenOf = Schema.decodeUnknownOption(Schema.Struct({ id: Schema.String }));

const COMMAND_WAIT = {
  EXIT: Duration.seconds(2),
  GRACE: Duration.seconds(10),
  POLL: Duration.seconds(1),
} as const;

const COMMAND_BOUND = {
  ATTACHED: Duration.seconds(60),
  KILL_AFTER: Duration.seconds(10),
} as const;

const BOUND_PASSED_EXIT = 124;

const WAKE_PROBE = { COMMAND: "true", WITHIN: Duration.seconds(30) } as const;

const WOKEN_STATUS = "running";

const TOUCH = { LEAST: Duration.seconds(30) } as const;

const UPLOAD_FOLDER = "/tmp/.sandbox-uploads";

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
  [SANDBOX_CALL.RESUME]: "web/sandboxResume",
  [SANDBOX_CALL.DELETE]: "web/sandboxDelete",
  [SANDBOX_CALL.RUN]: "web/sandboxSession",
  [SANDBOX_CALL.TOUCH]: "web/sandboxTouch",
  [SANDBOX_CALL.SNAPSHOT]: "web/sandboxSnapshot",
  [SANDBOX_CALL.ROUTE]: "web/sandboxRoute",
} as const satisfies Record<SandboxCall, string>;

class Refused extends Data.TaggedError("Refused")<{
  readonly call: SandboxCall;
  readonly status?: number;
  readonly detail?: string;
  readonly code?: string;
  readonly retryable?: boolean;
  readonly names?: readonly string[];
}> {}

function said(text: string): string {
  return cutText(
    text.replace(TOKEN_LIKE, REDACTED_DETAIL).replace(/\s+/gu, " ").trim(),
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

function answeredStatus(cause: unknown): number | undefined {
  const answered = Option.getOrUndefined(answeredOf(cause));
  const carried = answered?.status ?? answered?.statusCode ?? answered?.response?.status;

  if (carried !== undefined) return carried;
  const written = cause instanceof Error ? STATUS_SAID.exec(cause.message)?.[1] : undefined;

  return written === undefined ? undefined : Number(written);
}

function causeChain(cause: unknown): readonly unknown[] {
  const chain: unknown[] = [cause];

  while (chain.length < CAUSE_DEPTH) {
    const at = chain.at(-1);

    if (!(at instanceof Error) || at.cause === undefined) break;
    chain.push(at.cause);
  }

  return chain;
}

function codesSaid(said: typeof ClassifiedSchema.Type | undefined): readonly string[] {
  return [said?.code, said?.body?.error?.code, said?.body?.error?.type].filter(Predicate.isString);
}

function classifiedBy(cause: unknown): Classified {
  const said = causeChain(cause).map((each) => Option.getOrUndefined(classifiedOf(each)));
  const codes = said.flatMap(codesSaid);
  const code = codes.find((each) => PLAN_LIMIT_CODES.has(each)) ?? codes[0];
  const retryable = said.find((each) => each?.retryable !== undefined)?.retryable;

  return {
    ...(code === undefined ? undefined : { code }),
    ...(retryable === undefined ? undefined : { retryable }),
  };
}

function refusedBy(call: SandboxCall, cause: unknown): Refused {
  if (cause instanceof Refused) return cause;
  const classified = classifiedBy(cause);

  const status =
    answeredStatus(cause) ??
    (classified.code !== undefined && NOT_FOUND_CODES.has(classified.code)
      ? ANSWERED.NOT_FOUND
      : undefined);

  return new Refused({
    call,
    ...(status === undefined ? undefined : { status }),
    detail: causeDetail(cause),
    names: causeChain(cause).flatMap((each) => (each instanceof Error ? [each.name] : [])),
    ...classified,
  });
}

function isCredentialRefused({ status, code = "", names = [] }: Refused): boolean {
  if (code === SANDBOX_ACCESS_CODE) return false;

  return (
    status === ANSWERED.UNAUTHORIZED ||
    status === ANSWERED.FORBIDDEN ||
    CREDENTIAL_CODE.test(code) ||
    names.some((name) => CREDENTIAL_NAME.test(name))
  );
}

function isSnapshotGone({ status, detail = "" }: Refused): boolean {
  return (status === ANSWERED.GONE || status === ANSWERED.NOT_FOUND) && SNAPSHOT_SAID.test(detail);
}

function neutralOf(refusal: Refused): SandboxError {
  const { call, status } = refusal;
  const detail = refusal.detail ?? "";

  if (status === ANSWERED.NOT_FOUND && !SNAPSHOT_SAID.test(detail))
    return new SandboxGone({ call });

  if (status === ANSWERED.NAME_TAKEN) return new SandboxNameTaken({ call });

  if (isSnapshotGone(refusal)) return new SnapshotGone({ call });

  if (status === ANSWERED.ENDING && ENDING_SAID.test(detail)) return new SandboxEnding({ call });

  if (isCredentialRefused(refusal)) {
    return new SandboxCredentialRefused({
      call,
      ...(refusal.detail === undefined ? undefined : { detail: refusal.detail }),
    });
  }

  if (refusal.code !== undefined && PLAN_LIMIT_CODES.has(refusal.code)) {
    return new SandboxPlanLimit({
      call,
      code: refusal.code,
      ...(refusal.detail === undefined ? undefined : { detail: refusal.detail }),
    });
  }

  const retryable =
    refusal.retryable ??
    (status !== undefined &&
      (status === ANSWERED.TOO_MANY_REQUESTS || status >= ANSWERED.SERVER_ERROR));

  return new SandboxUnavailable({
    call,
    ...(retryable ? { retryable } : undefined),
    ...(refusal.detail === undefined ? undefined : { detail: refusal.detail }),
  });
}

function stderrTail(stderr: string, secrets: readonly string[]): string {
  const named = secrets
    .filter((secret) => secret.length > 0)
    .reduce((written, secret) => written.split(secret).join(REDACTED_DETAIL), stderr);

  const tail = named.replace(TOKEN_LIKE, REDACTED_DETAIL).replace(/\s+/gu, " ").trim();

  return tail.length > STDERR_TAIL_CHARS ? `…${tail.slice(-STDERR_TAIL_CHARS)}` : tail;
}

function called<A>(call: SandboxCall, run: () => Promise<A>): Effect.Effect<A, Refused> {
  return Effect.tryPromise({ try: run, catch: (cause) => refusedBy(call, cause) }).pipe(
    Effect.withSpan(SANDBOX_CALL_SPAN[call]),
  );
}

function isGone(refusal: Refused): boolean {
  return refusal.status === ANSWERED.NOT_FOUND;
}

function isMalformedId(refusal: Refused): boolean {
  return (
    refusal.status === ANSWERED.MALFORMED ||
    (refusal.code !== undefined && MALFORMED_CODES.has(refusal.code))
  );
}

function gone(call: SandboxCall, detail: string): Refused {
  return new Refused({ call, status: ANSWERED.NOT_FOUND, detail });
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

function uploadScript(staged: readonly { readonly file: SandboxFile; readonly from: string }[]) {
  return [
    "set -e",
    `trap 'rm -f "$0"' EXIT`,
    ...staged.flatMap(({ file, from }) => {
      const to = shellWord(file.path);

      return [
        `mkdir -p "$(dirname ${to})"`,
        `(umask 077 && base64 -d ${shellWord(from)} > ${to})`,
        `chmod ${file.mode.toString(OCTAL)} ${to}`,
        `rm -f ${shellWord(from)}`,
      ];
    }),
  ].join("\n");
}

export interface ComputeSandboxConfig {
  readonly name?: string;
  readonly vcpus: number;
  readonly ids?: SandboxIds;
  readonly lifetime?: Duration.Duration | undefined;
  readonly tags?: boolean;
  readonly restoreEnv?: boolean;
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
  const lifetime = provider.instances.lifetime;

  const opaqueIds = (config.ids ?? SANDBOX_IDS.LABELED) === SANDBOX_IDS.OPAQUE;

  const instanceOf = (call: SandboxCall, name: string) =>
    called(call, () => provider.instances.getById(name)).pipe(
      Effect.catchIf(
        (refusal) => opaqueIds && isMalformedId(refusal),
        () => Effect.fail(gone(call, "no sandbox has that id")),
      ),
      Effect.flatMap((found) =>
        found === null ? Effect.fail(gone(call, "no such sandbox")) : Effect.succeed(found),
      ),
    );

  const isRunning = (info: InstanceInfo) =>
    STATUS_OF_INSTANCE[info.status] === SANDBOX_STATUS.RUNNING;

  const awakeOf = (call: SandboxCall, instance: ProviderInstance, info: InstanceInfo) =>
    isRunning(info)
      ? Effect.succeed(info)
      : called(call, () =>
          instance.runCommand(WAKE_PROBE.COMMAND, {
            timeout: Duration.toMillis(WAKE_PROBE.WITHIN),
          }),
        ).pipe(
          Effect.flatMap((probe) =>
            probe.exitCode === 0
              ? Effect.map(
                  called(call, () => instance.getInfo()),
                  (woken): InstanceInfo =>
                    isRunning(woken) ? woken : { ...woken, status: WOKEN_STATUS },
                )
              : Effect.succeed(info),
          ),
          Effect.orElseSucceed(() => info),
        );

  const standing = (call: SandboxCall, name: string) =>
    Effect.flatMap(instanceOf(call, name), (instance) =>
      called(call, () => instance.getInfo()).pipe(
        Effect.flatMap((info) => awakeOf(call, instance, info)),
        Effect.map((info) => ({ instance, info })),
      ),
    );

  const describedOf = (instance: ProviderInstance, info: InstanceInfo) => ({
    name: instance.instanceId,
    status: STATUS_OF_INSTANCE[info.status],
    createdAt: info.createdAt.getTime(),
    vcpus: instance.sizing?.resolved.vcpus,
  });

  const listedOf = (instance: ProviderInstance, info: InstanceInfo): ListedSandbox =>
    isRunning(info)
      ? { ...describedOf(instance, info), running: runningOf(info) }
      : describedOf(instance, info);

  const openedOf = (instance: ProviderInstance, info: InstanceInfo): OpenedSandbox => ({
    ...describedOf(instance, info),
    running: runningOf(info),
  });

  const reached = (call: SandboxCall, target: SandboxTarget) =>
    Effect.gen(function* () {
      const { instance, info } = yield* standing(call, nameOf(target));

      if (!isRunning(info)) return yield* gone(call, "the sandbox is not running");

      if (!Predicate.isString(target) && target.running !== runningOf(info)) {
        return yield* gone(call, "the sandbox started again");
      }

      return instance;
    });

  const processOf = (call: SandboxCall, target: SandboxTarget, commandId: string) =>
    Effect.flatMap(reached(call, target), (instance) =>
      instance.attachProcess === undefined
        ? Effect.fail(new Refused({ call, detail: "the sandbox reattaches no process" }))
        : called(call, () => instance.attachProcess?.(commandId) ?? Promise.reject()),
    );

  const neutral = <A>(effect: Effect.Effect<A, Refused>): Effect.Effect<A, SandboxError> =>
    Effect.mapError(effect, neutralOf);

  const lifetimeAsk = () =>
    lifetime?.extendable === true ? { timeout: Duration.toMillis(SANDBOX_STOP_AFTER) } : undefined;

  const sizeHeld = (sizeClass: InstanceSizeClass, source: CreateInstanceOptions) =>
    !isInstanceSizeManager(provider.sizes) ||
    provider.sizes.resolve(sizeClass, source).status === "supported";

  const createOptions = (ask: SandboxCreate, sizeClass: InstanceSizeClass | undefined) => {
    const source = "snapshotId" in ask.from ? { snapshotId: ask.from.snapshotId } : {};
    const restoring = "snapshotId" in source;
    const envTaken = !restoring || config.restoreEnv !== false;
    const env = Object.keys(ask.env).length > 0 && envTaken ? { envs: { ...ask.env } } : {};
    const sized = sizeClass !== undefined && (!restoring || sizeHeld(sizeClass, source));

    return {
      name: ask.label,
      ...source,
      ...env,
      ...(config.tags === false ? undefined : { metadata: { ...ask.tags } }),
      ...(sized ? { sizeClass } : undefined),
      ...lifetimeAsk(),
    };
  };

  const created = (call: SandboxCall, ask: SandboxCreate) =>
    Effect.gen(function* () {
      const sizeClass = ask.vcpus === undefined ? undefined : sizeClassOf(ask.vcpus);

      if (ask.vcpus !== undefined && sizeClass === undefined) {
        return yield* new Refused({ call, detail: `no size has ${ask.vcpus} vCPUs` });
      }

      const instance = yield* called(call, () =>
        provider.instances.create(createOptions(ask, sizeClass)),
      );

      return openedOf(instance, yield* called(call, () => instance.getInfo()));
    });

  const deleted = (name: string) =>
    Effect.gen(function* () {
      const before = yield* BeforeSandboxDelete;
      yield* before(name);
      yield* called(SANDBOX_CALL.DELETE, () => provider.instances.destroy(name)).pipe(
        Effect.catchIf(isGone, () => Effect.void),
      );
    });

  const pausing = provider.instances.pause;

  const resumable = pausing !== undefined && Object.keys(pausing.createOptions ?? {}).length === 0;

  const resumedOf = (call: SandboxCall, instance: ProviderInstance) =>
    Effect.gen(function* () {
      const { resume } = instance;

      if (!resumable || resume === undefined) {
        return yield* new Refused({
          call,
          status: ANSWERED.GONE,
          detail: "the stopped sandbox kept no snapshot to resume",
        });
      }

      yield* called(call, () => resume.call(instance));

      return openedOf(instance, yield* called(call, () => instance.getInfo()));
    });

  const gotOrCreated = (ask: SandboxGetOrCreate) =>
    Effect.gen(function* () {
      const found =
        ask.id === undefined
          ? Option.none()
          : yield* standing(SANDBOX_CALL.GET_OR_CREATE, ask.id).pipe(
              Effect.map(Option.some),
              Effect.catchIf(isGone, () => Effect.succeed(Option.none())),
            );

      if (Option.isSome(found)) {
        const { instance, info } = found.value;

        if (isRunning(info)) return { sandbox: openedOf(instance, info), created: false };

        const woken = yield* resumedOf(SANDBOX_CALL.GET_OR_CREATE, instance).pipe(
          Effect.map(Option.some),
          Effect.catchIf(
            (refusal) => !resumable || instance.resume === undefined || isSnapshotGone(refusal),
            () => Effect.succeed(Option.none()),
          ),
        );

        if (Option.isSome(woken)) return { sandbox: woken.value, created: false };
        yield* deleted(instance.instanceId);
      }

      return { sandbox: yield* created(SANDBOX_CALL.GET_OR_CREATE, ask), created: true };
    });

  const exitOf = (target: SandboxTarget, commandId: string, within: Duration.Duration) =>
    processOf(SANDBOX_CALL.CMD, target, commandId).pipe(
      Effect.flatMap((handle: ProcessHandle) =>
        called(SANDBOX_CALL.CMD, () => handle.status()).pipe(
          Effect.map(
            (read): CommandExit =>
              read.status === PROCESS_EXITED ? (read.exitCode ?? UNKNOWN_EXIT) : null,
          ),
          Effect.repeat({
            schedule: Schedule.spaced(COMMAND_WAIT.POLL),
            until: (exit) => exit !== null,
            times: Math.floor(Duration.toMillis(within) / Duration.toMillis(COMMAND_WAIT.POLL)),
          }),
        ),
      ),
      Effect.timeoutOption(Duration.sum(within, COMMAND_WAIT.GRACE)),
      Effect.map((exit): CommandExit => Option.getOrNull(exit)),
      Effect.catchIf(
        (refusal) => isGone(refusal) || processSaid(refusal, PROCESS_SAID.MISSING),
        () => Effect.succeed<CommandExit>(COMMAND_GONE),
      ),
    );

  const uploadedTo = (instance: ProviderInstance, files: readonly SandboxFile[]) =>
    Effect.gen(function* () {
      const staged = files.map((file) => ({
        file,
        from: `${UPLOAD_FOLDER}/${randomUUID()}`,
      }));

      yield* Effect.forEach(
        staged,
        ({ file, from }) =>
          called(SANDBOX_CALL.FS_WRITE, () =>
            instance.filesystem.writeFile(from, Buffer.from(file.contents).toString("base64")),
          ),
        { discard: true },
      );

      const script = `${UPLOAD_FOLDER}/${randomUUID()}.sh`;

      yield* called(SANDBOX_CALL.FS_WRITE, () =>
        instance.filesystem.writeFile(script, uploadScript(staged)),
      );

      const written = yield* called(SANDBOX_CALL.FS_WRITE, () =>
        instance.runCommand(`sh ${shellWord(script)}`),
      );

      if (written.exitCode !== 0) {
        return yield* new Refused({ call: SANDBOX_CALL.FS_WRITE, detail: said(written.stderr) });
      }
    });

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

      const ended = yield* called(SANDBOX_CALL.CMD, () => handle.status()).pipe(
        Effect.repeat({
          schedule: Schedule.spaced(COMMAND_WAIT.POLL),
          until: (read) => read.status === PROCESS_EXITED,
        }),
        Effect.timeoutOption(
          Duration.sum(Duration.sum(within, COMMAND_BOUND.KILL_AFTER), COMMAND_WAIT.GRACE),
        ),
      );

      if (Option.isSome(ended)) {
        const { exitCode, stdout, stderr } = ended.value;

        return { exitCode: exitCode ?? UNKNOWN_EXIT, stdout, stderr };
      }

      yield* called(SANDBOX_CALL.KILL, () => handle.kill("SIGKILL")).pipe(Effect.ignore);

      return { exitCode: BOUND_PASSED_EXIT, stdout: "", stderr: "the command outlasted its bound" };
    });

  const touched = (name: string, bound: TouchBound) =>
    Effect.gen(function* () {
      if (lifetime?.extendable !== true) return false;

      const found = yield* standing(SANDBOX_CALL.TOUCH, name).pipe(
        Effect.map(Option.some),
        Effect.catchIf(isGone, () => Effect.succeed(Option.none())),
      );

      if (Option.isNone(found)) return false;
      const { instance, info } = found.value;
      const extend = instance.extendLifetime;

      if (!isRunning(info) || extend === undefined) {
        return false;
      }

      const now = yield* Clock.currentTimeMillis;
      const startedAt = info.createdAt.getTime();
      const endsAt = startedAt + info.timeout;

      if (bound.endingWithin !== undefined && endsAt - now > bound.endingWithin) return false;

      const wanted =
        Math.max(now + Duration.toMillis(SANDBOX_IDLE), bound.until ?? now) +
        Duration.toMillis(SANDBOX_PUT_AWAY_GRACE);

      const allowed =
        lifetime.maxMs === undefined ? wanted : Math.min(wanted, startedAt + lifetime.maxMs);

      if (allowed - endsAt <= Duration.toMillis(TOUCH.LEAST)) return false;

      return yield* called(SANDBOX_CALL.TOUCH, () => extend.call(instance, allowed - now)).pipe(
        Effect.as(true),
      );
    });

  return {
    provider: config.name ?? provider.name,
    namespace: "",
    ids: config.ids ?? SANDBOX_IDS.LABELED,
    defaultVcpus: config.vcpus,
    untouchedLifetime: lifetime?.extendable === true ? SANDBOX_STOP_AFTER : config.lifetime,
    get: (name) =>
      neutral(
        standing(SANDBOX_CALL.GET, name).pipe(
          Effect.map(({ instance, info }) => listedOf(instance, info)),
          Effect.catchIf(isGone, () => Effect.succeed(undefined)),
        ),
      ),
    resume: (name) =>
      neutral(
        Effect.flatMap(standing(SANDBOX_CALL.RESUME, name), ({ instance, info }) =>
          isRunning(info)
            ? Effect.succeed(openedOf(instance, info))
            : resumedOf(SANDBOX_CALL.RESUME, instance),
        ),
      ),
    create: (ask) => neutral(created(SANDBOX_CALL.CREATE, ask)),
    getOrCreate: (ask) => neutral(gotOrCreated(ask)),
    delete: (name) => neutral(deleted(name)),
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
              ? Effect.fail(new Refused({ call: SANDBOX_CALL.LOGS, detail: "no answer in time" }))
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

          if (snapshots === undefined) {
            return yield* new Refused({
              call: SANDBOX_CALL.SNAPSHOT,
              detail: "the provider keeps no snapshots",
            });
          }

          yield* reached(SANDBOX_CALL.SNAPSHOT, target);

          const taken: unknown = yield* called(SANDBOX_CALL.SNAPSHOT, () =>
            snapshots.create(nameOf(target)),
          );

          const id = Option.getOrUndefined(takenOf(taken))?.id;

          if (id === undefined) {
            return yield* new Refused({
              call: SANDBOX_CALL.SNAPSHOT,
              detail: "the snapshot came back with no id",
            });
          }

          if (snapshots.capabilities?.readiness === "eventual") {
            yield* called(
              SANDBOX_CALL.SNAPSHOT,
              () => snapshots.waitUntilReady?.(id) ?? Promise.resolve(),
            );
          }

          return id;
        }),
      ),
    deleteSnapshot: (snapshotId) =>
      neutral(
        called(
          SANDBOX_CALL.SNAPSHOT,
          () => provider.snapshot?.delete(snapshotId) ?? Promise.resolve(),
        ).pipe(
          Effect.catchIf(
            (refusal) => refusal.status === ANSWERED.NOT_FOUND,
            () => Effect.void,
          ),
        ),
      ),
    touch: (name, bound = {}) => neutral(touched(name, bound)),
  };
}

export function computeSandboxLayer(
  provider: Provider,
  config: ComputeSandboxConfig,
): Layer.Layer<Sandbox> {
  return Layer.sync(Sandbox, () => computeSandbox(provider, config));
}
