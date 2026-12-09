import {
  cssCustomProperties,
  DocumentOutline,
  DocumentOutlineButton,
  motionHeld,
  type OutlineHeading,
  usePlaceKept,
} from "@repo/ui";
import { land } from "@repo/ui/landed";
import { MARKDOWN_CLASS } from "@repo/ui/markdown-class";
import { NO_OUTLINE_HEADING, outlineCurrentAt } from "@repo/ui/outline-current";
import { type RefObject, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { PANEL_SCROLL } from "../places/scroll-kept.js";
import { keptFlag, keptKey, useKept } from "../use-kept.js";

const OUTLINE_ROOM = {
  NONE: "none",
  MARGIN: "margin",
  BUTTON: "button",
} as const;

type OutlineRoom = (typeof OUTLINE_ROOM)[keyof typeof OUTLINE_ROOM];

interface OutlineState {
  readonly headings: readonly OutlineHeading[];
  readonly current: string | undefined;
  readonly room: OutlineRoom;
  readonly width: number;
}

export interface DescriptionOutlineDoor {
  readonly state: () => OutlineState;
  readonly listen: (heard: () => void) => () => void;
  readonly jump: (key: string) => void;
  readonly set: (next: OutlineState) => void;
  readonly answer: (jump: ((key: string) => void) | undefined) => void;
}

const OUTLINE_LABEL = "Sections";

const NO_OUTLINE: OutlineState = {
  headings: [],
  current: undefined,
  room: OUTLINE_ROOM.NONE,
  width: 0,
};

const HEADING_SELECTOR = `:is(.description-unit, .description-document-text) > .${MARKDOWN_CLASS.HEADING}`;

const OUTLINE_FOLDED = keptKey("app.descriptionOutlineFolded", keptFlag);

const OUTLINE_SPACE = {
  INSET: 16,
  GAP: 24,
  LEAST: 120,
  MOST: 240,
} as const;

const CURRENT_LINE = 0.3;

const END_SLACK = 2;

const LANDING_WAIT = 700;

const SCROLL_QUIET = 150;

const REVEAL_MARGIN = 16;

const RELEASES = ["wheel", "touchstart", "pointerdown", "keydown"] as const;

function createOutlineDoor(): DescriptionOutlineDoor {
  let state = NO_OUTLINE;
  let jumper: ((key: string) => void) | undefined;
  const listeners = new Set<() => void>();

  return {
    state: () => state,
    listen: (heard) => {
      listeners.add(heard);

      return () => listeners.delete(heard);
    },
    jump: (key) => jumper?.(key),
    set: (next) => {
      if (sameState(state, next)) return;
      state = next;

      for (const heard of listeners) heard();
    },
    answer: (jump) => {
      jumper = jump;
    },
  };
}

function sameHeadings(left: readonly OutlineHeading[], right: readonly OutlineHeading[]): boolean {
  return (
    left.length === right.length &&
    left.every(
      (heading, at) => heading.words === right[at]?.words && heading.level === right[at]?.level,
    )
  );
}

function sameState(left: OutlineState, right: OutlineState): boolean {
  return (
    left.current === right.current &&
    left.room === right.room &&
    left.width === right.width &&
    sameHeadings(left.headings, right.headings)
  );
}

function headingElements(column: HTMLElement): readonly HTMLElement[] {
  return [...column.querySelectorAll<HTMLElement>(HEADING_SELECTOR)].filter(
    (element) => element.textContent?.trim() !== "" && element.getClientRects().length > 0,
  );
}

function headingsOf(elements: readonly HTMLElement[]): readonly OutlineHeading[] {
  return elements.map((element, at) => ({
    key: String(at),
    words: element.textContent?.trim() ?? "",
    level: Number(element.dataset.level),
  }));
}

function roomOf(scroller: HTMLElement, column: HTMLElement): Pick<OutlineState, "room" | "width"> {
  const margin = column.getBoundingClientRect().left - scroller.getBoundingClientRect().left;
  const width = Math.min(OUTLINE_SPACE.MOST, margin - OUTLINE_SPACE.INSET - OUTLINE_SPACE.GAP);

  if (scroller.clientWidth === 0) return { room: OUTLINE_ROOM.NONE, width: 0 };

  return width >= OUTLINE_SPACE.LEAST
    ? { room: OUTLINE_ROOM.MARGIN, width: Math.floor(width) }
    : { room: OUTLINE_ROOM.BUTTON, width: 0 };
}

function currentOf(scroller: HTMLElement, elements: readonly HTMLElement[]): number {
  const box = scroller.getBoundingClientRect();

  return outlineCurrentAt(
    elements.map((element) => element.getBoundingClientRect().top),
    {
      line: box.top + box.height * CURRENT_LINE,
      bottom: box.bottom,
      atEnd: scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - END_SLACK,
    },
  );
}

function landAfterScroll(
  scroller: HTMLElement,
  element: HTMLElement,
  landed: () => void,
): () => void {
  let waiting = true;

  const stop = () => {
    waiting = false;
    scroller.removeEventListener("scrollend", light);
    scroller.removeEventListener("scroll", wait);
    window.clearTimeout(timer);
  };

  const light = () => {
    if (!waiting) return;
    stop();
    land(element);
    landed();
  };

  let timer = window.setTimeout(light, LANDING_WAIT);

  const wait = () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(light, SCROLL_QUIET);
  };

  scroller.addEventListener("scrollend", light);
  scroller.addEventListener("scroll", wait, { passive: true });

  return stop;
}

export function revealMargin(scroller: HTMLElement): number {
  const padding = Number.parseFloat(getComputedStyle(scroller).scrollPaddingTop);

  return Number.isNaN(padding) ? REVEAL_MARGIN : Math.max(padding, REVEAL_MARGIN);
}

export function useDescriptionOutlineDoor(): DescriptionOutlineDoor {
  const [door] = useState(createOutlineDoor);

  return door;
}

export function useDescriptionOutline(
  door: DescriptionOutlineDoor | undefined,
  scroller: RefObject<HTMLElement | null>,
  column: RefObject<HTMLElement | null>,
  taskId: string,
): void {
  useEffect(() => {
    const box = scroller.current;
    const body = column.current;

    if (door === undefined || box === null || body === null) return;
    let elements: readonly HTMLElement[] = [];
    let held: number | undefined;
    let settled = false;
    let frame = 0;
    let stopLanding: () => void = () => undefined;

    const read = () => {
      frame = 0;
      elements = headingElements(body);
      const at = held ?? currentOf(box, elements);

      door.set({
        headings: headingsOf(elements),
        current: at === NO_OUTLINE_HEADING ? undefined : String(at),
        ...roomOf(box, body),
      });
    };

    const soon = () => {
      if (frame === 0) frame = requestAnimationFrame(read);
    };

    const release = () => {
      if (held === undefined) return;
      held = undefined;
      soon();
    };

    const scrolled = () => {
      if (settled) release();
      soon();
    };

    door.answer((key) => {
      const at = Number(key);
      const element = elements[at];

      if (element === undefined) return;

      const top =
        box.scrollTop +
        element.getBoundingClientRect().top -
        box.getBoundingClientRect().top -
        revealMargin(box);

      stopLanding();
      held = at;
      settled = false;
      box.scrollTo({ top, behavior: motionHeld() ? "auto" : "smooth" });
      stopLanding = landAfterScroll(box, element, () => {
        settled = true;
      });
      read();
    });

    const changed = new MutationObserver(soon);
    changed.observe(body, { childList: true, subtree: true, characterData: true });
    const sized = new ResizeObserver(soon);
    sized.observe(box);
    sized.observe(body);
    box.addEventListener("scroll", scrolled, { passive: true });

    for (const kind of RELEASES) box.addEventListener(kind, release, { passive: true });
    read();

    return () => {
      cancelAnimationFrame(frame);
      stopLanding();
      changed.disconnect();
      sized.disconnect();
      box.removeEventListener("scroll", scrolled);

      for (const kind of RELEASES) box.removeEventListener(kind, release);
      door.answer(undefined);
      door.set(NO_OUTLINE);
    };
  }, [door, scroller, column, taskId]);
}

function useOutlineState(door: DescriptionOutlineDoor): OutlineState {
  return useSyncExternalStore(door.listen, door.state, door.state);
}

function OutlineMarginScroll({
  documentId,
  width,
  children,
}: {
  documentId: string;
  width: number;
  children: React.ReactNode;
}): React.JSX.Element {
  const scroller = useRef<HTMLDivElement>(null);
  usePlaceKept(scroller, PANEL_SCROLL.OUTLINE, documentId);

  return (
    <div
      ref={scroller}
      className="description-outline"
      style={cssCustomProperties({ "--description-outline-width": `${width}px` })}
    >
      {children}
    </div>
  );
}

export function DescriptionOutlineMargin({
  door,
  documentId,
}: {
  door: DescriptionOutlineDoor;
  documentId: string;
}): React.JSX.Element | null {
  const { headings, current, room, width } = useOutlineState(door);
  const [folded, fold] = useKept(OUTLINE_FOLDED, false);

  if (room !== OUTLINE_ROOM.MARGIN || headings.length === 0) return null;

  return (
    <OutlineMarginScroll documentId={documentId} width={width}>
      <DocumentOutline
        headings={headings}
        current={current}
        label={OUTLINE_LABEL}
        fold={{ open: !folded, onOpenChange: (open) => fold(!open) }}
        onJump={door.jump}
      />
    </OutlineMarginScroll>
  );
}

export function DescriptionOutlineButton({
  door,
}: {
  door: DescriptionOutlineDoor;
}): React.JSX.Element | null {
  const { headings, current, room } = useOutlineState(door);

  if (room !== OUTLINE_ROOM.BUTTON || headings.length === 0) return null;

  return (
    <DocumentOutlineButton
      headings={headings}
      current={current}
      label={OUTLINE_LABEL}
      onJump={door.jump}
    />
  );
}
