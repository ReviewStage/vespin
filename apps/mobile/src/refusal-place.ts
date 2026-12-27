import type { WriteFailure } from "@repo/features/shown-failure";

export interface InPlaceFailure<Answer = unknown> extends WriteFailure {
  readonly answer?: Answer | undefined;
}

export type InPlace<Answer = unknown> = (
  words: string,
  noticed: boolean,
  failure: InPlaceFailure<Answer>,
) => boolean | void;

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

export function saidInPlace<Answer>(
  inPlace: InPlace<Answer> | undefined,
  words: string,
  noticed: boolean,
  failure: InPlaceFailure<Answer>,
): boolean {
  return inPlace !== undefined && inPlace(words, noticed, failure) !== false;
}
