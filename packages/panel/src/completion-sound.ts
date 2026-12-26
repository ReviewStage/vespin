import {
  COMPLETION_SOUND,
  type CompletionSound,
  type CustomCompletionSound,
  isCustomCompletionSound,
} from "@repo/wire/app-settings";

const SILENCE = 0.0001;

const ATTACK = 0.01;

const TAIL = 0.02;

const SWEEP_FILTER_Q = 1.5;

const DETUNE_CENTS = 4;

const ROOM_LENGTH = 0.7;

const ROOM_DECAY = 3.2;

const ROOM_MIX = 0.22;

const MASTER_LEVEL = 1.9;

const CUT = 0.03;

const RESUME_WAIT_MS = 2000;

interface Stage {
  readonly context: AudioContext;
  readonly out: GainNode;
  readonly at: number;
  end: number;
}

interface Tone {
  when: number;
  hz: number;
  length: number;
  gain: number;
  wave?: OscillatorType;
}

interface Sweep {
  when: number;
  fromHz: number;
  toHz: number;
  length: number;
  gain: number;
  wave?: OscillatorType;
  filterHz?: number;
}

interface Burst {
  when: number;
  length: number;
  gain: number;
  filterHz: number;
  q?: number;
}

function envelope(stage: Stage, when: number, length: number, gain: number): GainNode {
  const { context, at } = stage;
  const amp = context.createGain();
  amp.gain.setValueAtTime(SILENCE, at + when);
  amp.gain.exponentialRampToValueAtTime(gain, at + when + ATTACK);
  amp.gain.exponentialRampToValueAtTime(SILENCE, at + when + length);

  return amp;
}

function reach(stage: Stage, until: number): void {
  stage.end = Math.max(stage.end, until);
}

function tone(stage: Stage, { when, hz, length, gain, wave = "sine" }: Tone): void {
  const { context, at, out } = stage;
  const detunes = wave === "sine" || wave === "triangle" ? [-DETUNE_CENTS, DETUNE_CENTS] : [0];
  const amp = envelope(stage, when, length, gain / detunes.length);
  amp.connect(out);

  for (const cents of detunes) {
    const oscillator = context.createOscillator();
    oscillator.type = wave;
    oscillator.frequency.value = hz;
    oscillator.detune.value = cents;
    oscillator.connect(amp);
    oscillator.start(at + when);
    oscillator.stop(at + when + length + TAIL);
  }

  reach(stage, when + length + TAIL);
}

function sweep(
  stage: Stage,
  { when, fromHz, toHz, length, gain, wave = "sine", filterHz }: Sweep,
): void {
  const { context, at, out } = stage;
  const oscillator = context.createOscillator();
  oscillator.type = wave;
  oscillator.frequency.setValueAtTime(fromHz, at + when);
  oscillator.frequency.exponentialRampToValueAtTime(toHz, at + when + length);
  const amp = envelope(stage, when, length, gain);
  oscillator.connect(amp);

  if (filterHz === undefined) {
    amp.connect(out);
  } else {
    const filter = context.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = filterHz;
    filter.Q.value = SWEEP_FILTER_Q;
    amp.connect(filter).connect(out);
  }

  oscillator.start(at + when);
  oscillator.stop(at + when + length + TAIL);
  reach(stage, when + length + TAIL);
}

function burst(stage: Stage, { when, length, gain, filterHz, q }: Burst): void {
  const { context, at, out } = stage;
  const frames = Math.floor(context.sampleRate * length);
  const buffer = context.createBuffer(1, frames, context.sampleRate);
  const samples = buffer.getChannelData(0);

  for (let frame = 0; frame < frames; frame++) {
    samples[frame] = (Math.random() * 2 - 1) * (1 - frame / frames);
  }

  const source = context.createBufferSource();
  source.buffer = buffer;
  const filter = context.createBiquadFilter();
  filter.type = "bandpass";
  filter.frequency.value = filterHz;

  if (q !== undefined) filter.Q.value = q;
  const amp = context.createGain();
  amp.gain.value = gain;
  source.connect(filter).connect(amp).connect(out);
  source.start(at + when);
  reach(stage, when + length);
}

function bell(stage: Stage, when: number, hz: number, length: number, gain: number): void {
  tone(stage, { when, hz, length, gain });
  tone(stage, { when, hz: hz * 2.76, length: length * 0.5, gain: gain * 0.3 });
  tone(stage, { when, hz: hz * 5.4, length: length * 0.25, gain: gain * 0.12 });
}

function knock(stage: Stage, when: number): void {
  burst(stage, { when, length: 0.06, gain: 1.1, filterHz: 900, q: 3 });
  sweep(stage, { when, fromHz: 220, toHz: 140, length: 0.12, gain: 0.3 });
}

type RecipeSound = Exclude<CompletionSound, CustomCompletionSound>;

const RECIPES: Record<RecipeSound, (stage: Stage) => void> = {
  [COMPLETION_SOUND.CHIME]: (stage) => {
    tone(stage, { when: 0, hz: 1318.5, length: 0.45, gain: 0.22 });
    tone(stage, { when: 0.12, hz: 1760, length: 0.6, gain: 0.22 });
  },
  [COMPLETION_SOUND.DONE]: (stage) => {
    tone(stage, { when: 0, hz: 784, length: 0.5, gain: 0.24 });
    tone(stage, { when: 0.11, hz: 987.8, length: 0.8, gain: 0.24 });
  },
  [COMPLETION_SOUND.KNOCK]: (stage) => {
    knock(stage, 0);
    knock(stage, 0.16);
  },
  [COMPLETION_SOUND.QUESTION]: (stage) => {
    tone(stage, { when: 0, hz: 659.3, length: 0.18, gain: 0.28, wave: "triangle" });
    tone(stage, { when: 0.12, hz: 880, length: 0.18, gain: 0.28, wave: "triangle" });
    tone(stage, { when: 0.24, hz: 1108.7, length: 0.5, gain: 0.28, wave: "triangle" });
  },
  [COMPLETION_SOUND.PING]: (stage) => {
    tone(stage, { when: 0, hz: 1568, length: 0.35, gain: 0.34, wave: "triangle" });
  },
  [COMPLETION_SOUND.MARIMBA]: (stage) => {
    tone(stage, { when: 0, hz: 880, length: 0.4, gain: 0.3 });
    tone(stage, { when: 0, hz: 3520, length: 0.12, gain: 0.06 });
    tone(stage, { when: 0.1, hz: 1174.7, length: 0.4, gain: 0.25 });
  },
  [COMPLETION_SOUND.POP]: (stage) => {
    sweep(stage, { when: 0, fromHz: 600, toHz: 1400, length: 0.12, gain: 0.45 });
  },
  [COMPLETION_SOUND.BELL]: (stage) => {
    bell(stage, 0, 880, 1.1, 0.22);
  },
  [COMPLETION_SOUND.GLASS]: (stage) => {
    tone(stage, { when: 0, hz: 2093, length: 0.8, gain: 0.18 });
    tone(stage, { when: 0, hz: 4186, length: 0.3, gain: 0.06 });
    tone(stage, { when: 0.09, hz: 2637, length: 0.7, gain: 0.14 });
  },
  [COMPLETION_SOUND.DROPLET]: (stage) => {
    sweep(stage, { when: 0, fromHz: 900, toHz: 2200, length: 0.14, gain: 0.42 });
    sweep(stage, { when: 0.16, fromHz: 1100, toHz: 2600, length: 0.1, gain: 0.21 });
  },
  [COMPLETION_SOUND.SOFT]: (stage) => {
    tone(stage, { when: 0, hz: 523.3, length: 0.7, gain: 0.26 });
    tone(stage, { when: 0.18, hz: 659.3, length: 0.9, gain: 0.23 });
  },
  [COMPLETION_SOUND.DOORBELL]: (stage) => {
    bell(stage, 0, 659.3, 0.9, 0.25);
    bell(stage, 0.4, 523.3, 0.75, 0.25);
  },
  [COMPLETION_SOUND.COIN]: (stage) => {
    tone(stage, { when: 0, hz: 987.8, length: 0.08, gain: 0.2, wave: "square" });
    tone(stage, { when: 0.08, hz: 1318.5, length: 0.4, gain: 0.2, wave: "square" });
  },
  [COMPLETION_SOUND.LEVEL_UP]: (stage) => {
    const steps = [523.3, 659.3, 784, 1046.5];
    steps.forEach((hz, step) => {
      const last = step === steps.length - 1;
      tone(stage, { when: step * 0.08, hz, length: last ? 0.4 : 0.1, gain: 0.21, wave: "square" });
    });
  },
  [COMPLETION_SOUND.TRAIN_HORN]: (stage) => {
    for (const hz of [311.1, 392, 466.2]) {
      sweep(stage, {
        when: 0,
        fromHz: hz,
        toHz: hz * 0.98,
        length: 0.9,
        gain: 0.32,
        wave: "sawtooth",
        filterHz: 900,
      });
    }
  },
  [COMPLETION_SOUND.QUACK]: (stage) => {
    sweep(stage, {
      when: 0,
      fromHz: 520,
      toHz: 330,
      length: 0.16,
      gain: 0.6,
      wave: "sawtooth",
      filterHz: 1100,
    });
    sweep(stage, {
      when: 0.22,
      fromHz: 500,
      toHz: 310,
      length: 0.18,
      gain: 0.6,
      wave: "sawtooth",
      filterHz: 1100,
    });
  },
  [COMPLETION_SOUND.TYPEWRITER]: (stage) => {
    burst(stage, { when: 0, length: 0.03, gain: 0.5, filterHz: 2500 });
    burst(stage, { when: 0.09, length: 0.03, gain: 0.5, filterHz: 2500 });
    bell(stage, 0.2, 2637, 0.6, 0.19);
  },
};

const UNLOADED_CLIP_SOUND = {
  [COMPLETION_SOUND.CUSTOM]: COMPLETION_SOUND.CHIME,
  [COMPLETION_SOUND.CUSTOM_ASK]: COMPLETION_SOUND.KNOCK,
} as const satisfies Record<CustomCompletionSound, RecipeSound>;

interface Player {
  readonly context: AudioContext;
  readonly bus: AudioNode;
}

interface Sounding {
  readonly sound: CompletionSound | undefined;
  readonly out: GainNode;
  readonly until: number;
}

interface Waiting {
  readonly sound: CompletionSound | undefined;
  readonly draw: (stage: Stage) => void;
  readonly askedAt: number;
}

let shared: Player | undefined;
let sounding: Sounding | undefined;
let waiting: Waiting | undefined;

const customClips = new Map<CustomCompletionSound, AudioBuffer>();

const clipsHanded = new Map<CustomCompletionSound, number>();

function roomOf(context: AudioContext): ConvolverNode {
  const frames = Math.floor(context.sampleRate * ROOM_LENGTH);
  const ring = context.createBuffer(2, frames, context.sampleRate);

  for (let channel = 0; channel < 2; channel++) {
    const samples = ring.getChannelData(channel);

    for (let frame = 0; frame < frames; frame++) {
      samples[frame] = (Math.random() * 2 - 1) * (1 - frame / frames) ** ROOM_DECAY;
    }
  }

  const room = context.createConvolver();
  room.buffer = ring;

  return room;
}

function busOf(context: AudioContext): AudioNode {
  const input = context.createGain();
  const master = context.createGain();
  master.gain.value = MASTER_LEVEL;
  const wet = context.createGain();
  wet.gain.value = ROOM_MIX;
  input.connect(master);
  input.connect(roomOf(context)).connect(wet).connect(master);
  master.connect(context.destination);

  return input;
}

function resumeOnPress(): void {
  shared?.context.resume().catch(() => undefined);
}

function resumeSoon(context: AudioContext): void {
  context
    .resume()
    .then(playWaiting)
    .catch(() => undefined);
  document.addEventListener("pointerdown", resumeOnPress, { capture: true, once: true });
}

function sharedPlayer(): Player | undefined {
  if (shared?.context.state === "closed") {
    shared = undefined;
    sounding = undefined;
  }

  if (shared !== undefined) return shared;

  if (typeof AudioContext === "undefined") return undefined;
  const context = new AudioContext();
  shared = { context, bus: busOf(context) };

  return shared;
}

function cut(context: AudioContext, { out }: Sounding): void {
  out.gain.setValueAtTime(out.gain.value, context.currentTime);
  out.gain.linearRampToValueAtTime(0, context.currentTime + CUT);
}

function clipOrStandIn(sound: CustomCompletionSound, stage: Stage): void {
  const customClip = customClips.get(sound);

  if (customClip === undefined) {
    RECIPES[UNLOADED_CLIP_SOUND[sound]](stage);

    return;
  }

  clip(stage, customClip);
}

function clip(stage: Stage, buffer: AudioBuffer): void {
  const { context, at, out } = stage;
  const source = context.createBufferSource();
  source.buffer = buffer;
  const level = context.createGain();
  level.gain.value = 1 / MASTER_LEVEL;
  source.connect(level).connect(out);
  source.start(at);
  reach(stage, buffer.duration);
}

function perform(sound: CompletionSound, stage: Stage): void {
  if (isCustomCompletionSound(sound)) clipOrStandIn(sound, stage);
  else RECIPES[sound](stage);
}

async function decoded(bytes: Uint8Array): Promise<AudioBuffer | undefined> {
  try {
    const player = sharedPlayer();

    return await player?.context.decodeAudioData(bytes.slice().buffer);
  } catch {
    return undefined;
  }
}

export async function setCustomSoundClip(
  sound: CustomCompletionSound,
  bytes: Uint8Array | undefined,
): Promise<void> {
  const handed = (clipsHanded.get(sound) ?? 0) + 1;
  clipsHanded.set(sound, handed);
  const clip = bytes === undefined ? undefined : await decoded(bytes);

  if (handed !== clipsHanded.get(sound)) return;

  if (clip === undefined) customClips.delete(sound);
  else customClips.set(sound, clip);
}

export async function soundClipSeconds(bytes: Uint8Array): Promise<number | undefined> {
  return (await decoded(bytes))?.duration;
}

export function playCompletionSound(sound: CompletionSound): void {
  sounded(sound, (stage) => perform(sound, stage));
}

export async function playSoundClip(bytes: Uint8Array): Promise<void> {
  const buffer = await decoded(bytes);

  if (buffer !== undefined) sounded(undefined, (stage) => clip(stage, buffer));
}

function sounded(sound: CompletionSound | undefined, draw: (stage: Stage) => void): void {
  try {
    const player = sharedPlayer();

    if (player === undefined) return;
    const { context, bus } = player;
    const now = context.currentTime;
    const still = sounding !== undefined && now < sounding.until ? sounding : undefined;

    if (sound !== undefined && still?.sound === sound) return;

    if (context.state !== "running") {
      waiting = { sound, draw, askedAt: Date.now() };
      resumeSoon(context);

      return;
    }

    waiting = undefined;

    if (still !== undefined) cut(context, still);
    const out = context.createGain();
    out.connect(bus);
    const stage: Stage = { context, out, at: now, end: 0 };
    draw(stage);
    sounding = { sound, out, until: stage.at + stage.end };
  } catch {}
}

function playWaiting(): void {
  const next = waiting;
  waiting = undefined;

  if (next === undefined || shared?.context.state !== "running") return;

  if (Date.now() - next.askedAt <= RESUME_WAIT_MS) sounded(next.sound, next.draw);
}
