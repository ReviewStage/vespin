export type InPlace = (words: string, noticed: boolean) => boolean | void;

export interface HeldNote {
  readonly inPlace: InPlace;
  readonly hold: () => void;
  readonly letGo: () => void;
}

export function heldNote(setNote: (words: string) => void): HeldNote {
  let held = true;

  return {
    inPlace: (words) => {
      if (!held) return false;
      setNote(words);

      return true;
    },
    hold: () => {
      held = true;
    },
    letGo: () => {
      held = false;
    },
  };
}

export function saidInPlace(
  inPlace: InPlace | undefined,
  words: string,
  noticed: boolean,
): boolean {
  return inPlace !== undefined && inPlace(words, noticed) !== false;
}
