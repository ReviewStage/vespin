import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it } from "@effect/vitest";
import type { JsonType } from "@posthog/electron/main";
import { FEATURE_FLAG } from "@repo/features/feature-flags";
import { runModeFor } from "@repo/host";
import { Effect, Layer, Scope, Stream } from "effect";
import { afterEach, beforeEach, vi } from "vitest";
import {
  flagEnabledAtLaunch,
  followAccountInPostHog,
  openPostHog,
  postHogLayer,
} from "./feature-flags";

const FLAG = FEATURE_FLAG.DESKTOP_HOST_PROCESS;

const config = {
  appVersion: "1.2.3",
  environment: {},
  packaged: true,
  report: () => undefined,
  runMode: runModeFor({ capture: false, fixture: false }),
  stateRoot: "",
};

const FLAG_PROPERTIES = '{"platform":"desktop","app_version":"1.2.3"}';

beforeEach(() => {
  vi.stubGlobal("PACKAGED_WITH_DEVELOPER_ID_SIGNING", true);
  config.stateRoot = fs.mkdtempSync(path.join(os.tmpdir(), "launch-flags-"));
});

afterEach(() => {
  vi.unstubAllGlobals();
  fs.rmSync(config.stateRoot, { recursive: true, force: true });
});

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

it.effect("quitting reads the flags to keep, then drains PostHog for two seconds at most", () =>
  Effect.gen(function* () {
    vi.stubGlobal("PACKAGED_POSTHOG_PROJECT_API_KEY", "phc_test");
    const calls: string[] = [];

    const open = () => ({
      ...openingClient(Promise.resolve(), () => {
        calls.push("flag");

        return true;
      })(),
      shutdown: async (timeoutMs?: number) => void calls.push(`shutdown ${timeoutMs}`),
    });

    yield* Effect.scoped(
      Effect.gen(function* () {
        yield* Layer.buildWithScope(postHogLayer(config, open, Stream.never), yield* Scope.Scope);
        yield* Effect.promise(() => vi.waitFor(() => assert.ok(calls.includes("flag"))));
        assert.ok(!calls.some((call) => call.startsWith("shutdown")));
        calls.length = 0;
      }),
    );

    assert.equal(calls.at(0), "flag");
    assert.equal(calls.at(-1), "shutdown 2000");
    assert.equal(calls.filter((call) => call.startsWith("shutdown")).length, 1);
  }),
);

it.effect("a shutdown PostHog refuses is reported, and the quit goes on", () =>
  Effect.gen(function* () {
    vi.stubGlobal("PACKAGED_POSTHOG_PROJECT_API_KEY", "phc_test");
    const reports: string[] = [];

    const open = () => ({
      ...openingClient(Promise.resolve(), () => false)(),
      shutdown: () => Promise.reject(new Error("disk full")),
    });

    yield* Effect.scoped(
      openPostHog({ ...config, report: (message) => void reports.push(message) }, open),
    );

    assert.deepEqual(reports, ["PostHog did not shut down: Error: disk full"]);
  }),
);

it.effect("a quit while PostHog is still opening shuts it down too", () =>
  Effect.gen(function* () {
    vi.stubGlobal("PACKAGED_POSTHOG_PROJECT_API_KEY", "phc_test");
    const opened = Promise.withResolvers<void>();
    let shutdowns = 0;

    const open = () => {
      opened.resolve();

      return {
        ...openingClient(new Promise<void>(() => undefined), () => false)(),
        shutdown: async () => {
          shutdowns += 1;
        },
      };
    };

    yield* Effect.scoped(
      Effect.gen(function* () {
        yield* Layer.buildWithScope(postHogLayer(config, open, Stream.never), yield* Scope.Scope);
        yield* Effect.promise(() => opened.promise);
      }),
    );

    assert.equal(shutdowns, 1);
  }),
);

function openingClient(ready: Promise<void>, enabled: () => boolean) {
  return () => ({
    ...clientLeftAs("anonymous"),
    shutdown: async () => undefined,
    ready: () => ready,
    isFeatureEnabled: enabled,
  });
}

it.live("a launch goes on while PostHog is not ready, with the flags the last run kept", () =>
  Effect.gen(function* () {
    vi.stubGlobal("PACKAGED_POSTHOG_PROJECT_API_KEY", "phc_test");
    let enabled = true;

    const run = (ready: Promise<void>, during: Effect.Effect<void>) =>
      Effect.scoped(
        Effect.gen(function* () {
          const scope = yield* Scope.Scope;
          const open = openingClient(ready, () => enabled);
          yield* Layer.buildWithScope(postHogLayer(config, open, Stream.never), scope);
          yield* during;
        }),
      );

    assert.equal(flagEnabledAtLaunch(FLAG, config), false);

    const kept = Effect.promise(() =>
      vi.waitFor(() => assert.equal(flagEnabledAtLaunch(FLAG, config), true)),
    );

    yield* run(Promise.resolve(), kept);

    enabled = false;
    const never = new Promise<void>(() => undefined);
    yield* run(never, Effect.sleep("20 millis"));
    assert.equal(flagEnabledAtLaunch(FLAG, config), true);

    enabled = true;
    yield* run(
      Promise.resolve(),
      Effect.andThen(
        Effect.sleep("20 millis"),
        Effect.sync(() => {
          enabled = false;
        }),
      ),
    );
    assert.equal(flagEnabledAtLaunch(FLAG, config), false);
  }),
);

it("a development launch reads its flags from APP_ROLLOUTS where it is set", () => {
  const named = { ...config, environment: { APP_ROLLOUTS: FLAG } };
  assert.equal(flagEnabledAtLaunch(FLAG, named), false);
  assert.equal(flagEnabledAtLaunch(FLAG, { ...named, packaged: false }), true);

  fs.writeFileSync(
    path.join(config.stateRoot, "launch-flags.json"),
    JSON.stringify({ enabled: [FLAG] }),
  );
  assert.equal(flagEnabledAtLaunch(FLAG, { ...config, packaged: false }), true);
  assert.equal(
    flagEnabledAtLaunch(FLAG, { ...config, packaged: false, environment: { APP_ROLLOUTS: "" } }),
    false,
  );
});
