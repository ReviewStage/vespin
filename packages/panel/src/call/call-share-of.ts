import { STANDING_SHARE_SURFACE, type StandingShare } from "@repo/features/voice-wire";
import {
  CALL_SHARE_STATE,
  CALL_SHARE_SURFACE,
  type CallShare,
  type CallShareSurface,
} from "@repo/ui";
import type { VoiceCallShare } from "../voice-call.js";
import { SCREEN_SHARE_STAGE } from "./screen-share.js";

const SURFACE_DRAWN = {
  [STANDING_SHARE_SURFACE.WINDOW]: CALL_SHARE_SURFACE.WINDOW,
  [STANDING_SHARE_SURFACE.SCREEN]: CALL_SHARE_SURFACE.SCREEN,
  [STANDING_SHARE_SURFACE.TAB]: CALL_SHARE_SURFACE.TAB,
} as const satisfies Record<StandingShare["surface"], CallShareSurface>;

export function callShareOf(
  share: VoiceCallShare | undefined,
  onPopOut?: (() => void) | undefined,
): CallShare | undefined {
  if (share === undefined) return undefined;
  const { state } = share;

  if (state.stage === SCREEN_SHARE_STAGE.IDLE) {
    return share.blocked && share.openSettings !== undefined
      ? {
          state: CALL_SHARE_STATE.BLOCKED,
          onShare: share.start,
          onOpenSettings: share.openSettings,
        }
      : { state: CALL_SHARE_STATE.IDLE, onShare: share.start };
  }

  const source = {
    surface: SURFACE_DRAWN[state.surface],
    name: share.name,
    preview: state.preview,
  };

  if (state.stage === SCREEN_SHARE_STAGE.STARTING) {
    return { state: CALL_SHARE_STATE.STARTING, source, onStop: share.stop };
  }

  return {
    state: CALL_SHARE_STATE.SHARING,
    source,
    onStop: share.stop,
    onChange: share.change,
    onPopOut,
  };
}

export function callShareOfStanding(
  share: StandingShare | undefined,
  onStop: () => void,
): CallShare | undefined {
  if (share === undefined) return undefined;
  const source = { surface: SURFACE_DRAWN[share.surface], name: share.name, preview: undefined };

  return share.stage === SCREEN_SHARE_STAGE.STARTING
    ? { state: CALL_SHARE_STATE.STARTING, source, onStop }
    : { state: CALL_SHARE_STATE.SHARING, source, onStop };
}

export function standingShareOf(share: VoiceCallShare | undefined): StandingShare | undefined {
  if (share === undefined || share.state.stage === SCREEN_SHARE_STAGE.IDLE) return undefined;
  const { stage, surface } = share.state;

  return { stage, surface, ...(share.name === undefined ? undefined : { name: share.name }) };
}
