import { PRODUCT_DICTATION_OUTCOME, type ProductDictationOutcome } from "@repo/features/analytics";
import { BUZZ, type Buzz } from "@repo/ui-native/haptics-model";
import type { AudioMode } from "expo-audio";
import { expect, it, vi } from "vitest";
import {
  acquireDictationAudio,
  createDictationAudioCoordinator,
  createDictationPermissionCache,
  createDictationSession,
  DICTATION_AUDIO_MODE,
  DICTATION_SESSION_PHASE,
  type DictationAudioSeam,
  type DictationRecorderSeam,
  type DictationSessionPhase,
  releaseDictationAudio,
} from "./dictation-audio.js";
import { DICTATION_STEP, type DictationStep } from "./dictation-failure.js";

function recordedSeam(overrides?: {
  readonly setAudioActive?: (active: boolean) => Promise<void>;
}) {
  const steps: Array<
    | { readonly kind: "mode"; readonly mode: Partial<AudioMode> }
    | { readonly kind: "active"; readonly active: boolean }
    | { readonly kind: "error"; readonly step: DictationStep; readonly cause: unknown }
  > = [];

  const seam: DictationAudioSeam = {
    setAudioMode: async (mode) => {
      steps.push({ kind: "mode", mode });
    },
    setAudioActive: async (active) => {
      steps.push({ kind: "active", active });

      if (overrides?.setAudioActive !== undefined) await overrides.setAudioActive(active);
    },
    onError: (step, cause) => {
      steps.push({ kind: "error", step, cause });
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
    { kind: "error", step: DICTATION_STEP.DEACTIVATE_AUDIO, cause: busy },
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

it("caches microphone permission after warm so taps skip the permission bridge round-trip", async () => {
  let getCalls = 0;
  let requestCalls = 0;

  const cache = createDictationPermissionCache({
    getPermission: async () => {
      getCalls += 1;

      return { granted: true };
    },
    requestPermission: async () => {
      requestCalls += 1;

      return { granted: true };
    },
  });

  expect(cache.isKnownGranted()).toBe(false);

  const [first, second] = await Promise.all([cache.warm(), cache.warm()]);

  expect(first).toBe(true);
  expect(second).toBe(true);
  expect(getCalls).toBe(1);
  expect(cache.isKnownGranted()).toBe(true);
  expect(await cache.ensure()).toBe(true);
  expect(requestCalls).toBe(0);
});

it("prompts when not yet granted and re-prompts after invalidation", async () => {
  let granted = false;
  let requestCalls = 0;

  const cache = createDictationPermissionCache({
    getPermission: async () => ({ granted }),
    requestPermission: async () => {
      requestCalls += 1;

      return { granted };
    },
  });

  expect(await cache.warm()).toBe(false);
  expect(cache.isKnownGranted()).toBe(false);
  expect(await cache.ensure()).toBe(false);
  expect(requestCalls).toBe(1);

  granted = true;
  expect(await cache.ensure()).toBe(true);
  expect(requestCalls).toBe(2);
  expect(cache.isKnownGranted()).toBe(true);

  cache.invalidate();
  expect(cache.isKnownGranted()).toBe(false);
  expect(await cache.ensure()).toBe(true);
  expect(requestCalls).toBe(3);
});

it("treats a failing warm check as ungranted without rejecting", async () => {
  const cache = createDictationPermissionCache({
    getPermission: () => Promise.reject(new Error("unavailable")),
    requestPermission: async () => ({ granted: false }),
  });

  expect(await cache.warm()).toBe(false);
  expect(cache.isKnownGranted()).toBe(false);
});

function deferred<Value = void>() {
  let resolve!: (value: Value) => void;
  let reject!: (cause: unknown) => void;

  const promise = new Promise<Value>((res, rej) => {
    resolve = res;
    reject = rej;
  });

  return { promise, resolve, reject };
}

function sessionFixture(overrides?: {
  readonly setAudioActive?: (active: boolean) => Promise<void>;
  readonly microphoneGranted?: boolean;
  readonly recordsFile?: boolean;
  readonly createRecorder?: () => void;
  readonly prepare?: () => Promise<void>;
  readonly transcribe?: (
    uri: string,
    durationMs: number,
  ) => Promise<{ readonly text: string } | { readonly failure: string }>;
}) {
  const { seam, steps } = recordedSeam(
    overrides?.setAudioActive === undefined
      ? undefined
      : { setAudioActive: overrides.setAudioActive },
  );

  const audio = createDictationAudioCoordinator(seam);

  const permission = createDictationPermissionCache({
    getPermission: async () => ({ granted: overrides?.microphoneGranted ?? true }),
    requestPermission: async () => ({ granted: overrides?.microphoneGranted ?? true }),
  });

  let isRecording = false;
  let clipIndex = 0;
  let currentUri: string | null = null;
  const dropped: Array<string | null> = [];
  const phases: DictationSessionPhase[] = [];
  const buzzes: Buzz[] = [];
  const words: string[] = [];
  const notes: Array<string | undefined> = [];
  const recorderEvents: string[] = [];
  const ends: Array<readonly [ProductDictationOutcome, number | undefined]> = [];
  const errors: Array<readonly [DictationStep, unknown]> = [];
  let clock = 1_000;

  const recorder: DictationRecorderSeam & { readonly isRecording: boolean } = {
    get isRecording() {
      return isRecording;
    },
    get uri() {
      return currentUri;
    },
    prepareToRecordAsync: async () => {
      if (overrides?.prepare !== undefined) await overrides.prepare();
      clipIndex += 1;

      if (overrides?.recordsFile !== false) currentUri = `file:///clip-${clipIndex}.m4a`;
    },
    record: () => {
      isRecording = true;
    },
    stop: async () => {
      isRecording = false;
    },
    getStatus: () => ({ metering: -20 }),
    release: () => recorderEvents.push("released"),
  };

  const session = createDictationSession({
    audio,
    permission,
    createRecorder: () => {
      overrides?.createRecorder?.();
      recorderEvents.push("created");

      return recorder;
    },
    maxDurationMs: 60_000,
    autoStopMs: 59_000,
    notes: {
      denied: "denied",
      micFailed: "mic-failed",
      noWords: "no-words",
      failed: "failed",
    },
    now: () => clock,
    dropClip: (uri) => dropped.push(uri),
    transcribe: overrides?.transcribe ?? (async () => ({ text: "Hello world" })),
    onPhase: (phase) => phases.push(phase),
    onWords: (heard) => words.push(heard),
    onNote: (note) => notes.push(note),
    onBuzz: (kind) => buzzes.push(kind),
    onEnd: (outcome, transcribeMs) => ends.push([outcome, transcribeMs]),
    onError: (step, cause) => errors.push([step, cause]),
  });

  return {
    session,
    permission,
    steps,
    phases,
    buzzes,
    words,
    notes,
    dropped,
    recorder,
    recorderEvents,
    ends,
    errors,
    pass: (ms: number) => {
      clock += ms;
    },
  };
}

it("tells how each dictation ended and how long its transcription took", async () => {
  const offline = new Error("offline");

  const answers = [
    () => ({ text: "Hello world" }),
    () => ({ text: " " }),
    () => ({ failure: "unavailable" }),
    () => {
      throw offline;
    },
  ];

  const fixture = sessionFixture({
    transcribe: async () => {
      fixture.pass(700);

      return answers.shift()?.() ?? { text: "" };
    },
  });

  while (answers.length > 0) {
    await fixture.session.start();
    await fixture.session.finish();
  }

  expect(fixture.ends).toEqual([
    [PRODUCT_DICTATION_OUTCOME.WORDS, 700],
    [PRODUCT_DICTATION_OUTCOME.NO_WORDS, 700],
    [PRODUCT_DICTATION_OUTCOME.FAILED, 700],
    [PRODUCT_DICTATION_OUTCOME.FAILED, 700],
  ]);
  expect(fixture.errors).toEqual([
    [DICTATION_STEP.TRANSCRIBE, { failure: "unavailable" }],
    [DICTATION_STEP.TRANSCRIBE, offline],
  ]);

  const denied = sessionFixture({ microphoneGranted: false });
  await denied.session.start();
  expect(denied.ends).toEqual([[PRODUCT_DICTATION_OUTCOME.MICROPHONE_DENIED, undefined]]);

  const broken = sessionFixture({ prepare: () => Promise.reject(new Error("no input device")) });
  await broken.session.start();
  expect(broken.ends).toEqual([[PRODUCT_DICTATION_OUTCOME.MICROPHONE_FAILED, undefined]]);

  const fileless = sessionFixture({ recordsFile: false });
  await fileless.session.start();
  await fileless.session.finish();
  expect(fileless.ends).toEqual([[PRODUCT_DICTATION_OUTCOME.FAILED, undefined]]);
  expect(fileless.errors).toMatchObject([[DICTATION_STEP.STOP_RECORDING, expect.any(Error)]]);

  const canceled = sessionFixture();
  await canceled.session.start();
  canceled.session.cancel();
  expect(canceled.ends).toEqual([]);
});

it("does not create a recorder while idle or when microphone access is denied", async () => {
  const idle = sessionFixture();
  await idle.permission.warm();
  expect(idle.session.readPower()).toBeUndefined();
  await idle.session.dispose();
  expect(idle.recorderEvents).toEqual([]);

  const denied = sessionFixture({ microphoneGranted: false });
  await denied.session.start();
  expect(denied.notes.at(-1)).toBe("denied");
  await denied.session.dispose();
  expect(denied.recorderEvents).toEqual([]);
});

it("creates the recorder on first start, reuses it, and releases it after stopping on unmount", async () => {
  const fixture = sessionFixture();
  await fixture.permission.warm();
  expect(fixture.recorderEvents).toEqual([]);

  await fixture.session.start();
  expect(fixture.session.readPower()).toBe(-20);
  await fixture.session.finish();
  expect(fixture.session.readPower()).toBeUndefined();
  expect(fixture.words).toEqual(["Hello world"]);

  await fixture.session.start();
  expect(fixture.recorderEvents).toEqual(["created"]);
  await fixture.session.dispose();
  expect(fixture.recorder.isRecording).toBe(false);
  expect(fixture.dropped).toEqual(["file:///clip-1.m4a", "file:///clip-2.m4a"]);
  expect(fixture.steps.at(-1)).toEqual({ kind: "mode", mode: DICTATION_AUDIO_MODE.IDLE });
  expect(fixture.recorderEvents).toEqual(["created", "released"]);
});

it("waits for an in-flight prepare before releasing the recorder on unmount", async () => {
  const preparing = deferred();
  const prepareGate = deferred();

  const fixture = sessionFixture({
    prepare: () => {
      preparing.resolve();

      return prepareGate.promise;
    },
  });

  const starting = fixture.session.start();
  await preparing.promise;
  const disposing = fixture.session.dispose();
  expect(fixture.recorderEvents).toEqual(["created"]);

  prepareGate.resolve();
  await Promise.all([starting, disposing]);
  expect(fixture.recorder.isRecording).toBe(false);
  expect(fixture.dropped).toEqual(["file:///clip-1.m4a"]);
  expect(fixture.recorderEvents).toEqual(["created", "released"]);
});

it("shows the microphone error and releases audio if recorder creation fails", async () => {
  const fixture = sessionFixture({
    createRecorder: () => {
      throw new Error("no input device");
    },
  });

  await fixture.session.start();
  expect(fixture.notes.at(-1)).toBe("mic-failed");
  expect(fixture.phases.at(-1)).toBe(DICTATION_SESSION_PHASE.IDLE);
  expect(fixture.steps.at(-1)).toEqual({ kind: "mode", mode: DICTATION_AUDIO_MODE.IDLE });
  await fixture.session.dispose();
  expect(fixture.recorderEvents).toEqual([]);
});

it("enters recording and fires haptic before prepareToRecordAsync resolves when permission is warmed", async () => {
  const prepareGate = deferred();
  const fixture = sessionFixture({ prepare: () => prepareGate.promise });
  await fixture.permission.warm();

  const starting = fixture.session.start();

  expect(fixture.phases).toEqual([DICTATION_SESSION_PHASE.RECORDING]);
  expect(fixture.buzzes).toEqual([BUZZ.MEDIUM]);
  expect(fixture.recorder.isRecording).toBe(false);

  prepareGate.resolve();
  await starting;

  expect(fixture.recorder.isRecording).toBe(true);
  fixture.session.dispose();
});

it("does not let a canceled startup release a restarted recording's audio session", async () => {
  const firstPrepare = deferred();
  let prepareCount = 0;

  const fixture = sessionFixture({
    prepare: () => {
      prepareCount += 1;

      return prepareCount === 1 ? firstPrepare.promise : Promise.resolve();
    },
  });

  await fixture.permission.warm();

  const firstStart = fixture.session.start();
  await Promise.resolve();
  await Promise.resolve();

  fixture.session.cancel();
  const secondStart = fixture.session.start();

  firstPrepare.resolve();
  await Promise.all([firstStart, secondStart]);

  expect(fixture.recorder.isRecording).toBe(true);
  expect(fixture.phases.at(-1)).toBe(DICTATION_SESSION_PHASE.RECORDING);

  await fixture.session.finish();
  expect(fixture.words).toEqual(["Hello world"]);
  expect(fixture.steps.at(-1)).toEqual({ kind: "mode", mode: DICTATION_AUDIO_MODE.IDLE });
});

it("keeps an in-flight transcription alive on blur while still canceling active capture on blur", async () => {
  const transcribeGate = deferred<{ readonly text: string }>();

  const fixture = sessionFixture({
    transcribe: () => transcribeGate.promise,
  });

  await fixture.permission.warm();

  await fixture.session.start();
  const finishing = fixture.session.finish();
  await Promise.resolve();
  await Promise.resolve();

  fixture.session.blur();
  transcribeGate.resolve({ text: "Ship it" });
  await finishing;

  expect(fixture.words).toEqual(["Ship it"]);
  expect(fixture.phases.at(-1)).toBe(DICTATION_SESSION_PHASE.IDLE);

  await fixture.session.start();
  expect(fixture.recorder.isRecording).toBe(true);
  fixture.session.blur();
  expect(fixture.phases.at(-1)).toBe(DICTATION_SESSION_PHASE.IDLE);
});

it("completes finish cleanly when tapped before microphone startup finishes", async () => {
  const prepareGate = deferred();
  const fixture = sessionFixture({ prepare: () => prepareGate.promise });
  await fixture.permission.warm();

  const starting = fixture.session.start();
  const finishing = fixture.session.finish();

  expect(fixture.phases).toEqual([
    DICTATION_SESSION_PHASE.RECORDING,
    DICTATION_SESSION_PHASE.TRANSCRIBING,
  ]);

  prepareGate.resolve();
  await Promise.all([starting, finishing]);

  expect(fixture.words).toEqual(["Hello world"]);
  expect(fixture.phases.at(-1)).toBe(DICTATION_SESSION_PHASE.IDLE);
});

it("returns to idle synchronously on cancel even when audio activation is still pending or later rejects", async () => {
  const activeGate = deferred();

  const fixture = sessionFixture({
    setAudioActive: (active) => (active ? activeGate.promise : Promise.resolve()),
  });

  await fixture.permission.warm();

  const starting = fixture.session.start();
  expect(fixture.phases).toEqual([DICTATION_SESSION_PHASE.RECORDING]);
  await Promise.resolve();
  await Promise.resolve();

  fixture.session.cancel();
  expect(fixture.phases).toEqual([DICTATION_SESSION_PHASE.RECORDING, DICTATION_SESSION_PHASE.IDLE]);

  activeGate.reject(new Error("no input device"));
  await starting;

  expect(fixture.phases).toEqual([DICTATION_SESSION_PHASE.RECORDING, DICTATION_SESSION_PHASE.IDLE]);
  expect(fixture.permission.isKnownGranted()).toBe(true);
  expect(fixture.recorder.isRecording).toBe(false);
});

it("stops recording, drops the clip, and releases audio when canceled during active capture", async () => {
  const fixture = sessionFixture();
  await fixture.permission.warm();

  await fixture.session.start();
  expect(fixture.recorder.isRecording).toBe(true);

  fixture.session.cancel();
  expect(fixture.phases).toEqual([DICTATION_SESSION_PHASE.RECORDING, DICTATION_SESSION_PHASE.IDLE]);

  await vi.waitFor(() => {
    expect(fixture.recorder.isRecording).toBe(false);
    expect(fixture.dropped).toEqual(["file:///clip-1.m4a"]);
    expect(fixture.steps.at(-1)).toEqual({ kind: "mode", mode: DICTATION_AUDIO_MODE.IDLE });
  });
});

it("tracks active recording in JS so cancel, blur, and dispose never block on native prepareToRecord", async () => {
  const prepareGate = deferred();
  const fixture = sessionFixture({ prepare: () => prepareGate.promise });
  await fixture.permission.warm();

  const starting = fixture.session.start();
  await Promise.resolve();
  await Promise.resolve();

  expect(fixture.session.isRecorderActive()).toBe(false);
  fixture.session.cancel();
  expect(fixture.phases).toEqual([DICTATION_SESSION_PHASE.RECORDING, DICTATION_SESSION_PHASE.IDLE]);

  prepareGate.resolve();
  await starting;

  expect(fixture.session.isRecorderActive()).toBe(false);

  await fixture.session.start();
  expect(fixture.session.isRecorderActive()).toBe(true);

  fixture.session.dispose();
  expect(fixture.session.isRecorderActive()).toBe(false);
});
