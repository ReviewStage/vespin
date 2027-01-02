import { type ProductEvent, productEventFromWire } from "@repo/features/analytics";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { type NetworkContext, NO_NETWORK_CONTEXT } from "./network-context.js";
import { type NetworkCrumb, networkTransitions, RECONNECT_CAP_MS } from "./network-transitions.js";

let events: ProductEvent[] = [];
let crumbs: NetworkCrumb[] = [];
let transitions: ReturnType<typeof networkTransitions>;
let setFront: (front: boolean) => void = () => undefined;
let stop: () => void = () => undefined;

const counted = () => events.map(({ properties }) => properties);

const moveTo = (network_type: NetworkContext["network_type"]) =>
  transitions.moved({ ...NO_NETWORK_CONTEXT, network_type });

beforeEach(() => {
  events = [];
  crumbs = [];
  vi.useFakeTimers({ toFake: ["performance", "Date", "setTimeout", "clearTimeout"] });
  transitions = networkTransitions({
    keep: (crumb) => crumbs.push(crumb),
    capture: (event) => events.push(event),
    build: { app_build: "80" },
  });
  stop = transitions.follow((listener) => {
    setFront = listener;
    listener(true);

    return () => undefined;
  });
});

afterEach(() => {
  stop();
  expect(vi.getTimerCount()).toBe(0);
  vi.useRealTimers();
});

it("counts going offline at once, and coming back with the time offline and until the live socket opens", () => {
  moveTo("wifi");
  moveTo("none");
  vi.advanceTimersByTime(72_400);
  const onlineAt = Date.now();
  moveTo("cellular");
  expect(events).toHaveLength(1);
  vi.advanceTimersByTime(2_300);
  transitions.reconnected();
  transitions.reconnected();

  const offline = { network_transition: "offline", network_from: "wifi", network_to: "none" };

  const online = {
    network_transition: "online",
    network_from: "none",
    network_to: "cellular",
    offline_seconds: 60,
  };

  expect(counted()).toEqual([
    { ...offline, app_build: "80" },
    { ...online, online_reconnect_ms: 2_000, app_build: "80" },
  ]);
  expect(events[1]?.at).toBe(onlineAt);
  expect(crumbs).toEqual([
    { category: "network", level: "warning", message: "offline", data: offline },
    { category: "network", level: "info", message: "online", data: online },
    {
      category: "network",
      level: "info",
      message: "reconnected",
      data: { online_reconnect_ms: 2_000 },
    },
  ]);

  for (const event of events) expect(productEventFromWire({ ...event })).toEqual(event);
});

it("counts a switch each way between wifi and cellular, with no time", () => {
  moveTo("wifi");
  moveTo("cellular");
  moveTo("wifi");
  transitions.reconnected();

  expect(counted()).toEqual([
    {
      network_transition: "switch",
      network_from: "wifi",
      network_to: "cellular",
      app_build: "80",
    },
    {
      network_transition: "switch",
      network_from: "cellular",
      network_to: "wifi",
      app_build: "80",
    },
  ]);
});

it.each(["wifi", "cellular", "none"] as const)(
  "tells nothing for a launch on %s, nor for a network not yet known or unchanged",
  (type) => {
    moveTo(null);
    moveTo("unknown");
    moveTo(type);
    moveTo("unknown");
    moveTo(type);

    expect(events).toEqual([]);
    expect(crumbs).toEqual([]);
  },
);

it.each([
  ["the cap passes", () => vi.advanceTimersByTime(RECONNECT_CAP_MS)],
  ["the app leaves for the background", () => setFront(false)],
  ["the network drops again", () => moveTo("none")],
  ["the provider unmounts", () => stop()],
])("counts a return online once, with no reconnect time, when %s", (_when, end) => {
  moveTo("none");
  vi.advanceTimersByTime(6_000);
  moveTo("wifi");
  end();
  expect(vi.getTimerCount()).toBe(0);
  transitions.reconnected();

  const online = counted().filter(({ network_transition }) => network_transition === "online");

  expect(online).toEqual([
    {
      network_transition: "online",
      network_from: "none",
      network_to: "wifi",
      offline_seconds: 5,
      app_build: "80",
    },
  ]);
});

it("gives no time offline for an outage the app was in the background for", () => {
  moveTo("wifi");
  moveTo("none");
  setFront(false);
  vi.advanceTimersByTime(600_000);
  setFront(true);
  moveTo("wifi");
  vi.advanceTimersByTime(600);
  transitions.reconnected();

  expect(counted()[1]).toEqual({
    network_transition: "online",
    network_from: "none",
    network_to: "wifi",
    online_reconnect_ms: 500,
    app_build: "80",
  });
});
