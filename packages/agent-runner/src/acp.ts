/**
 * acp.ts -- one `agy acp` process, spawned in the launch's scope and spoken to as the Agent Client Protocol's newline-delimited JSON-RPC over its stdio: requests answered by id, the agent's notifications handed on in the order it wrote them, its requests of the client answered, and the process's end reported.
 *
 * Built as Codex's app-server client is (`app-server.ts`), apart from it so
 * neither harness's wire moves the other's: the process is the operating
 * system's, through Effect's `ChildProcessSpawner` (Node's in production, a
 * scripted one in the tests), and closing the scope it was spawned in ends
 * it, its process group with it. A request the agent makes of the client
 * (ACP's `session/request_permission`) is answered by the listener in a
 * fiber of its own, so the reader goes on meanwhile however long the
 * member takes, and refused at once where the listener serves none.
 */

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

/** JSON-RPC's codes for a method the receiver does not serve, and for one it serves but could not answer. */
const METHOD_NOT_FOUND = -32601;
const INTERNAL_ERROR = -32603;

/** How `agy` is ended when its scope closes: asked first, then killed after the grace. */
const AGENT_KILL = {
  SIGNAL: "SIGTERM",
  GRACE: Duration.seconds(5),
} as const;

/** How much of the agent's stderr is kept, for a failure's detail. */
const STDERR_TAIL = 2000;

/** How long an ended agent's stderr is read on for its last words. */
const STDERR_DRAIN = Duration.seconds(1);

/** A request the agent answered with an error, or could not answer because it ended or did not answer in time; its JSON-RPC `code` kept where it answered. */
export class AcpError extends Data.TaggedError("AcpError")<{
  readonly method: string;
  readonly detail: string;
  readonly code?: number | undefined;
}> {}

/** Why the runner could not answer a request the agent made of it, in words with no secret in them. */
export class AcpRequestFailed extends Data.TaggedError("AcpRequestFailed")<{
  readonly detail: string;
}> {}

/** What the runner spawns: the agent's binary and argv, its directory, and its whole environment. */
export interface AcpCommand {
  readonly executable: string;
  readonly args: readonly string[];
  readonly cwd: string;
  readonly env: Readonly<Record<string, string | undefined>>;
}

/** A request the agent made of the client: its JSON-RPC id, its method, and its params as it wrote them. */
export interface AcpRequest {
  readonly id: number | string;
  readonly method: string;
  readonly params: Schema.Json | undefined;
}

/** What the launch hears from the agent: each notification as it wrote it, each request it made, and its end. */
export interface AcpListener {
  readonly onNotification: (notification: {
    readonly method: string;
    readonly message: Schema.Json;
  }) => Effect.Effect<void>;
  /** The answer to a request the agent made, where the launch serves its method; none where it does not. */
  readonly onRequest: (
    request: AcpRequest,
  ) => Effect.Effect<Schema.Json, AcpRequestFailed> | undefined;
  /** The process's stdout ended: it exited, with the tail of what it wrote to stderr. */
  readonly onExit: (stderrTail: string) => Effect.Effect<void>;
}

/** A running agent, as the launch speaks to it. */
export interface AcpAgent {
  /** Sends a request and waits for its answer, failed past `timeout` where one is given. */
  readonly request: (
    method: string,
    params: Schema.Json,
    timeout: Duration.Duration | undefined,
  ) => Effect.Effect<Schema.Json, AcpError>;
  /** Sends a notification, which the agent answers nothing. */
  readonly notify: (method: string, params: Schema.Json) => Effect.Effect<void>;
}

/** The fields a line from the agent is routed by; the line itself is handed on whole. */
const IncomingSchema = Schema.Struct({
  id: Schema.optionalKey(Schema.Union([Schema.Number, Schema.String])),
  method: Schema.optionalKey(Schema.String),
  params: Schema.optionalKey(Schema.Json),
  result: Schema.optionalKey(Schema.Json),
  error: Schema.optionalKey(
    Schema.Struct({ code: Schema.optionalKey(Schema.Number), message: Schema.String }),
  ),
});

const decodeJson = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Json));
const decodeIncoming = Schema.decodeUnknownOption(IncomingSchema);

const encoder = new TextEncoder();

/** Spawns the agent in the caller's scope and reads it until it ends. Fails only where the process could not be spawned at all. */
export const spawnAcpAgent = Effect.fn("agent-runner/spawnAcpAgent")(function* (
  command: AcpCommand,
  listener: AcpListener,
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
        killSignal: AGENT_KILL.SIGNAL,
        forceKillAfter: AGENT_KILL.GRACE,
      }),
    )
    .pipe(
      // Note that the platform's error is not kept, because the command it describes carries the environment.
      Effect.mapError(() => new AcpError({ method: "spawn", detail: "agy could not be started" })),
    );

  const pending = new Map<number, Deferred.Deferred<Schema.Json, AcpError>>();
  let nextId = 1;
  let stderrTail = "";
  // Note that a request is refused once stdout has ended, because no reader is left to answer it.
  let closed = false;

  const write = (message: Schema.Json) =>
    Queue.offer(stdin, encoder.encode(`${JSON.stringify(message)}\n`)).pipe(Effect.asVoid);

  const answerRequest = (request: AcpRequest): Effect.Effect<void> => {
    const served = listener.onRequest(request);

    if (served === undefined) {
      return write({
        jsonrpc: "2.0",
        id: request.id,
        error: { code: METHOD_NOT_FOUND, message: "The runner serves no such request" },
      }).pipe(
        Effect.andThen(Effect.logWarning(`agent-runner: refused agy's ${request.method} request`)),
      );
    }

    return served.pipe(
      Effect.matchEffect({
        onSuccess: (result) => write({ jsonrpc: "2.0", id: request.id, result }),
        onFailure: (failure) =>
          write({
            jsonrpc: "2.0",
            id: request.id,
            error: { code: INTERNAL_ERROR, message: failure.detail },
          }),
      }),
      Effect.forkIn(scope),
      Effect.asVoid,
    );
  };

  const takeLine = (line: string): Effect.Effect<void> => {
    const value = decodeJson(line);
    const incoming = Option.flatMap(value, decodeIncoming);

    if (Option.isNone(value) || Option.isNone(incoming)) {
      return Effect.logWarning("agent-runner: skipped a line agy wrote that is not JSON-RPC");
    }

    const { id, method, params, result, error } = incoming.value;

    if (method !== undefined && id !== undefined) return answerRequest({ id, method, params });

    if (method !== undefined) return listener.onNotification({ method, message: value.value });
    const answer = pending.get(Number(id));
    pending.delete(Number(id));

    if (answer === undefined) return Effect.void;

    return error === undefined
      ? Deferred.succeed(answer, result ?? null).pipe(Effect.asVoid)
      : Deferred.fail(
          answer,
          new AcpError({ method: "", detail: error.message, code: error.code }),
        ).pipe(Effect.asVoid);
  };

  // Note that stderr is read to its end, or for a moment at most, before the exit is reported, because its last words are why the process ended.
  const ended = Effect.suspend(() => {
    closed = true;
    const unanswered = [...pending.values()];
    pending.clear();

    return Effect.forEach(
      unanswered,
      (answer) => Deferred.fail(answer, new AcpError({ method: "", detail: "agy exited" })),
      { discard: true },
    ).pipe(
      Effect.andThen(Fiber.join(stderrRead).pipe(Effect.timeoutOption(STDERR_DRAIN))),
      Effect.andThen(Effect.suspend(() => listener.onExit(stderrTail))),
    );
  });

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

  const request = (method: string, params: Schema.Json, timeout: Duration.Duration | undefined) =>
    Effect.gen(function* () {
      const id = nextId;
      nextId += 1;
      const answer = Deferred.makeUnsafe<Schema.Json, AcpError>();

      if (closed) return yield* new AcpError({ method, detail: "agy exited" });
      pending.set(id, answer);
      yield* write({ jsonrpc: "2.0", id, method, params });

      if (timeout === undefined) return yield* Deferred.await(answer);

      // Note that an unanswered request is forgotten, so an answer that comes late is dropped.
      return yield* Deferred.await(answer).pipe(
        Effect.timeoutOrElse({
          duration: timeout,
          orElse: () =>
            Effect.suspend(() => {
              pending.delete(id);

              return Effect.fail(new AcpError({ method, detail: "agy did not answer in time" }));
            }),
        }),
      );
    }).pipe(
      Effect.mapError((error) => new AcpError({ method, detail: error.detail, code: error.code })),
    );

  const notify = (method: string, params: Schema.Json) => write({ jsonrpc: "2.0", method, params });

  return { request, notify } satisfies AcpAgent;
});
