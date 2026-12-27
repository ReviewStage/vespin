import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import type { JsonType } from "@posthog/electron/main";
import { FEATURE_FLAG } from "@repo/features/feature-flags";
import { runModeFor } from "@repo/host";
import { Effect, Stream } from "effect";
import { afterEach, beforeEach, vi } from "vitest";
import { flagEnabledAtLaunch, followAccountInPostHog, openPostHog } from "./feature-flags";

const FLAG = FEATURE_FLAG.DESKTOP_RENDERER_CLIENT;

const config = {
  appVersion: "1.2.3",
  environment: {},
  packaged: true,
  report: () => undefined,
  runMode: runModeFor({ capture: false, fixture: false }),
};

const FLAG_PROPERTIES = '{"platform":"desktop","app_version":"1.2.3"}';

beforeEach(() => vi.stubGlobal("PACKAGED_WITH_DEVELOPER_ID_SIGNING", true));

afterEach(() => vi.unstubAllGlobals());

function clientLeftAs(distinctId: string) {
  const calls: string[] = [];
  let identity = distinctId;

  return {
    calls,
    getDistinctId: () => identity,
    identify: async (accountId: string) => {
      identity = accountId;
      calls.push(`identify ${accountId}`);
    },
    reset: async () => {
      identity = "anonymous";
      calls.push("reset");
    },
    group: async (type: string, key: string | number) => void calls.push(`group ${type} ${key}`),
    optIn: async () => void calls.push("optIn"),
    optOut: async () => void calls.push("optOut"),
    setPersonPropertiesForFlags: async (properties: Record<string, JsonType>) =>
      void calls.push(`flags for ${JSON.stringify(properties)}`),
  };
}

it.effect(
  "PostHog follows the signed-in account, its workspace, and whether it shares usage data",
  () =>
    Effect.gen(function* () {
      const client = clientLeftAs("user-1");

      yield* followAccountInPostHog(
        client,
        config,
        Stream.make(
          { accountId: undefined, sharing: undefined, workspaceId: undefined },
          { accountId: "user-1", sharing: true, workspaceId: undefined },
          { accountId: "user-1", sharing: true, workspaceId: "workspace-1" },
          { accountId: "user-1", sharing: true, workspaceId: "workspace-1" },
          { accountId: "user-1", sharing: true, workspaceId: "workspace-2" },
          { accountId: "user-1", sharing: false, workspaceId: "workspace-2" },
          { accountId: "user-1", sharing: true, workspaceId: "workspace-2" },
          { accountId: "user-2", sharing: true, workspaceId: "workspace-2" },
          { accountId: undefined, sharing: true, workspaceId: undefined },
        ),
      );

      assert.deepEqual(client.calls, [
        "optIn",
        "identify user-1",
        `flags for ${FLAG_PROPERTIES}`,
        "group workspace workspace-1",
        "group workspace workspace-2",
        "optOut",
        "group workspace workspace-2",
        "optIn",
        "group workspace workspace-2",
        "reset",
        "identify user-2",
        `flags for ${FLAG_PROPERTIES}`,
        "group workspace workspace-2",
        "reset",
      ]);
    }),
);

it.effect(
  "a build that is not a signed release follows the account for flags and stays opted out",
  () =>
    Effect.gen(function* () {
      const member = { accountId: "user-1", sharing: true, workspaceId: undefined };
      const followed = ["optOut", "reset", "identify user-1", `flags for ${FLAG_PROPERTIES}`];

      const unpackaged = clientLeftAs("anonymous");
      yield* followAccountInPostHog(
        unpackaged,
        { ...config, packaged: false },
        Stream.make(member),
      );
      assert.deepEqual(unpackaged.calls, followed);

      vi.stubGlobal("PACKAGED_WITH_DEVELOPER_ID_SIGNING", false);
      const adHoc = clientLeftAs("anonymous");
      yield* followAccountInPostHog(adHoc, config, Stream.make(member));
      assert.deepEqual(adHoc.calls, followed);
    }),
);

it.effect("an account that is not the one the last run left starts from a reset", () =>
  Effect.gen(function* () {
    const client = clientLeftAs("user-1");
    const member = { accountId: "user-2", sharing: undefined, workspaceId: undefined };
    yield* followAccountInPostHog(client, config, Stream.make(member));
    assert.deepEqual(client.calls.slice(0, 2), ["reset", "identify user-2"]);
  }),
);

it.effect("PostHog stays unopened in a fixture run and in a build with no project key", () =>
  Effect.gen(function* () {
    const open = () => assert.fail("PostHog was opened");
    assert.equal(yield* openPostHog(config, open), undefined);

    vi.stubGlobal("PACKAGED_POSTHOG_PROJECT_API_KEY", "phc_test");
    const fixture = { ...config, runMode: runModeFor({ capture: false, fixture: true }) };
    assert.equal(yield* openPostHog(fixture, open), undefined);
  }),
);

it.effect("a client that cannot open leaves the launch without one", () =>
  Effect.gen(function* () {
    vi.stubGlobal("PACKAGED_POSTHOG_PROJECT_API_KEY", "phc_test");

    const open = () => {
      throw new Error("its store is held");
    };

    assert.equal(yield* openPostHog(config, open), undefined);
  }),
);

it.effect("a step PostHog refused is taken again at the next change", () =>
  Effect.gen(function* () {
    const client = clientLeftAs("anonymous");
    const member = { accountId: "user-1", sharing: undefined, workspaceId: undefined };
    let refusals = 1;

    const refusing = {
      ...client,
      reset: () => (refusals-- > 0 ? Promise.reject(new Error("disk full")) : client.reset()),
    };

    yield* followAccountInPostHog(refusing, config, Stream.make(member, member, member));
    assert.deepEqual(client.calls, ["reset", "identify user-1", `flags for ${FLAG_PROPERTIES}`]);
  }),
);

it("a launch reads its flag from PostHog, and a development one from APP_ROLLOUTS where it is set", () => {
  const on = { isFeatureEnabled: () => true };
  const named = { ...config, environment: { APP_ROLLOUTS: FLAG } };

  assert.equal(flagEnabledAtLaunch(on, FLAG, config), true);
  assert.equal(flagEnabledAtLaunch(undefined, FLAG, named), false);
  assert.equal(flagEnabledAtLaunch(undefined, FLAG, { ...named, packaged: false }), true);
  assert.equal(flagEnabledAtLaunch(on, FLAG, { ...config, packaged: false }), true);
  assert.equal(
    flagEnabledAtLaunch(on, FLAG, {
      ...config,
      packaged: false,
      environment: { APP_ROLLOUTS: "" },
    }),
    false,
  );
});
