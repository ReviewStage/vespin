import { PLAYBACK_STATE, type PlaybackHeard } from "@repo/features/playback-health";
import type { AudioStatus } from "expo-audio";

type SampleStatus = Pick<
  AudioStatus,
  "playing" | "isLoaded" | "isBuffering" | "didJustFinish" | "error"
>;

export function sampleHeard(status: SampleStatus): PlaybackHeard {
  const { playing, isLoaded, isBuffering, didJustFinish, error } = status;

  if (error !== null) return { state: PLAYBACK_STATE.FAILED, playing, words: error };

  if (didJustFinish) return { state: PLAYBACK_STATE.READY, playing: false };

  return {
    state: isLoaded && !isBuffering ? PLAYBACK_STATE.READY : PLAYBACK_STATE.LOADING,
    playing,
  };
}
