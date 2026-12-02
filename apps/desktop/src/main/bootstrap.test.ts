import assert from "node:assert/strict";
import path from "node:path";
import { appLinkInbox } from "@repo/features/app-links";
import { test } from "vitest";
import { type BootstrapApp, bootstrapDesktop } from "./bootstrap";

/** Every call the bootstrap makes of Electron's app, in the order it made them. */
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
    endToEndBuild: false,
  });

  assert.equal(development.hostedServiceBaseUrl, "https://example.invalid");

  const packaged = bootstrapDesktop({
    app: recordingApp(steps, true),
    argv: [],
    environment: {
      APP_ACCOUNT_BASE_URL: "http://127.0.0.1:4317/api/auth",
      APP_STATE_ROOT: "/tmp/e2e-profile",
    },
    resourceDirectory: "/tmp/resources",
    report: () => undefined,
    openExternal: async () => undefined,
    quit: () => undefined,
    showMenuBar: () => undefined,
    initializeCrashReporting: () => undefined,
    appLinks: appLinkInbox(),
    endToEndBuild: false,
  });

  assert.equal(packaged.hostedServiceBaseUrl, "https://vespin.dev");
  assert.equal(packaged.stateRoot, "/tmp/appData/Vespin Test");
  assert.equal(packaged.runMode.sendsNetwork, true);
});
