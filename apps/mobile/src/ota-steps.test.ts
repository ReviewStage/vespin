import { PRODUCT_EVENT, productEventFromWire } from "@repo/features/analytics";
import { afterEach, beforeEach, expect, it } from "vitest";
import { followOtaSteps, type OtaState, type OtaStep, otaApplyStep } from "./ota-steps.js";

const IDLE: OtaState = {
  isChecking: false,
  isDownloading: false,
  isUpdateAvailable: false,
  isUpdatePending: false,
};

const CHECKED: OtaState = { ...IDLE, lastCheckForUpdateTime: new Date(0) };

const FAILURE = new Error("https://vespin.dev/api/ios/updates/manifest?token=secret");

let clock = 0;
let told: OtaStep[] = [];

const followed = (first: OtaState) =>
  followOtaSteps(first, { now: () => clock, tell: (step) => told.push(step) });

beforeEach(() => {
  clock = 0;
  told = [];
});

afterEach(() => {
  for (const properties of told) {
    const event = { name: PRODUCT_EVENT.OTA_STEP, at: 1, properties };
    expect(productEventFromWire(event)).toEqual(event);
  }
});

it("counts a check and a download once each, with how long each took", () => {
  const follow = followed(IDLE);

  follow({ ...IDLE, isChecking: true });
  clock = 600;
  const found = { ...CHECKED, isUpdateAvailable: true };
  follow(found);
  follow({ ...found, isDownloading: true });
  clock = 9_000;
  follow({ ...found, isDownloading: true });
  clock = 13_000;
  follow({ ...found, isUpdatePending: true });
  follow({ ...found, isUpdatePending: true });

  expect(told).toEqual([
    { ota_step: "check", ota_outcome: "update_found", ota_step_ms: 500 },
    { ota_step: "download", ota_outcome: "done", ota_step_ms: 10_000 },
  ]);
});

it("counts failures without their words, and a later check that finds nothing", () => {
  const follow = followed(IDLE);

  follow({ ...IDLE, isChecking: true });
  follow({ ...CHECKED, checkError: FAILURE });
  follow({ ...CHECKED, checkError: FAILURE, isDownloading: true });
  follow({ ...CHECKED, checkError: FAILURE, downloadError: FAILURE });
  follow({ ...CHECKED, checkError: FAILURE, downloadError: FAILURE, isChecking: true });
  follow({ ...CHECKED, downloadError: FAILURE });

  expect(told.map((step) => [step.ota_step, step.ota_outcome])).toEqual([
    ["check", "failed"],
    ["download", "failed"],
    ["check", "no_update"],
  ]);
  expect(JSON.stringify(told)).not.toContain("secret");
});

it("counts steps that began before the app's JavaScript, without a length", () => {
  const follow = followed({ ...CHECKED, isUpdateAvailable: true, isDownloading: true });

  follow({ ...CHECKED, isUpdateAvailable: true, downloadError: FAILURE });

  expect(told).toEqual([
    { ota_step: "check", ota_outcome: "update_found" },
    { ota_step: "download", ota_outcome: "failed" },
  ]);
});

it("counts an update's first launch once, and a launch that fell back as failed", () => {
  let kept: string | undefined;

  const launch = (updateId: string | undefined, isEmergencyLaunch = false) =>
    otaApplyStep({
      updateId,
      isEmergencyLaunch,
      emergencyLaunchReason: null,
      kept,
      keep: (launched) => {
        kept = launched;
      },
    })?.ota_outcome;

  expect(launch(undefined)).toBeUndefined();
  expect(launch("first")).toBe("done");
  expect(launch("first")).toBeUndefined();
  expect(launch(undefined, true)).toBe("failed");
  expect(launch("first")).toBeUndefined();
  expect(launch("second")).toBe("done");
  expect(launch(undefined)).toBeUndefined();
});

it("counts a fresh install's emergency launch with its reason and build, never its words", () => {
  const secret = "/var/mobile/Containers/main.jsbundle?token=secret";

  const launch = (emergencyLaunchReason: string | null) => {
    const step = otaApplyStep({
      updateId: undefined,
      isEmergencyLaunch: true,
      emergencyLaunchReason,
      kept: undefined,
      keep: () => expect.unreachable("an emergency launch is not kept"),
    });

    if (step !== undefined) told.push({ ...step, app_build: "412" });
  };

  const reasons = [
    [
      `The expo-updates system is disabled due to an error during initialization: ${secret}`,
      "initialization",
    ],
    [
      `Failed to launch embedded or launchable update: No launchable updates found in database: ${secret}`,
      "no_launchable_update",
    ],
    [`Launch asset not found for update ${secret}`, "bundle"],
    [`Failed to parse manifest JSON: ${secret}`, "manifest"],
    [`Could not write downloaded asset file to path ${secret}`, "asset"],
    [`HTTP response error 500: ${secret}`, "http"],
    [`Unknown error: ${secret}`, "unknown"],
    [secret, "unknown"],
    [null, "unknown"],
  ] as const;

  for (const [words] of reasons) launch(words);

  expect(told).toEqual(
    reasons.map(([, reason]) => ({
      ota_step: "apply",
      ota_outcome: "failed",
      ota_emergency_reason: reason,
      app_build: "412",
    })),
  );
  expect(JSON.stringify(told)).not.toMatch(/secret|\/var/);
});
