/**
 * refusal-place.ts -- whether a refused write is said in place, beside the screen it came from, or in the app's failure notice once that screen is gone.
 *
 * A screen that says its refusals beside itself, as a sheet's note does,
 * holds them only while it stands: a refusal that lands after it closed,
 * as a Manager rename refused after its settings sheet's Done, goes to the
 * notice (`useWrite`), never into a note nobody sees.
 */

/** Says a refusal in place where a screen still holds it, answering false where none does. */
export type InPlace = (words: string, noticed: boolean) => boolean | void;

/** A screen's note as a write's in-place sayer, until the screen lets it go. */
export interface HeldNote {
  readonly inPlace: InPlace;
  /** The screen stands again, its note held. */
  readonly hold: () => void;
  /** The screen is gone, so a refusal landing later is said in the notice. */
  readonly letGo: () => void;
}

/** `setNote` as a write's in-place sayer, held from the start. */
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

/** Whether `inPlace` said the refusal, so the notice need not. */
export function saidInPlace(
  inPlace: InPlace | undefined,
  words: string,
  noticed: boolean,
): boolean {
  return inPlace !== undefined && inPlace(words, noticed) !== false;
}
