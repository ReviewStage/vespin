import {
  PRODUCT_EVENT,
  type ProductDictationOutcome,
  productLagMilliseconds,
} from "@repo/features/analytics";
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
  AudioModule,
  getRecordingPermissionsAsync,
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  setIsAudioActiveAsync,
} from "expo-audio";
import { File } from "expo-file-system";
import { useFocusEffect } from "expo-router/react-navigation";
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
import { DICTATION_STEP, type DictationStep, dictationFailureReport } from "./dictation-failure.js";
import { reportShownFailure } from "./failure-reports.js";
import { useHostActs } from "./host/host-provider.js";
import { appState } from "./host/use-app-state.js";
import { rigDictationPower } from "./rig-dictation-power.js";
import { captureAppEvent } from "./session-replay.js";
import { useCallStands } from "./voice-call.js";

const DICTATION_NOTE = {
  MICROPHONE_DENIED: `${PRODUCT_NAME} cannot use the microphone. Allow it in Settings › ${PRODUCT_NAME} › Microphone.`,
  MICROPHONE_FAILED: "The microphone could not be opened.",
  NO_WORDS: "No words were heard.",
  FAILED: "The recording could not be transcribed. Try again.",
} as const;

const SAMPLE_RATE = 16_000;

const RECORDING = {
  ...RecordingPresets.HIGH_QUALITY.ios,
  extension: RecordingPresets.HIGH_QUALITY.extension,
  sampleRate: SAMPLE_RATE,
  numberOfChannels: 1,
  bitRate: DICTATION_BOUNDS.AUDIO_BITS_PER_SECOND,
  isMeteringEnabled: true,
} as const;

const AUTO_STOP_MS = DICTATION_BOUNDS.MAX_DURATION_MS - 1_000;

function reportFailure(step: DictationStep, cause: unknown): void {
  const report = dictationFailureReport(step, cause, appState.now());

  console.error(`The dictation step ${step} failed.`, report.cause);
  reportShownFailure(report);
}

function countEnd(outcome: ProductDictationOutcome, transcribeMs?: number): void {
  captureAppEvent({
    name: PRODUCT_EVENT.DICTATION_END,
    at: Date.now(),
    properties: {
      dictation_outcome: outcome,
      ...(transcribeMs !== undefined && { transcribe_ms: productLagMilliseconds(transcribeMs) }),
    },
  });
}

function dropClip(uri: string | null): void {
  if (uri === null) return;

  try {
    new File(uri).delete();
  } catch (cause) {
    reportFailure(DICTATION_STEP.DELETE_CLIP, cause);
  }
}

const DICTATION_AUDIO_SEAM: DictationAudioSeam = {
  setAudioMode: setAudioModeAsync,
  setAudioActive: setIsAudioActiveAsync,
  onError: reportFailure,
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
  readonly dictation: ComposerDictation | undefined;
  readonly note: string | undefined;
}

export function useDictation(words: string, onWords: (words: string) => void): Dictation {
  const acts = useHostActs();
  const callStands = useCallStands();

  const sessionRef = useRef<DictationSession | null>(null);

  const readPower = useCallback(
    () => (rigDictationPower === undefined ? sessionRef.current?.readPower() : rigDictationPower()),
    [],
  );

  const [phase, setPhase] = useState<DictationPhase>(DICTATION_PHASE.IDLE);
  const [note, setNote] = useState<string | undefined>(undefined);

  const held = useRef(words);
  const onWordsRef = useRef(onWords);
  const actsRef = useRef(acts);
  useEffect(() => {
    held.current = words;
    onWordsRef.current = onWords;
    actsRef.current = acts;
  }, [acts, onWords, words]);

  useEffect(() => {
    void dictationPermission.warm();
  }, []);

  useEffect(() => {
    const session = createDictationSession({
      audio: dictationAudio,
      permission: dictationPermission,
      createRecorder: () => new AudioModule.AudioRecorder(RECORDING),
      maxDurationMs: DICTATION_BOUNDS.MAX_DURATION_MS,
      autoStopMs: AUTO_STOP_MS,
      notes: {
        denied: DICTATION_NOTE.MICROPHONE_DENIED,
        micFailed: DICTATION_NOTE.MICROPHONE_FAILED,
        noWords: DICTATION_NOTE.NO_WORDS,
        failed: DICTATION_NOTE.FAILED,
      },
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
      onEnd: countEnd,
      onError: reportFailure,
    });

    sessionRef.current = session;

    return () => {
      if (sessionRef.current === session) sessionRef.current = null;
      void session.dispose();
    };
  }, []);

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
    dictation:
      callStands && phase === DICTATION_PHASE.IDLE
        ? undefined
        : { phase, onStart, onCancel, onFinish, onSend, readPower },
    note,
  };
}
