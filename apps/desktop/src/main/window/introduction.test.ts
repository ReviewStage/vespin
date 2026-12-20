import fs from "node:fs";
import path from "node:path";
import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { runModeFor } from "@repo/host";
import { temporaryDirectory } from "@repo/wire/testing";
import { expect, test } from "vitest";
import { takeFirstLaunch } from "./introduction";

function launch(stateRoot: string, fixture = false) {
  return {
    stateRoot,
    platform: "darwin",
    runMode: runModeFor({ capture: false, fixture }),
    report: () => undefined,
  } as const;
}

test("only the first live signed-out launch plays, even after a skip", async (t) => {
  const root = await temporaryDirectory(t);
  expect(takeFirstLaunch(launch(root, true), ACCOUNT_STATUS.SIGNED_OUT, false)).toBe(false);
  expect(takeFirstLaunch(launch(root), ACCOUNT_STATUS.SIGNED_OUT, false)).toBe(true);
  expect(takeFirstLaunch(launch(root), ACCOUNT_STATUS.SIGNED_OUT, false)).toBe(false);
});

test("signing out after an upgrade or a signed-in launch never plays the introduction", async (t) => {
  const existing = await temporaryDirectory(t);
  fs.writeFileSync(path.join(existing, "main-window.json"), "{}");
  expect(takeFirstLaunch(launch(existing), ACCOUNT_STATUS.SIGNED_OUT, false)).toBe(false);

  const restored = await temporaryDirectory(t);
  expect(takeFirstLaunch(launch(restored), ACCOUNT_STATUS.SIGNED_IN, false)).toBe(false);
  expect(takeFirstLaunch(launch(restored), ACCOUNT_STATUS.SIGNED_OUT, false)).toBe(false);
});

test("a quiet launch never brings the panel forward or defers the introduction to next time", async (t) => {
  const root = await temporaryDirectory(t);
  expect(takeFirstLaunch(launch(root), ACCOUNT_STATUS.SIGNED_OUT, true)).toBe(false);
  expect(takeFirstLaunch(launch(root), ACCOUNT_STATUS.SIGNED_OUT, false)).toBe(false);
});
