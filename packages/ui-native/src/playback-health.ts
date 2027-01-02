import {
  type PlaybackKind,
  type PlaybackTold,
  type PlaybackWatch,
  playbackWatch,
} from "@repo/features/playback-health";
import type { VideoPlayer } from "expo-video";
import { createContext, useCallback, useContext, useEffect, useRef } from "react";
import { AppState } from "react-native";
import { followPlayer } from "./playback-health-model.js";

export const PlaybackToldContext = createContext<((told: PlaybackTold) => void) | undefined>(
  undefined,
);

export function usePlaybackHealth(
  player: VideoPlayer,
  address: string | undefined,
  kind: PlaybackKind,
): () => void {
  const tell = useContext(PlaybackToldContext);
  const followed = useRef<VideoPlayer | undefined>(undefined);
  const watching = useRef<PlaybackWatch | undefined>(undefined);

  useEffect(() => {
    if (tell === undefined || address === undefined) return;
    const newPlayer = followed.current !== player;
    followed.current = player;
    const watch = playbackWatch(kind, tell);
    watching.current = watch;

    if (AppState.currentState === "background") watch.away();

    const left = AppState.addEventListener("change", (next) => {
      if (next === "background") watch.away();
    });

    const unfollow = followPlayer(player, watch, newPlayer);

    return () => {
      left.remove();
      unfollow();
    };
  }, [player, address, kind, tell]);

  return useCallback(() => watching.current?.sought(), []);
}
