import {
  PRODUCT_OTA_EMERGENCY_REASON,
  PRODUCT_OTA_OUTCOME,
  PRODUCT_OTA_STEP,
  type ProductEventPropertiesFor,
  type ProductOtaEmergencyReason,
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
  readonly emergencyLaunchReason: string | null;
  readonly kept: string | undefined;
  readonly keep: (launched: string) => void;
}

const EMBEDDED = "embedded";

const LAUNCH_FAILED = "Failed to launch embedded or launchable update: ";

const EMERGENCY_OPENINGS: readonly (readonly [string, ProductOtaEmergencyReason])[] = [
  ["The expo-updates system is disabled", PRODUCT_OTA_EMERGENCY_REASON.INITIALIZATION],
  ["No launchable updates found", PRODUCT_OTA_EMERGENCY_REASON.NO_LAUNCHABLE_UPDATE],
  ["Launch asset not found", PRODUCT_OTA_EMERGENCY_REASON.BUNDLE],
  ["Failed to load embedded manifest", PRODUCT_OTA_EMERGENCY_REASON.MANIFEST],
  ["Failed to parse ", PRODUCT_OTA_EMERGENCY_REASON.MANIFEST],
  ["Multipart response missing manifest", PRODUCT_OTA_EMERGENCY_REASON.MANIFEST],
  ["Manifest filters", PRODUCT_OTA_EMERGENCY_REASON.MANIFEST],
  ["Code sign", PRODUCT_OTA_EMERGENCY_REASON.MANIFEST],
  ["Asset download", PRODUCT_OTA_EMERGENCY_REASON.ASSET],
  ["Could not write downloaded asset", PRODUCT_OTA_EMERGENCY_REASON.ASSET],
  ["Failed to download asset", PRODUCT_OTA_EMERGENCY_REASON.ASSET],
  ["Failed to load all assets", PRODUCT_OTA_EMERGENCY_REASON.ASSET],
  ["HTTP response error", PRODUCT_OTA_EMERGENCY_REASON.HTTP],
];

function emergencyReason(words: string | null): ProductOtaEmergencyReason {
  const cause = words?.startsWith(LAUNCH_FAILED) ? words.slice(LAUNCH_FAILED.length) : words;
  const known = EMERGENCY_OPENINGS.find(([opening]) => cause?.startsWith(opening));

  return known?.[1] ?? PRODUCT_OTA_EMERGENCY_REASON.UNKNOWN;
}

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
  emergencyLaunchReason,
  kept,
  keep,
}: OtaLaunch): OtaStep | undefined {
  if (isEmergencyLaunch) {
    return {
      ota_step: PRODUCT_OTA_STEP.APPLY,
      ota_outcome: PRODUCT_OTA_OUTCOME.FAILED,
      ota_emergency_reason: emergencyReason(emergencyLaunchReason),
    };
  }

  const launched = updateId ?? EMBEDDED;

  if (launched === kept) return undefined;
  keep(launched);

  return updateId === undefined || kept === undefined
    ? undefined
    : { ota_step: PRODUCT_OTA_STEP.APPLY, ota_outcome: PRODUCT_OTA_OUTCOME.DONE };
}
