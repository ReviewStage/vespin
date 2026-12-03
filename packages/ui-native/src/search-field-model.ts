export const SEARCH_FIELD_STANDS = {
  OPEN: "open",
  BEHIND_BUTTON: "behind-button",
} as const;

export type SearchFieldStands = (typeof SEARCH_FIELD_STANDS)[keyof typeof SEARCH_FIELD_STANDS];

export type SearchFieldCommands = {
  readonly setText: (text: string) => void;
  readonly focus: () => void;
};

export type HeldSearchField<Field extends SearchFieldCommands> = {
  current: Field | null;
  readonly focusOnce: () => void;
  readonly stand: (words: string, stands: SearchFieldStands) => string;
};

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

      if (!again) return standing;

      const kept = stands === SEARCH_FIELD_STANDS.OPEN ? standing : "";
      held = kept;

      return kept;
    },
  };
}
