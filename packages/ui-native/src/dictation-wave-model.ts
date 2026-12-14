const WAVE_BAR_COUNT = 80;

const SPEECH_GAIN = 4.5;

export interface Wave {
  readonly first: number;
  readonly levels: readonly number[];
}

export const QUIET_WAVE: Wave = {
  first: 0,
  levels: Array.from({ length: WAVE_BAR_COUNT }, () => 0),
};

export function levelOfPower(decibels: number | undefined): number {
  if (decibels === undefined || !Number.isFinite(decibels)) return 0;

  return Math.min(1, 10 ** (decibels / 20) * SPEECH_GAIN);
}

export function pushedWave(wave: Wave, level: number): Wave {
  return { first: wave.first + 1, levels: [...wave.levels.slice(1), level] };
}

export function combinedDictationWords(draft: string, heard: string): string {
  const before = draft.trimEnd();

  return before === "" ? heard : `${before} ${heard}`;
}
