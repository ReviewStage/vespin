/**
 * voice-sample.ts -- plays one voice's clip at a time for Settings › Agents' Voice row, as the panel's sample player does (`sample-player.ts`).
 *
 * The clips are the panel's own, which the web build serves beside the
 * panel (`PANEL_ASSET_BASE`), so the phone streams them from the service it
 * talks to rather than carrying them. A press stands the row playing at
 * once, through the clip's load, so a second press stops it there too; a
 * new clip stops the one before it; one that ends, fails, or stops once it
 * played, as the system pauses it when headphones go, leaves the row as
 * though it never played; and the page going away lets the player go with
 * it (`useAudioPlayer`). A clip plays with the ringer off, as a press
 * to hear it asks, and never while a call stands, whose audio session a
 * clip's end would let go of (the Voice row stands disabled then). Nothing
 * is recorded, kept, or counted.
 */

import { PANEL_ASSET_BASE } from "@repo/features/link-home";
import type { LiveVoice } from "@repo/features/voices";
import { voiceSamplePath } from "@repo/settings";
import { setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus } from "expo-audio";
import { useEffect, useRef, useState } from "react";
import { SERVICE_ORIGIN } from "./host/compose-mobile.js";

/** What the Voice row reads and presses: whether a clip plays or loads to, and the two presses. */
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
  const { playing, didJustFinish, error } = useAudioPlayerStatus(player);
  const [asked, setAsked] = useState(false);
  // Note that each press is counted, so a press made since, Stop or another Play, wins over one still setting the session up.
  const presses = useRef(0);
  // Whether the clip asked for has begun to play, so a stop after it is the player's own, never its load.
  const begun = useRef(false);

  // A clip that ended or failed leaves the row as though it never played.
  useEffect(() => {
    if (didJustFinish || error !== null) setAsked(false);
  }, [didJustFinish, error]);

  // Note that a clip the player stopped once it played, as iOS pauses it when headphones go, leaves the row as though it never played too, while one still loading keeps Stop.
  useEffect(() => {
    if (!asked) return;

    if (playing) begun.current = true;
    else if (begun.current) setAsked(false);
  }, [asked, playing]);

  return {
    playing: asked,
    play: (voice) => {
      const press = ++presses.current;
      begun.current = false;
      setAsked(true);

      // Note that the session is set to play with the ringer off first, since the system's default session plays nothing in Silent Mode.
      void setAudioModeAsync({ playsInSilentMode: true })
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
