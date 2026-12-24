import { PRODUCT_NAME } from "@repo/features/product-name";
import { SCREEN_SHARE_FAILURE, type ScreenShareFailure } from "./screen-share.js";

export const SHARED_INSTRUCTION = "The developer started sharing their screen with you.";

export const STOPPED_INSTRUCTION = "The developer stopped sharing.";

export const SHARE_FAILURE_NOTE = {
  [SCREEN_SHARE_FAILURE.OS_BLOCKED]:
    "Your system blocked screen sharing. On a Mac, allow your browser in System Settings › Privacy & Security › Screen & System Audio Recording, then try again.",
  [SCREEN_SHARE_FAILURE.FAILED]: "Couldn't share the window.",
} as const satisfies Record<
  Exclude<ScreenShareFailure, typeof SCREEN_SHARE_FAILURE.CANCELED>,
  string
>;

export const APP_SHARE_BLOCKED_NOTE = `Your system blocked screen sharing. Allow ${PRODUCT_NAME} in System Settings › Privacy & Security › Screen Recording, then try again.`;

export const OPEN_SETTINGS = "Open Settings";
