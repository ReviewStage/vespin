import { Effect, Fiber } from "effect";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { RELAY_STEP, type RelayStep, relaySocketTelling } from "./relay-socket.js";

const ADDRESS = "wss://relay.test/api/live/socket?ticket=secret-ticket";
const HEADERS = { authorization: "Bearer secret-token" };

let made: FakeSocket[] = [];
let told: RelayStep[] = [];
let open: ReturnType<typeof relaySocketTelling>;

class FakeSocket extends EventTarget {
  static readonly OPEN = 1;
  static readonly CLOSED = 3;
  readyState = 0;
  binaryType = "blob";

  constructor() {
    super();
    made.push(this);
  }

  opens(): void {
    this.readyState = FakeSocket.OPEN;
    this.dispatchEvent(new Event("open"));
  }

  closes(code: number): void {
    this.readyState = FakeSocket.CLOSED;
    this.dispatchEvent(Object.assign(new Event("close"), { code, reason: `lost ${ADDRESS}` }));
  }

  close(): void {}
}

beforeEach(() => {
  made = [];
  told = [];
  open = relaySocketTelling((step) => told.push(step));
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.stubGlobal("WebSocket", FakeSocket);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function during(act: (socket: FakeSocket) => void, address = ADDRESS): Promise<void> {
  const before = made.length;
  const opening = Effect.runFork(Effect.scoped(open(address, HEADERS)));
  const socket = made[before];

  if (socket === undefined) throw new Error("No socket was made.");
  act(socket);
  await Effect.runPromise(Fiber.join(opening));
}

it("tells a drop, a failed retry, and how long the reconnect took, and names no address or token", async () => {
  await during((socket) => {
    vi.advanceTimersByTime(40);
    socket.opens();
    vi.advanceTimersByTime(5_000);
    socket.closes(1006);
  });
  vi.advanceTimersByTime(300);
  await during((socket) => {
    socket.dispatchEvent(new Event("error"));
    socket.closes(1006);
  });
  vi.advanceTimersByTime(600);
  await during((socket) => {
    vi.advanceTimersByTime(100);
    socket.opens();
    socket.closes(1000);
  });
  await during((socket) => socket.opens());

  const { CONNECTED, CLOSED, ERROR } = RELAY_STEP;

  expect(told).toEqual([
    { step: CONNECTED, expected: true, live: true, data: { socket: 1, connect_ms: 40 } },
    { step: CLOSED, expected: false, live: true, data: { socket: 1, code: 1006, open_ms: 5_000 } },
    { step: ERROR, expected: false, live: true, data: { socket: 2 } },
    { step: CLOSED, expected: false, live: true, data: { socket: 2, code: 1006 } },
    {
      step: CONNECTED,
      expected: true,
      live: true,
      data: { socket: 3, connect_ms: 100, since_drop_ms: 1_000 },
    },
    { step: CLOSED, expected: true, live: true, data: { socket: 3, code: 1000, open_ms: 0 } },
    { step: CONNECTED, expected: true, live: true, data: { socket: 4, connect_ms: 0 } },
  ]);
  expect(JSON.stringify(told)).not.toMatch(/secret|relay\.test/);
});

it("times a reconnect whose query changed, and none to another path", async () => {
  await during((socket) => {
    socket.opens();
    socket.closes(1006);
  });
  vi.advanceTimersByTime(700);
  await during((socket) => socket.opens(), "wss://relay.test/browser?ticket=secret-ticket");
  await during(
    (socket) => socket.opens(),
    "wss://relay.test/api/live/socket?ticket=secret-renewed",
  );

  expect(told.slice(2).map(({ live, data }) => ({ live, ...data }))).toEqual([
    { live: false, socket: 2, connect_ms: 0 },
    { live: true, socket: 3, connect_ms: 0, since_drop_ms: 700 },
  ]);
});

it("counts no drop while another socket to the endpoint stands open", async () => {
  await during((rotated) => rotated.opens());
  const rotated = made[0];
  await during((replacement) => replacement.opens());
  const replacement = made[1];
  rotated?.closes(1006);
  vi.advanceTimersByTime(9_000);
  await during((next) => next.opens());
  made[2]?.closes(1000);
  replacement?.closes(1006);
  vi.advanceTimersByTime(200);
  await during((next) => next.opens());

  const connects = told.filter(({ step }) => step === RELAY_STEP.CONNECTED);

  expect(connects.map(({ data }) => data.since_drop_ms)).toEqual([
    undefined,
    undefined,
    undefined,
    200,
  ]);
});
