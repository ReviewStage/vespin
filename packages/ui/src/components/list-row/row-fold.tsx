import { type KeyboardEvent, type ReactNode, useState } from "react";
import { FoldChevronIcon } from "../../icons/lucide-glyphs.js";

export interface ListRowFold {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onOpenAll?: ((open: boolean) => void) | undefined;
  readonly label: string;
}

const TOGGLE =
  "z-1 grid cursor-press grid-cols-1 place-items-center rounded-control border-0 bg-transparent p-0 text-muted-foreground";

const FOLD_KEY_OPENS: ReadonlyMap<string, boolean> = new Map([
  ["ArrowRight", true],
  ["ArrowLeft", false],
]);

function foldAsked(fold: ListRowFold, open: boolean, every: boolean): void {
  if (every && fold.onOpenAll !== undefined) fold.onOpenAll(open);
  else fold.onOpenChange(open);
}

export function useRowFold(fold: ListRowFold | undefined) {
  const [held, setHeld] = useState(false);

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (fold === undefined) return;
    const asked = FOLD_KEY_OPENS.get(event.key);

    const every = event.altKey && fold.onOpenAll !== undefined;

    if (asked === undefined || (asked === fold.open && !every)) return;
    event.preventDefault();
    foldAsked(fold, asked, every);
  };

  const toggle = (place: string): ReactNode =>
    fold === undefined ? null : (
      <button
        type="button"
        className={`${place} ${TOGGLE}`}
        aria-label={fold.label}
        aria-expanded={fold.open}
        onClick={(event) => foldAsked(fold, !fold.open, event.altKey)}
        onFocus={(event) => setHeld(event.currentTarget.matches(":focus-visible"))}
        onBlur={() => setHeld(false)}
      >
        <span className="ui-disclosure-turn" data-open={fold.open}>
          <FoldChevronIcon />
        </span>
      </button>
    );

  return { held, onKeyDown, toggle };
}
