import { base64Of } from "@repo/features/attached-files";
import { DICTATION_AUDIO_TYPE, DICTATION_BOUNDS } from "@repo/features/dictation-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { ACT_KIND } from "@repo/host/acts";
import { useKeptShown, useWait, whileKeptShown } from "@repo/ui";
import { useMutation } from "@tanstack/react-query";
import { Store, useCreateStore, useSelector } from "@tanstack/react-store";
import { Duration, Effect } from "effect";
import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import { actMutation } from "../act-mutations.js";
import type { ComposerEditorHandle, ComposerMark } from "../description-editor/contract.js";
import {
  MICROPHONE_REFUSAL,
  microphoneDeniedNote,
  useOpenMicrophone,
} from "./use-open-microphone.js";

export const DICTATION_PHASE = {
  IDLE: "idle",
  RECORDING: "recording",
  TRANSCRIBING: "transcribing",
} as const;

type DictationPhase = (typeof DICTATION_PHASE)[keyof typeof DICTATION_PHASE];

const DICTATION_NOTE = {
  MICROPHONE_DENIED: `${PRODUCT_NAME} cannot use the microphone. Allow it in System Settings › Privacy & Security › Microphone.`,
  MICROPHONE_FAILED: "Couldn't open the microphone.",
  BOX_FULL: "There is no room for the dictated words.",
  NO_WORDS: "No words were heard.",
  FAILED: "Couldn't transcribe the recording.",
} as const;

const RECORDING_TYPE = `${DICTATION_AUDIO_TYPE};codecs=opus`;

const RECORDER_SLICE_MS = 1_000;

const DICTATION_AUTO_STOP = Duration.millis(DICTATION_BOUNDS.MAX_DURATION_MS - 1_000);

const ANALYZER_FFT_SIZE = 1_024;

interface Recording {
  readonly generation: number;
  readonly stream: MediaStream;
  readonly recorder: MediaRecorder;
  readonly context: AudioContext;
  readonly chunks: Blob[];
  readonly startedAt: number;
}

export interface DictationControl {
  phase: DictationPhase;
  analyzer: AnalyserNode | undefined;
  startedAt: number | undefined;
  start: () => void;
  finish: () => void;
  cancel: () => void;
  toggle: () => void;
  onFieldKey: (event: KeyboardEvent) => boolean;
}

const dictations = new Store(0);

export function useDictating(): boolean {
  return useSelector(dictations, (count) => count > 0);
}

function release(opened: { readonly stream: MediaStream; readonly context?: AudioContext }): void {
  for (const track of opened.stream.getTracks()) track.stop();
  opened.context?.close().catch(() => undefined);
}

function pressedContext(): AudioContext | undefined {
  try {
    const context = new AudioContext();
    context.resume().catch(() => undefined);

    return context;
  } catch {
    return undefined;
  }
}

export function useDictation(input: {
  editor: RefObject<ComposerEditorHandle | undefined>;
  keywords: readonly string[];
  onNote: (note: string | undefined) => void;
}): DictationControl {
  const { mutateAsync: sendClip } = useMutation(actMutation(ACT_KIND.DICTATION_TRANSCRIBE));
  const openMicrophone = useOpenMicrophone();
  const [phase, setPhase] = useState<DictationPhase>(DICTATION_PHASE.IDLE);
  const [analyzer, setAnalyzer] = useState<AnalyserNode | undefined>(undefined);
  const [startedAt, setStartedAt] = useState<number | undefined>(undefined);
  const idle = phase === DICTATION_PHASE.IDLE;

  useLayoutEffect(() => {
    if (idle) return undefined;
    dictations.setState((count) => count + 1);

    return () => dictations.setState((count) => count - 1);
  }, [idle]);

  const generation = useRef(0);
  const recording = useRef<Recording | undefined>(undefined);
  const marked = useRef<ComposerMark | undefined>(undefined);
  const latest = useRef(input);
  latest.current = input;
  const deadline = useWait();
  const passed = useCreateStore(false);
  const deadlinePassed = useSelector(passed);

  const clearDeadline = () => {
    deadline.stop();
    passed.setState(() => false);
  };

  const drop = () => {
    generation.current += 1;
    const standing = recording.current;
    recording.current = undefined;

    if (standing === undefined) return;

    if (standing.recorder.state !== "inactive") standing.recorder.stop();
    release(standing);
  };

  useEffect(() => drop, []);

  const page = useKeptShown();
  const leave = useRef<() => void>(() => undefined);

  const settle = (note: string | undefined) => {
    recording.current = undefined;
    marked.current?.release();
    marked.current = undefined;
    clearDeadline();
    setAnalyzer(undefined);
    setStartedAt(undefined);
    setPhase(DICTATION_PHASE.IDLE);
    latest.current.onNote(note);
  };

  const fail = (asked: number, note: string) => {
    if (generation.current === asked) settle(note);
  };

  const land = (words: string) => {
    const mark = marked.current;
    marked.current = undefined;
    settle(mark?.insert(words) === true ? undefined : DICTATION_NOTE.BOX_FULL);
  };

  const transcribe = async (clip: Recording, durationMs: number) => {
    setPhase(DICTATION_PHASE.TRANSCRIBING);
    setAnalyzer(undefined);

    const bytes = new Uint8Array(
      await new Blob(clip.chunks, { type: DICTATION_AUDIO_TYPE }).arrayBuffer(),
    );

    if (generation.current !== clip.generation) return;

    const answer = await sendClip({
      audio: base64Of(bytes),
      durationMs,
      keywords: latest.current.keywords,
    }).catch(() => undefined);

    if (generation.current !== clip.generation) return;

    if (answer === undefined || "failure" in answer) return settle(DICTATION_NOTE.FAILED);
    const words = answer.text.trim();

    if (words === "") return settle(DICTATION_NOTE.NO_WORDS);
    land(words);
  };

  const finish = () => {
    const standing = recording.current;

    if (standing === undefined || standing.recorder.state === "inactive") return;
    const durationMs = performance.now() - standing.startedAt;
    standing.recorder.onstop = () => {
      release(standing);

      if (generation.current !== standing.generation) return;
      transcribe(standing, durationMs).catch(() =>
        fail(standing.generation, DICTATION_NOTE.FAILED),
      );
    };

    standing.recorder.stop();
  };

  const cancel = () => {
    drop();
    settle(undefined);
    input.editor.current?.focus();
  };

  leave.current = () => {
    if (phase === DICTATION_PHASE.IDLE) return;
    drop();
    settle(undefined);
  };

  useEffect(() => whileKeptShown(page, () => () => leave.current()), [page]);

  const open = async (asked: number, context: AudioContext | undefined) => {
    const opened = await openMicrophone();

    if ("refused" in opened) {
      return fail(
        asked,
        opened.refused === MICROPHONE_REFUSAL.DENIED
          ? microphoneDeniedNote(DICTATION_NOTE.MICROPHONE_DENIED)
          : DICTATION_NOTE.MICROPHONE_FAILED,
      );
    }

    const { stream } = opened;

    if (generation.current !== asked) {
      for (const track of stream.getTracks()) track.stop();

      return;
    }

    if (context === undefined) {
      for (const track of stream.getTracks()) track.stop();

      return fail(asked, DICTATION_NOTE.MICROPHONE_FAILED);
    }

    try {
      const measured = context.createAnalyser();
      measured.fftSize = ANALYZER_FFT_SIZE;
      context.createMediaStreamSource(stream).connect(measured);

      if (context.state !== "running") context.resume().catch(() => undefined);

      const recorder = new MediaRecorder(stream, {
        mimeType: RECORDING_TYPE,
        audioBitsPerSecond: DICTATION_BOUNDS.AUDIO_BITS_PER_SECOND,
      });

      const standing: Recording = {
        generation: asked,
        stream,
        recorder,
        context,
        chunks: [],
        startedAt: performance.now(),
      };

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) standing.chunks.push(event.data);
      };

      recorder.start(RECORDER_SLICE_MS);
      recording.current = standing;
      clearDeadline();
      deadline.start(
        Effect.andThen(
          Effect.sleep(DICTATION_AUTO_STOP),
          Effect.sync(() => passed.setState(() => true)),
        ),
      );
      setAnalyzer(measured);
      setStartedAt(standing.startedAt);
    } catch {
      release({ stream, context });
      fail(asked, DICTATION_NOTE.MICROPHONE_FAILED);
    }
  };

  useEffect(() => {
    if (deadlinePassed) finish();
  }, [deadlinePassed]);

  const start = () => {
    const box = input.editor.current;

    if (phase !== DICTATION_PHASE.IDLE || box === undefined) return;
    marked.current = box.mark();
    generation.current += 1;
    const asked = generation.current;
    input.onNote(undefined);
    setPhase(DICTATION_PHASE.RECORDING);
    box.focus();
    const context = pressedContext();
    open(asked, context)
      .catch(() => fail(asked, DICTATION_NOTE.MICROPHONE_FAILED))
      .finally(() => {
        if (context !== undefined && recording.current?.context !== context) {
          context.close().catch(() => undefined);
        }
      });
  };

  const toggle = () => {
    if (phase === DICTATION_PHASE.IDLE) start();
    else if (phase === DICTATION_PHASE.RECORDING && recording.current === undefined) cancel();
    else finish();
  };

  const onFieldKey = (event: KeyboardEvent): boolean => {
    if (phase === DICTATION_PHASE.IDLE) return false;

    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      cancel();

      return true;
    }

    if (event.key === "Enter" && !event.isComposing) {
      event.preventDefault();

      if (phase === DICTATION_PHASE.RECORDING) finish();

      return true;
    }

    return false;
  };

  return { phase, analyzer, startedAt, start, finish, cancel, toggle, onFieldKey };
}
