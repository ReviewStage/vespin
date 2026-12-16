import { PANEL_ASSET_BASE } from "@repo/features/link-home";
import type { LiveVoice } from "@repo/features/voices";
import { voiceSamplePath } from "@repo/settings";
import {
  setAudioModeAsync,
  setIsAudioActiveAsync,
  useAudioPlayer,
  useAudioPlayerStatus,
} from "expo-audio";
import { useEffect, useRef, useState } from "react";
import { SERVICE_ORIGIN } from "./host/compose-mobile.js";

interface VoiceSample {
  readonly playing: boolean;
  readonly play: (voice: LiveVoice) => void;
  readonly stop: () => void;
}

const PAUSED = "paused";

function sampleAddress(voice: LiveVoice): string {
  return new URL(voiceSamplePath(voice), new URL(PANEL_ASSET_BASE, SERVICE_ORIGIN)).href;
}

export function useVoiceSample(): VoiceSample {
  const player = useAudioPlayer();
  const { playing, timeControlStatus, didJustFinish, error } = useAudioPlayerStatus(player);
  const [asked, setAsked] = useState(false);
  const presses = useRef(0);
  const begun = useRef(false);

  useEffect(() => {
    if (didJustFinish || error !== null) setAsked(false);
  }, [didJustFinish, error]);

  useEffect(() => {
    if (!asked) return;

    if (playing) begun.current = true;
    else if (begun.current && timeControlStatus === PAUSED) setAsked(false);
  }, [asked, playing, timeControlStatus]);

  useEffect(
    () => () => {
      presses.current += 1;
    },
    [],
  );

  return {
    playing: asked,
    play: (voice) => {
      const press = ++presses.current;
      begun.current = false;
      setAsked(true);

      void setAudioModeAsync({ playsInSilentMode: true })
        .then(() => {
          if (presses.current !== press) return;

          return setIsAudioActiveAsync(true);
        })
        .catch((cause: unknown) => console.warn("The audio session was not set to play.", cause))
        .then(() => {
          if (presses.current !== press) return;
          player.replace({ uri: sampleAddress(voice) });
          player.play();
        });
    },
    stop: () => {
      presses.current += 1;
      setAsked(false);
      player.pause();
    },
  };
}
