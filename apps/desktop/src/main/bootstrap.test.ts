import assert from "node:assert/strict";
import path from "node:path";
import { appLinkInbox } from "@repo/features/app-links";
import { APP_FLAVOR, appFlavorOf } from "@repo/host/app-flavor";
import { SENTRY_ENVIRONMENT, type SentryEnvironment } from "@repo/host/sentry-environment";
import { test } from "vitest";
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
