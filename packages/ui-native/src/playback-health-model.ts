import {
  PLAYBACK_STATE,
  type PlaybackState,
  type PlaybackWatch,
} from "@repo/features/playback-health";
import type { VideoPlayer, VideoPlayerStatus } from "expo-video";

const STATE: Readonly<Record<VideoPlayerStatus, PlaybackState>> = {
  idle: PLAYBACK_STATE.LOADING,
  loading: PLAYBACK_STATE.LOADING,
  readyToPlay: PLAYBACK_STATE.READY,
  error: PLAYBACK_STATE.FAILED,
};

export function followPlayer(
  player: Pick<VideoPlayer, "status" | "playing" | "addListener">,
  watch: PlaybackWatch,
  newPlayer: boolean,
): () => void {
  let state: PlaybackState = newPlayer ? STATE[player.status] : PLAYBACK_STATE.LOADING;
  let playing = newPlayer && player.playing;

  if (state !== PLAYBACK_STATE.LOADING) watch.heard({ state, playing });

  const listening = [
    player.addListener("statusChange", ({ status, error }) => {
      state = STATE[status];
      watch.heard({ state, playing, words: error?.message });
    }),
    player.addListener("playingChange", ({ isPlaying }) => {
      playing = isPlaying;
      watch.heard({ state, playing });
    }),
  ];

  return () => {
    for (const each of listening) each.remove();
    watch.end();
  };
}
