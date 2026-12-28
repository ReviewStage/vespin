import {
  Data,
  Deferred,
  Duration,
  Effect,
  Fiber,
  Option,
  Queue,
  Schema,
  Scope,
  Stream,
} from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { RUNNER_FAILURE, type RunnerFailure } from "./protocol.js";

const METHOD_NOT_FOUND = -32601;
const INTERNAL_ERROR = -32603;

const INVALID_REQUEST = -32600;
const INVALID_PARAMS = -32602;

const REFUSED_CODES: ReadonlySet<number | undefined> = new Set([
  INVALID_REQUEST,
  METHOD_NOT_FOUND,
  INVALID_PARAMS,
]);

const CHILD_KILL = {
  SIGNAL: "SIGTERM",
  GRACE: Duration.seconds(5),
} as const;

const STDERR_TAIL = 2000;

const STDERR_DRAIN = Duration.seconds(1);

export class JsonRpcError extends Data.TaggedError("JsonRpcError")<{
  readonly method: string;
  readonly failure: RunnerFailure;
  readonly detail: string;
  readonly code?: number | undefined;
  readonly data?: Schema.Json | undefined;
}> {}

export class JsonRpcRequestFailed extends Data.TaggedError("JsonRpcRequestFailed")<{
  readonly detail: string;
}> {}

export interface JsonRpcPeer {
  readonly name: string;
  readonly versioned: boolean;
}

export interface JsonRpcCommand {
  readonly executable: string;
  readonly args: readonly string[];
  readonly cwd: string;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly inRunnerGroup?: boolean;
}

export interface JsonRpcRequest {
  readonly id: number | string;
  readonly method: string;
  readonly params: Schema.Json | undefined;
}

export interface JsonRpcListener {
  readonly onNotification: (method: string, message: Schema.Json) => Effect.Effect<void>;
  readonly onRequest: (
    request: JsonRpcRequest,
  ) => Effect.Effect<Schema.Json, JsonRpcRequestFailed> | undefined;
  readonly onExit: (stderrTail: string) => Effect.Effect<void>;
}

export interface JsonRpcChild<Params = Schema.Json> {
  readonly request: (
    method: string,
    params: Params,
    timeout: Duration.Duration | undefined,
  ) => Effect.Effect<Schema.Json, JsonRpcError>;
  readonly notify: (method: string, params?: Schema.Json) => Effect.Effect<void>;
}

type Outgoing<Params> =
  | { readonly id: number; readonly method: string; readonly params: Params }
  | { readonly method: string; readonly params?: Schema.Json }
  | { readonly id: number | string; readonly result: Schema.Json }
  | {
      readonly id: number | string;
      readonly error: { readonly code: number; readonly message: string };
    };

const IncomingSchema = Schema.Struct({
  id: Schema.optionalKey(Schema.Union([Schema.Number, Schema.String])),
  method: Schema.optionalKey(Schema.String),
  params: Schema.optionalKey(Schema.Json),
  result: Schema.optionalKey(Schema.Json),
  error: Schema.optionalKey(
    Schema.Struct({
      code: Schema.optionalKey(Schema.Number),
      message: Schema.String,
      data: Schema.optionalKey(Schema.Json),
    }),
  ),
});

const decodeJson = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Json));
const decodeIncoming = Schema.decodeUnknownOption(IncomingSchema);

const encoder = new TextEncoder();

export const spawnJsonRpc = Effect.fn("agent-runner/spawnJsonRpc")(function* <Params = Schema.Json>(
  peer: JsonRpcPeer,
  command: JsonRpcCommand,
  listener: JsonRpcListener,
) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const scope = yield* Scope.Scope;
  const stdin = yield* Queue.unbounded<Uint8Array>();

  const handle = yield* spawner
    .spawn(
      ChildProcess.make(command.executable, command.args, {
        cwd: command.cwd,
        env: { ...command.env },
        extendEnv: false,
        stdin: { stream: Stream.fromQueue(stdin), endOnDone: true },
        killSignal: CHILD_KILL.SIGNAL,
        forceKillAfter: CHILD_KILL.GRACE,
        ...(command.inRunnerGroup === true && { detached: false }),
      }),
    )
    .pipe(
      Effect.mapError(
        () =>
          new JsonRpcError({
            method: "spawn",
            failure: RUNNER_FAILURE.CRASHED,
            detail: `${peer.name} could not be started`,
          }),
      ),
    );

  const pending = new Map<number, Deferred.Deferred<Schema.Json, JsonRpcError>>();
  let nextId = 1;
  const exited = Deferred.makeUnsafe<never, JsonRpcError>();
  let stderrTail = "";

  const withStderr = (detail: string) => {
    const tail = stderrTail.trim();

    return tail === "" ? detail : `${detail}: ${tail}`;
  };

  const write = (message: Outgoing<Params>) =>
    Queue.offer(
      stdin,
      encoder.encode(
        `${JSON.stringify(peer.versioned ? { jsonrpc: "2.0", ...message } : message)}\n`,
      ),
    ).pipe(Effect.asVoid);

  const answerRequest = (request: JsonRpcRequest): Effect.Effect<void> => {
    const served = listener.onRequest(request);

    if (served === undefined) {
      return write({
        id: request.id,
        error: { code: METHOD_NOT_FOUND, message: "The runner serves no such request" },
      }).pipe(
        Effect.andThen(
          Effect.logWarning(`agent-runner: refused ${peer.name}'s ${request.method} request`),
        ),
      );
    }

    return served.pipe(
      Effect.matchEffect({
        onSuccess: (result) => write({ id: request.id, result }),
        onFailure: (failure) =>
          write({ id: request.id, error: { code: INTERNAL_ERROR, message: failure.detail } }),
      }),
      Effect.forkIn(scope),
      Effect.asVoid,
    );
  };

  const takeLine = (line: string): Effect.Effect<void> => {
    const value = decodeJson(line);
    const incoming = Option.flatMap(value, decodeIncoming);

    if (Option.isNone(value) || Option.isNone(incoming)) {
      return Effect.logWarning(
        `agent-runner: skipped a line ${peer.name} wrote that is not JSON-RPC`,
      );
    }

    const { id, method, params, result, error } = incoming.value;

    if (method !== undefined && id !== undefined) return answerRequest({ id, method, params });

    if (method !== undefined) return listener.onNotification(method, value.value);

    const answer = pending.get(Number(id));
    pending.delete(Number(id));

    if (answer === undefined) return Effect.void;

    return error === undefined
      ? Deferred.succeed(answer, result ?? null).pipe(Effect.asVoid)
      : Deferred.fail(
          answer,
          new JsonRpcError({
            method: "",
            failure: REFUSED_CODES.has(error.code)
              ? RUNNER_FAILURE.REFUSED
              : RUNNER_FAILURE.CRASHED,
            detail: error.message,
            code: error.code,
            data: error.data,
          }),
        ).pipe(Effect.asVoid);
  };

  const ended = Effect.suspend(() =>
    Fiber.join(stderrRead).pipe(
      Effect.timeoutOption(STDERR_DRAIN),
      Effect.andThen(
        Effect.suspend(() =>
          Deferred.fail(
            exited,
            new JsonRpcError({
              method: "",
              failure: RUNNER_FAILURE.CRASHED,
              detail: withStderr(`${peer.name} exited`),
            }),
          ),
        ),
      ),
      Effect.andThen(Effect.suspend(() => listener.onExit(stderrTail))),
    ),
  );

  const stderrRead = yield* handle.stderr.pipe(
    Stream.decodeText(),
    Stream.runForEach((chunk) =>
      Effect.sync(() => {
        stderrTail = (stderrTail + chunk).slice(-STDERR_TAIL);
      }),
    ),
    Effect.ignore,
    Effect.forkScoped,
  );

  yield* handle.stdout.pipe(
    Stream.decodeText(),
    Stream.splitLines,
    Stream.runForEach(takeLine),
    Effect.ignore,
    Effect.andThen(ended),
    Effect.forkScoped,
  );

  const request = (method: string, params: Params, timeout: Duration.Duration | undefined) =>
    Effect.gen(function* () {
      const id = nextId;
      nextId += 1;
      const answer = Deferred.makeUnsafe<Schema.Json, JsonRpcError>();

      pending.set(id, answer);
      yield* write({ id, method, params });
      const settled = Effect.raceFirst(Deferred.await(answer), Deferred.await(exited));

      if (timeout === undefined) return yield* settled;

      return yield* settled.pipe(
        Effect.timeoutOrElse({
          duration: timeout,
          orElse: () =>
            Effect.suspend(() => {
              pending.delete(id);

              return Effect.fail(
                new JsonRpcError({
                  method,
                  failure: RUNNER_FAILURE.CRASHED,
                  detail: withStderr(`${peer.name} did not answer in time`),
                }),
              );
            }),
        }),
      );
    }).pipe(
      Effect.mapError(
        ({ failure, detail, code, data }) =>
          new JsonRpcError({ method, failure, detail, code, data }),
      ),
    );

  const notify = (method: string, params?: Schema.Json) =>
    write(params === undefined ? { method } : { method, params });

  return { request, notify } satisfies JsonRpcChild<Params>;
});
