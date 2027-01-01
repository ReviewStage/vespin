import { PLAYBACK_KIND, type PlaybackWatch, playbackWatch } from "@repo/features/playback-health";
import type { AudioPlayer } from "expo-audio";
import { useCallback, useEffect, useRef } from "react";
import { AppState } from "react-native";
import { usePlaybackTold } from "./playback-told.js";
import { sampleHeard } from "./sample-heard.js";

interface SampleHealth {
  readonly began: () => void;
  readonly stopped: () => void;
}

export function useSampleHealth(player: AudioPlayer): SampleHealth {
  const tell = usePlaybackTold();
  const watching = useRef<PlaybackWatch | undefined>(undefined);

  const stopped = useCallback(() => {
    watching.current?.end();
    watching.current = undefined;
  }, []);

  const began = useCallback(() => {
    watching.current?.end();
    watching.current = playbackWatch(PLAYBACK_KIND.VOICE_SAMPLE, tell);
  }, [tell]);

  useEffect(() => {
    const status = player.addListener("playbackStatusUpdate", (next) =>
      watching.current?.heard(sampleHeard(next)),
    );

    const left = AppState.addEventListener("change", (next) => {
      if (next === "background") watching.current?.away();
    });

    return () => {
      status.remove();
      left.remove();
      stopped();
    };
  }, [player, stopped]);

  return { began, stopped };
}
