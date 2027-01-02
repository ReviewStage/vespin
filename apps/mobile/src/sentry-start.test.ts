import { expect, it } from "vitest";
import appConfig from "../app.config.js";
import { sentryStart } from "./sentry-start.js";

type Sentry = Parameters<typeof sentryStart>[0];

type Options = Parameters<Sentry["init"]>[0];

function nativeSentry() {
  const tags: Record<string, Parameters<Sentry["setTag"]>[1]> = {};
  const users: unknown[] = [];
  let ready = false;
  const starts: Options[] = [];

  const sentry: Sentry = {
    init: (options) => {
      starts.push(options);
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
    starts,
    finishInit: () => {
      ready = true;
      starts.at(-1)?.onReady?.({ didCallNativeInit: true });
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

it("attaches the view hierarchy without identifiers at launch and after an opt-in", () => {
  const native = nativeSentry();
  const start = sentryStart(native.sentry, { buildNumber: "412", otaUpdateId: undefined });
  const withoutIdentifiers = { attachViewHierarchy: true, reportAccessibilityIdentifier: false };

  start.atLaunch({ enabled: true });
  start.onOptIn({ enabled: true }, () => "dana");
  expect(native.starts).toMatchObject([withoutIdentifiers, withoutIdentifiers]);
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

it("records no native breadcrumbs, which carry screen and button titles, from any of Sentry's starts", () => {
  const native = nativeSentry();
  const start = sentryStart(native.sentry, { buildNumber: "412", otaUpdateId: undefined });
  const withoutNativeBreadcrumbs = { enableAutoBreadcrumbTracking: false };

  start.atLaunch({ enabled: true });
  start.onOptIn({ enabled: true }, () => "dana");
  expect(native.starts).toMatchObject([withoutNativeBreadcrumbs, withoutNativeBreadcrumbs]);

  expect(appConfig().plugins).toContainEqual([
    "@sentry/react-native/expo",
    expect.objectContaining({ options: expect.objectContaining(withoutNativeBreadcrumbs) }),
  ]);
});

it("tags the power state again once Sentry is ready after a runtime opt-in, then follows it", () => {
  const native = nativeSentry();
  const start = sentryStart(native.sentry, { buildNumber: undefined, otaUpdateId: undefined });

  start.atLaunch({ enabled: false });
  start.tagPower({ thermal_state: "serious", low_power_mode: true });
  start.onOptIn({ enabled: true }, () => "dana");
  expect(native.tags).toEqual({});

  native.finishInit();
  expect(native.tags).toEqual({ thermal_state: "serious", low_power_mode: "true" });

  start.tagPower({ thermal_state: null, low_power_mode: false });
  expect(native.tags).toEqual({ thermal_state: null, low_power_mode: "false" });
});
