import {
  defaultRangeExtractor,
  measureElement,
  observeElementRect,
  type Range,
  type Rect,
  useVirtualizer,
  type VirtualItem,
  type Virtualizer,
} from "@tanstack/react-virtual";
import { Predicate } from "effect";
import {
  type CSSProperties,
  type FocusEvent,
  Fragment,
  type KeyboardEventHandler,
  type PointerEventHandler,
  type ReactNode,
  type Ref,
  type RefObject,
  startTransition,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import { afterPaint } from "../../after-paint.js";
import { joinRefs } from "../../join-refs.js";
import { offsetWithin } from "../../offset-within.js";
import {
  ROVING_REACH,
  type RovingReach,
  reachedKey,
  rovingItemIn,
  rovingStopsOf,
} from "../roving-keys/roving-keys.js";

/**
 * virtual-rows.tsx -- a long run of rows in a scroller of the caller's, drawing only those near the view, anchored to its first or, as a log's, its last.
 *
 * A row is drawn while it stands within the view or `overscan` rows of it,
 * the rows past the view waiting, where the caller names no `overscan` of
 * its own, until the frame the run first drew in has painted, so a run
 * opened in a press mounts only the rows its first frame shows
 * (`useFirstFramePainted`),
 * placed as TanStack Virtual's docs place a row: absolutely, inside a block
 * as tall as every row would stand (`containerRef`), the virtualizer
 * writing each row's top and the block's height itself
 * (`directDomUpdates`), by `top` rather than a transform. The scroller's
 * own scroll bar spans the whole run. Each row is measured as it is drawn
 * and as it resizes, so a row scrolled out and back is placed by what it
 * measured rather than by `estimate`. Note that a row is never measured
 * while it is not laid out, in a tab kept in the tree but not shown,
 * because a height read there is none: the run answers what the
 * virtualizer last measured of it, as the docs ask of a `measureElement` of
 * one's own (`useCachedMeasurements`); nor is the view,
 * whose rows stay drawn there rather than leave and be drawn again as it
 * comes back.
 *
 * A log's run is anchored to its end (`VIRTUAL_ROWS_ANCHOR.END`, `anchorTo:
 * "end"`), which only `@repo/ui/conversation` asks for
 * (`vespin/end-anchored-run-in-conversation`), as the docs' chat
 * guide anchors a log: rows put before the first leave the row the reader
 * is on where it stood, and a row growing at the end keeps a run standing
 * at its very end there. The run opens on its last rows (`scrollToEnd()`
 * once its scroller is laid out), and whether it then keeps to its end is
 * its log's to say (`@repo/ui/end-anchor`), which takes it there through its
 * handle: the run follows no row appended of its own (`followOnAppend`), and
 * counts only its very end as its end (`scrollEndThreshold`), so a reader
 * who scrolled a little way up is never moved by the rows landing under
 * them. Room after the
 * last row is the virtualizer's own (`paddingEnd`), so nothing the
 * virtualizer does not measure stands after the rows. A scroll the reader
 * starts, by wheel, touch, or key, takes over from one the run is still
 * bringing to its target (`cancelScroll()`), and the caller scrolls through
 * the handle rather than writing the scroller's position beside it.
 *
 * A run read from its top, as a list of items is, is anchored to its start
 * (`VIRTUAL_ROWS_ANCHOR.START`, unless said): it opens wherever its scroller
 * stands, and rows growing or shrinking above the view move the scroll by
 * as much, as the end-anchored run's do; rows landing, leaving, or moving
 * above the row the reader is on in the run leave that row where it stood,
 * as TanStack Virtual keeps a run anchored to its end, unless the reader
 * stands at the very top, where a row landing is seen. A run above it in
 * the scroller growing is the page's to answer (`useNewAbove`), which reads
 * the run's rows as its entries. Several runs may stand in one
 * scroller, a list's groups each a run, each counting its rows from where
 * it stands in the scroller; a box whose resizing moves where a run stands,
 * the list around the runs, is heard as the scroller's own size is
 * (`shiftedBy`), so each run reads its place again as the runs above it
 * grow, shrink, or fold.
 *
 * The run is a list to a reader, and each row drawn an item of it that says
 * how many rows the run holds and where it stands among them, since the
 * rows left undrawn are not there to be counted. Where the rows are list
 * items of the caller's own (`listItems`), as a `ListRow` is, the run is a
 * `<ul>` that wraps none of them, and each row wears its place
 * (`VirtualRowPlace`) on its own `<li>`. Where the rows are the options of
 * the caller's own listbox (`options`), which owns options and their groups
 * alone, the run is a block of no role of its own, wrapping none of them,
 * and each option wears its place, so a reader hears the options as the
 * listbox's and each one's place among them. A run is
 * named to a reader as a list is (`aria-label`), and a run whose rows are
 * dragged hears the press on its block and says it keeps an order a row is
 * dropped at a place in, as any list of dragged rows does (`onPointerDown`,
 * `data-row-drop-rows`), the drag counting a place from the first row drawn
 * (`data-index`).
 *
 * A run that is a list of the caller's own, whose block wears what the list
 * itself wears, as `List`'s run of `ListRow`s does, is handed that
 * (`block`): its id, its data attributes, the keys it hears, and what holds
 * it, beside the run's own, so the list's sheet reaches its rows as its
 * children and its keys walk them.
 *
 * A list of several runs, a list's groups each one, holds each while it
 * stands (`useVirtualRuns`), so a row any of them leaves undrawn is brought
 * in by its key alone. A walk over runs and items drawn whole beside them,
 * as Home's Inbox and Recent are one walk, reads each run's every row where
 * its block stands among the items (`reachAcrossRuns`), so a key goes on
 * to the row after the last one drawn rather than to the next list.
 *
 * Where it is asked to (`holdsFocus`), as a list walked by the keyboard
 * is, a row holding the keyboard stays drawn wherever the run is scrolled,
 * as the docs' sticky example keeps its sticky rows (`rangeExtractor`), so
 * the keyboard is never dropped by a scroll and ↑↓ go on from the row it is
 * in. Note that a log, whose rows run to thousands, holds nothing, so a
 * scroll away from a press in one of its messages draws no more than the
 * view.
 *
 * The virtualizer is TanStack Virtual's, used as its docs show: headless,
 * so the rows are the caller's own elements in the caller's own scroller.
 */

/** The attribute each drawn row wears naming its key. */
export const VIRTUAL_ROW_KEY_ATTRIBUTE = "data-row-key";

/** What a caller asks of the run once drawn. */
export interface VirtualRowsHandle {
  /**
   * Scrolls the row with `key` into the middle of the view, drawing it, and
   * hands its element to `then` once it is drawn there; false where no row
   * has that key.
   */
  readonly bringIn: (key: string, then?: (row: HTMLElement) => void) => boolean;
  /** The element of the row with `key` while it is drawn. */
  readonly rowElement: (key: string) => HTMLElement | undefined;
  /** The keys of the rows drawn now, in order. */
  readonly drawnKeys: () => readonly string[];
  /** Every row's key, in order, those left undrawn among them. */
  readonly keys: () => readonly string[];
  /** Scrolls to the end of the scroller (`scrollToEnd()`). */
  readonly scrollToEnd: () => void;
  /** Scrolls the scroller by `delta` pixels (`scrollBy()`), as the virtualizer does, so none of its own scrolls is undone by a write beside it. */
  readonly scrollBy: (delta: number) => void;
  /** Where the scroller's top stands among the rows now, as a run drawn again opens on it (`opensAt`); none while the run has no rows. */
  readonly placeAt: () => VirtualRowAt | undefined;
}

/** Each run's handle by its block, so a row found in the page reaches the run that draws it (`runHolding`). */
const RUNS = new WeakMap<Element, VirtualRowsHandle>();

/** The handle of the run drawing `row`, an element anywhere inside one of its rows; none outside every run. */
export function runHolding(row: Element): VirtualRowsHandle | undefined {
  const block = row.closest(".ui-virtual-rows");

  return block === null ? undefined : RUNS.get(block);
}

/** A list's runs, each held while it stands, and the bringing in of a row whichever run lists it. */
export interface VirtualRuns {
  /** Holds a run while it stands; the answer lets it go. */
  readonly hold: (run: RefObject<VirtualRowsHandle | null>) => () => void;
  /** Brings in the row with `key` as its run's `bringIn` does, whichever run lists it; false where none does. */
  readonly bringIn: (key: string, then?: (row: HTMLElement) => void) => boolean;
  /** Every row's key of every run, those left undrawn among them, the runs in the order they stand in the document. */
  readonly keys: () => readonly string[];
}

/** A row brought in and waiting to be drawn, and what is handed it then. */
interface Bringing {
  readonly key: string;
  readonly drawn: ((row: HTMLElement) => void) | undefined;
}

/** How many rows past each edge of the view are drawn, so a short scroll shows rows already laid out. */
const DEFAULT_OVERSCAN = 4;

/** How many rows past each edge of the view are drawn until the run's first frame has painted: none, since no reader scrolls before it. */
const FIRST_FRAME_OVERSCAN = 0;

/** The keys that scroll a scroller the reader is in, each of which takes over from a scroll the run is bringing to its target. */
const SCROLL_KEYS = new Set(["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "]);

/** How near its end, in pixels, a run anchored to its start counts as standing there (`isAtEnd()`): the docs' chat guide's. */
const END_THRESHOLD_PX = 80;

/** How near its end, in pixels, a run anchored to its end counts as standing there, so a row growing keeps it there: the rounding of a scroll that reached it. */
const AT_END_PX = 2;

/** How far, in pixels, the row a run read from its top holds the reader on may have drifted before it is put back, below which a scroll would only churn. */
const HELD_DRIFT = 0.5;

/** What a run's block wears for a list of the caller's own (`block`): what holds it, its id, the keys and focus it hears, and its data attributes. */
export interface VirtualRowsBlock {
  readonly ref?: Ref<HTMLElement> | undefined;
  readonly id?: string | undefined;
  readonly onKeyDown?: KeyboardEventHandler<HTMLElement> | undefined;
  readonly onFocus?: ((event: FocusEvent<HTMLElement>) => void) | undefined;
  readonly [data: `data-${string}`]: string | undefined;
}

/** Where a row stands in its block, as the docs place one: absolutely, across the block, its top the virtualizer's to write. */
const ROW_STYLE: CSSProperties = { position: "absolute", insetInline: 0 };

/** Which end of a run keeps the reader's place: its last row, as a log's, or its first, as a list read from its top. */
export const VIRTUAL_ROWS_ANCHOR = {
  START: "start",
  END: "end",
} as const;

export type VirtualRowsAnchor = (typeof VIRTUAL_ROWS_ANCHOR)[keyof typeof VIRTUAL_ROWS_ANCHOR];

/** A place among a run's rows: the row by its key, and how far, in pixels, the scroller's top stands into it, less than none where it stands above the row. */
export interface VirtualRowAt {
  readonly key: string;
  readonly into: number;
}

/** The rows a run measured, by key, as TanStack Virtual's `measurementsCache` holds them, which a run drawn again starts from (`initialMeasurementsCache`). */
export type VirtualRowMeasurements = readonly VirtualItem[];

/** No rows measured, where a run starts fresh. */
const NO_MEASUREMENTS: VirtualRowMeasurements = [];

/** What a row the caller draws as its own list item wears (`listItems`): what measures it, and what tells a reader and the run where it stands. */
export interface VirtualRowPlace {
  readonly ref: (element: HTMLElement | null) => void;
  readonly style: CSSProperties;
  readonly "data-index": number;
  readonly "data-row-key": string;
  readonly "aria-setsize": number;
  readonly "aria-posinset": number;
}

/**
 * Hears the scroller's size as it changes, but never a size of nothing,
 * which a scroller in a tab kept but not shown measures: the rows drawn
 * there stay drawn, so showing the tab again draws nothing anew.
 */
export function sizeWhileShown<Item extends Element>(
  instance: Virtualizer<HTMLElement, Item>,
  hear: (rect: Rect) => void,
): (() => void) | undefined {
  return observeElementRect(instance, (rect) => {
    if (rect.height > 0) hear(rect);
  });
}

/** The room a run takes its view to have where there is no window, as a page prerendered on the server: a desktop window's, so its first rows are drawn. */
const SERVER_RECT: Rect = { width: 1280, height: 800 };

/** The room a run takes its view to have before its scroller is measured: the window's, which no view of it outgrows. */
function windowRect(): Rect {
  if (typeof window === "undefined") return SERVER_RECT;

  return { width: window.innerWidth, height: window.innerHeight };
}

/** Where a run stands at its end: its whole height but a view's, by what its rows measured or are estimated at, in the view it lays its rows out in. */
function endOffsetOf(virtualizer: Virtualizer<HTMLElement, HTMLElement>): number {
  const view = virtualizer.scrollRect ?? virtualizer.options.initialRect ?? windowRect();

  return Math.max(virtualizer.getTotalSize() - view.height, 0);
}

/** Whether two runs of keys name the same rows in the same order. */
function sameKeys(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((key, at) => key === b[at]);
}

/** The row a run read from its top holds the reader on: the row standing at its scroller's top, by its key, and how far the scroller's top stands into it. */
interface HeldRow {
  readonly key: string;
  readonly into: number;
}

/**
 * The row standing at the scroller's top in `virtualizer`'s run as it now
 * lays its rows out, where the scroller's top stands within the run and
 * the reader has scrolled at all; none otherwise, so a reader at the very
 * top sees a row landing there, and a run above or below the view leaves
 * the reader to the run it stands in.
 */
function heldRowOf(virtualizer: Virtualizer<HTMLElement, HTMLElement>): HeldRow | undefined {
  const top = virtualizer.scrollElement?.scrollTop ?? 0;
  const rows = virtualizer.measurementsCache;
  const first = rows[0];
  const last = rows.at(-1);

  if (top < 1 || first === undefined || last === undefined) return undefined;

  if (top < first.start || top >= last.end) return undefined;

  const row = virtualizer.getVirtualItemForOffset(top);

  return row === undefined ? undefined : { key: String(row.key), into: top - row.start };
}

/** Where the scroller's top stands among `virtualizer`'s rows: the row there, or the first where it stands above them all; none while the run has no rows. */
function placeAtOf(virtualizer: Virtualizer<HTMLElement, HTMLElement>): VirtualRowAt | undefined {
  const top = virtualizer.scrollElement?.scrollTop ?? 0;
  const first = virtualizer.measurementsCache[0];

  if (first === undefined) return undefined;
  const row = top <= first.start ? first : (virtualizer.getVirtualItemForOffset(top) ?? first);

  return { key: String(row.key), into: top - row.start };
}

/** The keys as last handed, kept while they name the same rows in the same order, so a caller handing them anew on each draw has the virtualizer read nothing again. */
function useSteadyKeys(keys: readonly string[]): readonly string[] {
  const held = useRef(keys);

  if (held.current !== keys && !sameKeys(held.current, keys)) held.current = keys;

  return held.current;
}

/** The classes the row at `index` wears: the run's own, then the caller's for it. */
function rowClassOf(
  rowClassName: string | ((index: number) => string) | undefined,
  index: number,
): string {
  const own = Predicate.isFunction(rowClassName) ? rowClassName(index) : rowClassName;

  return own === undefined ? "ui-virtual-row" : `ui-virtual-row ${own}`;
}

/** The row of the run that `target` stands in: the child of `block` holding it, none where it is outside every row. */
function rowHolding(block: HTMLElement | null, target: EventTarget): Element | undefined {
  if (block === null || !(target instanceof Element)) return undefined;
  let at: Element | null = target;

  while (at !== null && at.parentElement !== block) at = at.parentElement;

  return at ?? undefined;
}

/**
 * What a list of one run hands its walk (`useRovingKeys`' `reach`): a key
 * goes on to the row of the run it reaches, wherever it stands, its item
 * (`rovingItemIn`) taking the focus, the row brought in where it is not
 * drawn.
 */
export function reachInRun(
  run: RefObject<VirtualRowsHandle | null>,
): (from: HTMLElement | undefined, to: RovingReach) => boolean {
  return (from, to) => {
    const handle = run.current;

    if (handle === null) return false;

    const inHand = from
      ?.closest(`[${VIRTUAL_ROW_KEY_ATTRIBUTE}]`)
      ?.getAttribute(VIRTUAL_ROW_KEY_ATTRIBUTE);

    const key = reachedKey(handle.keys(), inHand ?? undefined, to);

    if (key === undefined) return false;
    const drawn = handle.rowElement(key);
    const item = drawn === undefined ? undefined : rovingItemIn(drawn);

    if (item !== undefined) {
      item.focus();

      return true;
    }

    return handle.bringIn(key, (row) => rovingItemIn(row)?.focus());
  };
}

/** One stop of a walk across runs: a run's row by its key, drawn or not, or an item drawn whole beside the runs. */
type WalkStop =
  | { readonly run: VirtualRowsHandle; readonly key: string }
  | { readonly item: HTMLElement };

/** Every stop of the walk `box` holds, in the order it stands: each run's every row where its block stands, and each item drawn whole. */
function walkStopsOf(box: HTMLElement): WalkStop[] {
  return rovingStopsOf(box, ".ui-virtual-rows").flatMap((each): WalkStop[] => {
    const run = RUNS.get(each);

    if (run !== undefined) return run.keys().map((key) => ({ run, key }));
    const block = each.closest(".ui-virtual-rows");

    // Note that a run's rows drawn are counted with its block, which comes before them.
    return block !== null && RUNS.has(block) && box.contains(block) ? [] : [{ item: each }];
  });
}

/** Whether `stop` is the item in hand. */
function holdsHand(stop: WalkStop, item: HTMLElement): boolean {
  if ("item" in stop) return stop.item === item;
  const block = item.closest(".ui-virtual-rows");

  const key = item
    .closest(`[${VIRTUAL_ROW_KEY_ATTRIBUTE}]`)
    ?.getAttribute(VIRTUAL_ROW_KEY_ATTRIBUTE);

  return block !== null && RUNS.get(block) === stop.run && key === stop.key;
}

/** Takes the focus to `stop`'s item, its row brought in where it is not drawn; answers whether it could. */
function focusStop(stop: WalkStop): boolean {
  if ("item" in stop) {
    stop.item.focus();

    return true;
  }

  const drawn = stop.run.rowElement(stop.key);
  const item = drawn === undefined ? undefined : rovingItemIn(drawn);

  if (item !== undefined) {
    item.focus();

    return true;
  }

  return stop.run.bringIn(stop.key, (row) => rovingItemIn(row)?.focus());
}

/**
 * What a walk over runs of rows and items drawn whole beside them hands
 * its walk (`useRovingKeys`' `reach`), as Home's rows are its Inbox's run
 * and Recent's rows: a key goes on to the item it reaches among every run's
 * rows, drawn or not, and the items between them, in the order they stand,
 * wrapping at either end, a row not drawn brought in. A box that stands in
 * the walk, a run's, is read with its rows wherever it is scrolled to,
 * though it draws none of them.
 */
export function reachAcrossRuns(
  box: RefObject<HTMLElement | null>,
): (from: HTMLElement | undefined, to: RovingReach) => boolean {
  return (from, to) => {
    const root = box.current;

    if (root === null) return false;
    const stops = walkStopsOf(root);
    const at = from === undefined ? -1 : stops.findIndex((stop) => holdsHand(stop, from));
    const last = stops.length - 1;

    const index =
      to === ROVING_REACH.FIRST
        ? 0
        : to === ROVING_REACH.LAST
          ? last
          : at < 0
            ? undefined
            : to === ROVING_REACH.NEXT
              ? (at + 1) % stops.length
              : (at + last) % stops.length;

    const stop = index === undefined ? undefined : stops[index];

    return stop === undefined ? false : focusStop(stop);
  };
}

/** A list's runs (`VirtualRuns`), held from its first draw to its last. */
export function useVirtualRuns(): VirtualRuns {
  const [runs] = useState((): VirtualRuns => {
    const held = new Set<RefObject<VirtualRowsHandle | null>>();

    return {
      hold: (run) => {
        held.add(run);

        return () => {
          held.delete(run);
        };
      },
      bringIn: (key, then) => [...held].some((run) => run.current?.bringIn(key, then) === true),
      keys: () => {
        // Note that a run is placed by its first row drawn, since every run holding a row draws one.
        const placed = [...held].flatMap((run) => {
          const handle = run.current;
          const first = handle?.drawnKeys()[0];
          const row = first === undefined ? undefined : handle?.rowElement(first);

          return handle === null || handle === undefined || row === undefined
            ? []
            : [{ handle, row }];
        });

        placed.sort((a, b) =>
          a.row.compareDocumentPosition(b.row) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1,
        );

        return placed.flatMap(({ handle }) => handle.keys());
      },
    };
  });

  return runs;
}

/**
 * Whether the frame a run first drew in has painted, answered in a
 * transition, so the rows past the view it then draws give way to anything
 * the reader does meanwhile.
 */
function useFirstFramePainted(): boolean {
  const [painted, setPainted] = useState(false);
  useEffect(() => {
    if (painted) return undefined;

    return afterPaint(() => startTransition(() => setPainted(true)));
  }, [painted]);

  return painted;
}

export function VirtualRows({
  scroller,
  keys,
  estimate,
  gap = 0,
  overscan,
  anchor = VIRTUAL_ROWS_ANCHOR.START,
  listItems = false,
  options = false,
  holdsFocus = false,
  paddingEnd = 0,
  shiftedBy,
  onAtEnd,
  className,
  rowClassName,
  handle,
  "aria-label": label,
  onPointerDown,
  "data-row-drop-rows": dropRows,
  block: wears,
  measurements = NO_MEASUREMENTS,
  onMeasurements,
  opensAt,
  children,
}: {
  /** The element that scrolls, which the rows stand in. */
  scroller: RefObject<HTMLElement | null>;
  /** Each row's key, in order: what its height is kept by. */
  keys: readonly string[];
  /** The height a row is taken to have before it is measured, in pixels. */
  estimate: number;
  /** The room between two rows, in pixels. */
  gap?: number;
  /** How many rows past each edge of the view are drawn, from the run's first frame on; unsaid, none until that frame has painted, and a few from then on. */
  overscan?: number | undefined;
  /** Which end keeps the reader's place: the first row unless said, or the last, as a log's. */
  anchor?: VirtualRowsAnchor;
  /** Whether each row is a list item of the caller's own, wearing the place it is handed, in a run that is a `<ul>` wrapping none. */
  listItems?: boolean;
  /** Whether each row is an option of the caller's own listbox, wearing the place it is handed, in a run of no role of its own that wraps none. */
  options?: boolean;
  /** Whether a row holding the keyboard stays drawn wherever the run is scrolled, as a list the keyboard walks keeps it. */
  holdsFocus?: boolean;
  /** The room after the last row, in pixels, which the virtualizer counts as the run's own (`paddingEnd`), as a log's room at its end. */
  paddingEnd?: number;
  /** A box whose resizing moves where the run stands in its scroller, as the list holding it among other runs. */
  shiftedBy?: RefObject<HTMLElement | null> | undefined;
  /** Hears whether the scroller stands at its end (`isAtEnd()`) each time the virtualizer's state changes, a scroll's start and end among it. */
  onAtEnd?: ((atEnd: boolean) => void) | undefined;
  className?: string | undefined;
  /** The class each row wears beside its own, or the class the row at an index wears; the caller's own where its rows are list items. */
  rowClassName?: string | ((index: number) => string) | undefined;
  handle?: RefObject<VirtualRowsHandle | null> | undefined;
  /** What the run is called, to a reader, as a group's rows are named by its head. */
  "aria-label"?: string | undefined;
  /** Hears a press on the run's block, where its rows are dragged (`use-row-drag.ts`). */
  onPointerDown?: PointerEventHandler<HTMLElement> | undefined;
  /** Says the run keeps an order of its own that a row dragged into it is dropped at a place in (`use-row-drag.ts`). */
  "data-row-drop-rows"?: "" | undefined;
  /** What the block wears beside the run's own, where the run is a list of the caller's own, as `List`'s is. */
  block?: VirtualRowsBlock | undefined;
  /** What the run measured when it was last drawn, which it lays its rows out by until it measures them again, as a page drawn again stands where it was left. */
  measurements?: VirtualRowMeasurements | undefined;
  /** Hears what the run measured as it goes, to hand back as `measurements` when it is drawn again. */
  onMeasurements?: ((measured: VirtualRowMeasurements) => void) | undefined;
  /** Where a run anchored to its end opens instead of its end, as it was left scrolled (`placeAt`); its end where none is handed or its row is no longer among the keys. */
  opensAt?: VirtualRowAt | undefined;
  /** Draws the row at an index, which wears `place` where its rows are list items or options of the caller's own. */
  children: (index: number, place: VirtualRowPlace) => ReactNode;
}): ReactNode {
  const block = useRef<HTMLElement | null>(null);
  const [margin, setMargin] = useState(0);
  const painted = useFirstFramePainted();
  const drawnPast = overscan ?? (painted ? DEFAULT_OVERSCAN : FIRST_FRAME_OVERSCAN);
  // Whether the run draws on to its last row, which a run anchored to its end does until its first frame has painted or it is taken from its end (`rangeExtractor`).
  const drawsToEnd = useRef(false);
  const takenFromEnd = useRef(false);
  const latestKeys = useRef(keys);
  latestKeys.current = keys;
  // Note that the key reader changes as the keys do, because the virtualizer reads every row's key again only when it does: a row moved to another place, the run as long as before, would otherwise stand under the key of the row that stood there, and two rows under one key leave a row drawn that no row is any longer.
  const steady = useSteadyKeys(keys);
  const getItemKey = useCallback((index: number) => steady[index] ?? index, [steady]);
  const fromEnd = anchor === VIRTUAL_ROWS_ANCHOR.END;
  drawsToEnd.current = fromEnd && overscan === undefined && !painted && !takenFromEnd.current;
  // The row holding the keyboard, by its key, which is drawn wherever the run is scrolled.
  const focused = useRef<string | undefined>(undefined);

  // Note that a run anchored to its end draws on to its last row until its
  // first frame has painted, because it opens there by the window's height
  // (`initialRect`), and once its scroller, shorter than the window, is
  // measured, the rows under the view it was first laid out in would be let
  // go and drawn again as its scroll to its end is heard. A run taken from
  // its end before then, as a find steps to a match far up a log just
  // opened, draws only the rows near where it was taken, since every row
  // between there and its end would otherwise be drawn at once.
  const rangeExtractor = useCallback((range: Range) => {
    const drawn = defaultRangeExtractor(
      drawsToEnd.current ? { ...range, endIndex: range.count - 1 } : range,
    );

    const key = focused.current;
    const at = key === undefined ? -1 : latestKeys.current.indexOf(key);

    if (at < 0 || drawn.includes(at)) return drawn;

    return [...drawn, at].sort((a, b) => a - b);
  }, []);

  // A row is measured as the docs' default does, but one not laid out answers what the virtualizer last measured of it (`useCachedMeasurements`), its layout read only where it measured nothing.
  const measured = useCallback(
    (
      element: HTMLElement,
      entry: ResizeObserverEntry | undefined,
      instance: Virtualizer<HTMLElement, HTMLElement>,
    ): number => {
      const height = measureElement(element, entry, instance);

      if (height > 0 || element.getClientRects().length > 0) return height;
      const key = element.getAttribute(VIRTUAL_ROW_KEY_ATTRIBUTE) ?? "";

      return instance.itemSizeCache.get(key) ?? estimate;
    },
    [estimate],
  );

  // What the run measured when last drawn, taken once, as the virtualizer reads it once.
  const [seed] = useState(() => [...measurements]);
  // The virtualizer, once made, which the run's first offset is read from.
  const made = useRef<Virtualizer<HTMLElement, HTMLElement> | null>(null);
  // Note that a run read from its top keeps the row the reader is on where it stood as rows land or move above it in the run, as TanStack Virtual keeps a run anchored to its end: the row is read as the rows last stood, before the virtualizer is handed the new ones, and put back once it lays them out.
  // A run above it in the scroller growing, which moves where this one stands, is the page's to answer (`useNewAbove`), so the reader's place is put back once.
  const laidOut = useRef(steady);
  const held = useRef<HeldRow | undefined>(undefined);

  if (!fromEnd && laidOut.current !== steady) {
    laidOut.current = steady;
    held.current = made.current === null ? undefined : heldRowOf(made.current);
  }

  const virtualizer = useVirtualizer<HTMLElement, HTMLElement>({
    count: keys.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => estimate,
    getItemKey,
    gap,
    overscan: drawnPast,
    rangeExtractor,
    scrollMargin: margin,
    anchorTo: fromEnd ? "end" : "start",
    scrollEndThreshold: fromEnd ? AT_END_PX : END_THRESHOLD_PX,
    paddingEnd,
    initialMeasurementsCache: seed,
    // Note that a run anchored to its start opens wherever its scroller stands, kept as the reader left it, since several runs may share it.
    // One anchored to its end opens at its end, by what its rows measured or are estimated at, so its first draw is of the rows it opens on,
    // rather than of its first rows, drawn and measured and then let go as its scroll to its end lands.
    initialOffset: () =>
      fromEnd && made.current !== null
        ? endOffsetOf(made.current)
        : (scroller.current?.scrollTop ?? 0),
    measureElement: measured,
    observeElementRect: sizeWhileShown,
    initialRect: windowRect(),
    onChange: (instance) => onAtEnd?.(instance.isAtEnd()),
    directDomUpdates: true,
    directDomUpdatesMode: "position",
  });

  made.current = virtualizer;

  // The row the reader was on is put back where it stood, before the screen is drawn.
  useLayoutEffect(() => {
    const row = held.current;
    held.current = undefined;

    if (row === undefined) return;
    const placed = virtualizer.measurementsCache[steady.indexOf(row.key)];
    const top = virtualizer.scrollElement?.scrollTop;

    if (placed === undefined || top === undefined) return;
    const drift = placed.start + row.into - top;

    if (Math.abs(drift) >= HELD_DRIFT) virtualizer.scrollToOffset(top + drift);
  }, [steady, virtualizer]);

  // What the run measured is handed back as it is let go, the rows it measured alone (`takeSnapshot()`).
  const heard = useRef(onMeasurements);
  heard.current = onMeasurements;
  useEffect(() => () => heard.current?.(virtualizer.takeSnapshot()), [virtualizer]);
  // A scroll the reader starts takes over from one the run is still bringing to its target, as the docs ask (`cancelScroll()`).
  useEffect(() => {
    const box = scroller.current;

    if (box === null) return;
    const cancel = () => virtualizer.cancelScroll();

    const keyed = (event: KeyboardEvent) => {
      if (SCROLL_KEYS.has(event.key)) cancel();
    };

    box.addEventListener("wheel", cancel, { passive: true });
    box.addEventListener("touchstart", cancel, { passive: true });
    box.addEventListener("keydown", keyed);

    return () => {
      box.removeEventListener("wheel", cancel);
      box.removeEventListener("touchstart", cancel);
      box.removeEventListener("keydown", keyed);
    };
  }, [scroller, virtualizer]);
  // A run anchored to its end opens there once the virtualizer holds its scroller and the scroller is laid out, and only once, so a page kept hidden and shown again leaves it where the reader left it.
  // Note that a scroller not laid out, as one first drawn in a pane not shown yet, has no end to open at: the scroll would settle at its top and count as done, so the run waits for its size (`sized`).
  // A run handed the place it was left at opens there instead, once, where its row still stands among the keys.
  const opened = useRef(false);
  const leftAt = useRef(opensAt);
  useLayoutEffect(() => {
    const box = virtualizer.scrollElement;

    if (!fromEnd || opened.current || box === null || box.clientHeight === 0) return;
    opened.current = true;
    const at = leftAt.current;

    const row =
      at === undefined ? undefined : virtualizer.measurementsCache[steady.indexOf(at.key)];

    const rows = block.current;

    if (at === undefined || row === undefined || rows === null) {
      virtualizer.scrollToEnd();

      return;
    }

    // Note that the run is taken from its end first, so it draws only the rows near its place, and its block is read where it stands now, since the margin the virtualizer lays it by may not be known yet.
    takenFromEnd.current = true;
    drawsToEnd.current = false;
    const within = row.start - virtualizer.options.scrollMargin;
    virtualizer.scrollToOffset(Math.round(offsetWithin(rows, box)) + within + at.into);
  });

  const holdBlock = useCallback(
    (element: HTMLElement | null) => {
      block.current = element;
      virtualizer.containerRef(element);
    },
    [virtualizer],
  );

  const blockRef = wears?.ref;

  const heldBlock = useMemo(
    () => (blockRef === undefined ? holdBlock : joinRefs(holdBlock, blockRef)),
    [holdBlock, blockRef],
  );

  // The run's place in the scroller as last read, so a read that finds the block where it stood draws nothing.
  const marginRead = useRef(margin);

  // Reads where the rows' block stands below whatever the scroller draws above it, its padding among it (`scrollMargin`), and lays the run by it where it moved, through `lay`.
  const placeBlock = useCallback(
    (lay: (at: number) => void) => {
      const element = block.current;
      const box = scroller.current;

      if (element === null || box === null) return;
      const at = Math.round(offsetWithin(element, box));

      if (at === marginRead.current) return;
      marginRead.current = at;
      lay(at);
    },
    [scroller],
  );

  // How often the run has been drawn again for its scroller's size: as it first finds its scroller, and as it is sized while a run anchored to its end waits to open.
  const [sized, setSized] = useState(0);
  // The observer that reads the block's place once a layout is done, which the rows' moving asks for again (below).
  const watching = useRef<ResizeObserver | null>(null);
  // Note that the run draws again as it first finds its scroller, because the scroller is the caller's, whose ref is set only after the run's own layout effects, and the virtualizer takes it as it draws.
  // Note that where the block stands is read once the layout that moved it is done, in the observer's callback, never mid-commit as the rows change or on a scroll's draw,
  // because reading it then lays the whole window out again, once for every run whose rows moved. The observer hears the scroller, the box that moves the run, and the
  // block sized anew, and the block observed anew as the rows move, which a run moved past another without a size changing needs. A place that moved is drawn before the
  // frame is painted (`flushSync`), as the commit that moved the block would have drawn it.
  useEffect(() => {
    const box = scroller.current;

    if (box === null) return;
    setSized((count) => count + 1);

    const heard = new ResizeObserver(() => {
      placeBlock((at) => flushSync(() => setMargin(at)));

      if (fromEnd && !opened.current) setSized((count) => count + 1);
    });

    heard.observe(box);
    const shifting = shiftedBy?.current;

    if (shifting !== undefined && shifting !== null) heard.observe(shifting);
    const element = block.current;

    if (element !== null) heard.observe(element);
    watching.current = heard;

    return () => {
      watching.current = null;
      heard.disconnect();
    };
  }, [scroller, shiftedBy, placeBlock, fromEnd]);
  // Note that the block is read before the screen is drawn as the run is first drawn and as it first finds its scroller, so its first frame lays the rows where they stand.
  useLayoutEffect(() => {
    placeBlock(setMargin);
  }, [sized, placeBlock]);
  // As the rows move, the block is observed anew, which the observer answers once the layout is done, so a run whose list moved it past another is read where it now stands.
  useLayoutEffect(() => {
    const heard = watching.current;
    const element = block.current;

    if (heard === null || element === null || steady.length === 0) return;
    heard.unobserve(element);
    heard.observe(element);
  }, [steady]);
  const bringing = useRef<Bringing | undefined>(undefined);

  const rowElement = useCallback(
    (key: string) =>
      block.current?.querySelector<HTMLElement>(
        `:scope > [${VIRTUAL_ROW_KEY_ATTRIBUTE}="${CSS.escape(key)}"]`,
      ) ?? undefined,
    [],
  );

  // Note that the range is let go of its end before the scroll is written, because the virtualizer reads its range as it hears the scroll, ahead of any draw.
  const takeFromEnd = useCallback(() => {
    takenFromEnd.current = true;
    drawsToEnd.current = false;
  }, []);

  const runHandle = useMemo(
    (): VirtualRowsHandle => ({
      bringIn: (key, then) => {
        const index = latestKeys.current.indexOf(key);

        if (index === -1) return false;
        takeFromEnd();
        virtualizer.scrollToIndex(index, { align: "center" });
        // Note that a row already drawn is handed on at once, since it may draw no more as the scroll moves it.
        const row = rowElement(key);

        if (row === undefined) bringing.current = { key, drawn: then };
        else then?.(row);

        return true;
      },
      rowElement,
      drawnKeys: () =>
        [...(block.current?.children ?? [])].flatMap((row) => {
          const key = row.getAttribute(VIRTUAL_ROW_KEY_ATTRIBUTE);

          return key === null ? [] : [key];
        }),
      keys: () => latestKeys.current,
      scrollToEnd: () => virtualizer.scrollToEnd(),
      scrollBy: (delta) => {
        takeFromEnd();
        virtualizer.scrollBy(delta);
      },
      placeAt: () => placeAtOf(virtualizer),
    }),
    [virtualizer, rowElement, takeFromEnd],
  );

  useImperativeHandle(handle, () => runHandle, [runHandle]);
  useLayoutEffect(() => {
    const element = block.current;

    if (element === null) return;
    RUNS.set(element, runHandle);

    return () => {
      RUNS.delete(element);
    };
  }, [runHandle]);
  // A row brought in is handed on once it is drawn.
  useLayoutEffect(() => {
    const asked = bringing.current;

    if (asked === undefined) return;
    const row = rowElement(asked.key);

    if (row === undefined) return;
    bringing.current = undefined;
    asked.drawn?.(row);
  });
  // Each row's place, kept while it stands at the same index of a run as long, so a row drawn again as the run scrolls is handed the same one.
  const places = useRef(new Map<VirtualItem["key"], VirtualRowPlace>());

  const placeOf = (item: VirtualItem): VirtualRowPlace => {
    const held = places.current.get(item.key);

    if (
      held !== undefined &&
      held["data-index"] === item.index &&
      held["aria-setsize"] === keys.length
    ) {
      return held;
    }

    const place: VirtualRowPlace = {
      ref: virtualizer.measureElement,
      style: ROW_STYLE,
      "data-index": item.index,
      [VIRTUAL_ROW_KEY_ATTRIBUTE]: String(item.key),
      "aria-setsize": keys.length,
      "aria-posinset": item.index + 1,
    };

    places.current.set(item.key, place);

    return place;
  };

  useLayoutEffect(() => {
    const listed = new Set<VirtualItem["key"]>(steady);

    for (const key of places.current.keys()) if (!listed.has(key)) places.current.delete(key);
  }, [steady]);
  const items: VirtualItem[] = virtualizer.getVirtualItems();
  const own = listItems || options ? "ui-virtual-rows ui-virtual-items" : "ui-virtual-rows";

  const run = {
    ...wears,
    ref: heldBlock,
    className: className === undefined ? own : `${own} ${className}`,
    "aria-label": label,
    onPointerDown,
    "data-row-drop-rows": dropRows,
    // Note that the block says which end keeps the reader's place, so a list reading its rows as its entries (`useNewAbove`) reads those of a run read from its top alone, never a log's.
    "data-run-anchor": anchor,
    // Note that the row holding the keyboard is kept as it takes it and let go as it loses it, a row taking it from another being kept in its place.
    ...(holdsFocus && {
      onFocus: (event: FocusEvent<HTMLElement>) => {
        focused.current =
          rowHolding(block.current, event.target)?.getAttribute(VIRTUAL_ROW_KEY_ATTRIBUTE) ??
          undefined;
        wears?.onFocus?.(event);
      },
      onBlur: () => {
        focused.current = undefined;
      },
    }),
  };

  if (listItems) {
    return (
      // biome-ignore lint/a11y/noRedundantRoles: Safari's VoiceOver stops reading a list drawn without its markers as a list unless it says so, as `Stack`'s lists say.
      <ul {...run} role="list">
        {items.map((item) => (
          <Fragment key={item.key}>{children(item.index, placeOf(item))}</Fragment>
        ))}
      </ul>
    );
  }

  if (options) {
    return (
      <div {...run}>
        {items.map((item) => (
          <Fragment key={item.key}>{children(item.index, placeOf(item))}</Fragment>
        ))}
      </div>
    );
  }

  return (
    // biome-ignore lint/a11y/useSemanticElements: the block is a flow of the caller's own rows, which a <ul>'s list styling and a <li>'s marker would reach.
    <div {...run} role="list">
      {items.map((item) => {
        const place = placeOf(item);

        return (
          // biome-ignore lint/a11y/useSemanticElements: see the block above.
          <div
            key={item.key}
            ref={place.ref}
            style={place.style}
            data-index={item.index}
            role="listitem"
            aria-setsize={place["aria-setsize"]}
            aria-posinset={place["aria-posinset"]}
            {...{ [VIRTUAL_ROW_KEY_ATTRIBUTE]: place[VIRTUAL_ROW_KEY_ATTRIBUTE] }}
            className={rowClassOf(rowClassName, item.index)}
          >
            {children(item.index, place)}
          </div>
        );
      })}
    </div>
  );
}
