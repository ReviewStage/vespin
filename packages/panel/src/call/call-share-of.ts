import type { StandingShare } from "@repo/features/voice-wire";
import { CALL_SHARE_STATE, type CallShare } from "@repo/ui";
import type { VoiceCallShare } from "../voice-call.js";
import { SCREEN_SHARE_STAGE } from "./screen-share.js";

export function callShareOf(share: VoiceCallShare | undefined): CallShare | undefined {
  if (share === undefined) return undefined;
  const { state } = share;

  if (state.stage === SCREEN_SHARE_STAGE.IDLE) {
    return { state: CALL_SHARE_STATE.IDLE, onShare: share.start };
  }

  return {
    state: CALL_SHARE_STATE.SHARING,
    source: { name: share.name, preview: state.preview },
    onStop: share.stop,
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
  const { surface } = share.state;

  return { surface, ...(share.name === undefined ? undefined : { name: share.name }) };
}
