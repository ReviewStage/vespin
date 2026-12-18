import { NodeHttpClient } from "@effect/platform-node";
import { Data, Duration, Effect, Layer, Option, Predicate, Schema, Struct } from "effect";
import { HttpClient, HttpClientRequest } from "effect/http";
import * as SmolvmApi from "./smolvm-api.js";

const SMOLVM_ORIGIN = "http://localhost";

const SMOLVM_PATH = {
  HEALTH: "/health",
  CAPACITY: "/capacity",
  DRAIN: "/drain",
  MACHINES: "/api/v1/machines",
  CACHE_BASES: "/api/v1/cache-bases",
} as const;

const SMOLVM_DEADLINE = {
  CALL: Duration.minutes(2),
  DRAIN: Duration.minutes(5),
  PUBLISH: Duration.minutes(10),
  EXEC_MARGIN: Duration.seconds(30),
  ADVISORY: Duration.seconds(5),
} as const;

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

export const SMOLVM_STREAM = {
  STDOUT: "stdout",
  STDERR: "stderr",
} as const;

const SmolvmHealthSchema = Schema.Struct(
  Struct.pick(SmolvmApi.HealthResponse.schema.fields, ["status", "version"]),
);

type SmolvmHealth = typeof SmolvmHealthSchema.Type;

const SmolvmCapacitySchema = Schema.Struct(
  Struct.pick(SmolvmApi.CapacityResponse.schema.fields, ["boot_id", "host_memory_available_mb"]),
);

const SmolvmMachineSchema = Schema.Struct({
  ...Struct.pick(SmolvmApi.MachineInfo.schema.fields, ["name", "state", "runtime", "egressRules"]),
  memoryMb: Schema.optionalKey(SmolvmApi.MachineInfo.schema.fields.memoryMb),
});

export type SmolvmMachine = typeof SmolvmMachineSchema.Type;

const SmolvmMachinesSchema = Schema.Struct({
  machines: Schema.Array(
    Schema.Struct(Struct.pick(SmolvmApi.MachineInfo.schema.fields, ["name", "state"])),
  ),
});

const SmolvmExecSummarySchema = Schema.Struct(
  Struct.pick(SmolvmApi.SessionSummary.schema.fields, ["execId", "state"]),
);

export type SmolvmExecSummary = typeof SmolvmExecSummarySchema.Type;

const SmolvmExecSummariesSchema = Schema.Struct({ execs: Schema.Array(SmolvmExecSummarySchema) });

const SmolvmExecSchema = Schema.Struct(
  Struct.pick(SmolvmApi.ExecResponse.schema.fields, ["exitCode", "stdout", "stderr"]),
);

export type SmolvmExec = typeof SmolvmExecSchema.Type;

const SmolvmExecSessionSchema = Schema.Struct(
  Struct.pick(SmolvmApi.ExecSessionResponse.schema.fields, [
    "done",
    "exitCode",
    "error",
    "next",
    "output",
  ]),
);

export type SmolvmExecSession = typeof SmolvmExecSessionSchema.Type;

const SmolvmStdinAppliedSchema = Schema.Struct(
  Struct.pick(SmolvmApi.ExecStdinResponse.schema.fields, ["stdinApplied"]),
);

const SmolvmPublishedSchema = Schema.Struct(
  Struct.pick(SmolvmApi.PublishCacheDiskResponse.schema.fields, ["sizeBytes"]),
);

type SmolvmPublished = typeof SmolvmPublishedSchema.Type;

const SmolvmErrorSchema = Schema.Struct(
  Struct.pick(SmolvmApi.ApiErrorResponse.schema.fields, ["error"]),
);

const decodeHealth = Schema.decodeUnknownEffect(Schema.fromJsonString(SmolvmHealthSchema));
const decodeCapacity = Schema.decodeUnknownEffect(Schema.fromJsonString(SmolvmCapacitySchema));
const decodeMachines = Schema.decodeUnknownEffect(Schema.fromJsonString(SmolvmMachinesSchema));
const decodeMachine = Schema.decodeUnknownEffect(Schema.fromJsonString(SmolvmMachineSchema));
const decodeExec = Schema.decodeUnknownEffect(Schema.fromJsonString(SmolvmExecSchema));

const decodeExecSummaries = Schema.decodeUnknownEffect(
  Schema.fromJsonString(SmolvmExecSummariesSchema),
);

const decodeStdinApplied = Schema.decodeUnknownEffect(
  Schema.fromJsonString(SmolvmStdinAppliedSchema),
);

const decodeExecSession = Schema.decodeUnknownEffect(
  Schema.fromJsonString(SmolvmExecSessionSchema),
);

const decodePublished = Schema.decodeUnknownEffect(Schema.fromJsonString(SmolvmPublishedSchema));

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
  ALLOW: "allow",
  DENY: "deny",
  REDIRECT: "redirect",
} as const;

export const SMOLVM_TRANSPORT = {
  TCP: "tcp",
} as const;

export interface SmolvmEgressRule {
  readonly transport?: (typeof SMOLVM_TRANSPORT)[keyof typeof SMOLVM_TRANSPORT];
  readonly cidr?: string;
  readonly action: (typeof SMOLVM_EGRESS_ACTION)[keyof typeof SMOLVM_EGRESS_ACTION];
}

export interface SmolvmInterceptor {
  readonly address: string;
  readonly token: string;
}

interface SmolvmCacheDisk {
  readonly base: string;
  readonly mountPath: string;
  readonly slot: boolean;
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
  readonly cacheDisk?: SmolvmCacheDisk | undefined;
}

interface SmolvmCommandAsk {
  readonly command: readonly string[];
  readonly user?: string | undefined;
  readonly env?: Readonly<Record<string, string>> | undefined;
  readonly cwd?: string | undefined;
}

export interface SmolvmExecAsk extends SmolvmCommandAsk {
  readonly timeoutSeconds: number;
}

export interface SmolvmExecSessionAsk extends SmolvmCommandAsk {
  readonly execId: string;
}

export interface SmolvmFileWrite {
  readonly path: string;
  readonly contents: Uint8Array;
  readonly mode: number;
  readonly uid: number;
  readonly gid: number;
}

type SmolvmBody =
  | typeof SmolvmApi.CreateMachineRequest.Encoded
  | typeof SmolvmApi.PublishCacheDiskRequest.Encoded
  | typeof SmolvmApi.ExecRequest.Encoded
  | typeof SmolvmApi.CreateExecSessionRequest.Encoded
  | typeof SmolvmApi.ExecStdinRequest.Encoded
  | typeof SmolvmApi.StartMachineRequest.Encoded
  | typeof SmolvmApi.ResumeMachineRequest.Encoded
  | Uint8Array;

interface SmolvmCall {
  readonly request: HttpClientRequest.HttpClientRequest;
  readonly body?: SmolvmBody;
  readonly deadline?: Duration.Duration;
}

const socketAgent = (socket: string) => {
  const options = { keepAlive: false, socketPath: socket };

  return NodeHttpClient.layerAgentOptions(options);
};

const onSocket = (socket: string) =>
  NodeHttpClient.layerNodeHttpNoAgent.pipe(Layer.provide(socketAgent(socket)));

const withBody = (request: HttpClientRequest.HttpClientRequest, body: SmolvmBody | undefined) => {
  if (body === undefined) return request;

  return body instanceof Uint8Array
    ? HttpClientRequest.bodyUint8Array(request, body, "application/octet-stream")
    : HttpClientRequest.bodyJsonUnsafe(request, body);
};

const sent = (socket: string, call: SmolvmCall) =>
  Effect.gen(function* () {
    const client = yield* HttpClient.HttpClient;

    const response = yield* client.execute(
      HttpClientRequest.prependUrl(withBody(call.request, call.body), SMOLVM_ORIGIN),
    );

    return { status: response.status, body: yield* response.text } satisfies SmolvmAnswer;
  }).pipe(
    Effect.scoped,
    Effect.mapError((cause) => new SmolvmUnanswered({ cause })),
    Effect.provide(onSocket(socket)),
  );

const called = (socket: string, call: SmolvmCall) => {
  const deadline = call.deadline ?? SMOLVM_DEADLINE.CALL;

  return Effect.timeoutOrElse(sent(socket, call), {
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

const fileRequest = (name: string, file: SmolvmFileWrite) => {
  const inVm = file.path.split("/").filter(Boolean).map(encodeURIComponent).join("/");

  return HttpClientRequest.put(machinePath(name, `files/${inVm}`), {
    urlParams: {
      mode: file.mode.toString(OCTAL).padStart(4, "0"),
      uid: String(file.uid),
      gid: String(file.gid),
    },
  });
};

const commandBody = (ask: SmolvmCommandAsk) => ({
  command: ask.command,
  autoStart: false,
  ...(ask.user === undefined ? undefined : { user: ask.user }),
  ...(ask.env === undefined ? undefined : { env: ask.env }),
  ...(ask.cwd === undefined ? undefined : { cwd: ask.cwd }),
});

const execBody = (ask: SmolvmExecAsk): typeof SmolvmApi.ExecRequest.Encoded => ({
  ...commandBody(ask),
  timeoutSeconds: ask.timeoutSeconds,
});

const execSessionBody = (
  ask: SmolvmExecSessionAsk,
): typeof SmolvmApi.CreateExecSessionRequest.Encoded => ({
  ...commandBody(ask),
  execId: ask.execId,
  interactive: true,
  tty: false,
});

const createBody = (create: SmolvmCreate): typeof SmolvmApi.CreateMachineRequest.Encoded => ({
  name: create.name,
  ...(create.image === undefined ? undefined : { image: create.image }),
  cpus: create.cpus,
  memoryMb: create.memoryMb,
  network: create.network,
  env: create.env,
  egressRules: create.egressRules.map((rule) => ({
    ...(rule.transport === undefined ? undefined : { transport: rule.transport }),
    ...(rule.cidr === undefined ? undefined : { cidr: rule.cidr }),
    action: rule.action,
  })),
  storageGb: create.storageGb,
  overlayGb: create.overlayGb,
  diskVolumes: create.diskVolumes,
  guestSubnet: create.guestSubnet,
  ...(create.cacheDisk === undefined ? undefined : { cacheDisk: { ...create.cacheDisk } }),
});

const boundBody = (interceptor: SmolvmInterceptor | undefined) =>
  interceptor === undefined
    ? undefined
    : {
        body: {
          egressInterceptor: {
            address: interceptor.address,
            token: interceptor.token,
            mediated: true,
          },
        },
      };

export type SmolvmGeneratedApi = SmolvmApi.SmolvmApi;

export const smolvmGenerated = <A, E>(
  socket: string,
  use: (api: SmolvmGeneratedApi) => Effect.Effect<A, E>,
  prepared: (
    request: HttpClientRequest.HttpClientRequest,
  ) => HttpClientRequest.HttpClientRequest = (request) => request,
): Effect.Effect<A, E> =>
  Effect.flatMap(HttpClient.HttpClient, (client) =>
    use(
      SmolvmApi.make(
        HttpClient.mapRequest(client, (request) =>
          prepared(HttpClientRequest.prependUrl(request, SMOLVM_ORIGIN)),
        ),
      ),
    ),
  ).pipe(Effect.provide(onSocket(socket)));

export const smolvmHealth = (socket: string): Effect.Effect<SmolvmHealth, SmolvmFailure> =>
  Effect.flatMap(
    okBody(socket, { request: HttpClientRequest.get(SMOLVM_PATH.HEALTH) }),
    read(decodeHealth),
  );

export const smolvmBootId = (socket: string): Effect.Effect<string, SmolvmFailure> =>
  okBody(socket, { request: HttpClientRequest.get(SMOLVM_PATH.CAPACITY) }).pipe(
    Effect.flatMap(read(decodeCapacity)),
    Effect.flatMap((capacity) =>
      capacity.boot_id === undefined || capacity.boot_id === ""
        ? Effect.fail(new SmolvmUnanswered({ cause: "smolvm answered no boot id" }))
        : Effect.succeed(capacity.boot_id),
    ),
  );

export const smolvmHostMemoryAvailableMb = (
  socket: string,
): Effect.Effect<number | undefined, SmolvmFailure> =>
  okBody(socket, {
    request: HttpClientRequest.get(SMOLVM_PATH.CAPACITY),
    deadline: SMOLVM_DEADLINE.ADVISORY,
  }).pipe(
    Effect.flatMap(read(decodeCapacity)),
    Effect.map((capacity) => capacity.host_memory_available_mb ?? undefined),
  );

export const smolvmDrain = (socket: string): Effect.Effect<void, SmolvmFailure> =>
  Effect.asVoid(
    okBody(socket, {
      request: HttpClientRequest.post(SMOLVM_PATH.DRAIN),
      deadline: SMOLVM_DEADLINE.DRAIN,
    }),
  );

const machinesListed = (socket: string) =>
  Effect.flatMap(okBody(socket, { request: HttpClientRequest.get(SMOLVM_PATH.MACHINES) }), (body) =>
    Effect.map(read(decodeMachines)(body), ({ machines }) => machines),
  );

export const smolvmMachineNames = (
  socket: string,
): Effect.Effect<readonly string[], SmolvmFailure> =>
  Effect.map(machinesListed(socket), (machines) => machines.map((machine) => machine.name));

export type SmolvmListed = (typeof SmolvmMachinesSchema.Type.machines)[number];

export const smolvmMachinesListed = (
  socket: string,
): Effect.Effect<readonly SmolvmListed[], SmolvmFailure> => machinesListed(socket);

export const smolvmAnyRunning = (socket: string): Effect.Effect<boolean, SmolvmFailure> =>
  Effect.map(machinesListed(socket), (machines) =>
    machines.some((machine) => machine.state === SMOLVM_MACHINE_STATE.RUNNING),
  );

export const smolvmMachine = (
  socket: string,
  name: string,
): Effect.Effect<SmolvmMachine | undefined, SmolvmFailure> =>
  Effect.flatMap(
    called(socket, { request: HttpClientRequest.get(machinePath(name)) }),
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
  Effect.flatMap(
    sent(socket, {
      request: HttpClientRequest.post(SMOLVM_PATH.MACHINES),
      body: createBody(create),
    }),
    (answer) => (answer.status === HTTP.OK ? Effect.void : Effect.fail(refusedBy(answer))),
  );

export const smolvmStart = (
  socket: string,
  name: string,
  interceptor: SmolvmInterceptor | undefined,
): Effect.Effect<SmolvmMachine | undefined, SmolvmFailure> =>
  Effect.flatMap(
    called(socket, {
      request: HttpClientRequest.post(machinePath(name, "start")),
      ...boundBody(interceptor),
    }),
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
    called(socket, { request: HttpClientRequest.post(machinePath(name, action)) }),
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
    called(socket, { request: HttpClientRequest.post(machinePath(name, "stop")) }),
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
  interceptor: SmolvmInterceptor | undefined,
): Effect.Effect<SmolvmResumed, SmolvmFailure> =>
  Effect.flatMap(
    called(socket, {
      request: HttpClientRequest.post(machinePath(name, "resume")),
      ...boundBody(interceptor),
    }),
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
    request: HttpClientRequest.delete(
      machinePath(name),
      force ? { urlParams: { force: "true" } } : undefined,
    ),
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
      request: HttpClientRequest.post(machinePath(name, "exec")),
      body: execBody(ask),
      deadline: Duration.sum(Duration.seconds(ask.timeoutSeconds), SMOLVM_DEADLINE.EXEC_MARGIN),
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
      request: HttpClientRequest.post(machinePath(name, "execs")),
      body: execSessionBody(ask),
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
  okBody(socket, { request: HttpClientRequest.get(machinePath(name, "execs")) }).pipe(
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
      request: HttpClientRequest.get(execPath(name, execId), {
        urlParams: { after: String(from.after), wait: String(from.waitSeconds) },
      }),
    }),
    (answer): Effect.Effect<SmolvmExecSession | undefined, SmolvmFailure> => {
      if (answer.status === HTTP.NOT_FOUND) return Effect.succeed(undefined);

      return answer.status === HTTP.OK
        ? read(decodeExecSession)(answer.body)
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
    request: HttpClientRequest.post(execPath(name, execId, "stdin")),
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
    called(socket, { request: HttpClientRequest.delete(execPath(name, execId)) }),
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
  Effect.asVoid(okBody(socket, { request: fileRequest(name, file), body: file.contents }));

export const SMOLVM_PUBLISHED = {
  PUBLISHED: "published",
  MISSING: "missing",
} as const;

export type SmolvmPublishedOutcome =
  | { readonly kind: typeof SMOLVM_PUBLISHED.PUBLISHED; readonly published: SmolvmPublished }
  | { readonly kind: typeof SMOLVM_PUBLISHED.MISSING };

export const smolvmPublishCacheDisk = (
  socket: string,
  name: string,
  base: string,
): Effect.Effect<SmolvmPublishedOutcome, SmolvmFailure> =>
  Effect.flatMap(
    called(socket, {
      request: HttpClientRequest.post(machinePath(name, "cache-disk/publish")),
      body: { base },
      deadline: SMOLVM_DEADLINE.PUBLISH,
    }),
    (answer): Effect.Effect<SmolvmPublishedOutcome, SmolvmFailure> => {
      if (answer.status === HTTP.NOT_FOUND)
        return Effect.succeed({ kind: SMOLVM_PUBLISHED.MISSING });

      return answer.status === HTTP.OK
        ? Effect.map(read(decodePublished)(answer.body), (published) => ({
            kind: SMOLVM_PUBLISHED.PUBLISHED,
            published,
          }))
        : Effect.fail(refusedBy(answer));
    },
  );

export const SMOLVM_BASE_DELETED = {
  DELETED: "deleted",
  IN_USE: "in-use",
} as const;

export type SmolvmBaseDeleted = (typeof SMOLVM_BASE_DELETED)[keyof typeof SMOLVM_BASE_DELETED];

export const smolvmDeleteCacheBase = (
  socket: string,
  base: string,
): Effect.Effect<SmolvmBaseDeleted, SmolvmFailure> =>
  Effect.flatMap(
    called(socket, {
      request: HttpClientRequest.delete(`${SMOLVM_PATH.CACHE_BASES}/${encodeURIComponent(base)}`),
    }),
    (answer): Effect.Effect<SmolvmBaseDeleted, SmolvmFailure> => {
      if (answer.status === HTTP.CONFLICT) return Effect.succeed(SMOLVM_BASE_DELETED.IN_USE);

      return answer.status === HTTP.OK || answer.status === HTTP.NO_CONTENT
        ? Effect.succeed(SMOLVM_BASE_DELETED.DELETED)
        : Effect.fail(refusedBy(answer));
    },
  );
