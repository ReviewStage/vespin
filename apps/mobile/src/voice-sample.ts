import { PANEL_ASSET_BASE } from "@repo/features/link-home";
import type { LiveVoice } from "@repo/features/voices";
import { voiceSamplePath } from "@repo/settings";
import {
  type AudioPlayer,
  setAudioModeAsync,
  setIsAudioActiveAsync,
  useAudioPlayer,
} from "expo-audio";
import { useNavigation } from "expo-router";
import { useEffect, useRef } from "react";
import { SERVICE_ORIGIN } from "./host/service-origin.js";
import { useSampleHealth } from "./sample-health.js";
import { useCallStands } from "./voice-call.js";

function sampleAddress(voice: LiveVoice): string {
  return new URL(voiceSamplePath(voice), new URL(PANEL_ASSET_BASE, SERVICE_ORIGIN)).href;
}

function stopEvenWhileLoading(player: AudioPlayer): void {
  player.pause();
  player.replace(null);
}

export function useVoiceSample(): (voice: LiveVoice) => void {
  const player = useAudioPlayer();
  const { began, stopped } = useSampleHealth(player);
  const navigation = useNavigation();
  const calling = useCallStands();
  const presses = useRef(0);

  useEffect(
    () =>
      navigation.addListener("blur", () => {
        presses.current += 1;
        stopped();
        stopEvenWhileLoading(player);
      }),
    [navigation, player, stopped],
  );

  useEffect(() => {
    if (!calling) return;
    presses.current += 1;
    stopped();
    stopEvenWhileLoading(player);
  }, [calling, player, stopped]);

  useEffect(
    () => () => {
      presses.current += 1;
    },
    [],
  );

  return (voice) => {
    if (calling) return;
    const press = ++presses.current;

    void setAudioModeAsync({ playsInSilentMode: true })
      .then(() => {
        if (presses.current !== press) return;

        return setIsAudioActiveAsync(true);
      })
      .catch((cause: unknown) => console.warn("The audio session was not set to play.", cause))
      .then(() => {
        if (presses.current !== press) return;
        began();
        player.replace({ uri: sampleAddress(voice) });
        player.play();
      });
  };
}
