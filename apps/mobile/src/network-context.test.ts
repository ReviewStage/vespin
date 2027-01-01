import type {
  NetInfoCellularGeneration,
  NetInfoCellularState,
  NetInfoNoConnectionState,
  NetInfoState,
  NetInfoStateType,
  NetInfoUnknownState,
  NetInfoWifiState,
} from "@react-native-community/netinfo";
import { expect, it } from "vitest";
import { networkContext, networkTags, onNetworkContextChanged } from "./network-context.js";
import { networkTransitions } from "./network-transitions.js";

// SAFETY: these are the strings of NetInfo's own enum, whose entry point needs the native module.
const TYPE = {
  wifi: "wifi",
  cellular: "cellular",
  none: "none",
  unknown: "unknown",
} as typeof NetInfoStateType;

// SAFETY: as above, for its cellular generations.
const GENERATION = {
  "2g": "2g",
  "3g": "3g",
  "4g": "4g",
  "5g": "5g",
} as typeof NetInfoCellularGeneration;

const IDENTIFYING = {
  ssid: "Home Network",
  bssid: "aa:bb:cc:dd:ee:ff",
  ipAddress: "192.0.2.14",
  subnet: "255.255.255.0",
  carrier: "Example Mobile",
};

const WIFI: NetInfoWifiState = {
  type: TYPE.wifi,
  isConnected: true,
  isInternetReachable: true,
  details: {
    isConnectionExpensive: false,
    ssid: IDENTIFYING.ssid,
    bssid: IDENTIFYING.bssid,
    strength: 80,
    ipAddress: IDENTIFYING.ipAddress,
    subnet: IDENTIFYING.subnet,
    frequency: 5180,
    linkSpeed: 866,
    rxLinkSpeed: 866,
    txLinkSpeed: 866,
  },
};

function cellular(generation: `${NetInfoCellularGeneration}` | null): NetInfoCellularState {
  return {
    type: TYPE.cellular,
    isConnected: true,
    isInternetReachable: true,
    details: {
      isConnectionExpensive: true,
      cellularGeneration: generation && GENERATION[generation],
      carrier: IDENTIFYING.carrier,
    },
  };
}

const OFFLINE: NetInfoNoConnectionState = {
  type: TYPE.none,
  isConnected: false,
  isInternetReachable: false,
  details: null,
};

const UNKNOWN: NetInfoUnknownState = {
  type: TYPE.unknown,
  isConnected: null,
  isInternetReachable: null,
  details: null,
};

it("names wifi with no cellular generation", () => {
  expect(networkContext(WIFI)).toEqual({
    network_type: "wifi",
    cellular_generation: null,
    internet_reachable: true,
    connection_expensive: false,
  });
});

it.each(["2g", "3g", "4g", "5g", null] as const)("names cellular on %s", (generation) => {
  expect(networkContext(cellular(generation))).toEqual({
    network_type: "cellular",
    cellular_generation: generation,
    internet_reachable: true,
    connection_expensive: true,
  });
});

it("tells a captive portal from being offline and from a network not yet known", () => {
  expect(networkContext({ ...WIFI, isInternetReachable: false })).toMatchObject({
    network_type: "wifi",
    internet_reachable: false,
  });
  expect(networkContext(OFFLINE)).toEqual({
    network_type: "none",
    cellular_generation: null,
    internet_reachable: false,
    connection_expensive: null,
  });
  expect(networkContext(UNKNOWN)).toEqual({
    network_type: "unknown",
    cellular_generation: null,
    internet_reachable: null,
    connection_expensive: null,
  });
});

it("clears the cellular generation's tag on a switch from 5G to wifi", () => {
  expect(networkTags(networkContext(cellular("5g")))).toEqual({
    network_type: "cellular",
    cellular_generation: "5g",
    internet_reachable: "true",
    connection_expensive: "true",
  });
  expect(networkTags(networkContext(WIFI))).toEqual({
    network_type: "wifi",
    cellular_generation: null,
    internet_reachable: "true",
    connection_expensive: "false",
  });
});

it("carries no SSID, address, or carrier", () => {
  for (const state of [WIFI, cellular("5g")]) {
    const sent = JSON.stringify([networkContext(state), networkTags(networkContext(state))]);

    for (const word of Object.values(IDENTIFYING)) expect(sent).not.toContain(word);
  }
});

it("tells a context once, however often the state repeats or a detail it leaves out moves", () => {
  const told: (string | null)[] = [];
  let tell: (state: NetInfoState) => void = () => {};

  onNetworkContextChanged(
    (listener) => {
      tell = listener;

      return () => {};
    },
    (context) => told.push(context.network_type),
  );

  tell(WIFI);
  tell({ ...WIFI, details: { ...WIFI.details, strength: 20 } });
  tell(cellular("5g"));
  tell(WIFI);

  expect(told).toEqual(["wifi", "cellular", "wifi"]);
});

it("counts and keeps a transition with no SSID, address, or carrier", () => {
  const sent: object[] = [];

  const transitions = networkTransitions({
    keep: (crumb) => sent.push(crumb),
    capture: (event) => sent.push(event),
    build: undefined,
  });

  for (const state of [WIFI, cellular("5g"), OFFLINE, WIFI]) {
    transitions.moved(networkContext(state));
  }

  transitions.reconnected();

  expect(sent).toHaveLength(7);

  for (const word of Object.values(IDENTIFYING)) expect(JSON.stringify(sent)).not.toContain(word);
});
