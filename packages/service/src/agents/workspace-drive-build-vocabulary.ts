import { SANDBOX_PROVIDER } from "@repo/wire";
import { Duration } from "effect";

export const DRIVE_BUILD_STARTED_BEFORE_PROVIDERS = SANDBOX_PROVIDER.VERCEL;

export const DRIVE_BUILD_BOUNDS = {
  ROUNDS: 3,
  ROUND_LIMIT: Duration.hours(6),
} as const;

export const DRIVE_BUILD_LIMIT = Duration.times(
  DRIVE_BUILD_BOUNDS.ROUND_LIMIT,
  DRIVE_BUILD_BOUNDS.ROUNDS,
);

export const DRIVE_BASE_MISSING = { WAIT: "wait", FAIL: "fail" } as const;

export type DriveBaseMissing = (typeof DRIVE_BASE_MISSING)[keyof typeof DRIVE_BASE_MISSING];

export interface DriveWaitingForBase {
  readonly waitingForBase: true;
}
