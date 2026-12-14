import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import { DICTATION_AUDIO, DICTATION_BOUNDS } from "@repo/features/dictation-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { ACT_KIND } from "@repo/host/acts";
import {
  BUZZ,
  buzz,
  type ComposerDictation,
  type ComposerSendLater,
  combinedDictationWords,
  DICTATION_PHASE,
  type DictationPhase,
  wordsHandedBack,
} from "@repo/ui-native";
import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  setIsAudioActiveAsync,
  useAudioRecorder,
} from "expo-audio";
import { File } from "expo-file-system";
import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { createDictationAudioCoordinator, type DictationAudioSeam } from "./dictation-audio.js";
import { useHostActs } from "./host/host-provider.js";
import { rigDictationPower } from "./rig-dictation-power.js";

const DICTATION_NOTE = {
  MICROPHONE_DENIED: `${PRODUCT_NAME} cannot use the microphone. Allow it in Settings › ${PRODUCT_NAME} › Microphone.`,
  MICROPHONE_FAILED: "The microphone could not be opened.",
  NO_WORDS: "No words were heard.",
  FAILED: "The recording could not be transcribed. Try again.",
  OPENAI_KEY_MISSING: "Add an OpenAI API key in Settings",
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

export interface Dictation {
  readonly dictation: ComposerDictation;
  readonly note: string | undefined;
}

export function useDictation(words: string, onWords: (words: string) => void): Dictation {
  const acts = useHostActs();
  const recorder = useAudioRecorder(RECORDING);

  const readPower = useCallback(
    () => (rigDictationPower === undefined ? recorder.getStatus().metering : rigDictationPower()),
    [recorder],
  );

  const [phase, setPhase] = useState<DictationPhase>(DICTATION_PHASE.IDLE);
  const [startedAt, setStartedAt] = useState<number | undefined>(undefined);
  const [note, setNote] = useState<string | undefined>(undefined);
  const held = useRef(words);
  useEffect(() => {
    held.current = words;
  }, [words]);
  const recording = useRef(0);
  const activeRecording = useRef<number | null>(null);
  const session = useRef(0);
  const standing = useRef(true);
  const busy = useRef(false);
  const audioOwner = useRef<number | undefined>(undefined);

  const owns = (id: number) => standing.current && session.current === id;

  const releaseMicrophone = useCallback((): Promise<void> => {
    const owner = audioOwner.current;

    if (owner === undefined) return Promise.resolve();
    audioOwner.current = undefined;

    return dictationAudio.release(owner);
  }, []);

  useEffect(
    () => () => {
      standing.current = false;
      activeRecording.current = null;
      session.current += 1;
      recording.current += 1;
      const owner = audioOwner.current;
      audioOwner.current = undefined;

      if (recorder.isRecording) {
        void recorder
          .stop()
          .then(() => dropClip(recorder.uri))
          .catch(logged("Failed to stop the recording"))
          .finally(() => {
            if (owner !== undefined) void dictationAudio.release(owner);
          });
      } else if (owner !== undefined) {
        void dictationAudio.release(owner);
      }
    },
    [recorder],
  );

  const cancelRef = useRef<() => void>(() => undefined);
  const unfocused = useRef(0);
  useFocusEffect(
    useCallback(
      () => () => {
        unfocused.current += 1;

        if (recorder.isRecording) {
          cancelRef.current();
        } else if (busy.current) {
          activeRecording.current = null;
          session.current += 1;
          busy.current = false;
          setPhase(DICTATION_PHASE.IDLE);
          setStartedAt(undefined);
        }
      },
      [recorder],
    ),
  );

  const fail = (said: string, mine: number) => {
    if (!owns(mine)) return;
    busy.current = false;
    buzz(BUZZ.ERROR);
    setNote(said);
    setPhase(DICTATION_PHASE.IDLE);
    setStartedAt(undefined);
  };

  const finish = async (which: number, began: number, sendAfter?: ComposerSendLater) => {
    if (activeRecording.current !== which) return;
    activeRecording.current = null;
    recording.current += 1;
    const mine = session.current;
    const focus = unfocused.current;
    const draft = held.current;
    setPhase(sendAfter === undefined ? DICTATION_PHASE.TRANSCRIBING : DICTATION_PHASE.SENDING);

    try {
      await recorder.stop();
    } catch (cause) {
      logged("Failed to stop the recording")(cause);
      await releaseMicrophone();
      dropClip(recorder.uri);
      fail(DICTATION_NOTE.FAILED, mine);

      return;
    }

    const durationMs = Math.min(Date.now() - began, DICTATION_BOUNDS.MAX_DURATION_MS);
    await releaseMicrophone();
    buzz(BUZZ.LIGHT);
    const uri = recorder.uri;

    try {
      if (uri === null) throw new Error("Recording produced no file.");

      const audio = await new File(uri).base64();

      const answer = await acts[ACT_KIND.DICTATION_TRANSCRIBE]({
        audio,
        audioType: DICTATION_AUDIO.MP4,
        durationMs,
        keywords: [],
      });

      if ("failure" in answer) {
        fail(
          answer.failure === AGENT_CALL_FAILURE.OPENAI_KEY_MISSING
            ? DICTATION_NOTE.OPENAI_KEY_MISSING
            : DICTATION_NOTE.FAILED,
          mine,
        );

        return;
      }

      const heard = answer.text.trim();

      if (heard === "") {
        fail(DICTATION_NOTE.NO_WORDS, mine);

        return;
      }

      if (!owns(mine) || unfocused.current !== focus) return;

      if (sendAfter !== undefined) {
        const combined = combinedDictationWords(draft, heard);
        onWords("");
        let sent = false;

        try {
          sent = await sendAfter(combined);
        } catch (cause) {
          logged("Failed to send the dictated message")(cause);
        }

        if (!sent && standing.current) onWords(wordsHandedBack(combined, held.current));

        if (!owns(mine)) return;
        busy.current = false;
        setPhase(DICTATION_PHASE.IDLE);
        setStartedAt(undefined);

        if (sent) buzz(BUZZ.SUCCESS);

        return;
      }

      busy.current = false;
      onWords(combinedDictationWords(held.current, heard));
      setPhase(DICTATION_PHASE.IDLE);
      setStartedAt(undefined);
      buzz(BUZZ.SUCCESS);
    } catch (cause) {
      logged("Failed to transcribe the dictation clip")(cause);
      fail(DICTATION_NOTE.FAILED, mine);
    } finally {
      dropClip(uri);
    }
  };

  const start = async () => {
    if (busy.current) return;
    busy.current = true;
    session.current += 1;
    const mine = session.current;
    setNote(undefined);
    const focus = unfocused.current;
    const left = () => unfocused.current !== focus || !owns(mine);
    const permission = await requestRecordingPermissionsAsync();

    if (left()) {
      if (owns(mine)) busy.current = false;

      return;
    }

    if (!permission.granted) {
      fail(DICTATION_NOTE.MICROPHONE_DENIED, mine);

      return;
    }

    buzz(BUZZ.MEDIUM);

    try {
      const owner = await dictationAudio.acquire();
      audioOwner.current = owner;
      await recorder.prepareToRecordAsync();

      if (left()) {
        await releaseMicrophone();

        if (owns(mine)) busy.current = false;

        return;
      }

      recorder.record();
    } catch (cause) {
      logged("Failed to open the microphone")(cause);
      await releaseMicrophone();
      fail(DICTATION_NOTE.MICROPHONE_FAILED, mine);

      return;
    }

    recording.current += 1;
    const which = recording.current;
    activeRecording.current = which;
    const began = Date.now();
    setStartedAt(began);
    setPhase(DICTATION_PHASE.RECORDING);
    setTimeout(() => void finish(which, began), AUTO_STOP_MS);
  };

  const cancel = () => {
    activeRecording.current = null;
    session.current += 1;
    busy.current = false;
    recording.current += 1;
    setPhase(DICTATION_PHASE.IDLE);
    setStartedAt(undefined);
    const owner = audioOwner.current;
    audioOwner.current = undefined;

    void recorder
      .stop()
      .then(() => dropClip(recorder.uri))
      .catch(logged("Failed to stop the recording"))
      .then(() => (owner === undefined ? undefined : dictationAudio.release(owner)))
      .finally(() => {
        buzz(BUZZ.LIGHT);
      });
  };

  useEffect(() => {
    cancelRef.current = cancel;
  });

  return {
    dictation: {
      phase,
      onStart: () => void start(),
      onCancel: cancel,
      onFinish: () => {
        const which = activeRecording.current;

        if (which !== null && startedAt !== undefined) void finish(which, startedAt);
      },
      onSend: (send) => {
        const which = activeRecording.current;

        if (which !== null && startedAt !== undefined) void finish(which, startedAt, send);
      },
      readPower,
    },
    note,
  };
}
