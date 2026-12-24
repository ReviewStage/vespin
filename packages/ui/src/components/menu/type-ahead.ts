import { useCallback, useRef } from "react";
import { isComposingKey } from "../../composing-key.js";

const TYPING_REST_MS = 750;

interface Typed {
  readonly text: string;
  readonly at: number;
}

const NOTHING_TYPED: Typed = { text: "", at: Number.NEGATIVE_INFINITY };

function nameOf(item: HTMLElement): string {
  return (item.querySelector(".ui-menu-item-label") ?? item).textContent.trim().toLowerCase();
}

export function useTypeAhead(
  itemsOf: (list: HTMLElement) => readonly HTMLElement[],
): (event: React.KeyboardEvent<HTMLElement>) => void {
  const typed = useRef(NOTHING_TYPED);

  return useCallback(
    (event) => {
      if (event.defaultPrevented || event.key.length !== 1 || isComposingKey(event)) return;

      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const now = Date.now();
      const before = now - typed.current.at < TYPING_REST_MS ? typed.current.text : "";

      if (event.key === " " && before === "") return;
      event.preventDefault();
      const text = before + event.key.toLowerCase();
      typed.current = { text, at: now };

      const repeated = [...text].every((letter) => letter === text[0]);
      const sought = repeated ? text.slice(0, 1) : text;
      const items = itemsOf(event.currentTarget);
      const focused = document.activeElement;
      const at = focused instanceof HTMLElement ? items.indexOf(focused) : -1;
      const from = sought.length === 1 ? at + 1 : Math.max(at, 0);

      [...items.slice(from), ...items.slice(0, from)]
        .find((item) => nameOf(item).startsWith(sought))
        ?.focus();
    },
    [itemsOf],
  );
}
