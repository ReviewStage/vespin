export const DRIVE_BASE_MISSING = { WAIT: "wait", FAIL: "fail" } as const;

export type DriveBaseMissing = (typeof DRIVE_BASE_MISSING)[keyof typeof DRIVE_BASE_MISSING];

export interface DriveWaitingForBase {
  readonly waitingForBase: true;
}
