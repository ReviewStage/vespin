import { FIRST_LAUNCH_LOOK, type FirstLaunchLook } from "./first-launch-look.js";

const SILENCE = 0.0001;

const MASTER_LEVEL = 0.7;

const HALL_SECONDS = 2.4;

const HALL_DECAY = 2.6;

const HALL_MIX = 0.35;

const DETUNE_CENTS = 5;

interface Score {
  readonly context: BaseAudioContext;
  readonly out: AudioNode;
  readonly at: number;
  readonly beat: number;
  readonly random: () => number;
}

interface Pad {
  readonly when: number;
  readonly length: number;
  readonly hz: readonly number[];
  readonly gain: number;
  readonly rise: number;
  readonly filterFrom: number;
  readonly filterTo: number;
  readonly wave: OscillatorType;
  readonly glide?: number;
}

interface Air {
  readonly when: number;
  readonly length: number;
  readonly gain: number;
  readonly rise: number;
  readonly filterFrom: number;
  readonly filterTo: number;
  readonly cut?: boolean;
}

function seeded(seed: number): () => number {
  let state = seed;

  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;

    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

function noiseOf(score: Score, seconds: number, channels = 1, decay = 0): AudioBuffer {
  const { context, random } = score;
  const frames = Math.max(1, Math.floor(context.sampleRate * seconds));
  const buffer = context.createBuffer(channels, frames, context.sampleRate);

  for (let channel = 0; channel < channels; channel++) {
    const samples = buffer.getChannelData(channel);

    for (let frame = 0; frame < frames; frame++) {
      const fade = decay === 0 ? 1 : (1 - frame / frames) ** decay;
      samples[frame] = (random() * 2 - 1) * fade;
    }
  }

  return buffer;
}

function swell(score: Score, when: number, length: number, rise: number, gain: number): GainNode {
  const { context, at } = score;
  const start = at + when;
  const amp = context.createGain();
  amp.gain.setValueAtTime(SILENCE, start);
  amp.gain.exponentialRampToValueAtTime(gain, start + Math.max(rise, 0.01));
  amp.gain.exponentialRampToValueAtTime(SILENCE, start + length);

  return amp;
}

function pad(score: Score, voice: Pad): void {
  const { context, at, out } = score;
  const start = at + voice.when;
  const end = start + voice.length;
  const filter = context.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.setValueAtTime(voice.filterFrom, start);
  filter.frequency.exponentialRampToValueAtTime(voice.filterTo, start + voice.rise);
  const amp = swell(score, voice.when, voice.length, voice.rise, voice.gain / voice.hz.length);
  filter.connect(amp).connect(out);

  for (const hz of voice.hz) {
    for (const cents of [-DETUNE_CENTS, DETUNE_CENTS]) {
      const oscillator = context.createOscillator();
      oscillator.type = voice.wave;
      oscillator.frequency.setValueAtTime(hz * (voice.glide ?? 1), start);
      oscillator.frequency.exponentialRampToValueAtTime(hz, start + voice.rise);
      oscillator.detune.value = cents;
      oscillator.connect(filter);
      oscillator.start(start);
      oscillator.stop(end + 0.05);
    }
  }
}

function air(score: Score, breath: Air): void {
  const { context, at, out } = score;
  const start = at + breath.when;
  const source = context.createBufferSource();
  source.buffer = noiseOf(score, breath.length);
  const filter = context.createBiquadFilter();
  filter.type = "bandpass";
  filter.Q.value = 0.7;
  filter.frequency.setValueAtTime(breath.filterFrom, start);
  filter.frequency.exponentialRampToValueAtTime(breath.filterTo, start + breath.rise);
  const amp = context.createGain();
  amp.gain.setValueAtTime(SILENCE, start);
  amp.gain.exponentialRampToValueAtTime(breath.gain, start + breath.rise);

  if (breath.cut === true)
    amp.gain.exponentialRampToValueAtTime(SILENCE, start + breath.rise + 0.06);
  else amp.gain.exponentialRampToValueAtTime(SILENCE, start + breath.length);
  source.connect(filter).connect(amp).connect(out);
  source.start(start);
}

function partial(score: Score, when: number, hz: number, length: number, gain: number): void {
  const { context, at, out } = score;
  const start = at + when;
  const oscillator = context.createOscillator();
  oscillator.frequency.value = hz;
  const amp = context.createGain();
  amp.gain.setValueAtTime(SILENCE, start);
  amp.gain.exponentialRampToValueAtTime(gain, start + 0.008);
  amp.gain.exponentialRampToValueAtTime(SILENCE, start + length);
  oscillator.connect(amp).connect(out);
  oscillator.start(start);
  oscillator.stop(start + length + 0.05);
}

function bell(score: Score, when: number, hz: number, length: number, gain: number): void {
  partial(score, when, hz, length, gain);
  partial(score, when, hz * 2.76, length * 0.45, gain * 0.25);
  partial(score, when, hz * 5.4, length * 0.2, gain * 0.08);
}

function thump(score: Score, when: number, gain: number): void {
  const { context, at, out } = score;
  const start = at + when;
  const oscillator = context.createOscillator();
  oscillator.frequency.setValueAtTime(120, start);
  oscillator.frequency.exponentialRampToValueAtTime(40, start + 0.5);
  const amp = context.createGain();
  amp.gain.setValueAtTime(SILENCE, start);
  amp.gain.exponentialRampToValueAtTime(gain, start + 0.012);
  amp.gain.exponentialRampToValueAtTime(SILENCE, start + 0.6);
  oscillator.connect(amp).connect(out);
  oscillator.start(start);
  oscillator.stop(start + 0.7);
}

function tick(score: Score, when: number, hz: number, gain: number): void {
  const { context, at, out } = score;
  const start = at + when;
  const source = context.createBufferSource();
  source.buffer = noiseOf(score, 0.03, 1, 2);
  const filter = context.createBiquadFilter();
  filter.type = "bandpass";
  filter.frequency.value = hz;
  filter.Q.value = 4;
  const amp = context.createGain();
  amp.gain.value = gain;
  source.connect(filter).connect(amp).connect(out);
  source.start(start);
}

function glints(
  score: Score,
  count: number,
  from: number,
  until: number,
  notes: readonly number[],
  loudest: number,
): void {
  const { beat, random } = score;

  for (let index = 0; index < count; index++) {
    const when = (from + (until - from) * random()) * beat;
    const hz = notes[Math.floor(random() * notes.length)] ?? notes[0] ?? 0;
    partial(score, when, hz, 0.35 + random() * 0.5, loudest * (0.35 + random() * 0.65));
  }
}

const D_PENTATONIC_HIGH = [1174.7, 1318.5, 1480, 1760, 1979.5, 2349.3] as const;

const A_PENTATONIC_HIGH = [1760, 1979.5, 2217.5, 2637, 2960] as const;

const SCORES: Readonly<Record<FirstLaunchLook, (score: Score) => void>> = {
  [FIRST_LAUNCH_LOOK.BEAM]: (score) => {
    const { beat } = score;
    air(score, {
      when: 0,
      length: 2.4 * beat,
      rise: 1 * beat,
      gain: 0.16,
      filterFrom: 300,
      filterTo: 2400,
    });
    pad(score, {
      when: 0.15 * beat,
      length: 2.6 * beat,
      hz: [146.8, 220, 293.7],
      gain: 0.12,
      rise: 0.9 * beat,
      filterFrom: 350,
      filterTo: 1300,
      wave: "triangle",
    });
    bell(score, 0.6 * beat, 587.3, 2, 0.09);
    bell(score, 0.68 * beat, 880, 1.9, 0.07);
    bell(score, 0.76 * beat, 1174.7, 1.7, 0.05);
    bell(score, 1.45 * beat, 1760, 1.2, 0.025);
    glints(score, 16, 0.2, 2.2, D_PENTATONIC_HIGH, 0.03);
  },
  [FIRST_LAUNCH_LOOK.BLOOM]: (score) => {
    const { beat } = score;
    air(score, {
      when: 0,
      length: 0.6 * beat,
      rise: 0.45 * beat,
      gain: 0.16,
      filterFrom: 500,
      filterTo: 4200,
      cut: true,
    });
    thump(score, 0.45 * beat, 0.12);
    bell(score, 0.45 * beat, 440, 2.2, 0.04);
    bell(score, 0.45 * beat, 554.4, 2.1, 0.03);
    bell(score, 0.45 * beat, 659.3, 2, 0.03);
    bell(score, 0.5 * beat, 880, 1.8, 0.025);
    pad(score, {
      when: 0.45 * beat,
      length: 2.3 * beat,
      hz: [110, 164.8],
      gain: 0.07,
      rise: 0.3 * beat,
      filterFrom: 300,
      filterTo: 900,
      wave: "sine",
    });
    glints(score, 22, 0.45, 0.9, A_PENTATONIC_HIGH, 0.025);
  },
  [FIRST_LAUNCH_LOOK.RISE]: (score) => {
    const { beat, random } = score;
    pad(score, {
      when: 0,
      length: 2.8 * beat,
      hz: [196, 293.7, 392],
      gain: 0.11,
      rise: 1.1 * beat,
      filterFrom: 160,
      filterTo: 2000,
      wave: "sawtooth",
      glide: 0.8,
    });
    air(score, {
      when: 0,
      length: 2.2 * beat,
      rise: 1.4 * beat,
      gain: 0.1,
      filterFrom: 400,
      filterTo: 5000,
    });

    for (let index = 0; index < 26; index++) {
      tick(score, (0.1 + 1.7 * random()) * beat, 2500 + 3500 * random(), 0.05 + 0.06 * random());
    }

    bell(score, 1.1 * beat, 783.99, 1.6, 0.1);
    bell(score, 1.15 * beat, 1568, 1.3, 0.06);
    bell(score, 1.2 * beat, 2349.3, 1, 0.03);
  },
};

function hallOf(score: Score): ConvolverNode {
  const hall = score.context.createConvolver();
  hall.buffer = noiseOf(score, HALL_SECONDS, 2, HALL_DECAY);

  return hall;
}

export function scoreFirstLaunchSound(
  context: BaseAudioContext,
  destination: AudioNode,
  look: FirstLaunchLook,
  beat: number,
): GainNode {
  const master = context.createGain();
  master.gain.value = MASTER_LEVEL;
  master.connect(destination);
  const input = context.createGain();
  input.connect(master);
  const wet = context.createGain();
  wet.gain.value = HALL_MIX;

  const score: Score = {
    context,
    out: input,
    at: context.currentTime + 0.02,
    beat,
    random: seeded(Object.values(FIRST_LAUNCH_LOOK).indexOf(look) + 11),
  };

  input.connect(hallOf(score)).connect(wet).connect(master);
  SCORES[look](score);

  return master;
}

export interface FirstLaunchSound {
  fadeOut(seconds: number): void;
}

const QUIET: FirstLaunchSound = { fadeOut: () => undefined };

export function playFirstLaunchSound(look: FirstLaunchLook, beat: number): FirstLaunchSound {
  if (typeof AudioContext === "undefined" || beat <= 0) return QUIET;

  try {
    const context = new AudioContext();
    context.resume().catch(() => undefined);
    const master = scoreFirstLaunchSound(context, context.destination, look, beat);
    let faded = false;

    return {
      fadeOut: (seconds) => {
        if (faded) return;
        faded = true;
        const now = context.currentTime;
        master.gain.cancelScheduledValues(now);
        master.gain.setValueAtTime(master.gain.value, now);
        master.gain.linearRampToValueAtTime(0, now + Math.max(seconds, 0.02));
        globalThis.setTimeout(
          () => void context.close().catch(() => undefined),
          (seconds + 0.1) * 1000,
        );
      },
    };
  } catch {
    return QUIET;
  }
}
