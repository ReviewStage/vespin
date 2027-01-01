import type { NetInfoState, NetInfoStateType } from "@react-native-community/netinfo";
import { PRODUCT_EVENT, type ProductEvent, productEventFromWire } from "@repo/features/analytics";
import { beforeEach, expect, it } from "vitest";
import { NO_NETWORK_CONTEXT, networkContext, networkNow, noteNetwork } from "./network-context.js";
import { offlineRefusedCounts } from "./offline-refused.js";

// SAFETY: these are the strings of NetInfo's own enum, whose entry point needs the native module.
const TYPE = { wifi: "wifi", none: "none", unknown: "unknown" } as typeof NetInfoStateType;

const WIFI: NetInfoState = {
  type: TYPE.wifi,
  isConnected: true,
  isInternetReachable: true,
  details: {
    isConnectionExpensive: false,
    ssid: "Home Network",
    bssid: "aa:bb:cc:dd:ee:ff",
    strength: 80,
    ipAddress: "192.0.2.14",
    subnet: "255.255.255.0",
    frequency: 5180,
    linkSpeed: 866,
    rxLinkSpeed: 866,
    txLinkSpeed: 866,
  },
};

const CAPTIVE_PORTAL: NetInfoState = { ...WIFI, isInternetReachable: false };

const OFFLINE: NetInfoState = {
  type: TYPE.none,
  isConnected: false,
  isInternetReachable: false,
  details: null,
};

const UNKNOWN: NetInfoState = {
  type: TYPE.unknown,
  isConnected: null,
  isInternetReachable: null,
  details: null,
};

const PLACE = { screen: "/tasks/[id]", surface: "task" } as const;

let events: ProductEvent[] = [];
let count: (standing: number) => void;

const counted = () => events.map(({ properties }) => properties);

beforeEach(() => {
  events = [];
  noteNetwork(NO_NETWORK_CONTEXT);
  count = offlineRefusedCounts({
    capture: (event) => events.push(event),
    network: networkNow,
    place: () => PLACE,
    build: { app_build: "80" },
  });
});

it.each([
  ["back online", WIFI, { network_type: "wifi", internet_reachable: true }],
  ["behind a captive portal", CAPTIVE_PORTAL, { network_type: "wifi", internet_reachable: false }],
  ["offline", OFFLINE, { network_type: "none", internet_reachable: false }],
  ["on an unknown network", UNKNOWN, { network_type: "unknown" }],
])(
  "counts a refused change %s by its listed network, place, and build alone",
  (_when, state, network) => {
    noteNetwork(networkContext(state));
    count(1);

    expect(events).toEqual([
      {
        name: PRODUCT_EVENT.WRITE_OFFLINE_REFUSED,
        at: expect.any(Number),
        properties: { refused_writes: 1, ...network, ...PLACE, app_build: "80" },
      },
    ]);

    for (const event of events) expect(productEventFromWire({ ...event })).toEqual(event);
  },
);

it("leaves the network out before the device has told one", () => {
  count(1);

  expect(counted()).toEqual([{ refused_writes: 1, ...PLACE, app_build: "80" }]);
});

it("counts each refused change once while the notice's count grows, repeats, and clears", () => {
  for (const standing of [0, 1, 1, 4, 0, 1, 0, 400]) count(standing);

  expect(counted().map(({ refused_writes }) => refused_writes)).toEqual([1, 2, 1, 25]);
});
