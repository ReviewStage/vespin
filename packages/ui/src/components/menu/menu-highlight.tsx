import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { cn } from "../../cn.js";

const HIGHLIGHT_TONE = {
  PLAIN: "plain",
  DANGER: "danger",
  CURRENT: "current",
} as const;

type HighlightTone = (typeof HIGHLIGHT_TONE)[keyof typeof HIGHLIGHT_TONE];

const TONE_CLASS = {
  [HIGHLIGHT_TONE.PLAIN]: "bg-muted",
  [HIGHLIGHT_TONE.DANGER]: "bg-danger-wash",
  [HIGHLIGHT_TONE.CURRENT]: "",
} as const satisfies Record<HighlightTone, string>;

const HIGHLIGHT =
  "ui-menu-highlight pointer-events-none absolute top-0 left-0 rounded-menu-row transition-transform duration-(--ui-duration-glide) ease-glide";

interface Highlight {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly tone: HighlightTone;
}

function toneOf(row: HTMLElement): HighlightTone {
  if (row.getAttribute("data-current") === "true") return HIGHLIGHT_TONE.CURRENT;

  return row.getAttribute("data-danger") === "true" ? HIGHLIGHT_TONE.DANGER : HIGHLIGHT_TONE.PLAIN;
}

function highlightOf(row: HTMLElement): Highlight {
  return {
    x: row.offsetLeft,
    y: row.offsetTop,
    width: row.offsetWidth,
    height: row.offsetHeight,
    tone: toneOf(row),
  };
}

function sameHighlight(one: Highlight | undefined, other: Highlight | undefined): boolean {
  if (one === undefined || other === undefined) return one === other;

  return (
    one.x === other.x &&
    one.y === other.y &&
    one.width === other.width &&
    one.height === other.height &&
    one.tone === other.tone
  );
}

function onItsWay(list: HTMLElement): boolean {
  if (!list.matches(":hover")) return false;

  if (list.querySelector('.ui-menu-item:hover:not(:disabled, [aria-disabled="true"])') !== null) {
    return true;
  }

  const over = [...list.children].find((child) => child.matches(":hover"));

  return over === undefined || over.matches("hr");
}

function litRow(list: HTMLElement): HTMLElement | undefined {
  const focused = document.activeElement;

  if (
    focused instanceof HTMLElement &&
    focused.matches(".ui-menu-item:is(:focus-visible, :hover)") &&
    list.contains(focused)
  ) {
    return focused;
  }

  return list.querySelector<HTMLElement>('.ui-menu-item[aria-expanded="true"]') ?? undefined;
}

export function HighlightedRows({
  hintBeforeEnd,
  children,
}: {
  hintBeforeEnd: boolean;
  children: React.ReactNode;
}): React.JSX.Element {
  const list = useRef<HTMLDivElement | null>(null);
  const row = useRef<HTMLElement | undefined>(undefined);
  const [highlight, setHighlight] = useState<Highlight | undefined>(undefined);

  const draw = useCallback(() => {
    const next = row.current?.isConnected === true ? highlightOf(row.current) : undefined;
    setHighlight((last) => (sameHighlight(last, next) ? last : next));
  }, []);

  const follow = () => {
    if (list.current === null) return;
    const next = litRow(list.current);

    if (next === undefined && onItsWay(list.current)) return;
    row.current = next;
    draw();
  };

  useLayoutEffect(draw);

  return (
    <div
      ref={list}
      role="none"
      className="ui-menu-rows relative flex flex-col gap-px"
      data-hint-before-end={hintBeforeEnd ? "true" : undefined}
      onFocus={follow}
      onBlur={(event) => {
        const next = event.relatedTarget;

        if (!(next instanceof Node) || list.current?.contains(next) !== true) follow();
      }}
      onMouseMove={follow}
      onMouseLeave={follow}
    >
      {highlight === undefined ? null : (
        <span
          aria-hidden="true"
          className={cn(HIGHLIGHT, TONE_CLASS[highlight.tone])}
          style={{
            width: highlight.width,
            height: highlight.height,
            transform: `translate(${highlight.x}px, ${highlight.y}px)`,
          }}
        />
      )}
      {children}
    </div>
  );
}
