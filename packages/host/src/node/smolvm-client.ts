import { request } from "node:http";
import { Data, Duration, Effect, Option, Predicate, Schema } from "effect";

const SMOLVM_API = "/api";

const SMOLVM_PATH = {
  HEALTH: "/health",
  CAPACITY: "/capacity",
  DRAIN: "/drain",
  MACHINES: `${SMOLVM_API}/v1/machines`,
} as const;

const HTTP_METHOD = {
  GET: "GET",
  POST: "POST",
  PUT: "PUT",
  DELETE: "DELETE",
} as const;

const SMOLVM_DEADLINE = {
  CALL: Duration.minutes(2),
  DRAIN: Duration.minutes(5),
  EXEC_MARGIN: Duration.seconds(30),
  ADVISORY: Duration.seconds(5),
} as const;

type HttpMethod = (typeof HTTP_METHOD)[keyof typeof HTTP_METHOD];

const HTTP = {
  OK: 200,
  CREATED: 201,
  NO_CONTENT: 204,
  NOT_FOUND: 404,
  CONFLICT: 409,
} as const;

const OCTAL = 8;

export const SMOLVM_MACHINE_STATE = {
  CREATED: "created",
  RUNNING: "running",
  STOPPED: "stopped",
  PAUSING: "pausing",
  PAUSED: "paused",
} as const;

export const SMOLVM_EXEC_STATE = {
  STARTING: "starting",
  RUNNING: "running",
  EXITED: "exited",
} as const;

const SmolvmHealthSchema = Schema.Struct({
  status: Schema.String,
  version: Schema.String,
});

type SmolvmHealth = typeof SmolvmHealthSchema.Type;

const SmolvmCapacitySchema = Schema.Struct({
  boot_id: Schema.String.check(Schema.isMinLength(1)),
  host_memory_available_mb: Schema.optionalKey(Schema.Int),
});

const SmolvmRuntimeSchema = Schema.Struct({
  pid: Schema.Int,
  startTime: Schema.Number,
});

const SmolvmEgressRuleReadSchema = Schema.Struct({
  transport: Schema.optionalKey(Schema.String),
  cidr: Schema.optionalKey(Schema.String),
  ports: Schema.optionalKey(Schema.Struct({ start: Schema.Int, end: Schema.Int })),
  action: Schema.String,
});

const SmolvmMachineSchema = Schema.Struct({
  name: Schema.String,
  state: Schema.String,
  runtime: Schema.optionalKey(SmolvmRuntimeSchema),
  egressRules: Schema.optionalKey(Schema.Array(SmolvmEgressRuleReadSchema)),
});

export type SmolvmMachine = typeof SmolvmMachineSchema.Type;

const SmolvmMachinesSchema = Schema.Struct({
  machines: Schema.Array(Schema.Struct({ name: Schema.String })),
});

const SmolvmExecSummarySchema = Schema.Struct({
  execId: Schema.String,
  state: Schema.String,
});

export type SmolvmExecSummary = typeof SmolvmExecSummarySchema.Type;

const SmolvmExecSummariesSchema = Schema.Struct({ execs: Schema.Array(SmolvmExecSummarySchema) });

const SmolvmExecSchema = Schema.Struct({
  exitCode: Schema.Int,
  stdout: Schema.String,
  stderr: Schema.String,
});

export type SmolvmExec = typeof SmolvmExecSchema.Type;

export const SMOLVM_STREAM = {
  STDOUT: "stdout",
  STDERR: "stderr",
} as const;

const SmolvmOutputChunkSchema = Schema.Struct({
  stream: Schema.String,
  offset: Schema.Int,
  data: Schema.String,
});

const SmolvmExecSessionSchema = Schema.Struct({
  done: Schema.Boolean,
  exitCode: Schema.optionalKey(Schema.NullOr(Schema.Int)),
  error: Schema.optionalKey(Schema.NullOr(Schema.String)),
  next: Schema.Int,
  output: Schema.Array(SmolvmOutputChunkSchema),
});

export type SmolvmExecSession = typeof SmolvmExecSessionSchema.Type;

const SmolvmErrorSchema = Schema.Struct({ error: Schema.String });

const decodeHealth = Schema.decodeUnknownEffect(Schema.fromJsonString(SmolvmHealthSchema));
const decodeCapacity = Schema.decodeUnknownEffect(Schema.fromJsonString(SmolvmCapacitySchema));
const decodeMachines = Schema.decodeUnknownEffect(Schema.fromJsonString(SmolvmMachinesSchema));
const decodeMachine = Schema.decodeUnknownEffect(Schema.fromJsonString(SmolvmMachineSchema));
const decodeExec = Schema.decodeUnknownEffect(Schema.fromJsonString(SmolvmExecSchema));

const decodeExecSummaries = Schema.decodeUnknownEffect(
  Schema.fromJsonString(SmolvmExecSummariesSchema),
);

const decodeStdinApplied = Schema.decodeUnknownEffect(
  Schema.fromJsonString(Schema.Struct({ stdinApplied: Schema.Int })),
);

const decodeExecSession = Schema.decodeUnknownEffect(
  Schema.fromJsonString(SmolvmExecSessionSchema),
);

const decodeError = Schema.decodeUnknownOption(Schema.fromJsonString(SmolvmErrorSchema));

class SmolvmUnanswered extends Data.TaggedError("SmolvmUnanswered")<{
  readonly cause: unknown;
}> {}

class SmolvmRefused extends Data.TaggedError("SmolvmRefused")<{
  readonly status: number;
  readonly error: string;
}> {}

export type SmolvmFailure = SmolvmUnanswered | SmolvmRefused;

interface SmolvmAnswer {
  readonly status: number;
  readonly body: string;
}

export const SMOLVM_EGRESS_ACTION = {
  DENY: "deny",
} as const;

export interface SmolvmEgressRule {
  readonly cidr: string;
  readonly action: (typeof SMOLVM_EGRESS_ACTION)[keyof typeof SMOLVM_EGRESS_ACTION];
}

export interface SmolvmCreate {
  readonly name: string;
  readonly image?: string;
  readonly cpus: number;
  readonly memoryMb: number;
  readonly network: boolean;
  readonly env: Readonly<Record<string, string>>;
  readonly egressRules: readonly SmolvmEgressRule[];
  readonly storageGb: number;
  readonly overlayGb: number;
  readonly diskVolumes: readonly string[];
  readonly guestSubnet: string;
}

export interface SmolvmExecAsk {
  readonly command: readonly string[];
  readonly user?: string | undefined;
  readonly env?: Readonly<Record<string, string>> | undefined;
  readonly cwd?: string | undefined;
  readonly timeoutSeconds?: number | undefined;
}

export interface SmolvmExecSessionAsk extends SmolvmExecAsk {
  readonly execId: string;
}

interface SmolvmStdinFrame {
  readonly seq: number;
  readonly data: string;
}

export interface SmolvmFileWrite {
  readonly path: string;
  readonly contents: Uint8Array;
  readonly mode: number;
  readonly uid: number;
  readonly gid: number;
}

interface SmolvmExecSessionBody extends SmolvmExecSessionAsk {
  readonly interactive: boolean;
  readonly tty: boolean;
}

type SmolvmBody =
  | SmolvmCreate
  | SmolvmExecAsk
  | SmolvmExecSessionBody
  | SmolvmStdinFrame
  | Uint8Array;

const payloadOf = (body: SmolvmBody | undefined) => {
  if (body === undefined) return undefined;

  if (body instanceof Uint8Array) {
    return { bytes: body, type: "application/octet-stream" };
  }

  return { bytes: Buffer.from(JSON.stringify(body)), type: "application/json" };
};

const sent = (socket: string, method: HttpMethod, path: string, body?: SmolvmBody) =>
  Effect.callback<SmolvmAnswer, SmolvmUnanswered>((resume, signal) => {
    const payload = payloadOf(body);

    const headers =
      payload === undefined
        ? undefined
        : { "content-type": payload.type, "content-length": payload.bytes.byteLength };

    const asked = request({ socketPath: socket, path, method, headers, signal }, (response) => {
      const chunks: Buffer[] = [];
      response.on("data", (chunk: Buffer) => chunks.push(chunk));
      response.on("error", (cause) => resume(Effect.fail(new SmolvmUnanswered({ cause }))));
      response.on("end", () =>
        resume(
          Effect.succeed({
            status: response.statusCode ?? 0,
            body: Buffer.concat(chunks).toString("utf8"),
          }),
        ),
      );
    });

    asked.on("error", (cause) => resume(Effect.fail(new SmolvmUnanswered({ cause }))));
    asked.end(payload?.bytes);
  });

interface SmolvmCall {
  readonly method: HttpMethod;
  readonly path: string;
  readonly body?: SmolvmBody;
  readonly deadline?: Duration.Duration;
}

const called = (socket: string, call: SmolvmCall) => {
  const deadline = call.deadline ?? SMOLVM_DEADLINE.CALL;

  return Effect.timeoutOrElse(sent(socket, call.method, call.path, call.body), {
    duration: deadline,
    orElse: () =>
      Effect.fail(new SmolvmUnanswered({ cause: `no answer within ${Duration.format(deadline)}` })),
  });
};

export const smolvmNameTaken = (failure: SmolvmFailure): boolean =>
  Predicate.isTagged(failure, "SmolvmRefused") && failure.status === HTTP.CONFLICT;

export const smolvmRefused = (failure: SmolvmFailure): boolean =>
  Predicate.isTagged(failure, "SmolvmRefused");

const refusedBy = (answer: SmolvmAnswer) =>
  new SmolvmRefused({
    status: answer.status,
    error: Option.match(decodeError(answer.body), {
      onNone: () => `smolvm answered ${answer.status}`,
      onSome: (refusal) => refusal.error,
    }),
  });

const okBody = (socket: string, call: SmolvmCall) =>
  Effect.flatMap(called(socket, call), (answer) =>
    answer.status === HTTP.OK ? Effect.succeed(answer.body) : Effect.fail(refusedBy(answer)),
  );

const read =
  <A>(decode: (body: string) => Effect.Effect<A, unknown>) =>
  (body: string) =>
    Effect.mapError(decode(body), (cause) => new SmolvmUnanswered({ cause }));

const machinePath = (name: string, action?: string) =>
  `${SMOLVM_PATH.MACHINES}/${encodeURIComponent(name)}${action === undefined ? "" : `/${action}`}`;

const execPath = (name: string, execId: string, action?: string) =>
  machinePath(
    name,
    `execs/${encodeURIComponent(execId)}${action === undefined ? "" : `/${action}`}`,
  );

const filePath = (name: string, file: SmolvmFileWrite) => {
  const query = new URLSearchParams({
    mode: file.mode.toString(OCTAL).padStart(4, "0"),
    uid: String(file.uid),
    gid: String(file.gid),
  });

  const inVm = file.path.split("/").filter(Boolean).map(encodeURIComponent).join("/");

  return `${machinePath(name, `files/${inVm}`)}?${query.toString()}`;
};

const execBody = (ask: SmolvmExecAsk) => ({
  command: ask.command,
  autoStart: false,
  ...(ask.user === undefined ? undefined : { user: ask.user }),
  ...(ask.env === undefined ? undefined : { env: ask.env }),
  ...(ask.cwd === undefined ? undefined : { cwd: ask.cwd }),
  ...(ask.timeoutSeconds === undefined ? undefined : { timeoutSeconds: ask.timeoutSeconds }),
});

export const smolvmHealth = (socket: string): Effect.Effect<SmolvmHealth, SmolvmFailure> =>
  Effect.flatMap(
    okBody(socket, { method: HTTP_METHOD.GET, path: SMOLVM_PATH.HEALTH }),
    read(decodeHealth),
  );

export const smolvmBootId = (socket: string): Effect.Effect<string, SmolvmFailure> =>
  Effect.flatMap(okBody(socket, { method: HTTP_METHOD.GET, path: SMOLVM_PATH.CAPACITY }), (body) =>
    Effect.map(read(decodeCapacity)(body), (capacity) => capacity.boot_id),
  );

export const smolvmHostMemoryAvailableMb = (
  socket: string,
): Effect.Effect<number | undefined, SmolvmFailure> =>
  Effect.flatMap(
    okBody(socket, {
      method: HTTP_METHOD.GET,
      path: SMOLVM_PATH.CAPACITY,
      deadline: SMOLVM_DEADLINE.ADVISORY,
    }),
    (body) =>
      Effect.map(read(decodeCapacity)(body), (capacity) => capacity.host_memory_available_mb),
  );

export const smolvmDrain = (socket: string): Effect.Effect<void, SmolvmFailure> =>
  Effect.asVoid(
    okBody(socket, {
      method: HTTP_METHOD.POST,
      path: SMOLVM_PATH.DRAIN,
      deadline: SMOLVM_DEADLINE.DRAIN,
    }),
  );

export const smolvmMachineNames = (
  socket: string,
): Effect.Effect<readonly string[], SmolvmFailure> =>
  Effect.flatMap(okBody(socket, { method: HTTP_METHOD.GET, path: SMOLVM_PATH.MACHINES }), (body) =>
    Effect.map(read(decodeMachines)(body), ({ machines }) =>
      machines.map((machine) => machine.name),
    ),
  );

export const smolvmMachine = (
  socket: string,
  name: string,
): Effect.Effect<SmolvmMachine | undefined, SmolvmFailure> =>
  Effect.flatMap(
    called(socket, { method: HTTP_METHOD.GET, path: machinePath(name) }),
    (answer): Effect.Effect<SmolvmMachine | undefined, SmolvmFailure> => {
      if (answer.status === HTTP.NOT_FOUND) return Effect.succeed(undefined);

      return answer.status === HTTP.OK
        ? read(decodeMachine)(answer.body)
        : Effect.fail(refusedBy(answer));
    },
  );

export const smolvmCreate = (
  socket: string,
  create: SmolvmCreate,
): Effect.Effect<void, SmolvmFailure> =>
  Effect.flatMap(sent(socket, HTTP_METHOD.POST, SMOLVM_PATH.MACHINES, create), (answer) =>
    answer.status === HTTP.OK ? Effect.void : Effect.fail(refusedBy(answer)),
  );

export const smolvmStart = (
  socket: string,
  name: string,
): Effect.Effect<SmolvmMachine | undefined, SmolvmFailure> =>
  Effect.flatMap(
    called(socket, { method: HTTP_METHOD.POST, path: machinePath(name, "start") }),
    (answer): Effect.Effect<SmolvmMachine | undefined, SmolvmFailure> => {
      if (answer.status === HTTP.NOT_FOUND) return Effect.succeed(undefined);

      return answer.status === HTTP.OK
        ? read(decodeMachine)(answer.body)
        : Effect.fail(refusedBy(answer));
    },
  );

export const SMOLVM_ACTED = {
  DONE: "done",
  MISSING: "missing",
} as const;

export type SmolvmActed = (typeof SMOLVM_ACTED)[keyof typeof SMOLVM_ACTED];

const actedOn = (socket: string, name: string, action: "stop" | "pause") =>
  Effect.flatMap(
    called(socket, { method: HTTP_METHOD.POST, path: machinePath(name, action) }),
    (answer): Effect.Effect<SmolvmActed, SmolvmFailure> => {
      if (answer.status === HTTP.NOT_FOUND) return Effect.succeed(SMOLVM_ACTED.MISSING);

      return answer.status === HTTP.OK
        ? Effect.succeed(SMOLVM_ACTED.DONE)
        : Effect.fail(refusedBy(answer));
    },
  );

export const smolvmStop = (
  socket: string,
  name: string,
): Effect.Effect<SmolvmActed, SmolvmFailure> => actedOn(socket, name, "stop");

export const smolvmPause = (
  socket: string,
  name: string,
): Effect.Effect<SmolvmActed, SmolvmFailure> => actedOn(socket, name, "pause");

export const smolvmGaveUpPause = (
  socket: string,
  name: string,
): Effect.Effect<boolean, SmolvmFailure> =>
  Effect.flatMap(
    called(socket, { method: HTTP_METHOD.POST, path: machinePath(name, "stop") }),
    (answer) => {
      if (answer.status === HTTP.CONFLICT) return Effect.succeed(false);

      return answer.status === HTTP.OK ? Effect.succeed(true) : Effect.fail(refusedBy(answer));
    },
  );

export const SMOLVM_RESUMED = {
  RESUMED: "resumed",
  CONFLICT: "conflict",
  MISSING: "missing",
} as const;

export type SmolvmResumed =
  | { readonly kind: typeof SMOLVM_RESUMED.RESUMED; readonly machine: SmolvmMachine }
  | { readonly kind: typeof SMOLVM_RESUMED.CONFLICT }
  | { readonly kind: typeof SMOLVM_RESUMED.MISSING };

export const smolvmResume = (
  socket: string,
  name: string,
): Effect.Effect<SmolvmResumed, SmolvmFailure> =>
  Effect.flatMap(
    called(socket, { method: HTTP_METHOD.POST, path: machinePath(name, "resume") }),
    (answer): Effect.Effect<SmolvmResumed, SmolvmFailure> => {
      if (answer.status === HTTP.CONFLICT) return Effect.succeed({ kind: SMOLVM_RESUMED.CONFLICT });

      if (answer.status === HTTP.NOT_FOUND) return Effect.succeed({ kind: SMOLVM_RESUMED.MISSING });

      return answer.status === HTTP.OK
        ? Effect.map(read(decodeMachine)(answer.body), (machine) => ({
            kind: SMOLVM_RESUMED.RESUMED,
            machine,
          }))
        : Effect.fail(refusedBy(answer));
    },
  );

const deleted = (socket: string, name: string, force: boolean) =>
  called(socket, {
    method: HTTP_METHOD.DELETE,
    path: force ? `${machinePath(name)}?force=true` : machinePath(name),
  });

const goneOrRefused = (answer: SmolvmAnswer): Effect.Effect<void, SmolvmFailure> =>
  answer.status === HTTP.OK || answer.status === HTTP.NOT_FOUND
    ? Effect.void
    : Effect.fail(refusedBy(answer));

export const smolvmDelete = (socket: string, name: string): Effect.Effect<void, SmolvmFailure> =>
  Effect.flatMap(deleted(socket, name, false), goneOrRefused);

export const smolvmDeleteForcedOnConflict = (
  socket: string,
  name: string,
): Effect.Effect<void, SmolvmFailure> =>
  Effect.flatMap(deleted(socket, name, false), (plain) =>
    plain.status === HTTP.CONFLICT
      ? Effect.flatMap(deleted(socket, name, true), goneOrRefused)
      : goneOrRefused(plain),
  );

export const smolvmExec = (
  socket: string,
  name: string,
  ask: SmolvmExecAsk,
): Effect.Effect<SmolvmExec, SmolvmFailure> =>
  Effect.flatMap(
    okBody(socket, {
      method: HTTP_METHOD.POST,
      path: machinePath(name, "exec"),
      body: execBody(ask),
      ...(ask.timeoutSeconds === undefined
        ? undefined
        : {
            deadline: Duration.sum(
              Duration.seconds(ask.timeoutSeconds),
              SMOLVM_DEADLINE.EXEC_MARGIN,
            ),
          }),
    }),
    read(decodeExec),
  );

export const smolvmExecSessionStart = (
  socket: string,
  name: string,
  ask: SmolvmExecSessionAsk,
): Effect.Effect<void, SmolvmFailure> =>
  Effect.flatMap(
    called(socket, {
      method: HTTP_METHOD.POST,
      path: machinePath(name, "execs"),
      body: { ...execBody(ask), execId: ask.execId, interactive: true, tty: false },
    }),
    (answer) =>
      answer.status === HTTP.OK || answer.status === HTTP.CREATED
        ? Effect.void
        : Effect.fail(refusedBy(answer)),
  );

export const smolvmExecSessions = (
  socket: string,
  name: string,
): Effect.Effect<readonly SmolvmExecSummary[], SmolvmFailure> =>
  okBody(socket, { method: HTTP_METHOD.GET, path: machinePath(name, "execs") }).pipe(
    Effect.flatMap(read(decodeExecSummaries)),
    Effect.map((listed) => listed.execs),
  );

export const smolvmExecSessionRead = (
  socket: string,
  name: string,
  execId: string,
  from: { readonly after: number; readonly waitSeconds: number },
): Effect.Effect<SmolvmExecSession | undefined, SmolvmFailure> =>
  Effect.flatMap(
    called(socket, {
      method: HTTP_METHOD.GET,
      path: `${execPath(name, execId)}?after=${from.after}&wait=${from.waitSeconds}`,
    }),
    (answer): Effect.Effect<SmolvmExecSession | undefined, SmolvmFailure> => {
      if (answer.status === HTTP.NOT_FOUND) return Effect.succeed(undefined);

      return answer.status === HTTP.OK
        ? Effect.mapError(
            decodeExecSession(answer.body),
            (cause) => new SmolvmUnanswered({ cause }),
          )
        : Effect.fail(refusedBy(answer));
    },
  );

export const smolvmExecSessionStdin = (
  socket: string,
  name: string,
  execId: string,
  frame: { readonly seq: number; readonly data: Uint8Array },
): Effect.Effect<number, SmolvmFailure> =>
  okBody(socket, {
    method: HTTP_METHOD.POST,
    path: execPath(name, execId, "stdin"),
    body: { seq: frame.seq, data: Buffer.from(frame.data).toString("base64") },
  }).pipe(
    Effect.flatMap(read(decodeStdinApplied)),
    Effect.map((applied) => applied.stdinApplied),
  );

export const smolvmExecSessionKill = (
  socket: string,
  name: string,
  execId: string,
): Effect.Effect<void, SmolvmFailure> =>
  Effect.flatMap(
    called(socket, { method: HTTP_METHOD.DELETE, path: execPath(name, execId) }),
    (answer) =>
      answer.status === HTTP.NO_CONTENT ||
      answer.status === HTTP.OK ||
      answer.status === HTTP.NOT_FOUND
        ? Effect.void
        : Effect.fail(refusedBy(answer)),
  );

export const smolvmFileWrite = (
  socket: string,
  name: string,
  file: SmolvmFileWrite,
): Effect.Effect<void, SmolvmFailure> =>
  Effect.asVoid(
    okBody(socket, { method: HTTP_METHOD.PUT, path: filePath(name, file), body: file.contents }),
  );
