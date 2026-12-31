interface FocusDoors {
  readonly blur: () => void;
  readonly focus: () => void;
}

export interface LentFocus {
  readonly lend: (doors: FocusDoors) => () => void;
  readonly tells: (focused: boolean) => boolean;
}

export function lentFocus(): LentFocus {
  let held = false;
  let lent = false;

  return {
    lend: ({ blur, focus }) => {
      if (!held) return () => undefined;
      lent = true;
      blur();

      return focus;
    },
    tells: (focused) => {
      const quiet = lent;

      if (focused) lent = false;

      if (!quiet) held = focused;

      return !quiet;
    },
  };
}
