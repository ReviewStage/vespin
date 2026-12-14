import { cssCustomProperties, DocumentOutline, motionHeld, type OutlineHeading } from "@repo/ui";
import { land } from "@repo/ui/landed";
import { MARKDOWN_CLASS } from "@repo/ui/markdown-class";
import { NO_OUTLINE_HEADING, outlineCurrentAt } from "@repo/ui/outline-current";
import { type RefObject, useEffect, useState, useSyncExternalStore } from "react";
import { outlineEdge } from "./outline-edge.js";

interface OutlineState {
  readonly headings: readonly OutlineHeading[];
  readonly current: string | undefined;
  readonly shown: boolean;
  readonly edge: number;
}

export interface DescriptionOutlineDoor {
  readonly state: () => OutlineState;
  readonly listen: (heard: () => void) => () => void;
  readonly jump: (key: string) => void;
  readonly set: (next: OutlineState) => void;
  readonly answer: (jump: ((key: string) => void) | undefined) => void;
}

const OUTLINE_LABEL = "Outline";

const NO_OUTLINE: OutlineState = {
  headings: [],
  current: undefined,
  shown: false,
  edge: 0,
};

const HEADING_SELECTOR = `:is(.description-unit, .description-document-text) > .${MARKDOWN_CLASS.HEADING}`;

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
    left.shown === right.shown &&
    left.edge === right.edge &&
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
        shown: box.clientWidth > 0,
        edge: box.offsetWidth - box.clientWidth,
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

const NO_DOOR_LISTEN = () => () => undefined;

const NOT_OUTLINED = () => false;

function outlinedOf(state: OutlineState): boolean {
  return state.shown && state.headings.length > 0;
}

export function useDescriptionOutlined(door: DescriptionOutlineDoor | undefined): boolean {
  const outlined = door === undefined ? NOT_OUTLINED : () => outlinedOf(door.state());

  return useSyncExternalStore(door?.listen ?? NO_DOOR_LISTEN, outlined, outlined);
}

export function DescriptionOutline({
  door,
}: {
  door: DescriptionOutlineDoor;
}): React.JSX.Element | null {
  const state = useOutlineState(door);
  const { headings, current } = state;

  if (!outlinedOf(state)) return null;

  return (
    <div
      className="description-outline"
      style={cssCustomProperties({ "--description-outline-edge": outlineEdge(state.edge) })}
    >
      <DocumentOutline
        headings={headings}
        current={current}
        label={OUTLINE_LABEL}
        onJump={door.jump}
      />
    </div>
  );
}
