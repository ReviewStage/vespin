/**
 * voice-sample.ts -- plays one voice's clip at a time for Settings › Agents' Voice row, as the panel's sample player does (`sample-player.ts`).
 *
 * The clips are the panel's own, which the web build serves beside the
 * panel (`PANEL_ASSET_BASE`), so the phone streams them from the service it
 * talks to rather than carrying them. A new clip stops the one before it,
 * a second press stops it, one that ends or fails leaves the row as though
 * it never played, and the page going away lets the player go with it
 * (`useAudioPlayer`). Nothing is recorded, kept, or counted.
 */

import { PANEL_ASSET_BASE } from "@repo/features/link-home";
import type { LiveVoice } from "@repo/features/voices";
import { voiceSamplePath } from "@repo/settings";
import { useAudioPlayer, useAudioPlayerStatus } from "expo-audio";
import { SERVICE_ORIGIN } from "./host/compose-mobile.js";

/** What the Voice row reads and presses: whether a clip plays, and the two presses. */
interface VoiceSample {
  readonly playing: boolean;
  readonly play: (voice: LiveVoice) => void;
  readonly stop: () => void;
}

/** Where the service serves a voice's clip. */
function sampleAddress(voice: LiveVoice): string {
  return new URL(voiceSamplePath(voice), new URL(PANEL_ASSET_BASE, SERVICE_ORIGIN)).href;
}

/** The page's one player of voice clips. */
export function useVoiceSample(): VoiceSample {
  const player = useAudioPlayer();
  const { playing } = useAudioPlayerStatus(player);

  return {
    playing,
    play: (voice) => {
      player.replace({ uri: sampleAddress(voice) });
      player.play();
    },
    stop: () => player.pause(),
  };
}
