import { type CallCredential, readServiceAnswer, webSocketOrigin } from "@repo/features";
import { type ClientIdentity, clientHeaders } from "@repo/features/client-identity";
import { FUNCTION_DURATION_LIMIT_SECONDS } from "@repo/features/function-duration-limit";
import {
  LIVE_POLL,
  LIVE_READ_HOLD,
  LIVE_SOCKET,
  type LiveSocketAnswer,
  type LiveSocketAsk,
  liveSocketAnswerSchema,
} from "@repo/features/live-wire";
import { openedUnderCredential } from "@repo/features/relay-credential";
import type { OpenTerminalSocket, TerminalSocket } from "@repo/features/relay-socket";
import { unparsedWire } from "@repo/wire";
import { Clock, Deferred, Duration, Effect, Exit, Result, Schema, Scope, Stream } from "effect";
import {
  HttpClient,
  HttpClientError,
  type HttpClientRequest,
  HttpClientResponse,
} from "effect/http";

const DRAIN = Duration.sum(LIVE_READ_HOLD, Duration.seconds(15));

const FUNCTION_ROOM = Duration.seconds(40);

const LIVE_SOCKET_BOUNDS = {
  ROTATE_AFTER: Duration.subtract(
    Duration.seconds(FUNCTION_DURATION_LIMIT_SECONDS),
    Duration.sum(DRAIN, FUNCTION_ROOM),
  ),
  ASKED_UNTIL: Duration.subtract(Duration.seconds(FUNCTION_DURATION_LIMIT_SECONDS), DRAIN),
  DRAIN,
  OPEN_WITHIN: Duration.seconds(10),
  HTTP_AFTER_FAILED_OPEN: Duration.seconds(30),
  ANSWER_WITHIN: {
    HELD: Duration.sum(LIVE_READ_HOLD, Duration.seconds(5)),
    USUAL: Duration.seconds(8),
  },
} as const;

const UNAUTHORIZED = 401;

const JSON_HEADERS = { "content-type": "application/json" } as const;

const readAnswer = readServiceAnswer(Schema.fromJsonString(liveSocketAnswerSchema));

interface StandingSocket {
  readonly socket: TerminalSocket;
  readonly scope: Scope.Closeable;
  readonly openedAt: number;
  readonly waiting: Map<number, Deferred.Deferred<LiveSocketAnswer, SocketEnded>>;
  ended: boolean;
}

const CONNECTION = {
  NONE: "none",
  OPENING: "opening",
  OPEN: "open",
  HTTP: "http",
} as const;

type Connection =
  | { readonly kind: typeof CONNECTION.NONE }
  | { readonly kind: typeof CONNECTION.OPENING; readonly rotated: StandingSocket | undefined }
  | { readonly kind: typeof CONNECTION.OPEN; readonly standing: StandingSocket }
  | { readonly kind: typeof CONNECTION.HTTP; readonly until: number };

const NO_CONNECTION: Connection = { kind: CONNECTION.NONE };

class SocketEnded {
  readonly _tag = "SocketEnded";
}

class SocketStalled {
  readonly _tag = "SocketStalled";
}

export interface LiveSocketOptions {
  readonly http: HttpClient.HttpClient;
  readonly openSocket: OpenTerminalSocket;
  readonly credential: CallCredential;
  readonly serviceBaseUrl: string;
  readonly client: ClientIdentity;
  readonly stale: Stream.Stream<void>;
}

function isLiveRead(
  request: HttpClientRequest.HttpClientRequest,
  url: URL,
  serviceOrigin: string,
): boolean {
  return (
    request.method === "GET" &&
    url.origin === serviceOrigin &&
    url.pathname.startsWith(LIVE_SOCKET.READ_PREFIX)
  );
}

function isHeldRead(url: URL): boolean {
  if (url.searchParams.get(LIVE_POLL.HOLD) === LIVE_POLL.UNHELD) return false;

  return (
    url.searchParams.has(LIVE_POLL.AFTER) || (url.searchParams.get(LIVE_POLL.SYNC) ?? "") !== ""
  );
}

function responseOf(
  request: HttpClientRequest.HttpClientRequest,
  answer: LiveSocketAnswer,
): HttpClientResponse.HttpClientResponse {
  const response =
    answer.body === ""
      ? new Response(null, { status: answer.status })
      : new Response(answer.body, { status: answer.status, headers: JSON_HEADERS });

  return HttpClientResponse.fromWeb(request, response);
}

export function liveSocketClient(
  options: LiveSocketOptions,
): Effect.Effect<HttpClient.HttpClient, never, Scope.Scope> {
  return Effect.gen(function* () {
    const { http } = options;
    const socketOrigin = webSocketOrigin(options.serviceBaseUrl);

    if (socketOrigin === undefined) return http;
    const serviceOrigin = new URL(options.serviceBaseUrl).origin;
    const address = `${socketOrigin}${LIVE_SOCKET.PATH}?${new URLSearchParams(clientHeaders(options.client))}`;
    const scope = yield* Effect.scope;
    const standings = new Set<StandingSocket>();
    let connection: Connection = NO_CONNECTION;
    let nextId = 0;

    const end = (standing: StandingSocket) =>
      Effect.gen(function* () {
        if (standing.ended) return;
        standing.ended = true;
        standings.delete(standing);

        if (connection.kind === CONNECTION.OPEN && connection.standing === standing) {
          connection = NO_CONNECTION;
        }

        for (const waiting of standing.waiting.values()) {
          yield* Deferred.fail(waiting, new SocketEnded());
        }

        standing.waiting.clear();
        yield* Scope.close(standing.scope, Exit.void);
      });

    const read = (standing: StandingSocket) =>
      Stream.runForEach(standing.socket.arrivals, (arrival) => {
        if (!("text" in arrival)) return Effect.void;
        const answer = readAnswer(unparsedWire(arrival.text));

        if (Result.isFailure(answer)) return Effect.void;
        const waiting = standing.waiting.get(answer.success.id);
        standing.waiting.delete(answer.success.id);

        return waiting === undefined ? Effect.void : Deferred.succeed(waiting, answer.success);
      }).pipe(Effect.ensuring(end(standing)));

    const open = Effect.gen(function* () {
      const socketScope = yield* Scope.fork(scope);

      const opened = yield* Scope.provide(
        openedUnderCredential(options.credential, options.openSocket, address).pipe(
          Effect.timeoutOrElse({
            duration: LIVE_SOCKET_BOUNDS.OPEN_WITHIN,
            orElse: () => Effect.succeed({ unreachable: true } as const),
          }),
        ),
        socketScope,
      );

      if (!("socket" in opened)) {
        yield* Scope.close(socketScope, Exit.void);

        return undefined;
      }

      const standing: StandingSocket = {
        socket: opened.socket,
        scope: socketScope,
        openedAt: yield* Clock.currentTimeMillis,
        waiting: new Map(),
        ended: false,
      };

      standings.add(standing);
      yield* Effect.forkIn(read(standing), scope);

      return standing;
    });

    const askable = (standing: StandingSocket | undefined, now: number) =>
      standing !== undefined &&
      !standing.ended &&
      now - standing.openedAt < Duration.toMillis(LIVE_SOCKET_BOUNDS.ASKED_UNTIL)
        ? standing
        : undefined;

    const openNext = (opening: Connection) =>
      Effect.gen(function* () {
        const opened = yield* open;

        if (connection !== opening) {
          if (opened !== undefined) yield* end(opened);

          return;
        }

        if (opened !== undefined) {
          connection = { kind: CONNECTION.OPEN, standing: opened };

          return;
        }

        const now = yield* Clock.currentTimeMillis;
        connection = {
          kind: CONNECTION.HTTP,
          until: now + Duration.toMillis(LIVE_SOCKET_BOUNDS.HTTP_AFTER_FAILED_OPEN),
        };
      }).pipe(
        Effect.ensuring(
          Effect.sync(() => {
            if (connection === opening) connection = NO_CONNECTION;
          }),
        ),
      );

    const socketFor = Effect.gen(function* () {
      const now = yield* Clock.currentTimeMillis;
      let rotated: StandingSocket | undefined;

      switch (connection.kind) {
        case CONNECTION.OPENING:
          return askable(connection.rotated, now);
        case CONNECTION.HTTP:
          if (now < connection.until) return undefined;
          break;
        case CONNECTION.OPEN: {
          const { standing } = connection;

          const fresh =
            now - standing.openedAt < Duration.toMillis(LIVE_SOCKET_BOUNDS.ROTATE_AFTER);

          if (!standing.ended && fresh) return standing;
          rotated = standing;
          break;
        }

        case CONNECTION.NONE:
          break;
        default: {
          const unknown: never = connection;
          throw new Error(`Unknown live socket connection: ${JSON.stringify(unknown)}`);
        }
      }

      const opening: Connection = { kind: CONNECTION.OPENING, rotated };
      connection = opening;

      const drained =
        rotated === undefined ? Effect.void : Effect.delay(end(rotated), LIVE_SOCKET_BOUNDS.DRAIN);

      yield* Effect.forkIn(Effect.andThen(openNext(opening), drained), scope);

      return askable(rotated, now);
    });

    const reopen = Effect.gen(function* () {
      const wanted = connection.kind !== CONNECTION.NONE;
      connection = NO_CONNECTION;
      yield* Effect.forEach([...standings], end, { discard: true });

      if (wanted) yield* socketFor;
    });

    yield* Effect.forkScoped(Stream.runForEach(options.stale, () => reopen));

    const ask = (standing: StandingSocket, url: URL) =>
      Effect.gen(function* () {
        const path = `${url.pathname}${url.search}`;
        const id = nextId++;
        const answered = yield* Deferred.make<LiveSocketAnswer, SocketEnded>();

        if (standing.ended) return yield* Effect.fail(new SocketEnded());
        standing.waiting.set(id, answered);
        const asked: LiveSocketAsk = { id, path };
        yield* standing.socket.send({ text: JSON.stringify(asked) });

        const within = isHeldRead(url)
          ? LIVE_SOCKET_BOUNDS.ANSWER_WITHIN.HELD
          : LIVE_SOCKET_BOUNDS.ANSWER_WITHIN.USUAL;

        return yield* Deferred.await(answered).pipe(
          Effect.mapError((): SocketEnded | SocketStalled => new SocketEnded()),
          Effect.timeoutOrElse({
            duration: within,
            orElse: () => Effect.andThen(end(standing), Effect.fail(new SocketStalled())),
          }),
          Effect.ensuring(Effect.sync(() => standing.waiting.delete(id))),
        );
      });

    const live = (request: HttpClientRequest.HttpClientRequest, url: URL) =>
      Effect.gen(function* () {
        const standing = yield* socketFor;

        if (standing === undefined) return yield* http.execute(request);
        const asked = yield* Effect.result(ask(standing, url));

        if (Result.isSuccess(asked) && asked.success.status !== UNAUTHORIZED) {
          return responseOf(request, asked.success);
        }

        if (Result.isFailure(asked) && asked.failure instanceof SocketStalled) {
          return yield* Effect.fail(
            new HttpClientError.HttpClientError({
              reason: new HttpClientError.TransportError({
                request,
                description: "The live socket gave no answer in time",
              }),
            }),
          );
        }

        yield* end(standing);

        return yield* http.execute(request);
      });

    return HttpClient.make((request, url) =>
      isLiveRead(request, url, serviceOrigin) ? live(request, url) : http.execute(request),
    );
  });
}
