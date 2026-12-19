export const SEARCH_FIELD_STANDS = {
  OPEN: "open",
  BEHIND_BUTTON: "behind-button",
} as const;

export type SearchFieldStands = (typeof SEARCH_FIELD_STANDS)[keyof typeof SEARCH_FIELD_STANDS];

const ARRIVAL_FOCUS_RETRY_MS = 250;

const ARRIVAL_FOCUS_TRIES = 12;

export type FocusRetryTimer = (run: () => void, ms: number) => () => void;

export type SearchFieldCommands = {
  readonly setText: (text: string) => void;
  readonly focus: () => void;
};

export type HeldSearchField<Field extends SearchFieldCommands> = {
  current: Field | null;
  readonly focusOnce: () => void;
  readonly focusOnArrival: (after: FocusRetryTimer) => () => void;
  readonly focusLanded: () => void;
  readonly stand: (words: string, stands: SearchFieldStands) => string;
};

export function heldSearchField<Field extends SearchFieldCommands>(
  words: string,
): HeldSearchField<Field> {
  let held = words;
  let field: Field | null = null;
  let focusWaiting = false;
  let stood = false;
  let arrived = false;

  const focus = () => {
    if (field === null) {
      focusWaiting = true;

      return;
    }

    field.focus();
  };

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
    focusOnce: focus,
    focusOnArrival(after) {
      let tries = 0;
      let retry: (() => void) | undefined;

      const attempt = () => {
        retry = undefined;

        if (arrived) return;
        tries += 1;
        focus();

        if (!arrived && tries < ARRIVAL_FOCUS_TRIES) retry = after(attempt, ARRIVAL_FOCUS_RETRY_MS);
      };

      attempt();

      return () => {
        retry?.();
        retry = undefined;
      };
    },
    focusLanded() {
      arrived = true;
      focusWaiting = false;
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
