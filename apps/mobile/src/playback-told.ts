import type { PlaybackTold } from "@repo/features/playback-health";
import { useMemo } from "react";
import { AppState } from "react-native";
import { reportPlayback } from "./crash-reports.js";
import { useHostCount } from "./host/host-provider.js";
import { appState } from "./host/use-app-state.js";
import { APP_BUILD } from "./installed-build.js";
import { failureReached } from "./picture-losses.js";
import { countPlayback } from "./playback-count.js";
import { playbackTeller } from "./playback-reports.js";

const online = () => appState.now()?.network.online ?? true;

export function usePlaybackTold(): (told: PlaybackTold) => void {
  const count = useHostCount();

  return useMemo(
    () =>
      playbackTeller({
        active: () => AppState.currentState === "active",
        failureOf: (failure) => failureReached(failure, online),
        tell: (told) => {
          reportPlayback(told);
          countPlayback(count, told, APP_BUILD);
        },
      }),
    [count],
  );
}
