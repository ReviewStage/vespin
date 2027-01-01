import { PRODUCT_DICTATION_OUTCOME, type ProductDictationOutcome } from "@repo/features/analytics";
import type { FailureFacts } from "@repo/features/failure-facts";
import type { AudioMode } from "expo-audio";
import { DICTATION_STEP, type DictationStep } from "./dictation-failure.js";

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
  readonly onError: (step: DictationStep, cause: unknown) => void;
}

export interface DictationAudioCoordinator {
  readonly acquire: () => Promise<number>;
  readonly release: (owner: number) => Promise<void>;
}

export interface DictationPermissionSeam {
  readonly getPermission: () => Promise<{ readonly granted: boolean }>;
  readonly requestPermission: () => Promise<{ readonly granted: boolean }>;
}

export interface DictationPermissionCache {
  readonly isKnownGranted: () => boolean;
  readonly warm: () => Promise<boolean>;
  readonly ensure: () => Promise<boolean>;
  readonly invalidate: () => void;
}

export function createDictationPermissionCache(
  seam: DictationPermissionSeam,
): DictationPermissionCache {
  let granted = false;
  let warming: Promise<boolean> | null = null;

  return {
    isKnownGranted: () => granted,
    warm: () => {
      if (granted) return Promise.resolve(true);

      if (warming !== null) return warming;

      warming = seam
        .getPermission()
        .then((response) => {
          if (response.granted) granted = true;

          return response.granted;
        })
        .catch(() => false)
        .finally(() => {
          warming = null;
        });

      return warming;
    },
    ensure: async () => {
      if (granted) return true;

      const response = await seam.requestPermission();

      if (response.granted) granted = true;

      return response.granted;
    },
    invalidate: () => {
      granted = false;
    },
  };
}

export const DICTATION_SESSION_PHASE = {
  IDLE: "idle",
  RECORDING: "recording",
  TRANSCRIBING: "transcribing",
  SENDING: "sending",
} as const;

export type DictationSessionPhase =
  (typeof DICTATION_SESSION_PHASE)[keyof typeof DICTATION_SESSION_PHASE];

export const DICTATION_BUZZ = {
  MEDIUM: "medium",
  LIGHT: "light",
  SUCCESS: "success",
  ERROR: "error",
} as const;

export type DictationBuzz = (typeof DICTATION_BUZZ)[keyof typeof DICTATION_BUZZ];

type DictationSendAfter = (words: string) => boolean | Promise<boolean>;

export interface DictationRecorderSeam {
  readonly uri: string | null;
  readonly prepareToRecordAsync: () => Promise<void>;
  readonly record: () => void;
  readonly stop: () => Promise<void>;
  readonly getStatus: () => { readonly metering?: number | undefined };
  readonly release: () => void;
}

interface DictationSessionNotes {
  readonly denied: string;
  readonly micFailed: string;
  readonly noWords: string;
  readonly failed: string;
}

export interface DictationSessionSeam {
  readonly audio: DictationAudioCoordinator;
  readonly permission: DictationPermissionCache;
  readonly createRecorder: () => DictationRecorderSeam;
  readonly maxDurationMs: number;
  readonly autoStopMs: number;
  readonly notes: DictationSessionNotes;
  readonly now?: (() => number) | undefined;
  readonly dropClip: (uri: string | null) => void;
  readonly transcribe: (
    uri: string,
    durationMs: number,
  ) => Promise<
    { readonly text: string } | { readonly failure: string; readonly cause?: FailureFacts }
  >;
  readonly readDraft?: (() => string) | undefined;
  readonly combineWords?: ((draft: string, heard: string) => string) | undefined;
  readonly setWords?: ((words: string) => void) | undefined;
  readonly restoreWords?: ((words: string) => void) | undefined;
  readonly onPhase: (phase: DictationSessionPhase) => void;
  readonly onWords: (heard: string) => void;
  readonly onNote: (note: string | undefined) => void;
  readonly onBuzz: (kind: DictationBuzz) => void;
  readonly onEnd: (outcome: ProductDictationOutcome, transcribeMs?: number) => void;
  readonly onError: (step: DictationStep, cause: unknown) => void;
}

export interface DictationSession {
  readonly start: () => Promise<void>;
  readonly finish: () => Promise<void>;
  readonly send: (sendAfter: DictationSendAfter) => Promise<void>;
  readonly cancel: () => void;
  readonly blur: () => void;
  readonly dispose: () => Promise<void>;
  readonly isRecorderActive: () => boolean;
  readonly readPower: () => number | undefined;
}

export function createDictationSession(seam: DictationSessionSeam): DictationSession {
  const now = seam.now ?? Date.now;
  let recording = 0;
  let session = 0;
  let unfocused = 0;
  let standing = true;
  let busy = false;
  let capturing = false;
  let recorder: DictationRecorderSeam | undefined;
  let recorderActive = false;
  let audioOwner: number | undefined;
  let activeStartedAt: number | undefined;
  let startWork: Promise<boolean> | null = null;
  let autoStop: ReturnType<typeof setTimeout> | null = null;
  let recorderTail: Promise<void> = Promise.resolve();

  const owns = (mine: number) => standing && session === mine;

  const clearAutoStop = () => {
    if (autoStop === null) return;
    clearTimeout(autoStop);
    autoStop = null;
  };

  const trackRecorderOp = (work: Promise<void>) => {
    const settled = work.then(
      () => undefined,
      () => undefined,
    );

    recorderTail = recorderTail.then(
      () => settled,
      () => settled,
    );
  };

  const releaseOwner = (owner: number | undefined): Promise<void> => {
    if (owner === undefined) return Promise.resolve();

    if (audioOwner === owner) audioOwner = undefined;

    return seam.audio.release(owner);
  };

  const fail = (
    said: string,
    mine: number,
    outcome: ProductDictationOutcome,
    transcribeMs?: number,
  ) => {
    if (!owns(mine)) return;
    seam.onEnd(outcome, transcribeMs);
    clearAutoStop();
    busy = false;
    capturing = false;
    activeStartedAt = undefined;
    seam.onBuzz(DICTATION_BUZZ.ERROR);
    seam.onNote(said);
    seam.onPhase(DICTATION_SESSION_PHASE.IDLE);
  };

  const finishRecording = async (which: number, began: number, sendAfter?: DictationSendAfter) => {
    if (recording !== which) return;
    recording += 1;
    const mine = session;
    const focus = unfocused;
    const draft = seam.readDraft?.() ?? "";
    clearAutoStop();
    seam.onPhase(
      sendAfter === undefined
        ? DICTATION_SESSION_PHASE.TRANSCRIBING
        : DICTATION_SESSION_PHASE.SENDING,
    );

    const pendingStart = startWork;

    if (pendingStart !== null) {
      const opened = await pendingStart;

      if (!opened || !owns(mine)) return;
    }

    if (recorder === undefined) return;
    const opened = recorder;
    const owner = audioOwner;
    let uri: string;
    recorderActive = false;

    try {
      const stop = opened.stop();
      trackRecorderOp(stop);
      await stop;
      const recorded = opened.uri;

      if (recorded === null) throw new Error("Recording produced no file.");
      uri = recorded;
    } catch (cause) {
      seam.onError(DICTATION_STEP.STOP_RECORDING, cause);
      capturing = false;
      const failedUri = opened.uri;
      await releaseOwner(owner);
      seam.dropClip(failedUri);
      fail(seam.notes.failed, mine, PRODUCT_DICTATION_OUTCOME.FAILED);

      return;
    }

    capturing = false;
    const durationMs = Math.min(now() - began, seam.maxDurationMs);
    await releaseOwner(owner);

    if (!owns(mine)) {
      seam.dropClip(uri);

      return;
    }

    seam.onBuzz(DICTATION_BUZZ.LIGHT);
    const askedAt = now();

    try {
      const answer = await seam.transcribe(uri, durationMs);
      const transcribeMs = now() - askedAt;

      if ("failure" in answer) {
        seam.onError(DICTATION_STEP.TRANSCRIBE, answer.cause ?? answer);
        fail(seam.notes.failed, mine, PRODUCT_DICTATION_OUTCOME.FAILED, transcribeMs);

        return;
      }

      const heard = answer.text.trim();

      if (heard === "") {
        fail(seam.notes.noWords, mine, PRODUCT_DICTATION_OUTCOME.NO_WORDS, transcribeMs);

        return;
      }

      if (!owns(mine)) return;
      seam.onEnd(PRODUCT_DICTATION_OUTCOME.WORDS, transcribeMs);

      if (sendAfter !== undefined) {
        const combined = seam.combineWords?.(draft, heard) ?? heard;

        if (unfocused !== focus) {
          busy = false;
          activeStartedAt = undefined;
          seam.onWords(heard);
          seam.onPhase(DICTATION_SESSION_PHASE.IDLE);

          return;
        }

        seam.setWords?.("");
        let sent = false;

        try {
          sent = await sendAfter(combined);
        } catch (cause) {
          seam.onError(DICTATION_STEP.SEND, cause);
        }

        if (!sent && standing) seam.restoreWords?.(combined);

        if (!owns(mine)) return;
        busy = false;
        activeStartedAt = undefined;
        seam.onPhase(DICTATION_SESSION_PHASE.IDLE);

        if (sent) seam.onBuzz(DICTATION_BUZZ.SUCCESS);

        return;
      }

      busy = false;
      activeStartedAt = undefined;
      seam.onWords(heard);
      seam.onPhase(DICTATION_SESSION_PHASE.IDLE);
      seam.onBuzz(DICTATION_BUZZ.SUCCESS);
    } catch (cause) {
      seam.onError(DICTATION_STEP.TRANSCRIBE, cause);
      fail(seam.notes.failed, mine, PRODUCT_DICTATION_OUTCOME.FAILED, now() - askedAt);
    } finally {
      seam.dropClip(uri);
    }
  };

  const cancel = () => {
    session += 1;
    recording += 1;
    clearAutoStop();
    startWork = null;
    busy = false;
    capturing = false;
    activeStartedAt = undefined;
    seam.onPhase(DICTATION_SESSION_PHASE.IDLE);
    const owner = audioOwner;
    audioOwner = undefined;
    const wasRecording = recorderActive;
    recorderActive = false;

    const opened = recorder;

    if (wasRecording && opened !== undefined) {
      const stopOp = opened
        .stop()
        .then(() => seam.dropClip(opened.uri))
        .catch((cause) => seam.onError(DICTATION_STEP.STOP_RECORDING, cause))
        .then(() => (owner === undefined ? undefined : seam.audio.release(owner)))
        .finally(() => {
          seam.onBuzz(DICTATION_BUZZ.LIGHT);
        });

      trackRecorderOp(stopOp);
    } else {
      if (owner !== undefined) void seam.audio.release(owner);
      seam.onBuzz(DICTATION_BUZZ.LIGHT);
    }
  };

  const start = async () => {
    if (!standing || busy) return;
    busy = true;
    capturing = true;
    session += 1;
    const mine = session;
    seam.onNote(undefined);
    const focus = unfocused;
    const left = () => unfocused !== focus || !owns(mine);

    if (!seam.permission.isKnownGranted()) {
      const granted = await seam.permission.ensure();

      if (left()) {
        if (owns(mine)) {
          busy = false;
          capturing = false;
        }

        return;
      }

      if (!granted) {
        fail(seam.notes.denied, mine, PRODUCT_DICTATION_OUTCOME.MICROPHONE_DENIED);

        return;
      }
    }

    recording += 1;
    const which = recording;
    const began = now();
    activeStartedAt = began;
    seam.onPhase(DICTATION_SESSION_PHASE.RECORDING);
    seam.onBuzz(DICTATION_BUZZ.MEDIUM);

    const previousOp = recorderTail;

    const open = (async (): Promise<boolean> => {
      let owner: number | undefined;
      let opened: DictationRecorderSeam;

      try {
        await previousOp;

        if (left()) return false;

        owner = await seam.audio.acquire();

        if (left()) {
          await seam.audio.release(owner);

          return false;
        }

        audioOwner = owner;
        opened = recorder ??= seam.createRecorder();
        await opened.prepareToRecordAsync();

        if (left()) {
          seam.dropClip(opened.uri);
          await releaseOwner(owner);

          return false;
        }

        opened.record();
        recorderActive = true;
      } catch (cause) {
        if (owns(mine)) {
          seam.onError(DICTATION_STEP.OPEN_MICROPHONE, cause);
          seam.permission.invalidate();
        }

        await releaseOwner(owner);
        fail(seam.notes.micFailed, mine, PRODUCT_DICTATION_OUTCOME.MICROPHONE_FAILED);

        return false;
      }

      if (left()) {
        recorderActive = false;
        await opened
          .stop()
          .then(() => seam.dropClip(opened.uri))
          .catch((cause) => seam.onError(DICTATION_STEP.STOP_RECORDING, cause));
        await releaseOwner(owner);

        return false;
      }

      if (recording === which) {
        clearAutoStop();
        autoStop = setTimeout(() => void finishRecording(which, began), seam.autoStopMs);
      }

      return true;
    })();

    startWork = open;
    trackRecorderOp(open.then(() => undefined));
    await open;

    if (startWork === open) startWork = null;
  };

  return {
    start,
    finish: () => {
      if (activeStartedAt === undefined) return Promise.resolve();

      return finishRecording(recording, activeStartedAt);
    },
    send: (sendAfter) => {
      if (activeStartedAt === undefined) return Promise.resolve();

      return finishRecording(recording, activeStartedAt, sendAfter);
    },
    cancel,
    blur: () => {
      unfocused += 1;

      if (capturing || recorderActive) cancel();
    },
    dispose: async () => {
      standing = false;
      session += 1;
      recording += 1;
      clearAutoStop();
      startWork = null;
      busy = false;
      capturing = false;
      activeStartedAt = undefined;
      const owner = audioOwner;
      audioOwner = undefined;
      const wasRecording = recorderActive;
      recorderActive = false;
      const opened = recorder;
      recorder = undefined;

      if (wasRecording && opened !== undefined) {
        await opened
          .stop()
          .then(() => seam.dropClip(opened.uri))
          .catch((cause) => seam.onError(DICTATION_STEP.STOP_RECORDING, cause));
      }

      await recorderTail;
      await releaseOwner(owner);
      opened?.release();
    },
    isRecorderActive: () => recorderActive,
    readPower: () => (recorderActive ? recorder?.getStatus().metering : undefined),
  };
}

export async function acquireDictationAudio(seam: DictationAudioSeam): Promise<void> {
  await seam.setAudioMode(DICTATION_AUDIO_MODE.RECORDING);
  await seam.setAudioActive(true);
}

export async function releaseDictationAudio(seam: DictationAudioSeam): Promise<void> {
  try {
    await seam.setAudioActive(false);
  } catch (cause) {
    seam.onError(DICTATION_STEP.DEACTIVATE_AUDIO, cause);
  }

  try {
    await seam.setAudioMode(DICTATION_AUDIO_MODE.IDLE);
  } catch (cause) {
    seam.onError(DICTATION_STEP.RELEASE_MICROPHONE, cause);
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
