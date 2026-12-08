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
  DELETE: "DELETE",
} as const;

type HttpMethod = (typeof HTTP_METHOD)[keyof typeof HTTP_METHOD];

const HTTP = {
  OK: 200,
  NOT_FOUND: 404,
} as const;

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

const SmolvmErrorSchema = Schema.Struct({ error: Schema.String });

const decodeHealth = Schema.decodeUnknownEffect(Schema.fromJsonString(SmolvmHealthSchema));
const decodeMachine = Schema.decodeUnknownEffect(Schema.fromJsonString(SmolvmMachineSchema));
const decodeMachines = Schema.decodeUnknownEffect(Schema.fromJsonString(SmolvmMachinesSchema));
const decodeExec = Schema.decodeUnknownEffect(Schema.fromJsonString(SmolvmExecSchema));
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

export interface SmolvmCreate {
  readonly name: string;
  readonly image: string;
  readonly cpus: number;
  readonly memoryMb: number;
  readonly network: boolean;
  readonly diskVolumes: readonly string[];
}

export interface SmolvmExecAsk {
  readonly command: readonly string[];
  readonly user?: string | undefined;
}

type SmolvmBody = SmolvmCreate | SmolvmExecAsk;

const called = (socket: string, method: HttpMethod, path: string, body?: SmolvmBody) =>
  Effect.callback<SmolvmAnswer, SmolvmUnanswered>((resume, signal) => {
    const payload = body === undefined ? undefined : JSON.stringify(body);

    const headers =
      payload === undefined
        ? undefined
        : { "content-type": "application/json", "content-length": Buffer.byteLength(payload) };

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
    sent.end(payload);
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
    okBody(socket, HTTP_METHOD.POST, machinePath(name, "exec"), {
      command: ask.command,
      ...(ask.user === undefined ? undefined : { user: ask.user }),
    }),
    read(decodeExec),
  );
