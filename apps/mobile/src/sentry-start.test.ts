import { expect, it } from "vitest";
import { sentryStart } from "./sentry-start.js";

type Sentry = Parameters<typeof sentryStart>[0];

type Options = Parameters<Sentry["init"]>[0];

function nativeSentry() {
  const tags: Record<string, Parameters<Sentry["setTag"]>[1]> = {};
  const users: unknown[] = [];
  let ready = false;
  let started: Options | undefined;

  const sentry: Sentry = {
    init: (options) => {
      started = options;
    },
    setTag: (key, value) => {
      if (ready) tags[key] = value;
    },
    setUser: (user) => {
      if (ready) users.push(user);
    },
  };

  return {
    sentry,
    tags,
    users,
    finishInit: () => {
      ready = true;
      started?.onReady?.({ didCallNativeInit: true });
    },
  };
}

it("tags the build and the update once Sentry is ready after a runtime opt-in", () => {
  const native = nativeSentry();
  const start = sentryStart(native.sentry, { buildNumber: "412", otaUpdateId: "update-2" });

  start.atLaunch({ enabled: false });
  start.onOptIn({ enabled: true }, () => "dana");
  expect(native.tags).toEqual({});

  native.finishInit();
  expect(native.tags).toEqual({ build_number: "412", ota_update_id: "update-2" });
  expect(native.users).toEqual([{ id: "dana" }]);
});

it("tags the network again once Sentry is ready after a runtime opt-in, and clears the 5G on wifi", () => {
  const native = nativeSentry();
  const start = sentryStart(native.sentry, { buildNumber: undefined, otaUpdateId: undefined });

  start.atLaunch({ enabled: false });
  start.tagNetwork({
    network_type: "cellular",
    cellular_generation: "5g",
    internet_reachable: true,
    connection_expensive: true,
  });
  start.onOptIn({ enabled: true }, () => "dana");
  expect(native.tags).toEqual({});

  native.finishInit();
  expect(native.tags).toEqual({
    network_type: "cellular",
    cellular_generation: "5g",
    internet_reachable: "true",
    connection_expensive: "true",
  });

  start.tagNetwork({
    network_type: "wifi",
    cellular_generation: null,
    internet_reachable: true,
    connection_expensive: false,
  });
  expect(native.tags).toEqual({
    network_type: "wifi",
    cellular_generation: null,
    internet_reachable: "true",
    connection_expensive: "false",
  });
});
