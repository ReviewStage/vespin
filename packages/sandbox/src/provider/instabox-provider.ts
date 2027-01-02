import { randomUUID } from "node:crypto";
import { posix } from "node:path";
import { SANDBOX_PROVIDER } from "@repo/wire";
import {
  Data,
  Duration,
  Effect,
  Fiber,
  Option,
  Predicate,
  Redacted,
  Schedule,
  Schema,
  Stream,
} from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { commandLine } from "../command-line.js";
import { isLocked } from "../refusal.js";
import { redactedDetail, scrubbedOutput } from "../scrubbed-output.js";
import {
  type CommandAsk,
  type ListedSandbox,
  type OpenedSandbox,
  SANDBOX_CALL,
  SANDBOX_CAPABILITY,
  SANDBOX_STATUS,
  type SandboxCall,
  type SandboxCreate,
  SandboxCredentialRefused,
  type SandboxError,
  type SandboxFile,
  SandboxGone,
  SandboxLeftBehind,
  SandboxNameTaken,
  SandboxPlanLimit,
  type SandboxStatus,
  type SandboxTarget,
  SandboxUnavailable,
  SandboxUnsupported,
  SnapshotGone,
  sandboxNameOf,
  UP_STATUSES,
} from "../vocabulary.js";
import type { SandboxProvider } from "./sandbox-provider.js";

const API_URL = "https://api.instabox.sh";

const HOME = "/data/home";

const HEADER = {
  API_KEY: "x-api-key",
  CONFIRM_DELETE: "x-confirm-delete",
  IDEMPOTENCY_KEY: "idempotency-key",
} as const;

const HTTP = {
  UNAUTHORIZED: 401,
  PAYMENT_REQUIRED: 402,
  FORBIDDEN: 403,
  CONFLICT: 409,
  TOO_MANY_REQUESTS: 429,
} as const;

const BRIEFLY_DOWN_STATUSES: ReadonlySet<number> = new Set([502, 503, 504]);

const CODE = {
  NOT_FOUND: "not_found",
  NOT_RUNNING: "machine_not_running",
  PERMISSION_DENIED: "permission_denied",
  UNREACHABLE: "unreachable",
  TIMED_OUT: "timed_out",
  UNREADABLE: "unreadable_answer",
  UNNAMED: "unnamed",
} as const;

const GONE_CODES: ReadonlySet<string> = new Set([CODE.NOT_FOUND, CODE.NOT_RUNNING]);

const QUOTA_EXCEEDED = "quota_exceeded";

const PLAN_CODES: ReadonlySet<string> = new Set([
  "card_required",
  "concurrency_limit",
  "credit_exhausted",
  "early_allowance_ended",
  "payment_failed",
  "payment_method_required",
  QUOTA_EXCEEDED,
  "spec_not_allowed",
  "spend_limit_reached",
  "subscription_required",
  "template_job_only",
  "template_limit",
  "template_not_allowed",
]);

const STATE = {
  RUNNING: "running",
  SUSPENDED: "suspended",
  DELETING: "deleting",
  DELETED: "deleted",
} as const;

const STATUS_OF_STATE: ReadonlyMap<string, SandboxStatus> = new Map([
  ["creating", SANDBOX_STATUS.STARTING],
  ["starting", SANDBOX_STATUS.STARTING],
  ["resuming", SANDBOX_STATUS.STARTING],
  [STATE.RUNNING, SANDBOX_STATUS.RUNNING],
  ["stopping", SANDBOX_STATUS.STOPPING],
  ["suspending", SANDBOX_STATUS.STOPPING],
  ["stopped", SANDBOX_STATUS.STOPPED],
  [STATE.SUSPENDED, SANDBOX_STATUS.STOPPED],
  ["error", SANDBOX_STATUS.FAILED],
]);

const DEPARTED_STATES: ReadonlySet<string> = new Set([STATE.DELETING, STATE.DELETED]);

const OPERATION_STATE = { SUCCEEDED: "succeeded", FAILED: "failed" } as const;

const SNAPSHOT_STATUS = { PENDING: "pending", READY: "ready" } as const;

const BOUND = {
  FIND: Duration.seconds(8),
  REQUEST: Duration.minutes(1),
  OPERATION: Duration.minutes(10),
  UNMADE: Duration.seconds(30),
  FILES: Duration.minutes(3),
  RUN: Duration.minutes(1),
  RUN_GRACE: Duration.seconds(30),
} as const;

const EXEC_SECONDS = { LEAST: 1, MOST: 600 } as const;

const ARCHIVE_SECONDS = { LEAST: 60, MOST: 86_400 } as const;

const NEVER_IDLE_SECONDS = 0;

const POLLED = Schedule.spaced(Duration.millis(500));

const RETRIED = { TIMES: 3, SCHEDULE: Schedule.exponential(Duration.millis(250)) } as const;

const FILES_AT_ONCE = 8;

const MODE_BITS = 0o7777;

const RefusalSchema = Schema.Struct({
  code: Schema.String,
  message: Schema.optionalKey(Schema.NullOr(Schema.String)),
  retryable: Schema.optionalKey(Schema.NullOr(Schema.Boolean)),
  retryAfterSeconds: Schema.optionalKey(Schema.NullOr(Schema.Number)),
});

const envelopeOf = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Struct({ error: RefusalSchema })),
);

const MachineSchema = Schema.Struct({
  id: Schema.String,
  state: Schema.String,
  operationId: Schema.optionalKey(Schema.NullOr(Schema.String)),
  spec: Schema.Struct({ vcpus: Schema.Number }),
  archiveAt: Schema.optionalKey(Schema.NullOr(Schema.String)),
  autoSuspendAfterSeconds: Schema.optionalKey(Schema.NullOr(Schema.Number)),
  createdAt: Schema.String,
});

type Machine = typeof MachineSchema.Type;

const OperationSchema = Schema.Struct({
  id: Schema.String,
  machineId: Schema.String,
  state: Schema.String,
  error: Schema.optionalKey(Schema.NullOr(RefusalSchema)),
});

type Operation = typeof OperationSchema.Type;

const SnapshotSchema = Schema.Struct({
  id: Schema.String,
  status: Schema.optionalKey(Schema.String),
});

type Snapshot = typeof SnapshotSchema.Type;

const PortSchema = Schema.Struct({
  url: Schema.String,
  token: Schema.optionalKey(Schema.String),
});

const RanSchema = Schema.Struct({
  stdout: Schema.String,
  stderr: Schema.String,
  exitCode: Schema.Number,
});

class InstaboxRefused extends Data.TaggedError("InstaboxRefused")<{
  readonly status?: number;
  readonly code: string;
  readonly retryable: boolean;
  readonly retryAfterSeconds?: number;
  readonly detail: string;
}> {}

export interface InstaboxProviderConfig {
  readonly apiKey: Redacted.Redacted<string>;
  readonly client: HttpClient.HttpClient;
  readonly lifetime: Duration.Duration;
}

function refusedBy(
  { code, message, retryable, retryAfterSeconds }: typeof RefusalSchema.Type,
  status?: number,
): InstaboxRefused {
  const isRateLimited = status === HTTP.TOO_MANY_REQUESTS;
  const isPlanLimited = PLAN_CODES.has(code);

  return new InstaboxRefused({
    ...(status === undefined ? undefined : { status }),
    code,
    retryable: (isRateLimited && !isPlanLimited) || (retryable ?? false),
    ...(isRateLimited && retryAfterSeconds != null && retryAfterSeconds > 0
      ? { retryAfterSeconds }
      : undefined),
    detail: redactedDetail(scrubbedOutput(message ?? code)),
  });
}

function refusedAnswer(status: number, body: string): InstaboxRefused {
  return Option.match(envelopeOf(body), {
    onNone: () =>
      new InstaboxRefused({
        status,
        code: CODE.UNNAMED,
        retryable: status === HTTP.TOO_MANY_REQUESTS || BRIEFLY_DOWN_STATUSES.has(status),
        detail: `Instabox answered ${status}`,
      }),
    onSome: ({ error }) => refusedBy(error, status),
  });
}

const unreachable = () =>
  new InstaboxRefused({
    code: CODE.UNREACHABLE,
    retryable: true,
    detail: "Instabox could not be reached",
  });

const unreadable = () =>
  new InstaboxRefused({
    code: CODE.UNREADABLE,
    retryable: false,
    detail: "Instabox answered in a shape this adapter does not read",
  });

const outlasted = (within: Duration.Duration, retryable = false) =>
  new InstaboxRefused({
    code: CODE.TIMED_OUT,
    retryable,
    detail: `Instabox did not answer within ${Duration.format(within)}`,
  });

const goneAs = (detail: string) =>
  new InstaboxRefused({ code: CODE.NOT_FOUND, retryable: false, detail });

const isGone = ({ code }: InstaboxRefused) => GONE_CODES.has(code);

const isBrieflyDown = ({ status, code }: InstaboxRefused) =>
  code === CODE.UNREACHABLE || (status !== undefined && BRIEFLY_DOWN_STATUSES.has(status));

function errorOf(call: SandboxCall, refusal: InstaboxRefused): SandboxError {
  const { status, code, retryable, retryAfterSeconds, detail } = refusal;

  if (isLocked(status, detail)) {
    return new SandboxUnavailable({ call, retryable: false, locked: true, detail });
  }

  if (isGone(refusal)) return new SandboxGone({ call });

  if (
    code === QUOTA_EXCEEDED ||
    (!retryable && (PLAN_CODES.has(code) || status === HTTP.PAYMENT_REQUIRED))
  ) {
    return new SandboxPlanLimit({ call, code, detail });
  }

  if (!retryable && (status === HTTP.UNAUTHORIZED || status === HTTP.FORBIDDEN)) {
    return new SandboxCredentialRefused({ call, detail });
  }

  return new SandboxUnavailable({
    call,
    ...(retryable ? { retryable } : undefined),
    ...(retryable && status === HTTP.TOO_MANY_REQUESTS ? { rateLimited: true } : undefined),
    ...(retryAfterSeconds === undefined ? undefined : { retryAfterSeconds }),
    detail,
  });
}

function createErrorOf(refusal: InstaboxRefused, { from }: SandboxCreate): SandboxError {
  const call = SANDBOX_CALL.CREATE;
  const { status, code, retryable } = refusal;

  if (code === CODE.NOT_FOUND && "snapshotId" in from) return new SnapshotGone({ call });

  return status === HTTP.CONFLICT && !retryable && !PLAN_CODES.has(code)
    ? new SandboxNameTaken({ call })
    : errorOf(call, refusal);
}

function fileErrorOf(call: SandboxCall, refusal: InstaboxRefused): SandboxError {
  return refusal.code === CODE.PERMISSION_DENIED
    ? new SandboxUnavailable({ call, detail: refusal.detail })
    : errorOf(call, refusal);
}

function firstBytes<E, R>(
  bytes: Stream.Stream<Uint8Array, E, R>,
  most: number,
): Effect.Effect<Uint8Array, E, R> {
  return bytes.pipe(
    Stream.mapAccum(
      () => 0,
      (before, chunk) => {
        const upTo = before + chunk.byteLength;

        return [upTo, [{ chunk, upTo }]] as const;
      },
    ),
    Stream.takeUntil(({ upTo }) => upTo >= most),
    Stream.runCollect,
    Effect.map((kept) =>
      new Uint8Array(Buffer.concat(kept.map(({ chunk }) => chunk))).slice(0, most),
    ),
  );
}

const failedAs =
  (call: SandboxCall) =>
  <A, R>(effect: Effect.Effect<A, InstaboxRefused, R>): Effect.Effect<A, SandboxError, R> =>
    Effect.mapError(effect, (refusal) => errorOf(call, refusal));

const statusOf = ({ state }: Machine) => STATUS_OF_STATE.get(state);

const isUp = (machine: Machine) => UP_STATUSES.has(statusOf(machine));

const runningOf = ({ createdAt }: Machine) => String(Date.parse(createdAt));

function describedOf(machine: Machine) {
  return {
    name: machine.id,
    status: statusOf(machine),
    createdAt: Date.parse(machine.createdAt),
    vcpus: machine.spec.vcpus,
    ...(machine.archiveAt == null ? undefined : { endsBy: Date.parse(machine.archiveAt) }),
  };
}

const openedOf = (machine: Machine): OpenedSandbox => ({
  ...describedOf(machine),
  running: runningOf(machine),
});

const listedOf = (machine: Machine): ListedSandbox =>
  isUp(machine) ? openedOf(machine) : describedOf(machine);

function clampedSeconds(
  duration: Duration.Duration,
  { LEAST, MOST }: { readonly LEAST: number; readonly MOST: number },
): number {
  return Math.min(Math.max(Math.ceil(Duration.toSeconds(duration)), LEAST), MOST);
}

function createBody(ask: SandboxCreate, standing: Duration.Duration) {
  const lifetime = ask.lifetime ?? standing;

  return {
    name: ask.label,
    ...("snapshotId" in ask.from ? { snapshotId: ask.from.snapshotId } : undefined),
    metadata: ask.tags,
    ...(Object.keys(ask.env).length === 0 ? undefined : { env: ask.env }),
    vault: false,
    autoSuspendAfterSeconds: NEVER_IDLE_SECONDS,
    ...(Duration.isFinite(lifetime)
      ? { archiveSeconds: clampedSeconds(lifetime, ARCHIVE_SECONDS) }
      : undefined),
  };
}

function runBody({ command, args, cwd, env, within = BOUND.RUN }: CommandAsk) {
  return {
    cmd: commandLine([command, ...args]),
    ...(cwd === undefined ? undefined : { cwd }),
    ...(env === undefined ? undefined : { envs: env }),
    timeoutSeconds: clampedSeconds(within, EXEC_SECONDS),
  };
}

type InstaboxBody = Readonly<Record<string, Schema.Json | undefined>>;

const machinePath = (name: string, rest = "") => `/v1/machines/${encodeURIComponent(name)}${rest}`;

const absolutePath = (path: string) => posix.resolve(HOME, path);

const octal = (mode: number) => (mode & MODE_BITS).toString(8).padStart(4, "0");

const changing = (request: HttpClientRequest.HttpClientRequest) =>
  HttpClientRequest.setHeader(request, HEADER.IDEMPOTENCY_KEY, randomUUID());

const posted = (path: string, body: InstaboxBody = {}) =>
  HttpClientRequest.post(path).pipe(HttpClientRequest.bodyJsonUnsafe(body), changing);

export function instaboxProvider({
  apiKey,
  client,
  lifetime,
}: InstaboxProviderConfig): SandboxProvider {
  const authorized = client.pipe(
    HttpClient.mapRequest((request) =>
      request.pipe(
        HttpClientRequest.prependUrl(API_URL),
        HttpClientRequest.setHeader(HEADER.API_KEY, Redacted.value(apiKey)),
      ),
    ),
  );

  const answered = <A>(
    request: HttpClientRequest.HttpClientRequest,
    read: (response: HttpClientResponse.HttpClientResponse) => Effect.Effect<A, InstaboxRefused>,
    within: Duration.Duration,
  ): Effect.Effect<A, InstaboxRefused> =>
    authorized.execute(request).pipe(
      Effect.mapError(unreachable),
      Effect.flatMap((response) =>
        response.status >= 200 && response.status < 300
          ? read(response)
          : response.text.pipe(
              Effect.orElseSucceed(() => ""),
              Effect.flatMap((body) => Effect.fail(refusedAnswer(response.status, body))),
            ),
      ),
      Effect.timeoutOrElse({
        duration: within,
        orElse: () => Effect.fail(outlasted(within)),
      }),
      Effect.provideService(HttpClient.TracerDisabledWhen, () => true),
    );

  const sent = <A>(
    request: HttpClientRequest.HttpClientRequest,
    read: (response: HttpClientResponse.HttpClientResponse) => Effect.Effect<A, InstaboxRefused>,
    within: Duration.Duration = BOUND.REQUEST,
  ): Effect.Effect<A, InstaboxRefused> =>
    Effect.retry(answered(request, read, within), {
      while: isBrieflyDown,
      times: RETRIED.TIMES,
      schedule: RETRIED.SCHEDULE,
    });

  const bodyAs = <S extends Schema.ConstraintDecoder<unknown>>(schema: S) => {
    const decoded = HttpClientResponse.schemaBodyJson(schema);

    return (
      response: HttpClientResponse.HttpClientResponse,
    ): Effect.Effect<S["Type"], InstaboxRefused> => Effect.mapError(decoded(response), unreadable);
  };

  const machineOf = (name: string): Effect.Effect<Machine, InstaboxRefused> =>
    Effect.flatMap(
      sent(HttpClientRequest.get(machinePath(name)), bodyAs(MachineSchema)),
      (machine) =>
        DEPARTED_STATES.has(machine.state)
          ? Effect.fail(goneAs("the sandbox is being deleted"))
          : Effect.succeed(machine),
    );

  const settledOperation = (operationId: string): Effect.Effect<Operation, InstaboxRefused> =>
    sent(
      HttpClientRequest.get(`/v1/operations/${encodeURIComponent(operationId)}`),
      bodyAs(OperationSchema),
    ).pipe(
      Effect.repeat({
        schedule: POLLED,
        until: ({ state }: Operation) =>
          state === OPERATION_STATE.SUCCEEDED || state === OPERATION_STATE.FAILED,
      }),
      Effect.timeoutOrElse({
        duration: BOUND.OPERATION,
        orElse: () => Effect.fail(outlasted(BOUND.OPERATION)),
      }),
    );

  const ended = (operationId: string): Effect.Effect<void, InstaboxRefused> =>
    Effect.flatMap(settledOperation(operationId), ({ state, error }) =>
      state === OPERATION_STATE.SUCCEEDED
        ? Effect.void
        : Effect.fail(refusedBy(error ?? { code: "operation_failed" })),
    );

  const operated = (request: () => HttpClientRequest.HttpClientRequest) =>
    Effect.suspend(() => sent(request(), bodyAs(OperationSchema))).pipe(
      Effect.flatMap(({ id }) => ended(id)),
    );

  const settled = (name: string) =>
    Effect.gen(function* () {
      const machine = yield* machineOf(name);

      if (machine.operationId == null) return machine;
      yield* settledOperation(machine.operationId);

      return yield* machineOf(name);
    });

  const reached = (target: SandboxTarget) =>
    Effect.gen(function* () {
      const machine = yield* settled(sandboxNameOf(target));

      if (!isUp(machine)) return yield* goneAs("the sandbox is not running");

      if (!Predicate.isString(target) && target.running !== runningOf(machine)) {
        return yield* goneAs("the sandbox started again");
      }

      return machine.id;
    });

  const destroyed = (name: string) =>
    operated(() =>
      HttpClientRequest.delete(machinePath(name)).pipe(
        HttpClientRequest.setHeader(HEADER.CONFIRM_DELETE, name),
        changing,
      ),
    ).pipe(Effect.catchIf(isGone, () => Effect.void));

  const unmade = (name: string) =>
    Effect.interruptible(destroyed(name)).pipe(
      Effect.timeoutOrElse({
        duration: BOUND.UNMADE,
        orElse: () => Effect.fail(outlasted(BOUND.UNMADE)),
      }),
      Effect.tapError(({ detail }) =>
        Effect.logWarning(`the sandbox ${name} a failed create made still stands: ${detail}`),
      ),
      Effect.isSuccess,
    );

  const requested = (ask: SandboxCreate) =>
    Effect.suspend(() => {
      const request = posted("/v1/machines", createBody(ask, lifetime));

      return Effect.retry(sent(request, bodyAs(OperationSchema)), {
        while: ({ code }) => code === CODE.TIMED_OUT,
        times: 1,
      });
    });

  const created = (ask: SandboxCreate): Effect.Effect<OpenedSandbox, SandboxError> =>
    Effect.uninterruptibleMask((restore) =>
      Effect.gen(function* () {
        if (ask.volumes !== undefined && ask.volumes.length > 0) {
          return yield* new SandboxUnsupported({
            call: SANDBOX_CALL.CREATE,
            capability: SANDBOX_CAPABILITY.VOLUMES,
            provider: SANDBOX_PROVIDER.INSTABOX,
          });
        }

        const requesting = yield* Effect.forkDetach(Effect.interruptible(requested(ask)));

        const { id, machineId } = yield* restore(Fiber.join(requesting)).pipe(
          Effect.onInterrupt(() =>
            Effect.ignore(Effect.flatMap(Fiber.join(requesting), (made) => unmade(made.machineId))),
          ),
          Effect.mapError((refusal) => createErrorOf(refusal, ask)),
        );

        return yield* restore(Effect.andThen(ended(id), machineOf(machineId))).pipe(
          Effect.map(openedOf),
          Effect.onInterrupt(() => unmade(machineId)),
          Effect.catch((refusal) =>
            Effect.flatMap(unmade(machineId), (gone) => {
              const cause = createErrorOf(refusal, ask);

              return Effect.fail(
                gone
                  ? cause
                  : new SandboxLeftBehind({
                      call: SANDBOX_CALL.CREATE,
                      provider: SANDBOX_PROVIDER.INSTABOX,
                      instanceId: machineId,
                      cause,
                    }),
              );
            }),
          ),
        );
      }),
    );

  const keptAwake = (machine: Machine) =>
    (machine.autoSuspendAfterSeconds ?? NEVER_IDLE_SECONDS) === NEVER_IDLE_SECONDS
      ? Effect.void
      : Effect.suspend(() =>
          sent(
            HttpClientRequest.patch(machinePath(machine.id)).pipe(
              HttpClientRequest.bodyJsonUnsafe({ autoSuspendAfterSeconds: NEVER_IDLE_SECONDS }),
              changing,
            ),
            bodyAs(MachineSchema),
          ),
        ).pipe(
          Effect.catch(({ code }) =>
            Effect.logWarning(`a started Instabox sandbox kept its idle pause: ${code}`),
          ),
        );

  const started = (name: string) =>
    Effect.gen(function* () {
      const machine = yield* settled(name);

      if (isUp(machine)) return openedOf(machine);

      if (statusOf(machine) === SANDBOX_STATUS.FAILED) return undefined;
      const action = machine.state === STATE.SUSPENDED ? "/resume" : "/start";
      yield* operated(() => posted(machinePath(machine.id, action)));
      const awake = yield* machineOf(machine.id);
      yield* keptAwake(awake);

      return openedOf(awake);
    }).pipe(Effect.catchIf(isGone, () => Effect.succeed(undefined)));

  const saved = (snapshotId: string) =>
    sent(
      HttpClientRequest.get(`/v1/snapshots/${encodeURIComponent(snapshotId)}`),
      bodyAs(SnapshotSchema),
    ).pipe(
      Effect.repeat({
        schedule: POLLED,
        until: ({ status }: Snapshot) => status !== SNAPSHOT_STATUS.PENDING,
      }),
      Effect.timeoutOrElse({
        duration: BOUND.OPERATION,
        orElse: () => Effect.fail(outlasted(BOUND.OPERATION)),
      }),
      Effect.flatMap(({ status = SNAPSHOT_STATUS.READY }) =>
        status === SNAPSHOT_STATUS.READY
          ? Effect.void
          : Effect.fail(
              refusedBy({ code: "snapshot_failed", message: `the snapshot is ${status}` }),
            ),
      ),
    );

  const snapshotted = (target: SandboxTarget) =>
    Effect.gen(function* () {
      const id = yield* reached(target);

      const taken = yield* sent(
        posted(machinePath(id, "/snapshots"), { name: `snapshot-${randomUUID()}` }),
        bodyAs(SnapshotSchema),
      );

      yield* saved(taken.id);

      return { id: taken.id, expiresAt: undefined };
    });

  const wrote = (target: SandboxTarget, files: readonly SandboxFile[]) =>
    Effect.gen(function* () {
      const id = yield* reached(target);
      const lastOfEachPath = new Map(files.map((file) => [absolutePath(file.path), file]));

      yield* Effect.forEach(
        lastOfEachPath,
        ([path, { contents, mode }]) =>
          sent(
            HttpClientRequest.put(machinePath(id, "/files")).pipe(
              HttpClientRequest.setUrlParams({ path, mode: octal(mode), parents: "true" }),
              HttpClientRequest.bodyUint8Array(contents),
            ),
            () => Effect.void,
            BOUND.FILES,
          ),
        { concurrency: FILES_AT_ONCE, discard: true },
      );
    });

  const read = (target: SandboxTarget, path: string, maxBytes: number) =>
    Effect.gen(function* () {
      const id = yield* reached(target);

      return yield* sent(
        HttpClientRequest.get(machinePath(id, "/files/content")).pipe(
          HttpClientRequest.setUrlParams({ path: absolutePath(path) }),
        ),
        (response) => Effect.mapError(firstBytes(response.stream, maxBytes), unreachable),
        BOUND.FILES,
      ).pipe(
        Effect.catchIf(
          ({ code }) => code === CODE.NOT_FOUND,
          () => Effect.succeed(undefined),
        ),
      );
    });

  const ran = (target: SandboxTarget, ask: CommandAsk) =>
    Effect.gen(function* () {
      const id = yield* reached(target);
      const body = runBody(ask);

      return yield* answered(
        HttpClientRequest.post(machinePath(id, "/exec")).pipe(
          HttpClientRequest.bodyJsonUnsafe(body),
        ),
        bodyAs(RanSchema),
        Duration.sum(Duration.seconds(body.timeoutSeconds), BOUND.RUN_GRACE),
      );
    });

  const routed = (target: SandboxTarget, port: number) =>
    Effect.gen(function* () {
      const id = yield* reached(target);

      const { url, token } = yield* sent(
        posted(machinePath(id, "/ports"), { port, access: "private", rotateToken: true }),
        bodyAs(PortSchema),
      );

      if (token === undefined || token === "") return yield* unreadable();

      return { port, url, token: Redacted.make(token) };
    });

  return {
    name: SANDBOX_PROVIDER.INSTABOX,
    create: created,
    find: (name) =>
      machineOf(name).pipe(
        Effect.map(listedOf),
        Effect.timeoutOrElse({
          duration: BOUND.FIND,
          orElse: () => Effect.fail(outlasted(BOUND.FIND, true)),
        }),
        Effect.catchIf(isGone, () => Effect.succeed(undefined)),
        failedAs(SANDBOX_CALL.GET),
      ),
    start: (name) => failedAs(SANDBOX_CALL.RESUME)(started(name)),
    stop: (target) =>
      reached(target).pipe(
        Effect.flatMap((id) => operated(() => posted(machinePath(id, "/suspend")))),
        failedAs(SANDBOX_CALL.PAUSE),
      ),
    destroy: (name) => failedAs(SANDBOX_CALL.DELETE)(destroyed(name)),
    run: (target, ask) => failedAs(SANDBOX_CALL.CMD)(ran(target, ask)),
    writeFiles: (target, files) =>
      Effect.mapError(wrote(target, files), (refusal) =>
        fileErrorOf(SANDBOX_CALL.FS_WRITE, refusal),
      ),
    readFile: (target, path, maxBytes) =>
      Effect.mapError(read(target, path, maxBytes), (refusal) =>
        fileErrorOf(SANDBOX_CALL.FS_READ, refusal),
      ),
    openPort: (target, port) => failedAs(SANDBOX_CALL.ROUTE)(routed(target, port)),
    snapshot: (target) => failedAs(SANDBOX_CALL.SNAPSHOT)(snapshotted(target)),
  };
}
