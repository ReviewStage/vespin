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

export interface DictationAudioCoordinator {
  readonly acquire: () => Promise<number>;
  readonly release: (owner: number) => Promise<void>;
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

export function createDictationAudioCoordinator(
  seam: DictationAudioSeam,
): DictationAudioCoordinator {
  let queue: Promise<void> = Promise.resolve();
  let nextOwner = 0;
  let activeOwner: number | undefined;

  const enqueue = <Result>(work: () => Promise<Result>): Promise<Result> => {
    const run = queue.then(work, work);

    queue = run.then(
      () => undefined,
      () => undefined,
    );

    return run;
  };

  return {
    acquire: () => {
      const owner = ++nextOwner;
      activeOwner = owner;

      return enqueue(async () => {
        if (activeOwner !== owner) return owner;

        try {
          await acquireDictationAudio(seam);
        } catch (cause) {
          if (activeOwner === owner) {
            activeOwner = undefined;
            await releaseDictationAudio(seam);
          }

          throw cause;
        }

        return owner;
      });
    },
    release: (owner) =>
      enqueue(async () => {
        if (activeOwner !== owner) return;
        activeOwner = undefined;
        await releaseDictationAudio(seam);
      }),
  };
}
