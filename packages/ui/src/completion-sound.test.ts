// @vitest-environment jsdom

import { COMPLETION_SOUND } from "@repo/wire/app-settings";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { playCompletionSound } from "./completion-sound.js";

const CHIME_HZ = [1318.5, 1318.5, 1760, 1760];

const KNOCK_HZ = [220, 220];

let contexts: FakeAudioContext[] = [];

let opensAs: AudioContextState = "running";

let heard: number[] = [];

class FakeParam {
  value = 0;
  setValueAtTime(value: number): void {
    this.value = value;
  }
  linearRampToValueAtTime(): void {}
  exponentialRampToValueAtTime(): void {}
}

class FakeNode {
  readonly gain = new FakeParam();
  readonly frequency = new FakeParam();
  readonly detune = new FakeParam();
  readonly Q = new FakeParam();
  connect<Next>(next: Next): Next {
    return next;
  }
  start(): void {}
  stop(): void {}
}

class FakeOscillator extends FakeNode {
  override start(): void {
    heard.push(this.frequency.value);
  }
}

class FakeAudioContext {
  state = opensAs;
  readonly currentTime = 0;
  readonly sampleRate = 100;
  readonly destination = new FakeNode();
  private asks: PromiseWithResolvers<void>[] = [];

  constructor() {
    contexts.push(this);
  }

  createGain = () => new FakeNode();
  createConvolver = () => new FakeNode();
  createBiquadFilter = () => new FakeNode();
  createBufferSource = () => new FakeNode();
  createOscillator = () => new FakeOscillator();
  createBuffer = (_channels: number, frames: number) => ({
    getChannelData: () => new Float32Array(frames),
  });

  resume(): Promise<void> {
    const ask = Promise.withResolvers<void>();
    this.asks.push(ask);

    return ask.promise;
  }

  async resumed(): Promise<void> {
    this.state = "running";

    for (const ask of this.asks.splice(0)) ask.resolve();
    await vi.advanceTimersByTimeAsync(0);
  }

  async refused(): Promise<void> {
    for (const ask of this.asks.splice(0)) ask.reject(new Error("NotAllowedError"));
    await vi.advanceTimersByTimeAsync(0);
  }
}

beforeEach(() => {
  heard = [];
  opensAs = "running";
  vi.useFakeTimers();
  vi.stubGlobal("AudioContext", FakeAudioContext);
});

afterEach(() => {
  for (const context of contexts) context.state = "closed";
  contexts = [];
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

test("a custom sound whose clip is not loaded plays its own slot's default", () => {
  playCompletionSound(COMPLETION_SOUND.CUSTOM_ASK);
  expect(heard).toEqual(KNOCK_HZ);

  heard = [];
  playCompletionSound(COMPLETION_SOUND.CUSTOM);
  expect(heard).toEqual(CHIME_HZ);
});

test("a suspended context plays only the latest sound, once it resumes", async () => {
  opensAs = "suspended";
  playCompletionSound(COMPLETION_SOUND.CHIME);
  playCompletionSound(COMPLETION_SOUND.KNOCK);
  expect(heard).toEqual([]);

  await contexts[0]?.resumed();
  expect(heard).toEqual(KNOCK_HZ);
});

test("a sound played before the resume settles replaces the one waiting on it", async () => {
  opensAs = "suspended";
  playCompletionSound(COMPLETION_SOUND.CHIME);

  for (const context of contexts) context.state = "running";
  playCompletionSound(COMPLETION_SOUND.KNOCK);
  await contexts[0]?.resumed();
  expect(heard).toEqual(KNOCK_HZ);
});

test("a sound held back by the autoplay policy is not played long after it was asked for", async () => {
  opensAs = "suspended";
  playCompletionSound(COMPLETION_SOUND.CHIME);
  await vi.advanceTimersByTimeAsync(60_000);
  await contexts[0]?.resumed();
  expect(heard).toEqual([]);

  playCompletionSound(COMPLETION_SOUND.KNOCK);
  expect(heard).toEqual(KNOCK_HZ);
});

test("a refused resume stays silent and leaves the next sound playable", async () => {
  opensAs = "suspended";
  playCompletionSound(COMPLETION_SOUND.CHIME);
  await contexts[0]?.refused();
  expect(heard).toEqual([]);

  playCompletionSound(COMPLETION_SOUND.KNOCK);
  await contexts[0]?.resumed();
  expect(heard).toEqual(KNOCK_HZ);
});
