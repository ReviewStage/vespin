import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { accountBearer } from "@repo/features";
import { PORT_FORWARD_STATE } from "@repo/features/port-forward-acts";
import type {
  LoopbackConnection,
  TerminalSocketArrival,
  TerminalSocketFrame,
} from "@repo/features/relay-socket";
import { TUNNEL_CLOSE, TUNNEL_FRAME } from "@repo/features/sandbox-tunnel-wire";
import { noNetwork } from "@repo/wire/testing";
import { type Cause, Deferred, Effect, Fiber, Queue, Stream } from "effect";
import { Base64 } from "effect/encoding";
import { TestClock } from "effect/testing";
import { composePortForwards, PORT_FORWARD } from "./compose-port-forwards.js";

const AGENT_ID = "8c1a6a4f-3d2e-4d8b-8b66-6f4c7a2e3b21";
const OTHER_AGENT_ID = "1d2f3a4b-5c6d-4c6b-9e0a-8b3c7a1e2f4d";
const encode = (text: string) => new TextEncoder().encode(text);
const decode = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

const settle = Effect.forEach(Array.from({ length: 20 }), () => Effect.yieldNow, {
  discard: true,
});

const scriptedConnection = Effect.gen(function* () {
  const inbound = yield* Queue.unbounded<Uint8Array, Cause.Done>();
  const written: string[] = [];
  const state = { closed: false };

  const connection: LoopbackConnection = {
    received: Stream.fromQueue(inbound),
    write: (bytes) => Effect.sync(() => void written.push(decode(bytes))),
    close: Effect.andThen(
      Effect.sync(() => {
        state.closed = true;
      }),
      Queue.end(inbound),
    ),
  };

  return { connection, send: (text: string) => Queue.offer(inbound, encode(text)), written, state };
});

type Told = { last?: unknown };

type Hold = { next?: Deferred.Deferred<void> | undefined };

function subject(options: { taken?: number[] } = {}) {
  return Effect.gen(function* () {
    const ports = new Map<string, number[]>([[AGENT_ID, []]]);
    const labels = new Map<string, { port: number; label: string }[]>();
    const stopped = new Set<string>();
    const shares = new Map<string, { port: number; url: string }>();
    const taken = new Set(options.taken);
    const hold: Hold = {};
    const listeners = new Map<number, Queue.Queue<LoopbackConnection, Cause.Done>>();

    const tunnels: {
      url: string;
      sent: TerminalSocketFrame[];
      inbound: Queue.Queue<TerminalSocketArrival, Cause.Done>;
    }[] = [];

    const told: Told = {};

    const composer = yield* composePortForwards({
      kernel: {
        runMode: { sendsNetwork: true },
        hostedServiceBaseUrl: "https://tryapp.test",
        emit: (_kind, payload) => {
          told.last = payload;
        },
      },
      account: {
        capabilitiesActive: () => true,
        credential: accountBearer({
          readAccessToken: () => Effect.succeed("bearer-1"),
          refreshAccount: () => Effect.void,
          readAccountKey: () => Effect.succeed("developer@app.test"),
        }),
      },
      client: {
        list: (agentId) =>
          Effect.gen(function* () {
            const answer = {
              running: !stopped.has(agentId),
              ports: stopped.has(agentId) ? [] : (ports.get(agentId) ?? []),
              labels: stopped.has(agentId) ? [] : (labels.get(agentId) ?? []),
            };

            const held = hold.next;
            hold.next = undefined;

            if (held !== undefined) yield* Deferred.await(held);

            return answer;
          }),
        share: (agentId, port) =>
          Effect.sync(() => {
            const url = `https://sb-${port}.share.test`;
            shares.set(agentId, { port, url });

            return { url };
          }),
        unshare: (agentId) =>
          Effect.sync(() => {
            shares.delete(agentId);

            return { shared: null };
          }),
        shared: (agentId) => Effect.sync(() => ({ shared: shares.get(agentId) ?? null })),
      },
      openSocket: (url) =>
        Effect.gen(function* () {
          const inbound = yield* Queue.unbounded<TerminalSocketArrival, Cause.Done>();
          const sent: TerminalSocketFrame[] = [];
          tunnels.push({ url, sent, inbound });

          return {
            socket: {
              arrivals: Stream.fromQueue(inbound),
              send: (frame) => Effect.sync(() => void sent.push(frame)),
              pause: Effect.void,
              resume: Effect.void,
            },
          };
        }),
      listen: (port) =>
        Effect.gen(function* () {
          if (taken.has(port) || listeners.has(port)) return undefined;
          const accepted = yield* Queue.unbounded<LoopbackConnection, Cause.Done>();
          listeners.set(port, accepted);
          yield* Effect.addFinalizer(() =>
            Effect.andThen(
              Effect.yieldNow,
              Effect.sync(() => void listeners.delete(port)),
            ),
          );

          return Stream.fromQueue(accepted);
        }),
    }).pipe(Effect.provide(noNetwork));

    return {
      set: composer.acts.PORT_FORWARD_SET,
      share: composer.acts.PORT_SHARE_SET,
      expire: (agentId: string) => void shares.delete(agentId),
      shareElsewhere: (agentId: string, port: number) =>
        void shares.set(agentId, { port, url: `https://sb-${port}.share.test` }),
      holdNextRead: Effect.gen(function* () {
        const held = yield* Deferred.make<void>();
        hold.next = held;

        return Deferred.succeed(held, undefined);
      }),
      shared: (agentId: string) => shares.get(agentId),
      told: () => told.last,
      composer,
      listeners,
      tunnels,
      serve: (agentId: string, listening: number[], served: Record<number, string> = {}) => {
        ports.set(agentId, listening);
        labels.set(
          agentId,
          Object.entries(served).map(([port, label]) => ({ port: Number(port), label })),
        );
      },
      stop: (agentId: string) => void stopped.add(agentId),
      connect: (localPort: number, connection: LoopbackConnection) => {
        const listener = listeners.get(localPort);
        assert.ok(listener, `nothing listens on ${localPort}`);

        return Queue.offer(listener, connection);
      },
    };
  });
}

function readFrame(frame: TerminalSocketFrame) {
  assert.ok("text" in frame);
  const read = JSON.parse(frame.text);

  return read.type === TUNNEL_FRAME.DATA
    ? { ...read, data: Buffer.from(read.data, "base64").toString() }
    : read;
}

it.effect("a port taken on this Mac is listened on at the next free one", () =>
  Effect.gen(function* () {
    const { set, serve, told } = yield* subject({ taken: [3000] });
    serve(AGENT_ID, [3000, 5173]);

    yield* set({ agentId: AGENT_ID, port: 3000, on: true });
    yield* set({ agentId: AGENT_ID, port: 5173, on: true });
    yield* settle;

    assert.deepEqual(told(), {
      agentId: AGENT_ID,
      on: true,
      running: true,
      ports: [
        { port: 3000, localPort: 3001, state: PORT_FORWARD_STATE.LISTENING },
        { port: 5173, localPort: 5173, state: PORT_FORWARD_STATE.LISTENING },
      ],
    });
  }),
);

it.effect("a shared port's link is told beside the ports until the service closes it", () =>
  Effect.gen(function* () {
    const { set, share, expire, shareElsewhere, serve, told } = yield* subject();
    serve(AGENT_ID, [3000]);
    yield* set({ agentId: AGENT_ID, port: 3000, on: true });
    yield* settle;

    yield* share({ agentId: AGENT_ID, port: 3000 });
    assert.deepEqual(told(), {
      agentId: AGENT_ID,
      on: true,
      running: true,
      shared: { port: 3000, url: "https://sb-3000.share.test" },
      ports: [{ port: 3000, localPort: 3000, state: PORT_FORWARD_STATE.LISTENING }],
    });

    expire(AGENT_ID);
    yield* TestClock.adjust(PORT_FORWARD.LOOK_EVERY);
    yield* settle;
    assert.deepEqual(told(), {
      agentId: AGENT_ID,
      on: true,
      running: true,
      ports: [{ port: 3000, localPort: 3000, state: PORT_FORWARD_STATE.LISTENING }],
    });

    shareElsewhere(AGENT_ID, 3000);
    yield* TestClock.adjust(PORT_FORWARD.LOOK_EVERY);
    yield* settle;
    assert.deepEqual(told(), {
      agentId: AGENT_ID,
      on: true,
      running: true,
      shared: { port: 3000, url: "https://sb-3000.share.test" },
      ports: [{ port: 3000, localPort: 3000, state: PORT_FORWARD_STATE.LISTENING }],
    });
  }),
);

it.effect(
  "only the ports opened are forwarded, each following the reads, for one agent at a time",
  () =>
    Effect.gen(function* () {
      const { set, serve, listeners, told } = yield* subject();
      serve(AGENT_ID, [3000, 5173]);
      serve(OTHER_AGENT_ID, [8080], { 8080: "storybook dev" });

      const opened = yield* set({ agentId: AGENT_ID, port: 3000, on: true });
      assert.deepEqual(opened, {
        on: true,
        running: true,
        ports: [
          { port: 3000, localPort: 3000, state: PORT_FORWARD_STATE.LISTENING },
          { port: 5173, state: PORT_FORWARD_STATE.OFF },
        ],
      });
      assert.deepEqual([...listeners.keys()], [3000]);

      yield* set({ agentId: AGENT_ID, port: 5173, on: true });
      assert.deepEqual([...listeners.keys()].sort(), [3000, 5173]);

      serve(AGENT_ID, [4000, 5173]);
      yield* TestClock.adjust(PORT_FORWARD.LOOK_EVERY);
      yield* settle;
      assert.deepEqual([...listeners.keys()], [5173]);

      yield* set({ agentId: OTHER_AGENT_ID, port: 8080, on: true });
      yield* settle;
      assert.deepEqual([...listeners.keys()], [8080]);
      assert.deepEqual(told(), {
        agentId: OTHER_AGENT_ID,
        on: true,
        running: true,
        ports: [
          {
            port: 8080,
            localPort: 8080,
            state: PORT_FORWARD_STATE.LISTENING,
            label: "storybook dev",
          },
        ],
      });

      yield* set({ agentId: OTHER_AGENT_ID, port: 8080, on: false });
      assert.deepEqual([...listeners.keys()], []);
      assert.equal(told(), null);
    }),
);

it.effect(
  "a port that is not listening leaves nothing forwarded, at once or once its server stops",
  () =>
    Effect.gen(function* () {
      const { set, serve, listeners, told } = yield* subject();

      const opened = yield* set({ agentId: AGENT_ID, port: 3000, on: true });
      assert.deepEqual(opened, { on: false, running: false, ports: [] });
      assert.equal(told(), null);

      serve(AGENT_ID, [3000]);
      yield* set({ agentId: AGENT_ID, port: 3000, on: true });
      assert.deepEqual([...listeners.keys()], [3000]);
      serve(AGENT_ID, []);
      yield* TestClock.adjust(PORT_FORWARD.LOOK_EVERY);
      yield* settle;
      assert.deepEqual([...listeners.keys()], []);
      assert.equal(told(), null);
    }),
);

it.effect("an Open that slips in before a read's release keeps the port it forwarded", () =>
  Effect.gen(function* () {
    const { set, serve, listeners, told, holdNextRead } = yield* subject();
    serve(AGENT_ID, [3000]);
    yield* set({ agentId: AGENT_ID, port: 3000, on: true });

    serve(AGENT_ID, []);
    const letGo = yield* holdNextRead;
    yield* TestClock.adjust(PORT_FORWARD.LOOK_EVERY);
    yield* settle;

    serve(AGENT_ID, [3000]);
    const opened = yield* Effect.forkChild(set({ agentId: AGENT_ID, port: 3000, on: true }));
    yield* settle;
    yield* letGo;
    yield* settle;

    const answer = yield* Fiber.join(opened);
    assert.deepEqual(answer.ports, [
      { port: 3000, localPort: 3000, state: PORT_FORWARD_STATE.LISTENING },
    ]);
    assert.deepEqual([...listeners.keys()], [3000]);
    assert.deepEqual(told(), { agentId: AGENT_ID, ...answer });
  }),
);

it.effect("forwarding is let go once a sandbox seen running stops", () =>
  Effect.gen(function* () {
    const { set, serve, stop, listeners, told } = yield* subject();
    serve(AGENT_ID, [3000]);
    yield* set({ agentId: AGENT_ID, port: 3000, on: true });
    yield* settle;
    assert.deepEqual([...listeners.keys()], [3000]);

    stop(AGENT_ID);
    yield* TestClock.adjust(PORT_FORWARD.LOOK_EVERY);
    yield* settle;

    assert.deepEqual([...listeners.keys()], []);
    assert.equal(told(), null);

    serve(OTHER_AGENT_ID, [4000]);
    yield* set({ agentId: OTHER_AGENT_ID, port: 4000, on: true });
    assert.deepEqual([...listeners.keys()], [4000]);
    stop(OTHER_AGENT_ID);
    const reopened = yield* set({ agentId: OTHER_AGENT_ID, port: 4000, on: true });
    yield* settle;

    assert.deepEqual(reopened, { on: false, running: false, ports: [] });
    assert.deepEqual([...listeners.keys()], []);
    assert.equal(told(), null);
  }),
);

it.effect(
  "each connection is a channel on its port's tunnel, and a closed tunnel opens again on the next connection",
  () =>
    Effect.gen(function* () {
      const { set, serve, connect, tunnels, told } = yield* subject();
      serve(AGENT_ID, [3000]);
      yield* set({ agentId: AGENT_ID, port: 3000, on: true });
      yield* settle;

      const browser = yield* scriptedConnection;
      yield* connect(3000, browser.connection);
      yield* settle;
      yield* browser.send("GET / HTTP/1.1");
      yield* settle;
      const [tunnel] = tunnels;
      assert.ok(tunnel);
      const address = new URL(tunnel.url);
      assert.equal(address.searchParams.get("kind"), "port-forward");
      assert.equal(address.searchParams.get("port"), "3000");
      assert.deepEqual(tunnel.sent.map(readFrame), [
        { type: TUNNEL_FRAME.OPEN, channel: 0 },
        { type: TUNNEL_FRAME.DATA, channel: 0, data: "GET / HTTP/1.1" },
      ]);
      // SAFETY: the last thing told is the agent's forwards, as the composer builds them.
      const [forwarded] = (told() as { ports: unknown[] }).ports;
      assert.deepEqual(forwarded, {
        port: 3000,
        localPort: 3000,
        state: PORT_FORWARD_STATE.CONNECTED,
      });

      const answer = Base64.encode(encode("HTTP/1.1 200 OK"));
      yield* Queue.offer(tunnel.inbound, {
        text: JSON.stringify({ type: TUNNEL_FRAME.DATA, channel: 0, data: answer }),
      });
      yield* settle;
      assert.deepEqual(browser.written, ["HTTP/1.1 200 OK"]);

      yield* Queue.offer(tunnel.inbound, { close: TUNNEL_CLOSE.IDLE });
      yield* Queue.end(tunnel.inbound);
      yield* settle;
      assert.equal(browser.state.closed, true);

      const again = yield* scriptedConnection;
      yield* connect(3000, again.connection);
      yield* settle;
      assert.equal(tunnels.length, 2);
      assert.deepEqual(tunnels[1]?.sent.map(readFrame), [{ type: TUNNEL_FRAME.OPEN, channel: 0 }]);
    }),
);

it.effect("turning forwarding off keeps the agent's public link", () =>
  Effect.gen(function* () {
    const { set, share, serve, shared } = yield* subject();
    serve(AGENT_ID, [3000]);
    yield* set({ agentId: AGENT_ID, port: 3000, on: true });
    yield* settle;
    yield* share({ agentId: AGENT_ID, port: 3000 });

    yield* set({ agentId: AGENT_ID, port: 3000, on: false });

    assert.deepEqual(shared(AGENT_ID), { port: 3000, url: "https://sb-3000.share.test" });
  }),
);

it.effect("two opens that interleave leave one agent's ports forwarded", () =>
  Effect.gen(function* () {
    const { set, serve, listeners, told } = yield* subject();
    const THIRD_AGENT_ID = "5e7b9c1d-2a3f-4e8b-9c0d-1f2e3a4b5c6d";
    serve(AGENT_ID, [3000]);
    serve(OTHER_AGENT_ID, [4000]);
    serve(THIRD_AGENT_ID, [5000]);
    yield* set({ agentId: AGENT_ID, port: 3000, on: true });
    yield* settle;

    yield* Effect.all(
      [
        set({ agentId: OTHER_AGENT_ID, port: 4000, on: true }),
        set({ agentId: THIRD_AGENT_ID, port: 5000, on: true }),
      ],
      { concurrency: "unbounded" },
    );
    yield* TestClock.adjust(PORT_FORWARD.LOOK_EVERY);
    yield* settle;

    // SAFETY: the last thing told names the agent it was told for.
    const { agentId } = told() as { agentId: string };
    assert.deepEqual([...listeners.keys()], [agentId === OTHER_AGENT_ID ? 4000 : 5000]);
  }),
);
