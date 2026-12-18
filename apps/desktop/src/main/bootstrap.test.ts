import assert from "node:assert/strict";
import path from "node:path";
import { appLinkInbox } from "@repo/features/app-links";
import { APP_FLAVOR, appFlavorOf } from "@repo/host/app-flavor";
import { SENTRY_ENVIRONMENT, type SentryEnvironment } from "@repo/host/sentry-environment";
import { expect, test } from "vitest";
import { type BootstrapApp, bootstrapDesktop } from "./bootstrap";

const recordingApp = (
  steps: string[],
  packaged = false,
): BootstrapApp & { readonly isPackaged: boolean } => ({
  isPackaged: packaged,
  setName: (name) => {
    steps.push(`setName:${name}`);
  },
  getPath: (name) => {
    steps.push(`getPath:${name}`);

    return path.join("/tmp", name);
  },
  setPath: (name) => {
    steps.push(`setPath:${name}`);
  },
  getVersion: () => "0.0.0-test",
});

test("the account override is read in a development run and never in a packaged one", () => {
  const steps: string[] = [];

  const development = bootstrapDesktop({
    app: recordingApp(steps),
    argv: [],
    environment: { APP_ACCOUNT_BASE_URL: "https://example.invalid/api/auth" },
    resourceDirectory: "/tmp/resources",
    report: () => undefined,
    openExternal: async () => undefined,
    quit: () => undefined,
    showMenuBar: () => undefined,
    initializeCrashReporting: () => undefined,
    appLinks: appLinkInbox(),
    flavor: appFlavorOf(false),
  });

  assert.equal(development.hostedServiceBaseUrl, "https://example.invalid");

  const packaged = bootstrapDesktop({
    app: recordingApp(steps, true),
    argv: [],
    environment: {
      APP_ACCOUNT_BASE_URL: "http://127.0.0.1:4317/api/auth",
      APP_STATE_ROOT: "/tmp/elsewhere",
    },
    resourceDirectory: "/tmp/resources",
    report: () => undefined,
    openExternal: async () => undefined,
    quit: () => undefined,
    showMenuBar: () => undefined,
    initializeCrashReporting: () => undefined,
    appLinks: appLinkInbox(),
    flavor: appFlavorOf(false),
  });

  assert.equal(packaged.hostedServiceBaseUrl, "https://vespin.dev");
  assert.equal(packaged.stateRoot, "/tmp/appData/Vespin Test");
  assert.equal(packaged.runMode.sendsNetwork, true);
});

test("a packaged Preview reaches its baked address and reports as preview, whatever the environment says", () => {
  const reported: SentryEnvironment[] = [];

  const preview = bootstrapDesktop({
    app: recordingApp([], true),
    argv: [],
    environment: { APP_ACCOUNT_BASE_URL: "http://127.0.0.1:4317/api/auth" },
    resourceDirectory: "/tmp/resources",
    report: () => undefined,
    openExternal: async () => undefined,
    quit: () => undefined,
    showMenuBar: () => undefined,
    initializeCrashReporting: (_runMode, environment) => {
      reported.push(environment);
    },
    appLinks: appLinkInbox(),
    flavor: {
      ...appFlavorOf(false),
      flavor: APP_FLAVOR.PREVIEW,
      appName: "Vespin Preview",
      accountOrigin: "https://vespin-git-host-only-stage-review.vercel.app",
      updates: false,
      claimsLinks: false,
    },
  });

  assert.equal(
    preview.hostedServiceBaseUrl,
    "https://vespin-git-host-only-stage-review.vercel.app",
  );
  assert.equal(preview.flavor.updates, false);
  assert.deepEqual(reported, [SENTRY_ENVIRONMENT.PREVIEW]);
});

test("a fixture named for a profile opens it and carries the demo scenario to the panel", () => {
  const reported: string[] = [];

  const launchOf = (argv: readonly string[], environment: NodeJS.ProcessEnv = {}) =>
    bootstrapDesktop({
      app: recordingApp([]),
      argv,
      environment,
      resourceDirectory: "/tmp/resources",
      report: (line) => {
        reported.push(line);
      },
      openExternal: async () => undefined,
      quit: () => undefined,
      showMenuBar: () => undefined,
      initializeCrashReporting: () => undefined,
      appLinks: appLinkInbox(),
      flavor: appFlavorOf(false),
    }).launch;

  expect(launchOf(["--fixture", "lived-in", "--scenario", "tip-clips"])).toMatchObject({
    profile: "lived-in",
    fixtureMode: true,
    scenario: "tip-clips",
  });
  expect(
    launchOf(["--fixture", "lived-in"], { APP_DEMO_SCENARIO: "launch-reorder" }),
  ).toMatchObject({ profile: "lived-in", scenario: "launch-reorder" });
  expect(launchOf(["--fixture", "smoke", "--profile", "tasks"]).profile).toBe("tasks");
  expect(launchOf(["--fixture", "smoke"]).profile).toBe("idle");
  expect(
    launchOf(["--fixture", "smoke", "--profile", "agent-voice", "--stage", "screen-share"]),
  ).toMatchObject({ profile: "agent-voice", fixtureStage: "screen-share" });
  expect(launchOf(["--stage", "screen-share"]).fixtureStage).toBeUndefined();
  expect(launchOf(["--scenario", "tip-clips"]).scenario).toBeUndefined();
  expect(launchOf(["--fixture", "lived-in", "--scenario", "../x?y"]).scenario).toBeUndefined();
  expect(reported).toEqual(['--scenario "../x?y" is not a scenario name; playing the default']);
});
