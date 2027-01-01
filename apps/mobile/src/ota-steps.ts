import {
  PRODUCT_OTA_OUTCOME,
  PRODUCT_OTA_STEP,
  type ProductEventPropertiesFor,
  productLoadMilliseconds,
} from "@repo/features/analytics";
import type { UpdatesNativeStateMachineContext } from "expo-updates";

export type OtaStep = ProductEventPropertiesFor<"ota:step">;

export type OtaState = Pick<
  UpdatesNativeStateMachineContext,
  | "isChecking"
  | "isDownloading"
  | "isUpdateAvailable"
  | "isUpdatePending"
  | "checkError"
  | "downloadError"
  | "lastCheckForUpdateTime"
>;

interface OtaFollower {
  readonly now: () => number;
  readonly tell: (step: OtaStep) => void;
}

interface OtaLaunch {
  readonly updateId: string | undefined;
  readonly isEmergencyLaunch: boolean;
  readonly kept: string | undefined;
  readonly keep: (launched: string) => void;
}

const EMBEDDED = "embedded";

function checkOutcome(state: OtaState): OtaStep["ota_outcome"] {
  if (state.checkError) return PRODUCT_OTA_OUTCOME.FAILED;

  return state.isUpdateAvailable ? PRODUCT_OTA_OUTCOME.UPDATE_FOUND : PRODUCT_OTA_OUTCOME.NO_UPDATE;
}

function downloadOutcome(state: OtaState): OtaStep["ota_outcome"] {
  if (state.downloadError) return PRODUCT_OTA_OUTCOME.FAILED;

  return state.isUpdatePending ? PRODUCT_OTA_OUTCOME.DONE : PRODUCT_OTA_OUTCOME.NO_UPDATE;
}

export function followOtaSteps(
  first: OtaState,
  { now, tell }: OtaFollower,
): (state: OtaState) => void {
  let previous = first;
  let checkStartedAt: number | undefined;
  let downloadStartedAt: number | undefined;

  const tellCheck = (state: OtaState) =>
    tell({
      ota_step: PRODUCT_OTA_STEP.CHECK,
      ota_outcome: checkOutcome(state),
      ...tookSince(checkStartedAt, now),
    });

  const tellDownload = (state: OtaState) =>
    tell({
      ota_step: PRODUCT_OTA_STEP.DOWNLOAD,
      ota_outcome: downloadOutcome(state),
      ...tookSince(downloadStartedAt, now),
    });

  if (!first.isChecking && first.lastCheckForUpdateTime) tellCheck(first);

  if (!first.isDownloading && (first.isUpdatePending || first.downloadError)) tellDownload(first);

  return (state) => {
    if (!previous.isChecking && state.isChecking) checkStartedAt = now();

    if (previous.isChecking && !state.isChecking) tellCheck(state);

    if (!previous.isDownloading && state.isDownloading) downloadStartedAt = now();

    if (previous.isDownloading && !state.isDownloading) tellDownload(state);
    previous = state;
  };
}

function tookSince(
  startedAt: number | undefined,
  now: () => number,
): Pick<OtaStep, "ota_step_ms"> | undefined {
  return startedAt === undefined
    ? undefined
    : { ota_step_ms: productLoadMilliseconds(now() - startedAt) };
}

export function otaApplyStep({
  updateId,
  isEmergencyLaunch,
  kept,
  keep,
}: OtaLaunch): OtaStep | undefined {
  if (isEmergencyLaunch) {
    return { ota_step: PRODUCT_OTA_STEP.APPLY, ota_outcome: PRODUCT_OTA_OUTCOME.FAILED };
  }

  const launched = updateId ?? EMBEDDED;

  if (launched === kept) return undefined;
  keep(launched);

  return updateId === undefined || kept === undefined
    ? undefined
    : { ota_step: PRODUCT_OTA_STEP.APPLY, ota_outcome: PRODUCT_OTA_OUTCOME.DONE };
}
