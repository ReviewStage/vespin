import { type CallCredential, readServiceAnswer, webSocketOrigin } from "@repo/features";
import {
  PRODUCT_EVENT,
  productElapsedSeconds,
  productSessionCountBucket,
  type RecordProductEvent,
} from "@repo/features/analytics";
import { type ClientIdentity, clientHeaders } from "@repo/features/client-identity";
import { FUNCTION_DURATION_LIMIT_SECONDS } from "@repo/features/function-duration-limit";
import {
  isHeldRead,
  LIVE_FIRST_PAGE,
  LIVE_POLL,
  LIVE_READ_HOLD,
  LIVE_SOCKET,
  type LiveSocketAnswer,
  type LiveSocketAsk,
  liveSocketAnswerSchema,
  liveSocketTraceSchema,
  liveSocketWakeSchema,
} from "@repo/features/live-wire";
import { openedUnderCredential } from "@repo/features/relay-credential";
import type {
  OpenTerminalSocket,
  TerminalSocket,
  TerminalSocketOpening,
} from "@repo/features/relay-socket";
import { sendTraceOf } from "@repo/features/sentry-tracing";
import { defineMetric, METRIC_KIND, METRIC_UNIT, SyncTelemetry } from "@repo/sync";
import { unparsedWire } from "@repo/wire";
import {
  Clock,
  Deferred,
  Duration,
  Effect,
  Exit,
  Option,
  Result,
  Schema,
  Scope,
  Stream,
} from "effect";
import {
  HttpClient,
  type HttpClientRequest,
  HttpClientResponse,
  HttpTraceContext,
} from "effect/http";
import { millisSince } from "./elapsed.js";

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
  DEAD_AFTER_SILENT: LIVE_READ_HOLD,
} as const;

const UNAUTHORIZED = 401;

const JSON_HEADERS = { "content-type": "application/json" } as const;

const readFrame = readServiceAnswer(
  Schema.fromJsonString(Schema.Union([liveSocketAnswerSchema, liveSocketWakeSchema])),
);

const WATCH_SLOTS = Array.from({ length: 64 }, (_, slot) => slot);

const OK = 200;

const NO_ROWS = "[]";

const readParts = Schema.decodeUnknownOption(
  Schema.fromJsonString(
    Schema.Struct({
      queries: Schema.Record(
        Schema.String,
        Schema.Struct({
          rows: Schema.optionalKey(Schema.String),
          gone: Schema.optionalKey(Schema.Array(Schema.String)),
          sync: Schema.optionalKey(
            Schema.Struct({
              past: Schema.optionalKey(Schema.String),
              heldBack: Schema.optionalKey(Schema.Literal(true)),
            }),
          ),
        }),
      ),
    }),
  ),
);

const SOCKET_OPENING = {
  OPENED: "opened",
  REFUSED: "refused",
  UNREACHABLE: "unreachable",
  TIMEOUT: "timeout",
} as const;

type SocketOpening = (typeof SOCKET_OPENING)[keyof typeof SOCKET_OPENING];

const OTHER_CLOSE = "other";

const CLOSE_CODES = [
  1000,
  1001,
  1002,
  1003,
  1005,
  1006,
  1007,
  1008,
  1009,
  1010,
  1011,
  1012,
  1013,
  1014,
  1015,
  OTHER_CLOSE,
] as const;

const LIVE_SOCKET_METRIC = {
  OPEN_DURATION: defineMetric({
    kind: METRIC_KIND.DISTRIBUTION,
    name: "sync.socket.open_duration",
    unit: METRIC_UNIT.MILLISECOND,
    attributes: {
      outcome: [
        SOCKET_OPENING.OPENED,
        SOCKET_OPENING.REFUSED,
        SOCKET_OPENING.UNREACHABLE,
        SOCKET_OPENING.TIMEOUT,
      ],
    },
  }),
  OPEN_FAILURES: defineMetric({
    kind: METRIC_KIND.COUNTER,
    name: "sync.socket.open_failures",
    attributes: {
      outcome: [SOCKET_OPENING.REFUSED, SOCKET_OPENING.UNREACHABLE, SOCKET_OPENING.TIMEOUT],
    },
  }),
  CLOSES: defineMetric({
    kind: METRIC_KIND.COUNTER,
    name: "sync.socket.closes",
    attributes: { code: CLOSE_CODES, ended_here: [true, false] },
  }),
  STALLS: defineMetric({
    kind: METRIC_KIND.COUNTER,
    name: "sync.socket.stalls",
    attributes: { held: [true, false] },
  }),
  HTTP_FALLBACKS: defineMetric({
    kind: METRIC_KIND.COUNTER,
    name: "sync.socket.http_fallbacks",
    attributes: {},
  }),
  HTTP_FALLBACK_DURATION: defineMetric({
    kind: METRIC_KIND.DISTRIBUTION,
    name: "sync.socket.http_fallback_duration",
    unit: METRIC_UNIT.MILLISECOND,
    attributes: {},
  }),
};

interface StandingSocket {
  readonly socket: TerminalSocket;
  readonly scope: Scope.Closeable;
  readonly openedAt: number;
  readonly waiting: Map<number, Deferred.Deferred<LiveSocketAnswer, SocketEnded>>;
  readonly watching: Map<number, Deferred.Deferred<void, SocketEnded>>;
  heardAt: bigint;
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
  readonly recordProductEvent: RecordProductEvent;
}

function openingOutcome(
  opened: TerminalSocketOpening | { readonly timedOut: true },
): SocketOpening {
  if ("socket" in opened) return SOCKET_OPENING.OPENED;

  if ("refused" in opened) return SOCKET_OPENING.REFUSED;

  return "timedOut" in opened ? SOCKET_OPENING.TIMEOUT : SOCKET_OPENING.UNREACHABLE;
}

function closeCodeOf(code: number): (typeof CLOSE_CODES)[number] {
  return CLOSE_CODES.find((known) => known === code) ?? OTHER_CLOSE;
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

function isPushWokenRead(url: URL): boolean {
  return (
    isHeldRead(url) && (url.searchParams.get(LIVE_POLL.PAGE) ?? LIVE_FIRST_PAGE) === LIVE_FIRST_PAGE
  );
}

function unheldOf(url: URL): URL {
  const unheld = new URL(url);
  unheld.searchParams.set(LIVE_POLL.HOLD, LIVE_POLL.UNHELD);

  return unheld;
}

function standsUnmoved({ status, body }: LiveSocketAnswer): boolean {
  return (
    status === OK &&
    Option.exists(readParts(body), ({ queries }) =>
      Object.values(queries).every(({ rows, gone = [], sync }) => {
        if (gone.length > 0) return false;

        if (sync === undefined) return rows === undefined;

        return (
          (rows ?? NO_ROWS) === NO_ROWS && sync.past !== undefined && sync.heldBack === undefined
        );
      }),
    )
  );
}

const readTrace = Schema.decodeUnknownOption(liveSocketTraceSchema);

function askTrace({ headers }: HttpClientRequest.HttpClientRequest): Pick<LiveSocketAsk, "trace"> {
  const spanned = Option.map(HttpTraceContext.w3c(headers), ({ traceId, spanId, sampled }) => ({
    sentryTrace: `${traceId}-${spanId}-${sampled ? "1" : "0"}`,
  }));

  const trace = readTrace(sendTraceOf(headers) ?? Option.getOrUndefined(spanned));

  return Option.isSome(trace) ? { trace: trace.value } : {};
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
    const telemetry = yield* SyncTelemetry;
    const standings = new Set<StandingSocket>();
    let connection: Connection = NO_CONNECTION;
    let fellBackAt: bigint | undefined;
    let nextId = 0;
    let connected = false;
    let outage: { readonly since: bigint; attempts: number } | undefined;

    const disconnected = Effect.map(Clock.monotonicTimeNanos, (since) => {
      if (!connected) return;
      connected = false;
      outage = { since, attempts: 0 };
      options.recordProductEvent(PRODUCT_EVENT.SYNC_DISCONNECT, {});
    });

    const reconnected = Effect.gen(function* () {
      connected = true;

      if (outage === undefined) return;
      const { since, attempts } = outage;
      outage = undefined;
      options.recordProductEvent(PRODUCT_EVENT.SYNC_RECONNECT, {
        attempt: productSessionCountBucket(attempts),
        offline_seconds: productElapsedSeconds(yield* millisSince(since)),
      });
    });

    const lost = (standing: StandingSocket) =>
      !standing.ended && connection.kind === CONNECTION.OPEN && connection.standing === standing
        ? disconnected
        : Effect.void;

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

        for (const woken of standing.watching.values()) {
          yield* Deferred.fail(woken, new SocketEnded());
        }

        yield* Scope.close(standing.scope, Exit.void);
      });

    const read = (standing: StandingSocket) =>
      Stream.runForEach(standing.socket.arrivals, (arrival) =>
        Effect.gen(function* () {
          if ("close" in arrival) {
            telemetry.count(LIVE_SOCKET_METRIC.CLOSES, 1, {
              code: closeCodeOf(arrival.close),
              ended_here: standing.ended,
            });

            return yield* lost(standing);
          }

          standing.heardAt = yield* Clock.monotonicTimeNanos;

          if (!("text" in arrival)) return;
          const frame = readFrame(unparsedWire(arrival.text));

          if (Result.isFailure(frame)) return;

          if ("wake" in frame.success) {
            for (const slot of frame.success.wake) {
              const woken = standing.watching.get(slot);

              if (woken !== undefined) yield* Deferred.succeed(woken, undefined);
            }

            return;
          }

          const answer = frame.success;
          const waiting = standing.waiting.get(answer.id);
          standing.waiting.delete(answer.id);

          if (waiting !== undefined) yield* Deferred.succeed(waiting, answer);
        }),
      ).pipe(Effect.ensuring(end(standing)));

    const open = Effect.gen(function* () {
      const socketScope = yield* Scope.fork(scope);
      const askedAt = yield* Clock.monotonicTimeNanos;

      const opened = yield* Scope.provide(
        openedUnderCredential(options.credential, options.openSocket, address).pipe(
          Effect.timeoutOrElse({
            duration: LIVE_SOCKET_BOUNDS.OPEN_WITHIN,
            orElse: () => Effect.succeed({ timedOut: true } as const),
          }),
        ),
        socketScope,
      );

      const outcome = openingOutcome(opened);

      telemetry.distribution(LIVE_SOCKET_METRIC.OPEN_DURATION, yield* millisSince(askedAt), {
        outcome,
      });

      if (outcome !== SOCKET_OPENING.OPENED) {
        telemetry.count(LIVE_SOCKET_METRIC.OPEN_FAILURES, 1, { outcome });
      }

      if (!("socket" in opened)) {
        yield* Scope.close(socketScope, Exit.void);

        return { credentialRefused: "refused" in opened && opened.refused === UNAUTHORIZED };
      }

      const standing: StandingSocket = {
        socket: opened.socket,
        scope: socketScope,
        openedAt: yield* Clock.currentTimeMillis,
        waiting: new Map(),
        watching: new Map(),
        heardAt: yield* Clock.monotonicTimeNanos,
        ended: false,
      };

      standings.add(standing);
      yield* Effect.forkIn(read(standing), scope);

      return { standing };
    });

    const askable = (standing: StandingSocket | undefined, now: number) =>
      standing !== undefined &&
      !standing.ended &&
      now - standing.openedAt < Duration.toMillis(LIVE_SOCKET_BOUNDS.ASKED_UNTIL)
        ? standing
        : undefined;

    const openNext = (opening: Connection) =>
      Effect.gen(function* () {
        if (outage !== undefined) outage.attempts += 1;
        const opened = yield* open;

        if (connection !== opening) {
          if ("standing" in opened) yield* end(opened.standing);

          return;
        }

        if ("standing" in opened) {
          connection = { kind: CONNECTION.OPEN, standing: opened.standing };
          yield* reconnected;

          if (fellBackAt !== undefined) {
            telemetry.distribution(
              LIVE_SOCKET_METRIC.HTTP_FALLBACK_DURATION,
              yield* millisSince(fellBackAt),
              {},
            );
            fellBackAt = undefined;
          }

          return;
        }

        if (!opened.credentialRefused) yield* disconnected;
        const now = yield* Clock.currentTimeMillis;
        connection = {
          kind: CONNECTION.HTTP,
          until: now + Duration.toMillis(LIVE_SOCKET_BOUNDS.HTTP_AFTER_FAILED_OPEN),
        };

        if (fellBackAt === undefined) {
          fellBackAt = yield* Clock.monotonicTimeNanos;
          telemetry.count(LIVE_SOCKET_METRIC.HTTP_FALLBACKS, 1, {});
        }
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

    const ask = (
      standing: StandingSocket,
      request: HttpClientRequest.HttpClientRequest,
      url: URL,
      watch?: number,
    ) =>
      Effect.gen(function* () {
        const path = `${url.pathname}${url.search}`;
        const id = nextId++;
        const answered = yield* Deferred.make<LiveSocketAnswer, SocketEnded>();

        if (standing.ended) return yield* Effect.fail(new SocketEnded());
        standing.waiting.set(id, answered);

        const asked: LiveSocketAsk = {
          id,
          path,
          ...askTrace(request),
          ...(watch !== undefined && { watch }),
        };

        yield* standing.socket.send({ text: JSON.stringify(asked) });

        const held = isHeldRead(url);

        const within = held
          ? LIVE_SOCKET_BOUNDS.ANSWER_WITHIN.HELD
          : LIVE_SOCKET_BOUNDS.ANSWER_WITHIN.USUAL;

        return yield* Deferred.await(answered).pipe(
          Effect.mapError((): SocketEnded | SocketStalled => new SocketEnded()),
          Effect.timeoutOrElse({
            duration: within,
            orElse: () =>
              Effect.gen(function* () {
                telemetry.count(LIVE_SOCKET_METRIC.STALLS, 1, { held });
                const silentFor = yield* millisSince(standing.heardAt);

                if (silentFor >= Duration.toMillis(LIVE_SOCKET_BOUNDS.DEAD_AFTER_SILENT)) {
                  yield* lost(standing);
                  yield* end(standing);
                }

                return yield* Effect.fail(new SocketStalled());
              }),
          }),
          Effect.ensuring(Effect.sync(() => standing.waiting.delete(id))),
        );
      });

    const askUntilMoved = (
      standing: StandingSocket,
      request: HttpClientRequest.HttpClientRequest,
      url: URL,
      slot: number,
    ) =>
      Effect.suspend(() => {
        const unheld = unheldOf(url);
        let unmoved: LiveSocketAnswer | undefined;

        return Effect.gen(function* () {
          while (true) {
            const woken = Deferred.makeUnsafe<void, SocketEnded>();
            standing.watching.set(slot, woken);
            const answer = yield* ask(standing, request, unheld, slot);

            if (!standsUnmoved(answer)) return answer;
            unmoved = answer;
            yield* Deferred.await(woken);
          }
        }).pipe(
          Effect.timeoutOrElse({
            duration: LIVE_READ_HOLD,
            orElse: () => Effect.fail(new SocketStalled()),
          }),
          Effect.catch((failure) =>
            unmoved === undefined ? Effect.fail(failure) : Effect.succeed(unmoved),
          ),
        );
      });

    const takeSlot = (standing: StandingSocket) =>
      Effect.sync(() => {
        const slot = WATCH_SLOTS.find((each) => !standing.watching.has(each));

        if (slot !== undefined) standing.watching.set(slot, Deferred.makeUnsafe());

        return slot;
      });

    const freeSlot = (standing: StandingSocket, slot: number) =>
      Effect.suspend(() =>
        standing.ended
          ? Effect.void
          : standing.socket.send({ text: JSON.stringify({ unwatch: slot }) }),
      ).pipe(Effect.andThen(Effect.sync(() => standing.watching.delete(slot))));

    const askPushWoken = (
      standing: StandingSocket,
      request: HttpClientRequest.HttpClientRequest,
      url: URL,
    ) =>
      Effect.acquireUseRelease(
        takeSlot(standing),
        (slot) =>
          slot === undefined
            ? ask(standing, request, url)
            : askUntilMoved(standing, request, url, slot),
        (slot) => (slot === undefined ? Effect.void : freeSlot(standing, slot)),
      );

    const live = (request: HttpClientRequest.HttpClientRequest, url: URL) =>
      Effect.gen(function* () {
        const standing = yield* socketFor;

        if (standing === undefined) return yield* http.execute(request);

        const asked = yield* Effect.result(
          isPushWokenRead(url) ? askPushWoken(standing, request, url) : ask(standing, request, url),
        );

        if (Result.isSuccess(asked) && asked.success.status !== UNAUTHORIZED) {
          return responseOf(request, asked.success);
        }

        const stalled = Result.isFailure(asked) && asked.failure instanceof SocketStalled;

        if (!stalled) yield* end(standing);

        return yield* http.execute(request);
      });

    return HttpClient.make((request, url) =>
      isLiveRead(request, url, serviceOrigin) ? live(request, url) : http.execute(request),
    );
  });
}
