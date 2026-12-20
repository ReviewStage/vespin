export function score(context: BaseAudioContext) {
  const out = context.createGain();
  out.connect(context.destination);
  const now = context.currentTime;

  function tone(at: number, hz: number, level: number, attack: number, tail: number) {
    const start = now + at;
    const voice = context.createOscillator();
    const env = context.createGain();
    voice.frequency.value = hz;
    env.gain.setValueAtTime(0, start);
    env.gain.linearRampToValueAtTime(level, start + attack);
    env.gain.setTargetAtTime(0, start + attack, tail / 6);
    voice.connect(env).connect(out);
    voice.start(start);
    voice.stop(start + attack + tail);
  }

  tone(0.1, 220, 0.088, 1.16, 2.46);
  tone(0.1, 440, 0.015, 1.16, 2.12);
  tone(1.78, 329.63, 0.077, 0.18, 2.12);
  tone(1.78, 659.26, 0.012, 0.14, 1.6);

  return out;
}

export function sound() {
  const context = new AudioContext();
  const out = score(context);

  return () => {
    out.gain.setTargetAtTime(0, context.currentTime, 0.012);
    window.setTimeout(() => void context.close(), 90);
  };
}
