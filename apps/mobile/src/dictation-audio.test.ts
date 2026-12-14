import type { AudioMode } from "expo-audio";
import { expect, it } from "vitest";
import {
  acquireDictationAudio,
  createDictationAudioCoordinator,
  DICTATION_AUDIO_MODE,
  type DictationAudioSeam,
  releaseDictationAudio,
} from "./dictation-audio.js";

function recordedSeam(overrides?: {
  readonly setAudioActive?: (active: boolean) => Promise<void>;
}) {
  const steps: Array<
    | { readonly kind: "mode"; readonly mode: Partial<AudioMode> }
    | { readonly kind: "active"; readonly active: boolean }
    | { readonly kind: "error"; readonly what: string; readonly cause: unknown }
  > = [];

  const seam: DictationAudioSeam = {
    setAudioMode: async (mode) => {
      steps.push({ kind: "mode", mode });
    },
    setAudioActive: async (active) => {
      steps.push({ kind: "active", active });

      if (overrides?.setAudioActive !== undefined) await overrides.setAudioActive(active);
    },
    onError: (what, cause) => {
      steps.push({ kind: "error", what, cause });
    },
  };

  return { seam, steps };
}

it("configures exclusive recording before activating on every tap and deactivates before resetting to idle", async () => {
  const { seam, steps } = recordedSeam();

  await acquireDictationAudio(seam);
  await releaseDictationAudio(seam);
  await acquireDictationAudio(seam);
  await releaseDictationAudio(seam);

  const cycle = [
    { kind: "mode", mode: DICTATION_AUDIO_MODE.RECORDING },
    { kind: "active", active: true },
    { kind: "active", active: false },
    { kind: "mode", mode: DICTATION_AUDIO_MODE.IDLE },
  ];

  expect(steps).toEqual([...cycle, ...cycle]);
});

it("still resets the audio mode to idle if deactivating the session fails", async () => {
  const busy = new Error("AVAudioSessionErrorCodeIsBusy");

  const { seam, steps } = recordedSeam({
    setAudioActive: () => Promise.reject(busy),
  });

  await releaseDictationAudio(seam);

  expect(steps).toEqual([
    { kind: "active", active: false },
    { kind: "error", what: "Failed to deactivate the audio session", cause: busy },
    { kind: "mode", mode: DICTATION_AUDIO_MODE.IDLE },
  ]);
});

it("ignores a stale release after a newer composer acquires the audio session", async () => {
  const { seam, steps } = recordedSeam();
  const audio = createDictationAudioCoordinator(seam);

  const first = await audio.acquire();
  const second = await audio.acquire();

  await audio.release(first);
  await audio.release(second);
  await audio.release(second);

  expect(steps).toEqual([
    { kind: "mode", mode: DICTATION_AUDIO_MODE.RECORDING },
    { kind: "active", active: true },
    { kind: "mode", mode: DICTATION_AUDIO_MODE.RECORDING },
    { kind: "active", active: true },
    { kind: "active", active: false },
    { kind: "mode", mode: DICTATION_AUDIO_MODE.IDLE },
  ]);
});
