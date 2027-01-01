import { PRODUCT_SURFACE_EVENT } from "@repo/features/analytics";
import { Option, Schema } from "effect";
import * as Updates from "expo-updates";
import { useEffect } from "react";
import { Settings } from "react-native";
import { useHostCount } from "./host/host-provider.js";
import { APP_BUILD, OTA_UPDATE_ID } from "./installed-build.js";
import { followOtaSteps, type OtaStep, otaApplyStep } from "./ota-steps.js";

const KEPT_LAUNCH_KEY = "otaLaunched.v1";

const decodeKeptLaunch = Schema.decodeUnknownOption(Schema.String);

const waiting: OtaStep[] = [];

let counter: ((step: OtaStep) => void) | undefined;

let applyRead = false;

function tell(step: OtaStep): void {
  if (counter === undefined) waiting.push(step);
  else counter(step);
}

const follow = followOtaSteps(Updates.latestContext, { now: () => performance.now(), tell });

Updates.addUpdatesStateChangeListener(({ context }) => follow(context));

function readApply(): void {
  if (applyRead) return;
  applyRead = true;

  const applied = otaApplyStep({
    updateId: OTA_UPDATE_ID,
    isEmergencyLaunch: Updates.isEmergencyLaunch,
    emergencyLaunchReason: Updates.emergencyLaunchReason,
    kept: Option.getOrUndefined(decodeKeptLaunch(Settings.get(KEPT_LAUNCH_KEY))),
    keep: (launched) => Settings.set({ [KEPT_LAUNCH_KEY]: launched }),
  });

  if (applied !== undefined) tell(applied);
}

export function useOtaStepCount(): void {
  const count = useHostCount();

  useEffect(() => {
    counter = (step) => count(PRODUCT_SURFACE_EVENT.OTA_STEP, { ...step, ...APP_BUILD });
    readApply();

    for (const step of waiting.splice(0)) counter(step);

    return () => {
      counter = undefined;
    };
  }, [count]);
}
