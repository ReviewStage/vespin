import { STANDING_SHARE_SURFACE, type StandingShareSurface } from "@repo/features/voice-wire";
import { SCREEN_SHARE_FAILURE, type ScreenShareFailure } from "./screen-share.js";

const SILENT = "Don't announce this change.";

const NO_LIVE_VIEW =
  "Treat earlier images as history. If asked what's visible now, say you have no live view.";

const NEW_FRAMES = "Use new frames to describe the current view.";

const SHARED_THING = {
  [STANDING_SHARE_SURFACE.WINDOW]: "one window",
  [STANDING_SHARE_SURFACE.SCREEN]: "their whole screen",
  [STANDING_SHARE_SURFACE.TAB]: "one browser tab",
} as const satisfies Record<StandingShareSurface, string>;

function sharedThing(surface: StandingShareSurface, name: string | undefined): string {
  const thing = SHARED_THING[surface];

  return name === undefined || surface === STANDING_SHARE_SURFACE.TAB ? thing : `${thing}, ${name}`;
}

export function sharedInstruction(surface: StandingShareSurface, name: string | undefined): string {
  return `The developer is now sharing ${sharedThing(surface, name)}. Say briefly that you can see it.`;
}

export function changedInstruction(
  surface: StandingShareSurface,
  name: string | undefined,
): string {
  return `The developer switched to sharing ${sharedThing(surface, name)}. ${NEW_FRAMES} ${SILENT}`;
}

export function stillSharingInstruction(
  surface: StandingShareSurface,
  name: string | undefined,
): string {
  return `The developer is still sharing ${sharedThing(surface, name)}. ${NEW_FRAMES} ${SILENT}`;
}

export const STOPPED_INSTRUCTION = `The developer stopped sharing. ${NO_LIVE_VIEW} ${SILENT}`;

export const SHARE_FAILURE_NOTE = {
  [SCREEN_SHARE_FAILURE.OS_BLOCKED]:
    "Your system blocked screen sharing. On a Mac, allow your browser in System Settings › Privacy & Security › Screen & System Audio Recording, then try again.",
  [SCREEN_SHARE_FAILURE.ENDED]: "Sharing stopped before it reached the call. The call continues.",
  [SCREEN_SHARE_FAILURE.UNSUPPORTED]: "This browser can't share a window on the call.",
} as const satisfies Record<
  Exclude<ScreenShareFailure, typeof SCREEN_SHARE_FAILURE.DENIED>,
  string
>;

const SHARE_MARK_THING = {
  [STANDING_SHARE_SURFACE.WINDOW]: "a window",
  [STANDING_SHARE_SURFACE.SCREEN]: "your screen",
  [STANDING_SHARE_SURFACE.TAB]: "a tab",
} as const satisfies Record<StandingShareSurface, string>;

export function sharedMarkWords(surface: StandingShareSurface): string {
  return `You shared ${SHARE_MARK_THING[surface]}`;
}

export const STOPPED_MARK_WORDS = "Stopped sharing";
