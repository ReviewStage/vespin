import { DICTATION_AUDIO, DICTATION_BOUNDS } from "@repo/features/dictation-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { ACT_KIND } from "@repo/host/acts";
import {
  BUZZ,
  buzz,
  type ComposerDictation,
  combinedDictationWords,
  DICTATION_PHASE,
  type DictationPhase,
  wordsHandedBack,
} from "@repo/ui-native";
import {
  getRecordingPermissionsAsync,
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  setIsAudioActiveAsync,
  useAudioRecorder,
} from "expo-audio";
import { File } from "expo-file-system";
import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  createDictationAudioCoordinator,
  createDictationPermissionCache,
  createDictationSession,
  DICTATION_BUZZ,
  DICTATION_SESSION_PHASE,
  type DictationAudioSeam,
  type DictationBuzz,
  type DictationSession,
  type DictationSessionPhase,
} from "./dictation-audio.js";
import { useHostActs } from "./host/host-provider.js";
import { rigDictationPower } from "./rig-dictation-power.js";
import { useCallStands } from "./voice-call.js";

const DICTATION_NOTE = {
  ON_CALL: "Not while you're on a call.",
  MICROPHONE_DENIED: `${PRODUCT_NAME} cannot use the microphone. Allow it in Settings › ${PRODUCT_NAME} › Microphone.`,
  MICROPHONE_FAILED: "The microphone could not be opened.",
  NO_WORDS: "No words were heard.",
  FAILED: "The recording could not be transcribed. Try again.",
} as const;

const SAMPLE_RATE = 16_000;

const RECORDING = {
  ...RecordingPresets.HIGH_QUALITY,
  sampleRate: SAMPLE_RATE,
  numberOfChannels: 1,
  bitRate: DICTATION_BOUNDS.AUDIO_BITS_PER_SECOND,
  isMeteringEnabled: true,
} as const;

const AUTO_STOP_MS = DICTATION_BOUNDS.MAX_DURATION_MS - 1_000;

function logged(what: string): (cause: unknown) => void {
  return (cause) => console.error(`${what}.`, cause);
}

function dropClip(uri: string | null): void {
  if (uri === null) return;

  try {
    new File(uri).delete();
  } catch (cause) {
    logged("Failed to delete the dictation clip")(cause);
  }
}

const DICTATION_AUDIO_SEAM: DictationAudioSeam = {
  setAudioMode: setAudioModeAsync,
  setAudioActive: setIsAudioActiveAsync,
  onError: (what, cause) => logged(what)(cause),
};

const dictationAudio = createDictationAudioCoordinator(DICTATION_AUDIO_SEAM);

const dictationPermission = createDictationPermissionCache({
  getPermission: getRecordingPermissionsAsync,
  requestPermission: requestRecordingPermissionsAsync,
});

const PHASE_MAP: Record<DictationSessionPhase, DictationPhase> = {
  [DICTATION_SESSION_PHASE.IDLE]: DICTATION_PHASE.IDLE,
  [DICTATION_SESSION_PHASE.RECORDING]: DICTATION_PHASE.RECORDING,
  [DICTATION_SESSION_PHASE.TRANSCRIBING]: DICTATION_PHASE.TRANSCRIBING,
  [DICTATION_SESSION_PHASE.SENDING]: DICTATION_PHASE.SENDING,
};

const BUZZ_MAP: Record<DictationBuzz, (typeof BUZZ)[keyof typeof BUZZ]> = {
  [DICTATION_BUZZ.MEDIUM]: BUZZ.MEDIUM,
  [DICTATION_BUZZ.LIGHT]: BUZZ.LIGHT,
  [DICTATION_BUZZ.SUCCESS]: BUZZ.SUCCESS,
  [DICTATION_BUZZ.ERROR]: BUZZ.ERROR,
};

export interface Dictation {
  readonly dictation: ComposerDictation;
  readonly note: string | undefined;
}

export function useDictation(words: string, onWords: (words: string) => void): Dictation {
  const acts = useHostActs();
  const calling = useCallStands();
  const recorder = useAudioRecorder(RECORDING);

  const sessionRef = useRef<DictationSession | null>(null);

  const readPower = useCallback(
    () =>
      rigDictationPower === undefined
        ? sessionRef.current?.isRecorderActive()
          ? recorder.getStatus().metering
          : undefined
        : rigDictationPower(),
    [recorder],
  );

  const [phase, setPhase] = useState<DictationPhase>(DICTATION_PHASE.IDLE);
  const [note, setNote] = useState<string | undefined>(undefined);

  const held = useRef(words);
  const onWordsRef = useRef(onWords);
  const actsRef = useRef(acts);
  const callingRef = useRef(calling);
  useEffect(() => {
    held.current = words;
    onWordsRef.current = onWords;
    actsRef.current = acts;
    callingRef.current = calling;
  }, [acts, calling, onWords, words]);

  useEffect(() => {
    void dictationPermission.warm();
  }, []);

  useEffect(() => {
    const session = createDictationSession({
      audio: dictationAudio,
      permission: dictationPermission,
      recorder,
      maxDurationMs: DICTATION_BOUNDS.MAX_DURATION_MS,
      autoStopMs: AUTO_STOP_MS,
      notes: {
        onCall: DICTATION_NOTE.ON_CALL,
        denied: DICTATION_NOTE.MICROPHONE_DENIED,
        micFailed: DICTATION_NOTE.MICROPHONE_FAILED,
        noWords: DICTATION_NOTE.NO_WORDS,
        failed: DICTATION_NOTE.FAILED,
      },
      callStands: () => callingRef.current,
      dropClip,
      transcribe: async (uri, durationMs) => {
        const audio = await new File(uri).base64();

        return actsRef.current[ACT_KIND.DICTATION_TRANSCRIBE]({
          audio,
          audioType: DICTATION_AUDIO.MP4,
          durationMs,
          keywords: [],
        });
      },
      readDraft: () => held.current,
      combineWords: combinedDictationWords,
      setWords: (next) => onWordsRef.current(next),
      restoreWords: (combined) => onWordsRef.current(wordsHandedBack(combined, held.current)),
      onPhase: (next) => setPhase(PHASE_MAP[next]),
      onWords: (heard) => onWordsRef.current(combinedDictationWords(held.current, heard)),
      onNote: setNote,
      onBuzz: (kind) => buzz(BUZZ_MAP[kind]),
      onError: (what, cause) => logged(what)(cause),
    });

    sessionRef.current = session;

    return () => {
      if (sessionRef.current === session) sessionRef.current = null;
      session.dispose();
    };
  }, [recorder]);

  useFocusEffect(
    useCallback(
      () => () => {
        sessionRef.current?.blur();
      },
      [],
    ),
  );

  const onStart = useCallback(() => {
    void sessionRef.current?.start();
  }, []);

  const onCancel = useCallback(() => {
    sessionRef.current?.cancel();
  }, []);

  const onFinish = useCallback(() => {
    void sessionRef.current?.finish();
  }, []);

  const onSend = useCallback((send: (words: string) => boolean | Promise<boolean>) => {
    void sessionRef.current?.send(send);
  }, []);

  return {
    dictation: {
      phase,
      onStart,
      onCancel,
      onFinish,
      onSend,
      readPower,
    },
    note,
  };
}
