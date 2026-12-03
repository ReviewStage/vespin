export const WAVEFORM_FLOOR = 0.08;

export function waveformPeaks(channels: readonly Float32Array[], bars: number): readonly number[] {
  const length = Math.max(0, ...channels.map((channel) => channel.length));
  const peaks: number[] = [];

  for (let bar = 0; bar < bars; bar += 1) {
    const from = Math.floor((bar * length) / bars);
    const to = Math.max(from + 1, Math.floor(((bar + 1) * length) / bars));
    let peak = 0;

    for (const channel of channels) {
      for (let at = from; at < Math.min(to, channel.length); at += 1) {
        peak = Math.max(peak, Math.abs(channel[at] ?? 0));
      }
    }

    peaks.push(peak);
  }

  const loudest = Math.max(0, ...peaks);

  return peaks.map((peak) =>
    loudest === 0 ? WAVEFORM_FLOOR : Math.max(WAVEFORM_FLOOR, peak / loudest),
  );
}
