/**
 * new-above.tsx -- a feed that keeps the reader where they read as entries land above them, and the "N new" pill that counts what landed, above a feed's reader or below a log's.
 *
 * A feed lists its newest entries first, so an entry posted while the reader
 * reads further down lands above them, and a list that let it push every
 * card down would move the words out from under the reader. So the feed
 * keeps its place (`useNewAbove`): it holds on the first entry standing at
 * its scroller's top, and its offset there, read again as the reader
 * scrolls; and, before the screen is drawn, it puts that entry back at that
 * offset each time the entries change or anything inside the scroller
 * changes size, each entry heard on its own, as an entry above taking its
 * full height does while another lets its box go. Where that entry begins
 * above the top, the reader reads somewhere inside it, so the feed holds on
 * the first of its parts standing at the top instead (a message,
 * `data-message-id`, or a box that marks itself one, `data-place-part`),
 * and a part above it changing size, or a reply laid in above the part
 * read, moves nothing the reader sees; a part gone puts the entry back
 * where it stood. A reader at
 * the very top is held on nothing, so an entry landing there is simply seen
 * at the top. Note that the browser's own scroll anchoring is turned off on
 * the scroller, because Chromium's would correct the same move a second
 * time, and Safari has none, so the feed keeps its place the same way in
 * every window.
 *
 * Each entry wears its key as `data-place-key` on the box that stands it in
 * the list, or is a row of a run read from its top (`VirtualRows`, whose
 * rows wear their keys and which keeps its own place as rows land above it,
 * so the feed finds nothing to put back there), which is all the feed reads
 * of it, so what a card draws is its own. An entry counts as new where it stands above the held entry and did
 * not on the entries' last change, whether it is new to the feed or moved up
 * past the reader, and the count is kept until the reader reaches the top,
 * or goes there through the pill (`NewItemsPill`). A change of
 * what narrows the entries (`narrowing`, a filter turned on) counts nothing
 * and starts the count over.
 */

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

/** Where an entry's key stands on the box that holds it in the list: its own mark, or the key a row of a run read from its top wears (`VirtualRows`), whose rows are the list's entries as they stand drawn. */
const PLACE_KEY_SELECTOR = '[data-place-key], [data-run-anchor="start"] > [data-row-key]';

/** The key the box of an entry wears. */
function placeKeyOf(place: HTMLElement): string | undefined {
  return place.dataset.placeKey ?? place.dataset.rowKey;
}

/** How near its top, in pixels, a scroller stands at it, as a fractional scroll on a zoomed screen does. */
const AT_TOP = 1;

/** How far, in pixels, the held entry may have drifted before it is put back, below which a write would only churn. */
const DRIFT = 0.5;

/** What the pill says of `count` entries. */
function newWords(count: number): string {
  return `${count} new`;
}

/** What the pill's press is called, which says where it goes. */
function showLabel(count: number): string {
  return `Scroll up to ${count} new`;
}

/** Where an entry's part stands: its own mark, or the id a message of its wears. */
const PART_SELECTOR = "[data-place-part], [data-message-id]";

/** The key the box of an entry's part wears. */
function partKeyOf(part: HTMLElement): string | undefined {
  return part.dataset.placePart ?? part.dataset.messageId;
}

/** A part of the held entry the feed holds on: its key, and how far its top stands below the scroller's. */
interface HeldPart {
  readonly key: string;
  readonly offset: number;
}

/** The entry the feed holds on: its key, how far its top stands below the scroller's, and the part of it standing at the top where it begins above it. */
interface Held {
  readonly key: string;
  readonly offset: number;
  readonly part?: HeldPart | undefined;
}

/** What a feed's place keeping answers: how many entries landed above the reader, and the way up to them. */
export interface NewAbove {
  readonly count: number;
  readonly onShow: () => void;
}

/** The entries' boxes inside `box`, first to last. */
function placesIn(box: HTMLElement): HTMLElement[] {
  return [...box.querySelectorAll<HTMLElement>(PLACE_KEY_SELECTOR)];
}

/** The first of `place`'s parts whose bottom stands below `top`; none where it holds none. */
function partAt(place: HTMLElement, top: number): HeldPart | undefined {
  for (const part of place.querySelectorAll<HTMLElement>(PART_SELECTOR)) {
    const { top: partTop, bottom } = part.getBoundingClientRect();
    const key = partKeyOf(part);

    if (bottom > top && key !== undefined) return { key, offset: partTop - top };
  }

  return undefined;
}

/** The part of `place` keyed `key`; none where it holds it no more. */
function partIn(place: HTMLElement, key: string): HTMLElement | undefined {
  return [...place.querySelectorAll<HTMLElement>(PART_SELECTOR)].find(
    (part) => partKeyOf(part) === key,
  );
}

/** The entry standing at `box`'s top: the first whose bottom is below it, found by halves since the entries stand one under another. */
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

  // Note that an entry beginning above the top is read somewhere inside it, so the part standing there is held too.
  return { key, offset, part: offset < 0 ? partAt(place, top) : undefined };
}

/** The keys standing before `key` in `keys`; none where `key` is not among them. */
function keysBefore(keys: readonly string[], key: string): readonly string[] {
  const at = keys.indexOf(key);

  return at < 0 ? [] : keys.slice(0, at);
}

/**
 * Keeps the reader's place in the feed `scroller` scrolls while its
 * `keys`, first to last, change; see the module's head. While `holding`
 * reads true the feed's own scroll is someone else's, as a link's card held
 * in view is, and it moves nothing.
 */
export function useNewAbove({
  scroller,
  keys,
  narrowing,
  holding,
}: {
  scroller: RefObject<HTMLElement | null>;
  /** The entries' keys, first to last, as their boxes wear them. */
  keys: readonly string[];
  /** What narrows the entries, such as whether a filter stands; a change of it counts nothing. */
  narrowing: unknown;
  /** Whether the scroller's place is held for something else for now. */
  holding?: RefObject<boolean> | undefined;
}): NewAbove {
  const held = useRef<Held | undefined>(undefined);
  const heard = useRef<ResizeObserver | undefined>(undefined);
  const before = useRef({ keys, narrowing });
  const [counted, setCounted] = useState<ReadonlySet<string>>(() => new Set());

  // Puts the held entry back where it stood, before the screen is drawn.
  const keepPlace = useCallback(() => {
    const box = scroller.current;
    const at = held.current;

    if (box === null || at === undefined || holding?.current === true) return;

    const place = placesIn(box).find((each) => placeKeyOf(each) === at.key);

    // Note that an entry gone from the feed holds nothing, so the entry now at the top is held from here.
    if (place === undefined) {
      held.current = heldAt(box);

      return;
    }

    const top = box.getBoundingClientRect().top;
    // Note that the part read is put back where it stood, and the entry where its part is gone.
    const part = at.part === undefined ? undefined : partIn(place, at.part.key);

    const drift =
      part === undefined || at.part === undefined
        ? place.getBoundingClientRect().top - top - at.offset
        : part.getBoundingClientRect().top - top - at.part.offset;

    if (Math.abs(drift) >= DRIFT) box.scrollTop += drift;
  }, [scroller, holding]);

  // The entry at the top is read again on every scroll, the reader's or the feed's own, and the count lets go at the top.
  useEffect(() => {
    const box = scroller.current;
    const content = box?.firstElementChild;

    if (box === null || box === undefined) return undefined;

    box.style.overflowAnchor = "none";

    const read = () => {
      if (box.scrollTop < AT_TOP) {
        held.current = undefined;
        setCounted((was) => (was.size === 0 ? was : new Set()));

        return;
      }

      held.current = heldAt(box);
    };

    read();
    box.addEventListener("scroll", read, { passive: true });
    const sizes = new ResizeObserver(keepPlace);
    heard.current = sizes;
    sizes.observe(box, { box: "border-box" });

    if (content !== null && content !== undefined) sizes.observe(content, { box: "border-box" });

    // Note that each entry is heard on its own, since one above growing as another shrinks leaves the whole the same height.
    for (const place of placesIn(box)) sizes.observe(place, { box: "border-box" });

    return () => {
      sizes.disconnect();
      heard.current = undefined;
      box.removeEventListener("scroll", read);
    };
  }, [scroller, keepPlace]);

  // Each change of the entries counts what came to stand above the held entry, then puts it back.
  useLayoutEffect(() => {
    const was = before.current;
    before.current = { keys, narrowing };

    if (was.keys === keys && was.narrowing === narrowing) return;

    const at = held.current;
    const listed = new Set(keys);

    if (was.narrowing !== narrowing) {
      setCounted((count) => (count.size === 0 ? count : new Set()));
    } else if (at !== undefined) {
      // Note that an entry held that the list never named, as a row of a section under it does, stands below every entry it names, so each new one landed above it.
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

    // Each entry drawn since is heard too; one heard already is heard once.
    if (box !== null)
      for (const place of placesIn(box)) heard.current?.observe(place, { box: "border-box" });
  }, [keys, narrowing, keepPlace, scroller]);

  const onShow = useCallback(() => {
    const box = scroller.current;
    held.current = undefined;
    setCounted(new Set());

    if (box !== null) box.scrollTop = 0;
  }, [scroller]);

  return { count: counted.size, onShow };
}

/** Which way the pill points: up to entries landed above the reader, as a feed's newest are, or down to lines landed below them, as a log's newest are. */
export const NEW_ITEMS_TOWARD = {
  UP: "up",
  DOWN: "down",
} as const;

export type NewItemsToward = (typeof NEW_ITEMS_TOWARD)[keyof typeof NEW_ITEMS_TOWARD];

/** What the way down to a log's newest line is called, as its hint and its name, while nothing new landed. */
const NEWEST_LABEL = "Scroll to the newest line";

/** What the way down is called once `count` lines landed below the reader. */
function downLabel(count: number): string {
  return `Scroll down to ${count} new`;
}

/** Where the pill floats, by the way it points: centered over the top of a feed, or over the foot of a log, above what floats over its end. */
const PILL_PLACE: Record<NewItemsToward, string> = {
  [NEW_ITEMS_TOWARD.UP]: "top-ui-8",
  [NEW_ITEMS_TOWARD.DOWN]: "bottom-conversation-scroll",
};

/**
 * The pill saying how many entries landed past the reader, with the way to
 * them: one pill, pointing either way, one button and nothing around it but
 * its place.
 *
 * Once entries landed it is "↑ 3 new" over the top of a feed, whose newest
 * land above the reader (`NEW_ITEMS_TOWARD.UP`), or "↓ 3 new" over the foot
 * of a log, whose newest land below a reader scrolled up it
 * (`NEW_ITEMS_TOWARD.DOWN`), centered across either and above a log's reply
 * box, never over it, in the attention ink, so what came for the reader
 * stands out of what it floats over; a press goes to them, and the count
 * lets go once the reader reaches them. It floats out of the rows' flow, so
 * it moves none as it comes and goes; its holder is the positioned frame
 * around the scroller.
 *
 * While nothing landed, a feed's says nothing, and a log's, drawn while its
 * holder says the reader stands away from the end (`ConversationScrollButton`),
 * is the quiet way back to the newest line, "↓", round, in the log's bottom
 * right corner, as phone chat apps stand theirs, so it covers at most a
 * line's end rather than the middle of the words, its center over the
 * composer's send button below it, on a ground of its own, the buttons' own
 * (`--ui-button-ground`), which their lit fills are laid over as a title
 * bar's are.
 */
export function NewItemsPill({
  toward,
  count,
  onShow,
}: {
  readonly toward: NewItemsToward;
  /** How many entries landed past the reader. */
  readonly count: number;
  /** Goes to them: up to a feed's top, or down to a log's end, kept there. */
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
          label={up ? showLabel(count) : downLabel(count)}
          onClick={onShow}
        >
          {newWords(count)}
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

/** No scroller, for a frame whose rows land nowhere above the reader, which keeps no place. */
const NO_SCROLLER = { current: null };

/** No rows. */
const NO_KEYS: readonly string[] = [];

/** What a list whose rows land above the reader says of them: their keys, first to last, and what narrows them, a change of which counts nothing (`useNewAbove`). */
export interface ListNewAbove {
  readonly keys: readonly string[];
  readonly narrowing: unknown;
}

/**
 * The frame around a list's scroller whose rows land at its top while the
 * reader reads further down, as a page of runs or an Inbox's list does: it
 * keeps the reader where they read (`useNewAbove`) and floats "↑ N new" over
 * the scroller's top until they go up (`NewItemsPill`). A frame handed no
 * rows (`newAbove`) keeps nothing and draws no pill, so a page that may list
 * them draws one frame either way.
 */
export function NewAboveFrame({
  scroller,
  newAbove,
  children,
}: {
  /** The list's scroller, which the frame holds. */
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
