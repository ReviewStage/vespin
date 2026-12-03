import {
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { ArrowDownIcon, ArrowUpIcon } from "../../icons/lucide-glyphs.js";
import {
  BUTTON_CORNERS,
  BUTTON_SIZE,
  BUTTON_VARIANT,
  Button,
  IconButton,
} from "../button/button.js";
import { Tooltip } from "../tooltip/hint.js";

const PLACE_KEY_SELECTOR = '[data-place-key], [data-run-anchor="start"] > [data-row-key]';

function placeKeyOf(place: HTMLElement): string | undefined {
  return place.dataset.placeKey ?? place.dataset.rowKey;
}

const AT_TOP = 1;

const DRIFT = 0.5;

const READER_MOVES = ["wheel", "touchstart", "keydown", "pointerdown"] as const;

const SEEK_MS = 1000;

function newWords(count: number, more = false): string {
  return more ? `${count}+ new` : `${count} new`;
}

function showLabel(count: number): string {
  return `Scroll up to ${count} new`;
}

/** The pill's words where it names the thread it goes to first. */
function aboutWords(words: string, subject: string | undefined): string {
  return subject === undefined ? words : `${words} · ${subject}`;
}

const PART_SELECTOR = "[data-place-part], [data-message-id]";

const NEW_RULE_SELECTOR = ".ui-new-messages-rule";

function partKeyOf(part: HTMLElement): string | undefined {
  return part.dataset.placePart ?? part.dataset.messageId;
}

interface HeldPart {
  readonly key: string;
  readonly offset: number;
}

interface Held {
  readonly key: string;
  readonly offset: number;
  readonly part?: HeldPart | undefined;
}

export interface NewAbove {
  readonly count: number;
  readonly onShow: () => void;
}

export interface KeptPlace {
  readonly held: Held | undefined;
  readonly top: number;
}

export interface PlaceKeeping {
  readonly from: KeptPlace | undefined;
  readonly onKeep: (place: KeptPlace) => void;
}

function placesIn(box: HTMLElement): HTMLElement[] {
  return [...box.querySelectorAll<HTMLElement>(PLACE_KEY_SELECTOR)];
}

function partAt(place: HTMLElement, top: number): HeldPart | undefined {
  for (const part of place.querySelectorAll<HTMLElement>(PART_SELECTOR)) {
    const { top: partTop, bottom } = part.getBoundingClientRect();
    const key = partKeyOf(part);

    if (bottom > top && key !== undefined) return { key, offset: partTop - top };
  }

  return undefined;
}

function partIn(place: HTMLElement, key: string): HTMLElement | undefined {
  return [...place.querySelectorAll<HTMLElement>(PART_SELECTOR)].find(
    (part) => partKeyOf(part) === key,
  );
}

function heldAt(box: HTMLElement): Held | undefined {
  const places = placesIn(box);
  const top = box.getBoundingClientRect().top;
  let low = 0;
  let high = places.length;

  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    const place = places[middle];

    if (place !== undefined && place.getBoundingClientRect().bottom > top) high = middle;
    else low = middle + 1;
  }

  const place = places[low];
  const key = place === undefined ? undefined : placeKeyOf(place);

  if (place === undefined || key === undefined) return undefined;
  const offset = place.getBoundingClientRect().top - top;

  return { key, offset, part: offset < 0 ? partAt(place, top) : undefined };
}

function keysBefore(keys: readonly string[], key: string): readonly string[] {
  const at = keys.indexOf(key);

  return at < 0 ? [] : keys.slice(0, at);
}

export function useNewAbove({
  scroller,
  keys,
  narrowing,
  holding,
  keeping,
}: {
  scroller: RefObject<HTMLElement | null>;
  keys: readonly string[];
  narrowing: unknown;
  holding?: RefObject<boolean> | undefined;
  keeping?: PlaceKeeping | undefined;
}): NewAbove {
  const held = useRef<Held | undefined>(undefined);
  const heard = useRef<ResizeObserver | undefined>(undefined);
  const before = useRef({ keys, narrowing });
  const stood = useRef<KeptPlace | undefined>(undefined);
  const seeking = useRef(false);
  const seekEnd = useRef<number | undefined>(undefined);
  const onKeep = useRef(keeping?.onKeep);
  const [counted, setCounted] = useState<ReadonlySet<string>>(() => new Set());
  const from = keeping?.from;

  useLayoutEffect(() => {
    onKeep.current = keeping?.onKeep;
  });

  const keepPlace = useCallback(() => {
    const box = scroller.current;
    const at = held.current;

    if (box === null || at === undefined || holding?.current === true) return;

    const place = placesIn(box).find((each) => placeKeyOf(each) === at.key);

    if (place === undefined) {
      held.current = heldAt(box);

      return;
    }

    const top = box.getBoundingClientRect().top;
    const part = at.part === undefined ? undefined : partIn(place, at.part.key);

    const drift =
      part === undefined || at.part === undefined
        ? place.getBoundingClientRect().top - top - at.offset
        : part.getBoundingClientRect().top - top - at.part.offset;

    if (Math.abs(drift) >= DRIFT) box.scrollTop += drift;
  }, [scroller, holding]);

  const keeps = keeping !== undefined;

  // Note that a place is sought only a moment, so a scroll no press made, such as a screen reader's, is the reader's own again soon after.
  const seek = useCallback((on: boolean) => {
    seeking.current = on;
    window.clearTimeout(seekEnd.current);

    if (on) {
      seekEnd.current = window.setTimeout(() => {
        seeking.current = false;
      }, SEEK_MS);
    }
  }, []);

  // Note that a list keeping its place seeks it again as it is shown after it was hidden, because its cards may have drawn other heights meanwhile.
  useLayoutEffect(() => {
    if (!keeps) return;
    seek(held.current !== undefined);
    keepPlace();
  }, [keeps, keepPlace, seek]);

  useEffect(() => {
    const box = scroller.current;
    const content = box?.firstElementChild;

    if (box === null || box === undefined) return undefined;

    box.style.overflowAnchor = "none";

    const read = () => {
      // Note that a place sought is held until the reader moves the list themselves, because a list still drawing its cards stops a scroll short of it, and the router's own restore scrolls it by pixels.
      if (seeking.current) {
        keepPlace();

        return;
      }

      if (box.scrollTop < AT_TOP) {
        held.current = undefined;
        setCounted((was) => (was.size === 0 ? was : new Set()));
      } else {
        held.current = heldAt(box);
      }

      // Note that a list drawn hidden has no place to keep, and would keep its top over the reader's.
      if (box.getClientRects().length > 0) {
        onKeep.current?.({ held: held.current, top: box.scrollTop });
      }
    };

    const letGo = () => {
      seeking.current = false;
    };

    read();
    box.addEventListener("scroll", read, { passive: true });

    for (const kind of READER_MOVES) {
      document.addEventListener(kind, letGo, { capture: true, passive: true });
    }

    const sizes = new ResizeObserver(keepPlace);
    heard.current = sizes;
    sizes.observe(box, { box: "border-box" });

    if (content !== null && content !== undefined) sizes.observe(content, { box: "border-box" });

    for (const place of placesIn(box)) sizes.observe(place, { box: "border-box" });

    return () => {
      sizes.disconnect();
      heard.current = undefined;
      box.removeEventListener("scroll", read);

      for (const kind of READER_MOVES) document.removeEventListener(kind, letGo, { capture: true });
    };
  }, [scroller, keepPlace]);

  useLayoutEffect(() => {
    const was = before.current;
    before.current = { keys, narrowing };

    if (was.keys === keys && was.narrowing === narrowing) return;

    const at = held.current;
    const listed = new Set(keys);

    if (was.narrowing !== narrowing) {
      setCounted((count) => (count.size === 0 ? count : new Set()));
    } else if (at !== undefined) {
      const named = was.keys.includes(at.key) || keys.includes(at.key);
      const stood = new Set(named ? keysBefore(was.keys, at.key) : was.keys);
      const landed = (named ? keysBefore(keys, at.key) : keys).filter((key) => !stood.has(key));

      setCounted((count) => {
        const kept = [...count].filter((key) => listed.has(key));

        return landed.length === 0 && kept.length === count.size
          ? count
          : new Set([...kept, ...landed]);
      });
    }

    keepPlace();

    const box = scroller.current;

    if (box !== null)
      for (const place of placesIn(box)) heard.current?.observe(place, { box: "border-box" });
  }, [keys, narrowing, keepPlace, scroller]);

  // Note that a kept place whose card has gone stands the reader as far down as they were instead.
  useLayoutEffect(() => {
    const box = scroller.current;

    if (box === null || from === undefined || stood.current === from) return;
    stood.current = from;
    const place = from.held;

    if (place === undefined || !placesIn(box).some((each) => placeKeyOf(each) === place.key)) {
      seek(false);
      held.current = undefined;
      box.scrollTop = from.top;

      return;
    }

    held.current = place;
    seek(true);
    keepPlace();
  }, [from, scroller, keepPlace, seek]);

  const onShow = useCallback(() => {
    const box = scroller.current;
    held.current = undefined;
    setCounted(new Set());

    if (box !== null) box.scrollTop = 0;
  }, [scroller]);

  return { count: counted.size, onShow };
}

/** The changed places out of view, the nearest first, each way, and what moves the list to one. */
export interface ChangedAround {
  readonly above: readonly string[];
  readonly below: readonly string[];
  /** Stands the list on the place `key` names, seeking it as the list draws it: on its New line where it draws one, else on its top. */
  readonly onShow: (key: string) => void;
}

const NO_CHANGED: readonly string[] = [];

/** How far into the view a place's mark must stand to be seen, so one whose edge alone shows still counts as out of view. */
const SEEN_INSET = 24;

/** How many frames a move to a place seeks it again, as places above it draw their own heights. */
const SHOW_SEEKS = 6;

const SHOW_SEEK_MS = 120;

function sameKeys(one: readonly string[], other: readonly string[]): boolean {
  return one.length === other.length && one.every((key, at) => key === other[at]);
}

function placeOf(box: HTMLElement, key: string): HTMLElement | undefined {
  return placesIn(box).find((each) => placeKeyOf(each) === key);
}

/** Where a place is marked for the reader: its New line where it draws one, else its top. */
function markOf(place: HTMLElement): number {
  return (place.querySelector<HTMLElement>(NEW_RULE_SELECTOR) ?? place).getBoundingClientRect().top;
}

/** How far to scroll `box` to stand the reader on `place`: its New line at the view's middle, unless the place's head could show with the line still in view, where the head stands at the top. */
function showDelta(box: HTMLElement, place: HTMLElement): number {
  const frame = box.getBoundingClientRect();
  const head = place.getBoundingClientRect().top - frame.top - SEEN_INSET;
  const rule = place.querySelector<HTMLElement>(NEW_RULE_SELECTOR);

  if (rule === null) return head;
  const line = rule.getBoundingClientRect().top - frame.top;
  const middle = line - frame.height / 2;

  return line - head < frame.height - SEEN_INSET * 2 ? Math.min(head, middle) : middle;
}

/**
 * Which of `changed`, places of a list in `scroller` that something new
 * landed on, stand out of view above it and below it, the nearest first,
 * as the reader scrolls and the list draws. A changed place is seen once
 * its mark, its New line or else its top, stands in view, and told to
 * `onSeen`, so the reader's own look settles it; a long place whose lower
 * edge alone shows is still above. A changed place the list has yet to
 * draw is the caller's to count: it stands below all it draws.
 */
export function useChangedAround({
  scroller,
  changed,
  onSeen,
}: {
  scroller: RefObject<HTMLElement | null>;
  changed: readonly string[];
  onSeen: (key: string) => void;
}): ChangedAround {
  const [around, setAround] = useState<{
    readonly above: readonly string[];
    readonly below: readonly string[];
  }>({ above: NO_CHANGED, below: NO_CHANGED });

  const seen = useRef(onSeen);
  const seeking = useRef<number | undefined>(undefined);

  useLayoutEffect(() => {
    seen.current = onSeen;
  });

  const measure = useCallback(() => {
    const box = scroller.current;

    if (box === null) return;
    const { top, bottom } = box.getBoundingClientRect();
    const above: { key: string; at: number }[] = [];
    const below: { key: string; at: number }[] = [];

    for (const key of changed) {
      const place = placeOf(box, key);

      if (place === undefined) continue;
      const at = markOf(place);

      if (at < top + SEEN_INSET) above.push({ key, at });
      else if (at > bottom - SEEN_INSET) below.push({ key, at });
      else seen.current(key);
    }

    const next = {
      above: above.toSorted((a, b) => b.at - a.at).map((each) => each.key),
      below: below.toSorted((a, b) => a.at - b.at).map((each) => each.key),
    };

    setAround((was) =>
      sameKeys(was.above, next.above) && sameKeys(was.below, next.below) ? was : next,
    );
  }, [scroller, changed]);

  useLayoutEffect(measure);

  // Note that a place growing as it draws moves every place below it with no scroll, so the content's size is heard as well as the scroller's.
  useEffect(() => {
    const box = scroller.current;
    const content = box?.firstElementChild;

    if (box === null || box === undefined || changed.length === 0) return undefined;
    box.addEventListener("scroll", measure, { passive: true });
    const sizes = new ResizeObserver(measure);
    sizes.observe(box, { box: "border-box" });

    if (content !== null && content !== undefined) sizes.observe(content, { box: "border-box" });

    return () => {
      box.removeEventListener("scroll", measure);
      sizes.disconnect();
    };
  }, [scroller, changed, measure]);

  const stopSeeking = useCallback(() => {
    window.clearTimeout(seeking.current);
    seeking.current = undefined;
  }, []);

  // Note that the reader's own move lets go of a place being sought, so a seek never pulls them back.
  useEffect(() => {
    for (const kind of READER_MOVES) {
      document.addEventListener(kind, stopSeeking, { capture: true, passive: true });
    }

    return () => {
      stopSeeking();

      for (const kind of READER_MOVES) {
        document.removeEventListener(kind, stopSeeking, { capture: true });
      }
    };
  }, [stopSeeking]);

  const onShow = useCallback(
    (key: string) => {
      const box = scroller.current;

      stopSeeking();

      if (box === null) return;

      const seek = (left: number) => {
        const place = placeOf(box, key);

        if (place !== undefined) box.scrollTop += showDelta(box, place);

        seeking.current =
          left > 0 ? window.setTimeout(() => seek(left - 1), SHOW_SEEK_MS) : undefined;
      };

      // Note that the seek starts a frame on, so a place the caller draws as it asks is drawn by then, and the press that asked does not let it go.
      seeking.current = window.setTimeout(() => seek(SHOW_SEEKS), 0);
    },
    [scroller, stopSeeking],
  );

  return { ...around, onShow };
}

export const NEW_ITEMS_TOWARD = {
  UP: "up",
  DOWN: "down",
} as const;

export type NewItemsToward = (typeof NEW_ITEMS_TOWARD)[keyof typeof NEW_ITEMS_TOWARD];

const NEWEST_LABEL = "Scroll to the newest line";

function downLabel(count: number): string {
  return `Scroll down to ${count} new`;
}

const PILL_PLACE: Record<NewItemsToward, string> = {
  [NEW_ITEMS_TOWARD.UP]: "top-ui-8",
  [NEW_ITEMS_TOWARD.DOWN]: "bottom-conversation-scroll",
};

export function NewItemsPill({
  toward,
  count,
  more = false,
  subject,
  onShow,
}: {
  readonly toward: NewItemsToward;
  readonly count: number;
  /** Whether more may have landed than `count`, drawn "N+ new". */
  readonly more?: boolean | undefined;
  /** The name of the place it goes to first, such as the thread a reply landed on; none where it names no place. */
  readonly subject?: string | undefined;
  readonly onShow: () => void;
}): React.JSX.Element | null {
  const up = toward === NEW_ITEMS_TOWARD.UP;

  if (count > 0) {
    return (
      <div
        className={`ui-new-items absolute left-1/2 z-1 flex -translate-x-1/2 ${PILL_PLACE[toward]}`}
      >
        <Button
          variant={BUTTON_VARIANT.ATTENTION}
          size={BUTTON_SIZE.COMPACT}
          icon={up ? <ArrowUpIcon /> : <ArrowDownIcon />}
          label={aboutWords(up ? showLabel(count) : downLabel(count), subject)}
          onClick={onShow}
        >
          {aboutWords(newWords(count, more), subject)}
        </Button>
      </div>
    );
  }

  if (up) return null;

  return (
    <div className="conversation-scroll absolute right-conversation-scroll-end bottom-conversation-scroll flex rounded-disc bg-button-ground shadow-menu [--ui-button-ground:var(--ui-color-well)]">
      <Tooltip label={NEWEST_LABEL}>
        <IconButton
          label={NEWEST_LABEL}
          corners={BUTTON_CORNERS.ROUND}
          variant={BUTTON_VARIANT.OUTLINE}
          icon={<ArrowDownIcon aria-hidden="true" />}
          onClick={onShow}
        />
      </Tooltip>
    </div>
  );
}

const NO_SCROLLER = { current: null };

const NO_KEYS: readonly string[] = [];

export interface ListNewAbove {
  readonly keys: readonly string[];
  readonly narrowing: unknown;
}

export function NewAboveFrame({
  scroller,
  newAbove,
  children,
}: {
  scroller: RefObject<HTMLElement | null>;
  newAbove: ListNewAbove | undefined;
  children: ReactNode;
}): React.JSX.Element {
  const landed = useNewAbove({
    scroller: newAbove === undefined ? NO_SCROLLER : scroller,
    keys: newAbove?.keys ?? NO_KEYS,
    narrowing: newAbove?.narrowing,
  });

  return (
    <div className="ui-new-above-frame relative flex min-h-0 flex-1 flex-col">
      {newAbove === undefined ? null : (
        <NewItemsPill toward={NEW_ITEMS_TOWARD.UP} count={landed.count} onShow={landed.onShow} />
      )}
      {children}
    </div>
  );
}
