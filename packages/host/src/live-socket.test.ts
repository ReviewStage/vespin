import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { fixedBearer, HOSTED_SERVICE_PATH } from "@repo/features";
import { CLIENT_PLATFORM, HOSTED_API_VERSION } from "@repo/features/client-identity";
import { type LiveSocketAsk, liveSocketAskSchema } from "@repo/features/live-wire";
import type {
  OpenTerminalSocket,
  TerminalSocketArrival,
  TerminalSocketOpening,
} from "@repo/features/relay-socket";
import { type Cause, Deferred, Effect, Fiber, Latch, Queue, Schema, Stream } from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { TestClock } from "effect/testing";
import { liveSocketClient } from "./live-socket.js";

const SERVICE = "https://app.test";
const TASKS_POLL = `${SERVICE}/api/live/tasks?userId=user-1&poll=true&after=d1`;
const HTTP_BODY = JSON.stringify({ over: "http" });
const INBOX_READ = `${SERVICE}${HOSTED_SERVICE_PATH.INBOX_READ}`;

const scriptedSocket = Effect.gen(function* () {
  const arrivals = yield* Queue.unbounded<TerminalSocketArrival, Cause.Done>();
  const asked = yield* Queue.unbounded<LiveSocketAsk>();
  const read = yield* Deferred.make<void>();
  const state = { closed: false };

  const opening: TerminalSocketOpening = {
    socket: {
      arrivals: Stream.unwrap(
        Effect.as(Deferred.succeed(read, undefined), Stream.fromQueue(arrivals)),
      ),
      send: (frame) =>
        "text" in frame
          ? Effect.asVoid(
              Queue.offer(
                asked,
                Schema.decodeUnknownSync(liveSocketAskSchema)(JSON.parse(frame.text)),
              ),
            )
          : Effect.void,
      pause: Effect.void,
      resume: Effect.void,
    },
  };

  return {
    opening,
    state,
    reading: Deferred.await(read),
    asked: Queue.take(asked),
    answer: (id: number, status: number, body: string) =>
      Queue.offer(arrivals, { text: JSON.stringify({ id, status, body }) }),
    closing: Effect.andThen(Queue.offer(arrivals, { close: 1000 }), Queue.end(arrivals)),
  };
});

type Scripted = Effect.Success<typeof scriptedSocket>;

const scriptedRelay = Effect.gen(function* () {
  const gate = yield* Latch.make(true);
  const opened = yield* Queue.unbounded<Scripted>();
  const addresses: string[] = [];

  const open: OpenTerminalSocket = (url, headers) =>
    Effect.gen(function* () {
      addresses.push(`${url} ${headers.authorization ?? ""}`);
      yield* gate.await;
      const scripted = yield* scriptedSocket;
      yield* Effect.addFinalizer(() =>
        Effect.andThen(
          Effect.sync(() => {
            scripted.state.closed = true;
          }),
          scripted.closing,
        ),
      );
      yield* Queue.offer(opened, scripted);

      return scripted.opening;
    });

  return { open, opened: Queue.take(opened), addresses, gate };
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

  const client = yield* liveSocketClient({
    http: http.client,
    openSocket: relay.open,
    credential: fixedBearer("token-1"),
    serviceBaseUrl: SERVICE,
    client: { platform: CLIENT_PLATFORM.DESKTOP, version: "0.30.0" },
  });

  const poll = Effect.forkChild(
    Effect.flatMap(client.execute(HttpClientRequest.get(TASKS_POLL)), (response) =>
      Effect.map(response.text, (text) => ({ status: response.status, text })),
    ),
  );

  return { relay, http, client, poll };
});

it.effect(
  "a live read travels over the socket as its path and query, a write over HTTP, and a 401 closes the socket and asks again over HTTP",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const { relay, http, client, poll } = yield* subject;

        assert.deepEqual(yield* Fiber.join(yield* poll), { status: 200, text: HTTP_BODY });
        const socket = yield* relay.opened;
        assert.deepEqual(relay.addresses, [
          `wss://app.test/api/live/socket?vespin-client=desktop%2F0.30.0&vespin-api-version=${HOSTED_API_VERSION} Bearer token-1`,
        ]);
        yield* socket.reading;

        const polled = yield* poll;
        const ask = yield* socket.asked;
        assert.equal(ask.path, "/api/live/tasks?userId=user-1&poll=true&after=d1");
        yield* socket.answer(ask.id, 200, JSON.stringify({ rows: [] }));
        assert.deepEqual(yield* Fiber.join(polled), {
          status: 200,
          text: JSON.stringify({ rows: [] }),
        });

        const wrote = yield* client.execute(HttpClientRequest.put(INBOX_READ));
        assert.equal(wrote.status, 200);
        assert.deepEqual(
          http.asked,
          [`GET ${TASKS_POLL}`, `PUT ${INBOX_READ}`],
          "a write never rides the socket",
        );

        const refused = yield* poll;
        const stale = yield* socket.asked;
        yield* socket.answer(stale.id, 401, JSON.stringify({ error: "invalid-token" }));
        assert.deepEqual(yield* Fiber.join(refused), { status: 200, text: HTTP_BODY });
        assert.deepEqual(http.asked, [
          `GET ${TASKS_POLL}`,
          `PUT ${INBOX_READ}`,
          `GET ${TASKS_POLL}`,
        ]);
        assert.equal(
          socket.state.closed,
          true,
          "the socket whose credential was refused is closed",
        );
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
        assert.equal(http.asked.length, 1);

        yield* TestClock.adjust("725 seconds");
        yield* relay.gate.close;

        for (let asks = 0; asks < 2; asks++) {
          const polled = yield* poll;
          const ask = yield* first.asked;
          yield* first.answer(ask.id, 200, "{}");
          assert.deepEqual(yield* Fiber.join(polled), overSocket);
        }

        yield* relay.gate.open;
        const second = yield* relay.opened;
        yield* second.reading;

        const polled = yield* poll;
        const ask = yield* second.asked;
        yield* second.answer(ask.id, 200, "{}");
        assert.deepEqual(yield* Fiber.join(polled), overSocket);
        assert.equal(http.asked.length, 1, "no read went over HTTP while the socket rotated");

        assert.equal(first.state.closed, false);
        yield* TestClock.adjust("40 seconds");
        assert.equal(first.state.closed, true, "the rotated socket is closed once drained");

        yield* TestClock.adjust("800 seconds");
        assert.deepEqual(yield* Fiber.join(yield* poll), { status: 200, text: HTTP_BODY });
      }),
    ),
);
