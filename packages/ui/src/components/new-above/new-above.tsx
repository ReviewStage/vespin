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
 * full height does while another lets its box go. A reader at
 * the very top is held on nothing, so an entry landing there is simply seen
 * at the top. Note that the browser's own scroll anchoring is turned off on
 * the scroller, because Chromium's would correct the same move a second
 * time, and Safari has none, so the feed keeps its place the same way in
 * every window.
 *
 * Each entry wears its key as `data-place-key` on the box that stands it in
 * the list, which is all the feed reads of it, so what a card draws is its
 * own. An entry counts as new where it stands above the held entry and did
 * not on the entries' last change, whether it is new to the feed or moved up
 * past the reader, and the count is kept until the reader reaches the top,
 * goes there through the pill (`NewItemsPill`), or dismisses it. A change of
 * what narrows the entries (`narrowing`, a filter turned on) counts nothing
 * and starts the count over.
 */

import { type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowDownIcon, ArrowUpIcon, CloseIcon } from "../../icons/lucide-glyphs.js";
import {
  BUTTON_CORNERS,
  BUTTON_SIZE,
  BUTTON_VARIANT,
  Button,
  IconButton,
} from "../button/button.js";
import { Tooltip } from "../tooltip/hint.js";

/** Where an entry's key stands on the box that holds it in the list. */
const PLACE_KEY_SELECTOR = "[data-place-key]";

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

const DISMISS_LABEL = "Dismiss";

/** The entry the feed holds on: its key, and how far its top stands below the scroller's. */
interface Held {
  readonly key: string;
  readonly offset: number;
}

/** What a feed's place keeping answers: how many entries landed above the reader, the way up to them, and the way to let the count go. */
export interface NewAbove {
  readonly count: number;
  readonly onShow: () => void;
  readonly onDismiss: () => void;
}

/** The entries' boxes inside `box`, first to last. */
function placesIn(box: HTMLElement): HTMLElement[] {
  return [...box.querySelectorAll<HTMLElement>(PLACE_KEY_SELECTOR)];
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
  const key = place?.dataset.placeKey;

  if (place === undefined || key === undefined) return undefined;

  return { key, offset: place.getBoundingClientRect().top - top };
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

    const place = placesIn(box).find((each) => each.dataset.placeKey === at.key);

    // Note that an entry gone from the feed holds nothing, so the entry now at the top is held from here.
    if (place === undefined) {
      held.current = heldAt(box);

      return;
    }

    const drift = place.getBoundingClientRect().top - box.getBoundingClientRect().top - at.offset;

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
      const stood = new Set(keysBefore(was.keys, at.key));
      const landed = keysBefore(keys, at.key).filter((key) => !stood.has(key));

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

  const onDismiss = useCallback(() => setCounted(new Set()), []);

  return { count: counted.size, onShow, onDismiss };
}

/** Which way the pill points: up to entries landed above the reader, as a feed's newest are, or down to lines landed below them, as a log's newest are. */
export const NEW_ITEMS_TOWARD = {
  UP: "up",
  DOWN: "down",
} as const;

export type NewItemsToward = (typeof NEW_ITEMS_TOWARD)[keyof typeof NEW_ITEMS_TOWARD];

/** What the pill draws: which way it points, and what landed there. */
export type NewItemsPillProps =
  | ({ readonly toward: typeof NEW_ITEMS_TOWARD.UP } & NewAbove)
  | {
      readonly toward: typeof NEW_ITEMS_TOWARD.DOWN;
      /** How many lines landed below the reader since they scrolled away from the log's end. */
      readonly count: number;
      /** Takes the log to its end and keeps it there. */
      readonly onShow: () => void;
    };

/** What the way down to a log's newest line is called, as its hint and its name, while nothing new landed. */
const NEWEST_LABEL = "Scroll to the newest line";

/** What the way down is called once `count` lines landed below the reader. */
function downLabel(count: number): string {
  return `Scroll down to ${count} new`;
}

/**
 * The pill saying how many entries landed past the reader, with the way to
 * them: one pill, pointing either way.
 *
 * Up (`NEW_ITEMS_TOWARD.UP`), as a feed's newest land above the reader:
 * "↑ 3 new", which goes up to them, with × beside it letting the count go;
 * nothing while none did. It floats over the top of the feed, centered
 * across it, so it moves no card as it comes and goes; its holder is the
 * feed's positioned frame around its scroller.
 *
 * Down (`NEW_ITEMS_TOWARD.DOWN`), as a log's newest land below a reader
 * scrolled up it: the way back to the newest line, "↓", which reads "↓ 3
 * new" once lines landed there. It is drawn while its holder says the reader
 * is away from the end (`ConversationScrollButton`), and has no ×, since the
 * count lets go once the reader reaches the end. It floats in the log's
 * bottom right corner, as phone chat apps stand theirs, so it covers at most
 * a line's end rather than the middle of the words, or a reply box being
 * typed in, its center over the composer's send button below it.
 *
 * Either stands on a ground of its own lifted off what it floats over, the
 * buttons' own (`--ui-button-ground`), which their lit fills are laid over as
 * a title bar's are.
 */
export function NewItemsPill(props: NewItemsPillProps): React.JSX.Element | null {
  if (props.toward === NEW_ITEMS_TOWARD.DOWN) {
    const { count, onShow } = props;

    return (
      <div className="conversation-scroll absolute right-conversation-scroll-end bottom-conversation-scroll flex rounded-disc bg-button-ground shadow-floating-edge [--ui-button-ground:var(--ui-color-well)]">
        {count === 0 ? (
          <Tooltip label={NEWEST_LABEL}>
            <IconButton
              label={NEWEST_LABEL}
              corners={BUTTON_CORNERS.ROUND}
              variant={BUTTON_VARIANT.OUTLINE}
              icon={<ArrowDownIcon aria-hidden="true" />}
              onClick={onShow}
            />
          </Tooltip>
        ) : (
          <Button
            variant={BUTTON_VARIANT.OUTLINE}
            corners={BUTTON_CORNERS.ROUND}
            icon={<ArrowDownIcon aria-hidden="true" />}
            label={downLabel(count)}
            onClick={onShow}
          >
            {newWords(count)}
          </Button>
        )}
      </div>
    );
  }

  const { count, onShow, onDismiss } = props;

  if (count === 0) return null;

  return (
    <div className="ui-new-above absolute top-ui-8 left-1/2 z-1 flex -translate-x-1/2 items-center rounded-disc bg-button-ground shadow-floating-edge [--ui-button-ground:var(--ui-color-well)]">
      <Button
        variant={BUTTON_VARIANT.QUIET}
        corners={BUTTON_CORNERS.ROUND}
        size={BUTTON_SIZE.COMPACT}
        icon={<ArrowUpIcon />}
        label={showLabel(count)}
        onClick={onShow}
      >
        {newWords(count)}
      </Button>
      <Tooltip label={DISMISS_LABEL}>
        <IconButton
          variant={BUTTON_VARIANT.QUIET}
          corners={BUTTON_CORNERS.ROUND}
          size={BUTTON_SIZE.COMPACT}
          icon={<CloseIcon />}
          label={DISMISS_LABEL}
          onClick={onDismiss}
        />
      </Tooltip>
    </div>
  );
}
