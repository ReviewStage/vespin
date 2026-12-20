export type Cue = (
  play: (
    at: number,
    hz: number,
    level: number,
    attack: number,
    tail: number,
    pan?: number,
    from?: number,
  ) => void,
) => void;

export const horizon: Cue = (play) => {
  play(0.06, 164.81, 0.058, 0.76, 1.57);
  play(0.12, 246.94, 0.035, 0.72, 1.58, -0.24);
  play(0.27, 329.63, 0.025, 0.56, 1.46, 0.26);
  play(0.84, 493.88, 0.032, 0.045, 1.56, -0.14);
  play(0.84, 989.1, 0.006, 0.021, 0.74, 0.24);
  play(1.17, 415.3, 0.038, 0.068, 1.38, 0.18);
  play(1.17, 831.7, 0.009, 0.027, 0.94, -0.28);
  play(1.17, 164.81, 0.046, 0.089, 1.23);
};

export const gathering: Cue = (play) => {
  play(0, 146.83, 0.068, 1.15, 1.7);
  play(0.18, 220, 0.036, 1.05, 1.68);
  [440, 587.33, 739.99, 880, 1174.66, 1479.98].forEach((hz, i) => {
    play(0.18 + 0.17 * i, hz, 0.032 - i * 0.003, 0.055, 1.22, (i % 2 ? 1 : -1) * (0.88 - i * 0.15));
  });
  play(1.12, 293.66, 0.04, 0.19, 1.73);
  play(1.78, 146.83, 0.078, 0.05, 1.38);
  play(1.84, 554.36, 0.053, 0.038, 1.24, -0.17);
  play(1.91, 880, 0.023, 0.04, 1.2, 0.32);
};

export const press: Cue = (play) => {
  [196, 293.66, 392, 493.88, 587.33].forEach((hz, i) => {
    const at = 0.09 + 0.37 * i - i * i * 0.019;
    play(at, hz, 0.098, 0.006, 0.61, (i - 2) * 0.21, hz * 1.07);
    play(at, hz * 3, 0.019, 0.004, 0.18);
  });
  play(1.52, 196, 0.11, 0.009, 1.09, 0, 270);
  play(1.52, 392, 0.062, 0.008, 1.01);
  play(1.52, 784, 0.039, 0.007, 0.92);
};

export function score(context: BaseAudioContext, cue: Cue) {
  const out = context.createGain();
  out.gain.value = 2;
  out.connect(context.destination);
  const now = context.currentTime;
  cue((at, hz, level, attack, tail, pan = 0, from = hz) => {
    const start = now + at;
    const voice = context.createOscillator();
    const env = context.createGain();
    const stereo = context.createStereoPanner();
    stereo.pan.value = pan;
    voice.frequency.setValueAtTime(from, start);
    voice.frequency.exponentialRampToValueAtTime(hz, start + attack);
    env.gain.setValueAtTime(0, start);
    env.gain.linearRampToValueAtTime(level, start + attack);
    env.gain.exponentialRampToValueAtTime(0.00001, start + attack + tail);
    voice.connect(env).connect(stereo).connect(out);
    voice.start(start);
    voice.stop(start + attack + tail);
  });

  return out;
}

export function sound(cue: Cue) {
  const context = new AudioContext();
  const out = score(context, cue);

  return () => {
    out.gain.setTargetAtTime(0, context.currentTime, 0.012);
    window.setTimeout(() => void context.close(), 90);
  };
}
