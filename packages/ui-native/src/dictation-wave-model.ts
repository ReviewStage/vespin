const SPEECH_GAIN = 4.5;

export const WAVE_SAMPLE_MS = 100;

export function levelOfPower(decibels: number | undefined): number {
  if (decibels === undefined || !Number.isFinite(decibels)) return 0;

  return Math.min(1, 10 ** (decibels / 20) * SPEECH_GAIN);
}

export function combinedDictationWords(draft: string, heard: string): string {
  const before = draft.trimEnd();

  return before === "" ? heard : `${before} ${heard}`;
}
