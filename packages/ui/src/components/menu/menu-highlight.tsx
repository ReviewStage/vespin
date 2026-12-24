import { useLayoutEffect, useRef, useState } from "react";
import { SCROLL_SIZE, ScrollArea } from "../scroll-area/scroll-area.js";

const ANY_ITEM = ':is([role="menuitem"], [role="menuitemcheckbox"])';

export const MENU_ITEM = `${ANY_ITEM}:not(:disabled, [aria-disabled="true"])`;

const STILL_LIT = `${MENU_ITEM}:is(:focus-visible, [data-popup-open])`;

const LIT = "data-lit";

interface Highlight {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
  readonly danger: boolean;
}

function highlightOf(item: HTMLElement): Highlight {
  return {
    left: item.offsetLeft,
    top: item.offsetTop,
    width: item.offsetWidth,
    height: item.offsetHeight,
    danger: item.dataset["danger"] === "true",
  };
}

function sameHighlight(one: Highlight | undefined, other: Highlight | undefined): boolean {
  if (one === undefined || other === undefined) return one === other;

  return (
    one.left === other.left &&
    one.top === other.top &&
    one.width === other.width &&
    one.height === other.height &&
    one.danger === other.danger
  );
}

export function MenuRows({ children }: { children: React.ReactNode }): React.JSX.Element {
  const rows = useRef<HTMLDivElement | null>(null);
  const lit = useRef<HTMLElement | null>(null);
  const [highlight, setHighlight] = useState<Highlight | undefined>(undefined);

  const light = (item: HTMLElement | null) => {
    lit.current?.removeAttribute(LIT);
    lit.current = item ?? rows.current?.querySelector<HTMLElement>(STILL_LIT) ?? null;
    lit.current?.setAttribute(LIT, "true");
    const next = lit.current === null ? undefined : highlightOf(lit.current);
    setHighlight((last) => (sameHighlight(last, next) ? last : next));
  };

  useLayoutEffect(() => {
    const item = lit.current;

    if (item === null) return;
    light(item.isConnected && item.matches(MENU_ITEM) ? item : null);
  });

  const itemAt = (target: EventTarget): HTMLElement | null => {
    const item = target instanceof Element ? target.closest<HTMLElement>(MENU_ITEM) : null;

    return item !== null && rows.current?.contains(item) === true ? item : null;
  };

  const betweenItems = (target: EventTarget): boolean =>
    target instanceof Element &&
    rows.current?.contains(target) === true &&
    target.closest(ANY_ITEM) === null;

  return (
    <ScrollArea size={SCROLL_SIZE.CONTENT}>
      <div
        ref={rows}
        role="none"
        className="relative isolate flex flex-col gap-px"
        onPointerMove={(event) => {
          if (event.pointerType === "touch") return;
          const item = itemAt(event.target);

          if (item === null ? !betweenItems(event.target) : item !== lit.current) light(item);
        }}
        onPointerLeave={() => light(null)}
        onFocus={(event) => {
          const item = itemAt(event.target);

          if (item?.matches(":focus-visible") === true) light(item);
        }}
        onBlur={(event) => {
          const pointed = event.currentTarget.matches(":hover");

          if (event.target === lit.current && !pointed) light(null);
        }}
      >
        {highlight === undefined ? null : (
          <span
            aria-hidden="true"
            className="ui-menu-highlight"
            data-danger={highlight.danger ? "true" : undefined}
            style={{
              width: highlight.width,
              height: highlight.height,
              translate: `${highlight.left}px ${highlight.top}px`,
            }}
          />
        )}
        {children}
      </div>
    </ScrollArea>
  );
}
