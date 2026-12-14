import type { AudioMode } from "expo-audio";

export const DICTATION_AUDIO_MODE = {
  RECORDING: {
    allowsRecording: true,
    playsInSilentMode: true,
    interruptionMode: "doNotMix",
  },
  IDLE: {
    allowsRecording: false,
    playsInSilentMode: false,
    interruptionMode: "mixWithOthers",
  },
} as const satisfies Record<string, Partial<AudioMode>>;

export interface DictationAudioSeam {
  readonly setAudioMode: (mode: Partial<AudioMode>) => Promise<void>;
  readonly setAudioActive: (active: boolean) => Promise<void>;
  readonly onError: (what: string, cause: unknown) => void;
}

export async function acquireDictationAudio(seam: DictationAudioSeam): Promise<void> {
  await seam.setAudioMode(DICTATION_AUDIO_MODE.RECORDING);
  await seam.setAudioActive(true);
}

export async function releaseDictationAudio(seam: DictationAudioSeam): Promise<void> {
  try {
    await seam.setAudioActive(false);
  } catch (cause) {
    seam.onError("Failed to deactivate the audio session", cause);
  }

  try {
    await seam.setAudioMode(DICTATION_AUDIO_MODE.IDLE);
  } catch (cause) {
    seam.onError("Failed to release the microphone", cause);
  }
}
