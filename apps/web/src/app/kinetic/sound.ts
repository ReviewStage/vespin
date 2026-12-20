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
  play(0, 110, 0.074, 1.02, 1.45, 0, 82);
  play(0.08, 220, 0.028, 0.95, 1.4, -0.38, 218);
  play(0.27, 330, 0.037, 0.84, 1.4, 0.4);
  play(0.42, 660, 0.014, 0.62, 1.7, -0.48);
  play(1.1, 55, 0.12, 0.042, 1.58, 0, 104);
  play(1.14, 554.36, 0.06, 0.037, 1.66, 0.18);
  play(1.16, 831, 0.023, 0.031, 1.2, -0.26);
  play(1.22, 1109, 0.014, 0.04, 1.7, 0.45);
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
