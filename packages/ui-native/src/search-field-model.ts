// search-field-model.ts -- a list's search words held against the system's search field, which is built anew, empty, each time the list stands again: after a layout swap, and after resting under pages pushed over it.

/** Where a list's field stands in a compact bar: open under the title, or behind the bar's round search button. */
export const SEARCH_FIELD_STANDS = {
  OPEN: "open",
  BEHIND_BUTTON: "behind-button",
} as const;

export type SearchFieldStands = (typeof SEARCH_FIELD_STANDS)[keyof typeof SEARCH_FIELD_STANDS];

/** What the list asks of the system's field: two of the commands react-native-screens' search bar takes. */
export type SearchFieldCommands = {
  readonly setText: (text: string) => void;
  readonly focus: () => void;
};

/**
 * The ref a list hands the Stack's search field, holding the words the next
 * field to attach is told, and a focus asked before one stands.
 */
export type HeldSearchField<Field extends SearchFieldCommands> = {
  current: Field | null;
  /** Focuses the field, or the next to attach where none stands yet. */
  readonly focusOnce: () => void;
  /**
   * Says the list's screen stands, with the words it holds and where its
   * field stands; answers the words it keeps.
   */
  readonly stand: (words: string, stands: SearchFieldStands) => string;
};

/**
 * A ref that tells the field it is handed the words held for it, once, so
 * nothing typed after is overwritten, and focuses it as it attaches where a
 * focus was asked before it did. It is told again each time the list
 * stands again after resting, since the system's field the list stood
 * before was taken down with it and the one built in its place is empty.
 * Note that a field behind the bar's button never shows the words it is
 * told, so a list whose field stands there drops its words as it stands
 * again rather than stand filtered under an empty field, with nothing to
 * clear its words by, and its full list shows; an open field shows them,
 * so it is told them and they are kept.
 */
export function heldSearchField<Field extends SearchFieldCommands>(
  words: string,
): HeldSearchField<Field> {
  let held = words;
  let field: Field | null = null;
  let focusWaiting = false;
  let stood = false;

  return {
    get current() {
      return field;
    },
    set current(next) {
      field = next;

      if (next === null) return;

      if (held !== "") {
        next.setText(held);
        held = "";
      }

      if (focusWaiting) {
        focusWaiting = false;
        next.focus();
      }
    },
    focusOnce() {
      if (field === null) {
        focusWaiting = true;

        return;
      }

      field.focus();
    },
    stand(standing, stands) {
      const again = stood;
      stood = true;

      // Note that the list's first stand keeps the words it was made with, which its first field is told as it attaches.
      if (!again) return standing;

      const kept = stands === SEARCH_FIELD_STANDS.OPEN ? standing : "";
      held = kept;

      return kept;
    },
  };
}
