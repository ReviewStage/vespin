import { expect, it } from "@effect/vitest";
import { fixedBearer, HOSTED_SERVICE_PATH } from "@repo/features";
import type { RecordProductEvent } from "@repo/features/analytics";
import { CLIENT_PLATFORM, HOSTED_API_VERSION } from "@repo/features/client-identity";
import {
  LIVE_READ_HOLD,
  type LiveSocketAsk,
  type LiveSocketClientFrame,
  liveSocketClientFrameSchema,
} from "@repo/features/live-wire";
import type {
  OpenTerminalSocket,
  TerminalSocketArrival,
  TerminalSocketOpening,
} from "@repo/features/relay-socket";
import { SyncTelemetry } from "@repo/sync";
import {
  type Cause,
  Deferred,
  Duration,
  Effect,
  Fiber,
  Latch,
  PubSub,
  Queue,
  Schema,
  Stream,
  Tracer,
} from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { TestClock } from "effect/testing";
import { liveSocketClient } from "./live-socket.js";
import { recordingTelemetry } from "./testing/recording-telemetry.js";

const SERVICE = "https://app.test";
const TASKS_PATH = "/api/live/tasks?userId=user-1&poll=true&after=d1";
const TASKS_POLL = `${SERVICE}${TASKS_PATH}`;
const TASKS_ASKED = `${TASKS_PATH}&hold=false`;
const HTTP_BODY = JSON.stringify({ over: "http" });
const INBOX_READ = `${SERVICE}${HOSTED_SERVICE_PATH.INBOX_READ}`;

function queryBody(part: {
  readonly rows?: readonly unknown[];
  readonly cursor?: { readonly past: string; readonly next: string };
}) {
  const { rows, cursor } = part;

  return JSON.stringify({
    url: "vespin-poll:",
    queries: {
      tasks: {
        capability: "",
        queryFingerprint: "",
        expiresAt: 0,
        digest: rows === undefined ? "d1" : "d2",
        rows: rows === undefined ? undefined : JSON.stringify(rows),
        cursor,
      },
    },
  });
}

const scriptedSocket = Effect.gen(function* () {
  const arrivals = yield* Queue.unbounded<TerminalSocketArrival, Cause.Done>();
  const asked = yield* Queue.unbounded<LiveSocketAsk>();
  const unwatched: number[] = [];
  const read = yield* Deferred.make<void>();
  const closed = yield* Deferred.make<void>();
  const state = { closed: false };
  const frames: string[] = [];

  const opening: TerminalSocketOpening = {
    socket: {
      arrivals: Stream.unwrap(
        Effect.as(Deferred.succeed(read, undefined), Stream.fromQueue(arrivals)),
      ),
      send: (frame) =>
        "text" in frame
          ? Effect.suspend(() => {
              frames.push(frame.text);

              const sent: LiveSocketClientFrame = Schema.decodeUnknownSync(
                liveSocketClientFrameSchema,
              )(JSON.parse(frame.text));

              if ("unwatch" in sent) {
                unwatched.push(sent.unwatch);

                return Effect.void;
              }

              return Effect.asVoid(Queue.offer(asked, sent));
            })
          : Effect.void,
    },
  };

  return {
    opening,
    state,
    frames,
    unwatched,
    pending: Queue.size(asked),
    reading: Deferred.await(read),
    closed: Deferred.await(closed),
    asked: Queue.take(asked),
    answer: (id: number, status: number, body: string) =>
      Queue.offer(arrivals, { text: JSON.stringify({ id, status, body }) }),
    wake: (...slots: number[]) =>
      Queue.offer(arrivals, { text: JSON.stringify({ wake: slots, x: "9" }) }),
    cut: Effect.andThen(Queue.offer(arrivals, { close: 1006 }), Queue.end(arrivals)),
    closing: Effect.andThen(
      Effect.andThen(
        Effect.sync(() => {
          state.closed = true;
        }),
        Deferred.succeed(closed, undefined),
      ),
      Effect.andThen(Queue.offer(arrivals, { close: 1000 }), Queue.end(arrivals)),
    ),
  };
});

type Scripted = Effect.Success<typeof scriptedSocket>;

const scriptedRelay = Effect.gen(function* () {
  const gate = yield* Latch.make(true);
  const answers: TerminalSocketOpening[] = [];
  const opened = yield* Queue.unbounded<Scripted>();
  const addresses: string[] = [];

  const open: OpenTerminalSocket = (url, headers) =>
    Effect.gen(function* () {
      addresses.push(`${url} ${headers.authorization ?? ""}`);
      yield* gate.await;
      const refused = answers.shift();

      if (refused !== undefined) return refused;
      const scripted = yield* scriptedSocket;
      yield* Effect.addFinalizer(() => scripted.closing);
      yield* Queue.offer(opened, scripted);

      return scripted.opening;
    });

  return { open, opened: Queue.take(opened), addresses, gate, answers };
});

function scriptedHttp() {
  const asked: string[] = [];

  const client = HttpClient.make((request) =>
    Effect.sync(() => {
      asked.push(`${request.method} ${request.url}`);

      return HttpClientResponse.fromWeb(request, new Response(HTTP_BODY, { status: 200 }));
    }),
  );

  return { client, asked };
}

const subject = Effect.gen(function* () {
  const relay = yield* scriptedRelay;
  const http = scriptedHttp();
  const stale = yield* PubSub.unbounded<void>();
  const telemetry = recordingTelemetry();
  const counted: unknown[] = [];

  const recordProductEvent: RecordProductEvent = (name, properties) =>
    void counted.push([name, properties]);

  const client = yield* liveSocketClient({
    http: http.client,
    openSocket: relay.open,
    credential: fixedBearer("token-1"),
    serviceBaseUrl: SERVICE,
    client: { platform: CLIENT_PLATFORM.DESKTOP, version: "0.30.0" },
    stale: Stream.fromSubscription(yield* PubSub.subscribe(stale)),
    recordProductEvent,
  }).pipe(Effect.provideService(SyncTelemetry, telemetry.sink));

  const get = (url: string) =>
    Effect.forkChild(
      Effect.flatMap(client.execute(HttpClientRequest.get(url)), (response) =>
        Effect.map(response.text, (text) => ({ status: response.status, text })),
      ),
    );

  const poll = get(TASKS_POLL);

  return {
    relay,
    http,
    client,
    get,
    poll,
    telemetry,
    counted,
    stale: PubSub.publish(stale, undefined),
  };
});

it.effect(
  "a live read travels over the socket as its path and query, a write over HTTP, and a 401 closes the socket and asks again over HTTP",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const { relay, http, client, poll } = yield* subject;

        expect(yield* Fiber.join(yield* poll)).toStrictEqual({ status: 200, text: HTTP_BODY });
        const socket = yield* relay.opened;
        expect(relay.addresses).toStrictEqual([
          `wss://app.test/api/live/socket?vespin-client=desktop%2F0.30.0&vespin-api-version=${HOSTED_API_VERSION} Bearer token-1`,
        ]);
        yield* socket.reading;

        const polled = yield* poll;
        const ask = yield* socket.asked;
        expect(ask.path).toBe(TASKS_ASKED);
        yield* socket.answer(ask.id, 200, JSON.stringify({ rows: [] }));
        expect(yield* Fiber.join(polled)).toStrictEqual({
          status: 200,
          text: JSON.stringify({ rows: [] }),
        });

        const wrote = yield* client.execute(HttpClientRequest.put(INBOX_READ));
        expect(wrote.status).toBe(200);
        expect(http.asked, "a write never rides the socket").toStrictEqual([
          `GET ${TASKS_POLL}`,
          `PUT ${INBOX_READ}`,
        ]);

        const refused = yield* poll;
        const stale = yield* socket.asked;
        yield* socket.answer(stale.id, 401, JSON.stringify({ error: "invalid-token" }));
        expect(yield* Fiber.join(refused)).toStrictEqual({ status: 200, text: HTTP_BODY });
        expect(http.asked).toStrictEqual([
          `GET ${TASKS_POLL}`,
          `PUT ${INBOX_READ}`,
          `GET ${TASKS_POLL}`,
        ]);
        expect(socket.state.closed, "the socket whose credential was refused is closed").toBe(true);
      }),
    ),
);

it.effect(
  "a rotating socket keeps answering live reads until its replacement opens, and one too old to answer is not asked",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const { relay, http, poll } = yield* subject;
        const overSocket = { status: 200, text: "{}" };

        yield* Fiber.join(yield* poll);
        const first = yield* relay.opened;
        yield* first.reading;
        expect(http.asked.length).toBe(1);

        yield* TestClock.adjust("725 seconds");
        yield* relay.gate.close;

        for (let asks = 0; asks < 2; asks++) {
          const polled = yield* poll;
          const ask = yield* first.asked;
          yield* first.answer(ask.id, 200, "{}");
          expect(yield* Fiber.join(polled)).toStrictEqual(overSocket);
        }

        yield* relay.gate.open;
        const second = yield* relay.opened;
        yield* second.reading;

        const polled = yield* poll;
        const ask = yield* second.asked;
        yield* second.answer(ask.id, 200, "{}");
        expect(yield* Fiber.join(polled)).toStrictEqual(overSocket);
        expect(http.asked.length, "no read went over HTTP while the socket rotated").toBe(1);

        expect(first.state.closed).toBe(false);
        yield* TestClock.adjust(Duration.sum(LIVE_READ_HOLD, Duration.seconds(15)));
        yield* first.closed;
        expect(first.state.closed, "the rotated socket is closed once drained").toBe(true);

        yield* TestClock.adjust("800 seconds");
        expect(yield* Fiber.join(yield* poll)).toStrictEqual({ status: 200, text: HTTP_BODY });
      }),
    ),
);

it.effect(
  "a socket the device's sleep may have cut is closed at once: its held read is asked over HTTP and the next goes over a new socket",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const { relay, http, poll, stale } = yield* subject;

        yield* Fiber.join(yield* poll);
        const first = yield* relay.opened;
        yield* first.reading;
        const held = yield* poll;
        yield* first.asked;

        yield* stale;
        expect(yield* Fiber.join(held)).toStrictEqual({ status: 200, text: HTTP_BODY });
        yield* first.closed;
        expect(http.asked.length).toBe(2);

        const second = yield* relay.opened;
        yield* second.reading;
        const polled = yield* poll;
        const ask = yield* second.asked;
        yield* second.answer(ask.id, 200, "{}");
        expect(yield* Fiber.join(polled)).toStrictEqual({ status: 200, text: "{}" });
      }),
    ),
);

it.effect("a socket still opening when it goes stale is closed as it opens, and never asked", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const { relay, poll, stale } = yield* subject;

      yield* relay.gate.close;
      yield* Fiber.join(yield* poll);
      yield* stale;
      yield* Effect.repeat(Effect.yieldNow, { times: 20 });
      yield* relay.gate.open;

      const sockets = [yield* relay.opened, yield* relay.opened];
      yield* Effect.repeat(Effect.yieldNow, { times: 20 });
      expect(sockets.map((socket) => socket.state.closed).toSorted()).toEqual([false, true]);

      const polled = yield* poll;
      const standing = sockets.find((socket) => !socket.state.closed);

      if (standing === undefined) throw new Error("no socket stands");
      const ask = yield* standing.asked;
      yield* standing.answer(ask.id, 200, "{}");
      expect(yield* Fiber.join(polled)).toStrictEqual({ status: 200, text: "{}" });
    }),
  ),
);

it.effect(
  "an unheld read unanswered for 8 seconds is asked over HTTP and leaves the socket's other reads waiting, and closes only a socket silent for a whole hold",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const { relay, http, client, poll, counted } = yield* subject;
        const unheld = `${SERVICE}/api/live/messages?userId=user-1&sync=5&hold=false`;

        const open = Effect.forkChild(
          Effect.flatMap(client.execute(HttpClientRequest.get(unheld)), ({ text }) => text),
        );

        yield* Fiber.join(yield* poll);
        const socket = yield* relay.opened;
        yield* socket.reading;

        const held = yield* poll;
        const ask = yield* socket.asked;
        yield* socket.answer(ask.id, 200, queryBody({}));
        const slow = yield* open;
        yield* socket.asked;
        yield* TestClock.adjust("8 seconds");
        expect(yield* Fiber.join(slow)).toBe(HTTP_BODY);
        expect(http.asked).toStrictEqual([`GET ${TASKS_POLL}`, `GET ${unheld}`]);
        expect(socket.state.closed, "a slow read is no dead socket").toBe(false);
        expect(held.pollUnsafe(), "a held read still waits").toBeUndefined();
        yield* socket.wake(0);
        const again = yield* socket.asked;
        yield* socket.answer(again.id, 200, "{}");
        expect(yield* Fiber.join(held)).toStrictEqual({ status: 200, text: "{}" });
        expect(counted).toEqual([]);

        yield* TestClock.adjust(LIVE_READ_HOLD);
        const unheard = yield* open;
        yield* socket.asked;
        yield* TestClock.adjust("8 seconds");
        expect(yield* Fiber.join(unheard)).toBe(HTTP_BODY);
        expect(socket.state.closed, "a socket silent for a whole hold is dead").toBe(true);
      }),
    ),
);

it.effect(
  "a socket is measured as it opens, fails to open, falls back to HTTP, stalls, and closes",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const { relay, poll, telemetry } = yield* subject;

        relay.answers.push({ refused: 503 });
        yield* Fiber.join(yield* poll);
        yield* Effect.repeat(Effect.yieldNow, { times: 20 });
        yield* relay.gate.close;
        yield* TestClock.adjust("30 seconds");
        yield* Fiber.join(yield* poll);
        yield* TestClock.adjust("10 seconds");
        yield* TestClock.adjust("30 seconds");
        yield* Fiber.join(yield* poll);
        yield* TestClock.adjust("2 seconds");
        yield* relay.gate.open;

        const first = yield* relay.opened;
        yield* first.reading;
        yield* Effect.repeat(Effect.yieldNow, { times: 20 });

        expect(telemetry.of("sync.socket.open_duration")).toEqual([
          { value: 0, outcome: "refused" },
          { value: 10_000, outcome: "timeout" },
          { value: 2_000, outcome: "opened" },
        ]);
        expect(telemetry.of("sync.socket.open_failures")).toEqual([
          { value: 1, outcome: "refused" },
          { value: 1, outcome: "timeout" },
        ]);
        expect(telemetry.of("sync.socket.http_fallbacks")).toEqual([{ value: 1 }]);
        expect(telemetry.of("sync.socket.http_fallback_duration")).toEqual([{ value: 72_000 }]);

        yield* TestClock.adjust(LIVE_READ_HOLD);
        const stalled = yield* poll;
        yield* first.asked;
        yield* TestClock.adjust("8 seconds");
        expect(yield* Fiber.join(stalled)).toStrictEqual({ status: 200, text: HTTP_BODY });
        expect(telemetry.of("sync.socket.stalls")).toEqual([{ value: 1, held: false }]);

        yield* Fiber.join(yield* poll);
        const second = yield* relay.opened;
        yield* second.reading;
        yield* second.cut;
        yield* Effect.repeat(Effect.yieldNow, { times: 20 });
        expect(telemetry.of("sync.socket.closes")).toEqual([
          { value: 1, code: 1000, ended_here: true },
          { value: 1, code: 1006, ended_here: false },
        ]);
      }),
    ),
);

it.effect(
  "an ask carries the trace of the read that made it, a send's own before the read's span, and no other header",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const { relay, client, poll } = yield* subject;
        yield* Fiber.join(yield* poll);
        const socket = yield* relay.opened;
        yield* socket.reading;

        const sent = {
          sentryTrace: "771a43a4192642f0b136d5159a501700-b7ad6b7169203331-1",
          baggage: "sentry-trace_id=771a43a4192642f0b136d5159a501700,sentry-sampled=true",
        };

        const pressed = yield* Effect.forkChild(
          client.execute(
            HttpClientRequest.get(TASKS_POLL, {
              headers: {
                "sentry-trace": sent.sentryTrace,
                baggage: sent.baggage,
                authorization: "Bearer private-token",
                cookie: "session=private-cookie",
              },
            }),
          ),
        );

        const ask = yield* socket.asked;
        yield* socket.answer(ask.id, 200, "{}");
        yield* Fiber.join(pressed);
        expect(JSON.parse(socket.frames[0] ?? "")).toStrictEqual({
          id: ask.id,
          path: TASKS_ASKED,
          trace: sent,
          watch: 0,
        });

        const reading = yield* Effect.forkChild(
          Effect.withSpan(client.execute(HttpClientRequest.get(TASKS_POLL)), "read", {
            parent: Tracer.externalSpan({
              traceId: "0af7651916cd43dd8448eb211c80319c",
              spanId: "00f067aa0ba902b7",
              sampled: false,
            }),
          }),
        );

        const plain = yield* socket.asked;
        yield* socket.answer(plain.id, 200, "{}");
        yield* Fiber.join(reading);
        expect(plain.trace?.sentryTrace).toMatch(
          /^0af7651916cd43dd8448eb211c80319c-[0-9a-f]{16}-0$/,
        );
        expect(plain.trace?.baggage).toBeUndefined();
      }),
    ),
);

const settled = Effect.repeat(Effect.yieldNow, { times: 20 });

it.effect(
  "an outage is counted once as the socket is lost and once as it is back, by its attempts and length on rungs",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const { relay, poll, counted } = yield* subject;

        yield* Fiber.join(yield* poll);
        const first = yield* relay.opened;
        yield* first.reading;
        yield* settled;
        expect(counted, "a first connection is no reconnection").toEqual([]);

        yield* first.cut;
        yield* settled;
        expect(counted).toEqual([["sync:disconnect", {}]]);

        relay.answers.push({ refused: 503 }, { refused: 503 });

        for (let tries = 0; tries < 2; tries++) {
          yield* Fiber.join(yield* poll);
          yield* settled;
          yield* TestClock.adjust("36 seconds");
        }

        expect(counted, "a failed attempt is no second disconnect").toHaveLength(1);
        yield* Fiber.join(yield* poll);
        const second = yield* relay.opened;
        yield* second.reading;
        yield* settled;
        expect(counted.slice(1)).toEqual([["sync:reconnect", { attempt: 2, offline_seconds: 60 }]]);
      }),
    ),
);

it.effect("a stalled socket is an outage, and one closed here to rotate or reopen is not", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const { relay, poll, counted, stale } = yield* subject;

      yield* Fiber.join(yield* poll);
      const first = yield* relay.opened;
      yield* first.reading;

      yield* TestClock.adjust("725 seconds");
      const rotating = yield* poll;
      const ask = yield* first.asked;
      yield* first.answer(ask.id, 200, "{}");
      yield* Fiber.join(rotating);
      const second = yield* relay.opened;
      yield* second.reading;
      yield* TestClock.adjust(Duration.sum(LIVE_READ_HOLD, Duration.seconds(15)));
      yield* first.closed;

      yield* stale;
      yield* second.closed;
      const third = yield* relay.opened;
      yield* third.reading;
      yield* settled;
      expect(counted).toEqual([]);

      yield* TestClock.adjust(LIVE_READ_HOLD);
      const stalled = yield* poll;
      yield* third.asked;
      yield* TestClock.adjust("8 seconds");
      yield* Fiber.await(stalled);
      yield* Fiber.join(yield* poll);
      const fourth = yield* relay.opened;
      yield* fourth.reading;
      yield* settled;
      expect(counted).toEqual([
        ["sync:disconnect", {}],
        ["sync:reconnect", { attempt: 1, offline_seconds: 0 }],
      ]);
    }),
  ),
);

it.effect.each([
  ["a refused credential is no outage", 401, []],
  ["an unavailable service is one", 503, [["sync:disconnect", {}]]],
] as const)("when a rotating socket's replacement is refused, %s", ([, refused, expected]) =>
  Effect.scoped(
    Effect.gen(function* () {
      const { relay, poll, counted } = yield* subject;

      yield* Fiber.join(yield* poll);
      const first = yield* relay.opened;
      yield* first.reading;
      yield* TestClock.adjust("725 seconds");

      relay.answers.push({ refused }, { refused });
      const rotating = yield* poll;
      const ask = yield* first.asked;
      yield* first.answer(ask.id, 200, "{}");
      yield* Fiber.join(rotating);
      yield* settled;

      expect(counted).toEqual(expected);
    }),
  ),
);

const DELTA_PATH = "/api/live/messages?userId=user-1&poll=true&sync=5";
const DELTA_POLL = `${SERVICE}${DELTA_PATH}`;
const DELTA_ASKED = `${DELTA_PATH}&hold=false`;

function deltaBody(part: {
  readonly rows?: readonly unknown[];
  readonly gone?: readonly string[];
  readonly past?: string | undefined;
  readonly next?: string;
  readonly heldBack?: true;
}) {
  const { rows = [], gone, next = "5", heldBack } = part;
  const past = "past" in part ? part.past : "5";

  return JSON.stringify({
    url: "vespin-poll:",
    queries: {
      messages: {
        capability: "",
        queryFingerprint: "",
        expiresAt: 0,
        rows: JSON.stringify(rows),
        sync: { past, next, heldBack },
        gone,
      },
    },
  });
}

const UNMOVED = deltaBody({});
const MOVED = deltaBody({ rows: [{ id: "message-1" }], next: "9" });

const openSubject = Effect.gen(function* () {
  const on = yield* subject;
  yield* Fiber.join(yield* on.poll);
  const socket = yield* on.relay.opened;
  yield* socket.reading;

  return { ...on, socket };
});

it.effect(
  "an unmoved delta read waits for its slot's wake, and is asked again until it moves",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const { http, get, socket } = yield* openSubject;
        const held = yield* get(DELTA_POLL);
        const first = yield* socket.asked;
        expect(first).toMatchObject({ path: DELTA_ASKED, watch: 0 });
        yield* socket.answer(first.id, 200, UNMOVED);
        yield* socket.wake(7);
        yield* settled;
        expect(yield* socket.pending, "another slot's wake asks nothing").toBe(0);
        expect(held.pollUnsafe()).toBeUndefined();

        yield* TestClock.adjust("20 seconds");
        yield* socket.wake(3, 0);
        const second = yield* socket.asked;
        expect(second).toMatchObject({ path: DELTA_ASKED, watch: 0 });
        yield* socket.answer(second.id, 200, deltaBody({ next: "8" }));
        yield* settled;
        expect(held.pollUnsafe(), "a later sync with no rows is no change").toBeUndefined();

        yield* socket.wake(0);
        const third = yield* socket.asked;
        yield* socket.answer(third.id, 200, MOVED);
        expect(yield* Fiber.join(held)).toStrictEqual({ status: 200, text: MOVED });
        expect(socket.unwatched).toEqual([0]);

        yield* socket.wake(0);
        yield* settled;
        expect(yield* socket.pending, "a wake for a freed slot asks nothing").toBe(0);
        expect(http.asked).toHaveLength(1);
      }),
    ),
);

it.effect.each([
  ["query", TASKS_PATH, queryBody({}), queryBody({ rows: [{ id: "task-1" }] })],
  ["query emptied of its rows", TASKS_PATH, queryBody({}), queryBody({ rows: [] })],
  [
    "cursor",
    "/api/live/agent-transcript?id=agent-1&after=d1&cursor=c1",
    queryBody({ cursor: { past: "c1", next: "c1" } }),
    queryBody({ rows: [{ id: "message-1" }], cursor: { past: "c1", next: "c2" } }),
  ],
] as const)(
  "an unmoved %s read past a digest waits for its slot's wake, and is asked again until it carries rows",
  ([, path, unmoved, moved]) =>
    Effect.scoped(
      Effect.gen(function* () {
        const { http, get, socket } = yield* openSubject;
        const asked = { path: `${path}&hold=false`, watch: 0 };
        const held = yield* get(`${SERVICE}${path}`);
        const first = yield* socket.asked;
        expect(first).toMatchObject(asked);
        yield* socket.answer(first.id, 200, unmoved);
        yield* settled;
        expect(held.pollUnsafe()).toBeUndefined();
        expect(socket.unwatched).toEqual([]);

        yield* socket.wake(0);
        const second = yield* socket.asked;
        expect(second).toMatchObject(asked);
        yield* socket.answer(second.id, 200, moved);
        expect(yield* Fiber.join(held)).toStrictEqual({ status: 200, text: moved });
        expect(socket.unwatched).toEqual([0]);
        expect(http.asked).toHaveLength(1);
      }),
    ),
);

it.effect("a wake that lands before its answer is not lost", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const { get, socket } = yield* openSubject;
      const held = yield* get(DELTA_POLL);
      const first = yield* socket.asked;
      yield* socket.wake(0);
      yield* socket.answer(first.id, 200, UNMOVED);
      const second = yield* socket.asked;
      yield* socket.answer(second.id, 200, MOVED);
      expect(yield* Fiber.join(held)).toStrictEqual({ status: 200, text: MOVED });
    }),
  ),
);

it.effect.each([
  ["rows", 200, MOVED],
  ["gone rows", 200, deltaBody({ gone: ["message-1"] })],
  ["a held back sync", 200, deltaBody({ heldBack: true })],
  ["a whole answer", 200, deltaBody({ past: undefined })],
  ["a refusal", 503, JSON.stringify({ error: "unavailable" })],
] as const)(
  "a delta read answered with %s returns at once and frees its slot",
  ([, status, body]) =>
    Effect.scoped(
      Effect.gen(function* () {
        const { get, socket } = yield* openSubject;
        const held = yield* get(DELTA_POLL);
        const ask = yield* socket.asked;
        yield* socket.answer(ask.id, status, body);
        expect(yield* Fiber.join(held)).toStrictEqual({ status, text: body });
        expect(socket.unwatched).toEqual([0]);
        const next = yield* get(DELTA_POLL);
        expect((yield* socket.asked).watch, "the slot is free again").toBe(0);
        yield* Fiber.interrupt(next);
      }),
    ),
);

it.effect("a delta read no wake reaches answers unmoved once its hold is over", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const { http, get, socket, telemetry } = yield* openSubject;
      const held = yield* get(DELTA_POLL);
      const ask = yield* socket.asked;
      yield* socket.answer(ask.id, 200, UNMOVED);
      yield* settled;
      yield* TestClock.adjust(Duration.subtract(LIVE_READ_HOLD, Duration.seconds(1)));
      expect(held.pollUnsafe()).toBeUndefined();
      yield* TestClock.adjust("1 second");
      expect(yield* Fiber.join(held)).toStrictEqual({ status: 200, text: UNMOVED });
      expect(socket.unwatched).toEqual([0]);
      expect(socket.state.closed, "a quiet wait is no dead socket").toBe(false);
      expect(telemetry.of("sync.socket.stalls")).toEqual([]);
      expect(http.asked).toHaveLength(1);
    }),
  ),
);

it.effect("a delta read interrupted as it waits frees its slot", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const { get, socket } = yield* openSubject;
      const held = yield* get(DELTA_POLL);
      const ask = yield* socket.asked;
      yield* socket.answer(ask.id, 200, UNMOVED);
      yield* settled;
      expect(socket.unwatched).toEqual([]);
      yield* Fiber.interrupt(held);
      expect(socket.unwatched).toEqual([0]);
    }),
  ),
);

it.effect("a delta read whose socket closes as it waits answers as it last stood", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const { http, get, socket } = yield* openSubject;
      const held = yield* get(DELTA_POLL);
      const ask = yield* socket.asked;
      yield* socket.answer(ask.id, 200, UNMOVED);
      yield* settled;
      yield* socket.cut;
      expect(yield* Fiber.join(held)).toStrictEqual({ status: 200, text: UNMOVED });
      expect(http.asked).toHaveLength(1);
    }),
  ),
);

it.effect(
  "a delta read past the socket's 64 slots, a later page, and a cursor read past no digest are asked without a watch",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const { get, socket } = yield* openSubject;
        const slots: (number | undefined)[] = [];

        for (let each = 0; each < 64; each++) {
          yield* get(DELTA_POLL);
          slots.push((yield* socket.asked).watch);
        }

        expect(new Set(slots)).toEqual(new Set(Array.from({ length: 64 }, (_, slot) => slot)));

        yield* get(DELTA_POLL);
        const over = yield* socket.asked;
        expect(over.path).toBe(DELTA_PATH);
        expect(over.watch).toBeUndefined();

        yield* socket.answer(over.id - 1, 200, MOVED);
        yield* settled;
        expect(socket.unwatched).toEqual([63]);

        for (const path of [
          `${DELTA_PATH}&page=token`,
          "/api/live/agent-transcript?id=agent-1&cursor=c1",
        ]) {
          yield* get(`${SERVICE}${path}`);
          const ask = yield* socket.asked;
          expect(ask.path).toBe(path);
          expect(ask.watch).toBeUndefined();
        }
      }),
    ),
);
