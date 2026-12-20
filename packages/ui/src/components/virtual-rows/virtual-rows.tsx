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
import { AnimatePresence, type MotionProps, type MotionStyle, m, useIsPresent } from "motion/react";
import {
  type ComponentPropsWithRef,
  type CSSProperties,
  type FocusEvent,
  type KeyboardEventHandler,
  memo,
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
  useReducer,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import { afterPaint } from "../../after-paint.js";
import { joinRefs } from "../../join-refs.js";
import { offsetWithin } from "../../offset-within.js";
import { type RovingReach, reachedKey, rovingItemIn } from "../roving-keys/roving-keys.js";

export const VIRTUAL_ROW_KEY_ATTRIBUTE = "data-row-key";

export interface VirtualRowsHandle {
  readonly bringIn: (key: string, then?: (row: HTMLElement) => void) => boolean;
  readonly rowElement: (key: string) => HTMLElement | undefined;
  readonly blockElement: () => HTMLElement | undefined;
  readonly drawnKeys: () => readonly string[];
  readonly keys: () => readonly string[];
  readonly scrollToEnd: () => void;
  readonly scrollBy: (delta: number) => void;
  readonly placeAt: () => VirtualRowAt | undefined;
}

const RUNS = new WeakMap<Element, VirtualRowsHandle>();

export function runHolding(row: Element): VirtualRowsHandle | undefined {
  const block = row.closest(".ui-virtual-rows");

  return block === null ? undefined : RUNS.get(block);
}

export interface VirtualRuns {
  readonly hold: (run: RefObject<VirtualRowsHandle | null>) => () => void;
  readonly bringIn: (key: string, then?: (row: HTMLElement) => void) => boolean;
  readonly keys: () => readonly string[];
}

interface Bringing {
  readonly key: string;
  readonly drawn: ((row: HTMLElement) => void) | undefined;
}

const DEFAULT_OVERSCAN = 4;

const FIRST_FRAME_OVERSCAN = 0;

const SCROLL_KEYS = new Set(["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "]);

const END_THRESHOLD_PX = 80;

const AT_END_PX = 2;

const HELD_DRIFT = 0.5;

export interface VirtualRowsBlock {
  readonly ref?: Ref<HTMLElement> | undefined;
  readonly id?: string | undefined;
  readonly onKeyDown?: KeyboardEventHandler<HTMLElement> | undefined;
  readonly onFocus?: ((event: FocusEvent<HTMLElement>) => void) | undefined;
  readonly [data: `data-${string}`]: string | undefined;
}

const ROW_STYLE: CSSProperties = { position: "absolute", insetInline: 0 };

export const VIRTUAL_ROWS_ANCHOR = {
  START: "start",
  END: "end",
} as const;

export type VirtualRowsAnchor = (typeof VIRTUAL_ROWS_ANCHOR)[keyof typeof VIRTUAL_ROWS_ANCHOR];

export const VIRTUAL_ROW_CONTAIN = {
  NONE: "none",
  PAINT: "paint",
} as const;

type VirtualRowContain = (typeof VIRTUAL_ROW_CONTAIN)[keyof typeof VIRTUAL_ROW_CONTAIN];

export type VirtualRowContainOf = VirtualRowContain | ((index: number) => VirtualRowContain);

export interface VirtualRowAt {
  readonly key: string;
  readonly into: number;
}

export type VirtualRowMeasurements = readonly VirtualItem[];

const NO_MEASUREMENTS: VirtualRowMeasurements = [];

export interface VirtualRowPlace {
  readonly ref: (element: HTMLElement | null) => void;
  readonly style: CSSProperties;
  readonly "data-index": number;
  readonly "data-row-key": string;
  readonly "aria-setsize": number;
  readonly "aria-posinset": number;
  readonly motion?: MotionProps | undefined;
}

function glideOf(key: string, entering: boolean): MotionProps {
  return {
    layout: "position",
    layoutId: key,
    initial: entering ? { opacity: 0 } : false,
    animate: { opacity: 1 },
    exit: { opacity: 0 },
  };
}

export function sizeWhileShown<Item extends Element>(
  instance: Virtualizer<HTMLElement, Item>,
  hear: (rect: Rect) => void,
): (() => void) | undefined {
  return observeElementRect(instance, (rect) => {
    if (rect.height > 0) hear(rect);
  });
}

const SERVER_RECT: Rect = { width: 1280, height: 800 };

function windowRect(): Rect {
  if (typeof window === "undefined") return SERVER_RECT;

  return { width: window.innerWidth, height: window.innerHeight };
}

function endOffsetOf(virtualizer: Virtualizer<HTMLElement, HTMLElement>): number {
  const view = virtualizer.scrollRect ?? virtualizer.options.initialRect ?? windowRect();

  return Math.max(virtualizer.getTotalSize() - view.height, 0);
}

function seenNone(
  virtualizer: Virtualizer<HTMLElement, HTMLElement> | null,
  range: Range,
): boolean {
  const first = virtualizer?.measurementsCache[range.startIndex];
  const last = virtualizer?.measurementsCache[range.endIndex];
  const top = virtualizer?.scrollOffset;
  const height = virtualizer?.scrollRect?.height;

  if (first === undefined || last === undefined || top == null || height === undefined)
    return false;

  return last.end <= top || first.start >= top + height;
}

function seenIn(
  virtualizer: Virtualizer<HTMLElement, HTMLElement> | null,
  box: HTMLElement,
): boolean {
  const rows = virtualizer?.measurementsCache;
  const first = rows?.[0];
  const last = rows?.at(-1);

  if (first === undefined || last === undefined) return true;

  return last.end > box.scrollTop && first.start < box.scrollTop + box.clientHeight;
}

function viewUndrawn(virtualizer: Virtualizer<HTMLElement, HTMLElement>): boolean {
  const range = virtualizer.range;

  if (range === null) return false;

  return virtualizer
    .getVirtualIndexes()
    .some(
      (index) =>
        index >= range.startIndex &&
        index <= range.endIndex &&
        !virtualizer.elementsCache.has(virtualizer.options.getItemKey(index)),
    );
}

function sameKeys(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((key, at) => key === b[at]);
}

interface HeldRow {
  readonly key: string;
  readonly into: number;
}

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

function placeAtOf(virtualizer: Virtualizer<HTMLElement, HTMLElement>): VirtualRowAt | undefined {
  const top = virtualizer.scrollElement?.scrollTop ?? 0;
  const first = virtualizer.measurementsCache[0];

  if (first === undefined) return undefined;
  const row = top <= first.start ? first : (virtualizer.getVirtualItemForOffset(top) ?? first);

  return { key: String(row.key), into: top - row.start };
}

function useSteadyKeys(keys: readonly string[]): readonly string[] {
  const held = useRef(keys);

  if (held.current !== keys && !sameKeys(held.current, keys)) held.current = keys;

  return held.current;
}

function rowClassOf(
  rowClassName: string | ((index: number) => string) | undefined,
  index: number,
): string {
  const own = Predicate.isFunction(rowClassName) ? rowClassName(index) : rowClassName;

  return own === undefined ? "ui-virtual-row" : `ui-virtual-row ${own}`;
}

function rowHolding(block: HTMLElement | null, target: EventTarget): Element | undefined {
  if (block === null || !(target instanceof Element)) return undefined;
  let at: Element | null = target;

  while (at !== null && at.parentElement !== block) at = at.parentElement;

  return at ?? undefined;
}

function focusItem(item: HTMLElement): void {
  item.focus();
}

export function reachInRun(
  run: RefObject<VirtualRowsHandle | null>,
  moveTo: (item: HTMLElement) => void = focusItem,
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
      moveTo(item);

      return true;
    }

    return handle.bringIn(key, (row) => {
      const reached = rovingItemIn(row);

      if (reached !== undefined) moveTo(reached);
    });
  };
}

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
        const placed = [...held].flatMap((run) => {
          const handle = run.current;
          const element = handle?.blockElement();

          return handle === null || handle === undefined || element === undefined
            ? []
            : [{ handle, element }];
        });

        placed.sort((a, b) =>
          a.element.compareDocumentPosition(b.element) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1,
        );

        return placed.flatMap(({ handle }) => handle.keys());
      },
    };
  });

  return runs;
}

type MotionClash = "onAnimationStart" | "onDrag" | "onDragStart" | "onDragEnd";

export function PlacedItem({
  motion,
  style,
  ...item
}: Omit<ComponentPropsWithRef<"li">, MotionClash> & {
  motion: VirtualRowPlace["motion"];
}): React.JSX.Element {
  const present = useIsPresent();

  if (motion === undefined) return <li {...item} style={style} />;

  return (
    <m.li
      {...item}
      {...motion}
      inert={!present || item.inert}
      // SAFETY: a placed row's style holds lengths and custom properties, which MotionStyle reads alike.
      style={style as MotionStyle}
    />
  );
}

function PlacedRow({
  motion,
  style,
  ...row
}: Omit<ComponentPropsWithRef<"div">, MotionClash> & {
  motion: VirtualRowPlace["motion"];
}): React.JSX.Element {
  const present = useIsPresent();

  if (motion === undefined) return <div {...row} style={style} />;

  return (
    <m.div
      {...row}
      {...motion}
      inert={!present || row.inert}
      // SAFETY: a placed row's style holds lengths and custom properties, which MotionStyle reads alike.
      style={style as MotionStyle}
    />
  );
}

type DrawRow = (index: number, place: VirtualRowPlace) => ReactNode;

const VirtualRowCell = memo(function VirtualRowCell({
  draw,
  index,
  place,
}: {
  draw: DrawRow;
  index: number;
  place: VirtualRowPlace;
}): ReactNode {
  return draw(index, place);
});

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
  contain = VIRTUAL_ROW_CONTAIN.NONE,
  listItems = false,
  glides = false,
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
  scroller: RefObject<HTMLElement | null>;
  keys: readonly string[];
  estimate: number;
  gap?: number;
  overscan?: number | undefined;
  anchor?: VirtualRowsAnchor;
  contain?: VirtualRowContainOf | undefined;
  listItems?: boolean;
  glides?: boolean;
  options?: boolean;
  holdsFocus?: boolean;
  paddingEnd?: number;
  shiftedBy?: RefObject<HTMLElement | null> | undefined;
  onAtEnd?: ((atEnd: boolean) => void) | undefined;
  className?: string | undefined;
  rowClassName?: string | ((index: number) => string) | undefined;
  handle?: RefObject<VirtualRowsHandle | null> | undefined;
  "aria-label"?: string | undefined;
  onPointerDown?: PointerEventHandler<HTMLElement> | undefined;
  "data-row-drop-rows"?: "" | undefined;
  block?: VirtualRowsBlock | undefined;
  measurements?: VirtualRowMeasurements | undefined;
  onMeasurements?: ((measured: VirtualRowMeasurements) => void) | undefined;
  opensAt?: VirtualRowAt | undefined;
  children: DrawRow;
}): ReactNode {
  const block = useRef<HTMLElement | null>(null);
  const [margin, setMargin] = useState<number | undefined>(undefined);
  const unplaced = margin === undefined && anchor !== VIRTUAL_ROWS_ANCHOR.END;
  const painted = useFirstFramePainted();
  const drawnPast = overscan ?? (painted ? DEFAULT_OVERSCAN : FIRST_FRAME_OVERSCAN);
  const drawsToEnd = useRef(false);
  const takenFromEnd = useRef(false);
  const latestKeys = useRef(keys);
  latestKeys.current = keys;
  const steady = useSteadyKeys(keys);
  const getItemKey = useCallback((index: number) => steady[index] ?? index, [steady]);
  const fromEnd = anchor === VIRTUAL_ROWS_ANCHOR.END;
  drawsToEnd.current = fromEnd && overscan === undefined && !painted && !takenFromEnd.current;
  const focused = useRef<string | undefined>(undefined);
  const made = useRef<Virtualizer<HTMLElement, HTMLElement> | null>(null);
  const [scrolledEarly, setScrolledEarly] = useState(false);
  const firstFrame = !fromEnd && overscan === undefined && !painted && !scrolledEarly;
  const leftUnseen = useRef(false);
  const [, redraw] = useReducer((count: number) => count + 1, 0);

  const rangeExtractor = useCallback(
    (range: Range) => {
      if (unplaced) return [];

      const unseen = seenNone(made.current, range);
      const blank = firstFrame && unseen;
      leftUnseen.current ||= blank;
      const reach = unseen && overscan === undefined ? { ...range, overscan: 0 } : range;

      const drawn = blank
        ? []
        : defaultRangeExtractor(
            drawsToEnd.current ? { ...reach, endIndex: range.count - 1 } : reach,
          );

      const key = focused.current;
      const at = key === undefined ? -1 : latestKeys.current.indexOf(key);

      if (at < 0 || drawn.includes(at)) return drawn;

      return [...drawn, at].sort((a, b) => a - b);
    },
    [unplaced, firstFrame, overscan],
  );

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

  const [seed] = useState(() => [...measurements]);
  const laidOut = useRef(steady);
  const held = useRef<HeldRow | undefined>(undefined);

  if (!fromEnd && laidOut.current !== steady) {
    laidOut.current = steady;
    held.current = made.current === null ? undefined : heldRowOf(made.current);
  }

  const inCommit = useRef(false);

  useLayoutEffect(() => {
    inCommit.current = true;
  });

  const virtualizer = useVirtualizer<HTMLElement, HTMLElement>({
    count: keys.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => estimate,
    getItemKey,
    gap,
    overscan: drawnPast,
    rangeExtractor,
    scrollMargin: margin ?? 0,
    anchorTo: fromEnd ? "end" : "start",
    scrollEndThreshold: fromEnd ? AT_END_PX : END_THRESHOLD_PX,
    paddingEnd,
    initialMeasurementsCache: seed,
    initialOffset: () =>
      fromEnd && made.current !== null
        ? endOffsetOf(made.current)
        : (scroller.current?.scrollTop ?? 0),
    measureElement: measured,
    observeElementRect: sizeWhileShown,
    initialRect: windowRect(),
    onChange: (instance, sync) => {
      if (sync && viewUndrawn(instance)) {
        if (inCommit.current) redraw();
        else flushSync(redraw);
      }

      onAtEnd?.(instance.isAtEnd());
    },
    useFlushSync: false,
    directDomUpdates: true,
    directDomUpdatesMode: "position",
  });

  made.current = virtualizer;

  useLayoutEffect(() => {
    if (!fromEnd && scroller.current === null) virtualizer.scrollOffset = null;
  });

  const recheck = useCallback(
    (lay: (early: boolean) => void) => {
      const box = scroller.current;

      const instance = made.current;

      if (!leftUnseen.current || box === null || !seenIn(instance, box)) return;
      leftUnseen.current = false;

      const handedOver = instance !== null && box.clientHeight > 0;

      if (handedOver) instance.scrollRect = { width: box.clientWidth, height: box.clientHeight };
      lay(true);

      if (handedOver) instance.options.onChange?.(instance, false);
    },
    [scroller],
  );

  useEffect(() => {
    const box = scroller.current;

    if (!firstFrame || box === null) return undefined;

    const moved = () => recheck((early) => flushSync(() => setScrolledEarly(early)));
    box.addEventListener("scroll", moved, { passive: true });

    return () => box.removeEventListener("scroll", moved);
  }, [firstFrame, scroller, recheck]);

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

  const heard = useRef(onMeasurements);
  heard.current = onMeasurements;
  useEffect(() => () => heard.current?.(virtualizer.takeSnapshot()), [virtualizer]);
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

  const marginRead = useRef<number | undefined>(margin);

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

  const [sized, setSized] = useState(0);
  const watching = useRef<ResizeObserver | null>(null);
  useEffect(() => {
    const box = scroller.current;

    if (box === null) {
      setMargin((placed) => placed ?? 0);

      return;
    }

    setSized((count) => count + 1);

    const heard = new ResizeObserver(() => {
      placeBlock((at) => flushSync(() => setMargin(at)));
      recheck((early) => flushSync(() => setScrolledEarly(early)));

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
  }, [scroller, shiftedBy, placeBlock, fromEnd, recheck]);
  useLayoutEffect(() => {
    placeBlock(setMargin);

    if (marginRead.current !== undefined || fromEnd) return;
    queueMicrotask(() => placeBlock((at) => flushSync(() => setMargin(at))));
  }, [sized, placeBlock, fromEnd]);
  useLayoutEffect(() => {
    if (!firstFrame) leftUnseen.current = false;

    if (!leftUnseen.current) return undefined;

    const frame = requestAnimationFrame(() => {
      placeBlock((at) => flushSync(() => setMargin(at)));
      recheck((early) => flushSync(() => setScrolledEarly(early)));
    });

    return () => cancelAnimationFrame(frame);
  });
  useLayoutEffect(() => {
    const heard = watching.current;
    const element = block.current;

    if (heard === null || element === null || steady.length === 0) return;
    heard.unobserve(element);
    heard.observe(element);
  }, [steady]);
  const bringing = useRef<Bringing | undefined>(undefined);
  const handing = useRef<(() => void) | undefined>(undefined);
  useEffect(() => () => handing.current?.(), []);

  const rowElement = useCallback(
    (key: string) =>
      block.current?.querySelector<HTMLElement>(
        `:scope > [${VIRTUAL_ROW_KEY_ATTRIBUTE}="${CSS.escape(key)}"]`,
      ) ?? undefined,
    [],
  );

  const takeFromEnd = useCallback(() => {
    takenFromEnd.current = true;
    drawsToEnd.current = false;
  }, []);

  const inViewOnce = useCallback(
    (index: number) => {
      const at = marginRead.current;
      const box = scroller.current;
      const row = virtualizer.measurementsCache[index];

      if (!unplaced || at === undefined || box === null || row === undefined) return false;
      const top = row.start - virtualizer.options.scrollMargin + at;

      return top >= box.scrollTop && top + row.size <= box.scrollTop + box.clientHeight;
    },
    [unplaced, scroller, virtualizer],
  );

  const centerIfLeft = useCallback(
    (key: string) => {
      const row = rowElement(key);
      const box = scroller.current;
      const index = latestKeys.current.indexOf(key);

      if (row === undefined || box === null || index === -1) return;
      const shown = row.getBoundingClientRect();
      const view = box.getBoundingClientRect();

      if (shown.top >= view.top && shown.bottom <= view.bottom) return;
      virtualizer.scrollToIndex(index, { align: "center" });
    },
    [rowElement, scroller, virtualizer],
  );

  const runHandle = useMemo(
    (): VirtualRowsHandle => ({
      bringIn: (key, then) => {
        const index = latestKeys.current.indexOf(key);

        if (index === -1) return false;

        handing.current?.();
        handing.current = undefined;
        bringing.current = undefined;
        opened.current = true;
        const placing = marginRead.current === undefined && !fromEnd;

        if (placing) placeBlock(setMargin);

        if (inViewOnce(index)) {
          bringing.current = { key, drawn: then };

          return true;
        }

        takeFromEnd();
        virtualizer.scrollToIndex(index, { align: placing || unplaced ? "auto" : "center" });
        const row = rowElement(key);

        const drawn = (): void => {
          handing.current = afterPaint(() => {
            handing.current = undefined;
            const at = latestKeys.current.indexOf(key);

            if (at === -1) return;
            const shown = rowElement(key);

            if (shown === undefined) {
              bringing.current = { key, drawn };
              virtualizer.scrollToIndex(at, { align: "center" });

              return;
            }

            centerIfLeft(key);
            then?.(shown);
          });
        };

        if (row === undefined) bringing.current = { key, drawn };
        else drawn();

        return true;
      },
      rowElement,
      blockElement: () => block.current ?? undefined,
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
    [virtualizer, rowElement, takeFromEnd, placeBlock, fromEnd, inViewOnce, unplaced, centerIfLeft],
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
  useLayoutEffect(() => {
    const asked = bringing.current;

    if (asked === undefined) return;
    const row = rowElement(asked.key);

    if (row === undefined) return;
    bringing.current = undefined;
    asked.drawn?.(row);
  });

  const measureRow = useCallback(
    (element: HTMLElement | null) => {
      const was = inCommit.current;
      inCommit.current = true;

      try {
        virtualizer.measureElement(element);
      } finally {
        inCommit.current = was;
      }
    },
    [virtualizer],
  );

  const places = useRef(new Map<VirtualItem["key"], VirtualRowPlace>());
  const listedBefore = useRef<ReadonlySet<VirtualItem["key"]>>(new Set(steady));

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
      ref: measureRow,
      style: ROW_STYLE,
      "data-index": item.index,
      [VIRTUAL_ROW_KEY_ATTRIBUTE]: String(item.key),
      "aria-setsize": keys.length,
      "aria-posinset": item.index + 1,
      ...(glides && {
        motion: glideOf(String(item.key), !listedBefore.current.has(item.key)),
      }),
    };

    places.current.set(item.key, place);

    return place;
  };

  const items: VirtualItem[] = virtualizer.getVirtualItems();
  useLayoutEffect(() => {
    const listed = new Set<VirtualItem["key"]>(steady);
    listedBefore.current = listed;
    const drawn = new Set(items.map((item) => item.key));

    for (const key of places.current.keys())
      if (!listed.has(key) || (glides && !drawn.has(key))) places.current.delete(key);
  });
  useLayoutEffect(() => {
    inCommit.current = false;
  });
  const own = listItems || options ? "ui-virtual-rows ui-virtual-items" : "ui-virtual-rows";

  const run = {
    ...wears,
    ref: heldBlock,
    className: className === undefined ? own : `${own} ${className}`,
    "aria-label": label,
    onPointerDown,
    "data-row-drop-rows": dropRows,
    "data-run-anchor": anchor,
    "data-row-contain": Predicate.isFunction(contain) ? undefined : contain,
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
    const cells = items.map((item) => (
      <VirtualRowCell key={item.key} draw={children} index={item.index} place={placeOf(item)} />
    ));

    return (
      // biome-ignore lint/a11y/noRedundantRoles: Safari's VoiceOver stops reading a list drawn without its markers as a list unless it says so, as `Stack`'s lists say.
      <ul {...run} role="list">
        {glides ? <AnimatePresence initial={false}>{cells}</AnimatePresence> : cells}
      </ul>
    );
  }

  if (options) {
    return (
      <div {...run}>
        {items.map((item) => (
          <VirtualRowCell key={item.key} draw={children} index={item.index} place={placeOf(item)} />
        ))}
      </div>
    );
  }

  const rows = items.map((item) => {
    const place = placeOf(item);

    return (
      <PlacedRow
        key={item.key}
        motion={place.motion}
        ref={place.ref}
        style={place.style}
        data-index={item.index}
        role="listitem"
        aria-setsize={place["aria-setsize"]}
        aria-posinset={place["aria-posinset"]}
        {...{ [VIRTUAL_ROW_KEY_ATTRIBUTE]: place[VIRTUAL_ROW_KEY_ATTRIBUTE] }}
        data-row-contain={Predicate.isFunction(contain) ? contain(item.index) : undefined}
        className={rowClassOf(rowClassName, item.index)}
      >
        <VirtualRowCell draw={children} index={item.index} place={place} />
      </PlacedRow>
    );
  });

  return (
    // biome-ignore lint/a11y/useSemanticElements: the block is a flow of the caller's own rows, which a <ul>'s list styling and a <li>'s marker would reach.
    <div {...run} role="list">
      {glides ? <AnimatePresence initial={false}>{rows}</AnimatePresence> : rows}
    </div>
  );
}
