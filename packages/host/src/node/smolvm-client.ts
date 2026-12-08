import { request } from "node:http";
import { Data, Effect, Option, Schema } from "effect";

const SMOLVM_API = "/api";

const SMOLVM_PATH = {
  HEALTH: "/health",
  MACHINES: `${SMOLVM_API}/v1/machines`,
} as const;

const HTTP_METHOD = {
  GET: "GET",
  POST: "POST",
  PUT: "PUT",
  DELETE: "DELETE",
} as const;

type HttpMethod = (typeof HTTP_METHOD)[keyof typeof HTTP_METHOD];

const HTTP = {
  OK: 200,
  CREATED: 201,
  NO_CONTENT: 204,
  NOT_FOUND: 404,
} as const;

const OCTAL = 8;

export const SMOLVM_MACHINE_STATE = {
  CREATED: "created",
  RUNNING: "running",
  STOPPED: "stopped",
} as const;

const SmolvmHealthSchema = Schema.Struct({
  status: Schema.String,
  version: Schema.String,
});

type SmolvmHealth = typeof SmolvmHealthSchema.Type;

const SmolvmMachineSchema = Schema.Struct({
  name: Schema.String,
  state: Schema.String,
});

export type SmolvmMachine = typeof SmolvmMachineSchema.Type;

const SmolvmMachinesSchema = Schema.Struct({ machines: Schema.Array(SmolvmMachineSchema) });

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
const decodeMachine = Schema.decodeUnknownEffect(Schema.fromJsonString(SmolvmMachineSchema));
const decodeMachines = Schema.decodeUnknownEffect(Schema.fromJsonString(SmolvmMachinesSchema));
const decodeExec = Schema.decodeUnknownEffect(Schema.fromJsonString(SmolvmExecSchema));

const decodeStdinApplied = Schema.decodeUnknownEffect(
  Schema.fromJsonString(Schema.Struct({ stdinApplied: Schema.Int })),
);

const decodeExecSession = Schema.decodeUnknownEffect(
  Schema.fromJsonString(SmolvmExecSessionSchema),
);

const decodeError = Schema.decodeUnknownOption(Schema.fromJsonString(SmolvmErrorSchema));

const SmolvmCredentialBindingsTakenSchema = Schema.Struct({
  live: Schema.Boolean,
  atNextStart: Schema.Boolean,
  deferred: Schema.optionalKey(Schema.Array(Schema.String)),
});

type SmolvmCredentialBindingsTaken = typeof SmolvmCredentialBindingsTakenSchema.Type;

const decodeBindingsTaken = Schema.decodeUnknownEffect(
  Schema.fromJsonString(SmolvmCredentialBindingsTakenSchema),
);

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

export interface SmolvmCreate {
  readonly name: string;
  readonly image: string;
  readonly cpus: number;
  readonly memoryMb: number;
  readonly network: boolean;
  readonly credentials: readonly SmolvmCredentialBinding[];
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
}

export interface SmolvmCredentialBinding {
  readonly name: string;
  readonly allowed_hosts: readonly string[];
  readonly set_header: string;
}

interface SmolvmCredentialBindings {
  readonly credentials: readonly SmolvmCredentialBinding[];
}

interface SmolvmCredentialValues {
  readonly values: Readonly<Record<string, string>>;
}

type SmolvmBody =
  | SmolvmCreate
  | SmolvmCredentialBindings
  | SmolvmCredentialValues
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

const called = (socket: string, method: HttpMethod, path: string, body?: SmolvmBody) =>
  Effect.callback<SmolvmAnswer, SmolvmUnanswered>((resume, signal) => {
    const payload = payloadOf(body);

    const headers =
      payload === undefined
        ? undefined
        : { "content-type": payload.type, "content-length": payload.bytes.byteLength };

    const sent = request({ socketPath: socket, path, method, headers, signal }, (response) => {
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

    sent.on("error", (cause) => resume(Effect.fail(new SmolvmUnanswered({ cause }))));
    sent.end(payload?.bytes);
  });

const refusedBy = (answer: SmolvmAnswer) =>
  new SmolvmRefused({
    status: answer.status,
    error: Option.match(decodeError(answer.body), {
      onNone: () => `smolvm answered ${answer.status}`,
      onSome: (refusal) => refusal.error,
    }),
  });

const okBody = (socket: string, method: HttpMethod, path: string, body?: SmolvmBody) =>
  Effect.flatMap(called(socket, method, path, body), (answer) =>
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
  Effect.flatMap(okBody(socket, HTTP_METHOD.GET, SMOLVM_PATH.HEALTH), read(decodeHealth));

export const smolvmMachines = (
  socket: string,
): Effect.Effect<readonly SmolvmMachine[], SmolvmFailure> =>
  okBody(socket, HTTP_METHOD.GET, SMOLVM_PATH.MACHINES).pipe(
    Effect.flatMap(read(decodeMachines)),
    Effect.map((listed) => listed.machines),
  );

export const smolvmMachine = (
  socket: string,
  name: string,
): Effect.Effect<SmolvmMachine | undefined, SmolvmFailure> =>
  Effect.flatMap(
    called(socket, HTTP_METHOD.GET, machinePath(name)),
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
  Effect.asVoid(okBody(socket, HTTP_METHOD.POST, SMOLVM_PATH.MACHINES, create));

export const smolvmStart = (socket: string, name: string): Effect.Effect<void, SmolvmFailure> =>
  Effect.asVoid(okBody(socket, HTTP_METHOD.POST, machinePath(name, "start")));

export const smolvmStop = (socket: string, name: string): Effect.Effect<void, SmolvmFailure> =>
  Effect.asVoid(okBody(socket, HTTP_METHOD.POST, machinePath(name, "stop")));

export const smolvmDelete = (socket: string, name: string): Effect.Effect<void, SmolvmFailure> =>
  Effect.flatMap(called(socket, HTTP_METHOD.DELETE, `${machinePath(name)}?force=true`), (answer) =>
    answer.status === HTTP.OK || answer.status === HTTP.NOT_FOUND
      ? Effect.void
      : Effect.fail(refusedBy(answer)),
  );

export const smolvmExec = (
  socket: string,
  name: string,
  ask: SmolvmExecAsk,
): Effect.Effect<SmolvmExec, SmolvmFailure> =>
  Effect.flatMap(
    okBody(socket, HTTP_METHOD.POST, machinePath(name, "exec"), execBody(ask)),
    read(decodeExec),
  );

export const smolvmExecSessionStart = (
  socket: string,
  name: string,
  ask: SmolvmExecSessionAsk,
): Effect.Effect<void, SmolvmFailure> =>
  Effect.flatMap(
    called(socket, HTTP_METHOD.POST, machinePath(name, "execs"), {
      ...execBody(ask),
      execId: ask.execId,
      interactive: true,
    }),
    (answer) =>
      answer.status === HTTP.OK || answer.status === HTTP.CREATED
        ? Effect.void
        : Effect.fail(refusedBy(answer)),
  );

export const smolvmExecSessionRead = (
  socket: string,
  name: string,
  execId: string,
  from: { readonly after: number; readonly waitSeconds: number },
): Effect.Effect<SmolvmExecSession | undefined, SmolvmFailure> =>
  Effect.flatMap(
    called(
      socket,
      HTTP_METHOD.GET,
      `${execPath(name, execId)}?after=${from.after}&wait=${from.waitSeconds}`,
    ),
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
  okBody(socket, HTTP_METHOD.POST, execPath(name, execId, "stdin"), {
    seq: frame.seq,
    data: Buffer.from(frame.data).toString("base64"),
  }).pipe(
    Effect.flatMap(read(decodeStdinApplied)),
    Effect.map((applied) => applied.stdinApplied),
  );

export const smolvmExecSessionKill = (
  socket: string,
  name: string,
  execId: string,
): Effect.Effect<void, SmolvmFailure> =>
  Effect.flatMap(called(socket, HTTP_METHOD.DELETE, execPath(name, execId)), (answer) =>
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
  Effect.asVoid(okBody(socket, HTTP_METHOD.PUT, filePath(name, file), file.contents));

export const smolvmSetCredentialBindings = (
  socket: string,
  name: string,
  credentials: readonly SmolvmCredentialBinding[],
): Effect.Effect<SmolvmCredentialBindingsTaken, SmolvmFailure> =>
  Effect.flatMap(
    okBody(socket, HTTP_METHOD.PUT, machinePath(name, "credential-bindings"), { credentials }),
    read(decodeBindingsTaken),
  );

export const smolvmSetCredentialValues = (
  socket: string,
  name: string,
  values: Readonly<Record<string, string>>,
): Effect.Effect<void, SmolvmFailure> =>
  Effect.flatMap(
    called(socket, HTTP_METHOD.PUT, machinePath(name, "credential-values"), { values }),
    (answer) =>
      answer.status === HTTP.NO_CONTENT || answer.status === HTTP.OK
        ? Effect.void
        : Effect.fail(refusedBy(answer)),
  );
