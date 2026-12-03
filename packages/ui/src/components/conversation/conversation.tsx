import { landedBelow } from "@repo/features/new-below-model";
import {
  type ComponentProps,
  createContext,
  type ReactNode,
  type RefObject,
  type UIEvent,
  useCallback,
  useContext,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { cn } from "../../cn.js";
import { cssCustomProperties } from "../../css.js";
import { standsAtEnd, useEndAnchor } from "../end-anchor/end-anchor.js";
import { Fill } from "../layout/layout.js";
import { NEW_ITEMS_TOWARD, NewItemsPill } from "../new-above/new-above.js";
import { ScrollArea } from "../scroll-area/scroll-area.js";
import {
  VIRTUAL_ROWS_ANCHOR,
  type VirtualRowAt,
  type VirtualRowMeasurements,
  type VirtualRowPlace,
  VirtualRows,
  type VirtualRowsHandle,
} from "../virtual-rows/virtual-rows.js";

const LOG_END_PROPERTY = "--conversation-log-end";

const NEAR_TOP_SCREENS = 1;

/** The events only a reader gives a log: a wheel, a touch, a key, or a press on its scroller or scrollbar. */
const READER_SCROLLS = ["wheel", "touchstart", "keydown", "pointerdown"] as const;

/** How long after the reader's wheel, touch, or key, or a scroll of theirs, a scroll is still theirs, as the scroll they started runs on. */
const READER_SCROLL_MS = 500;

/** The keys that scroll a log toward its top. */
const KEYS_TOWARD_TOP: ReadonlySet<string> = new Set(["PageUp", "Home", "ArrowUp"]);

/** Whether `target` takes typed words, where a key moves the caret rather than the log. */
function typesWords(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || target.tagName === "INPUT" || target.tagName === "TEXTAREA")
  );
}

const NO_KEYS: readonly string[] = [];

export class ConversationPlace {
  at: VirtualRowAt | undefined = undefined;
  measured: VirtualRowMeasurements = [];
}

interface ConversationScroll {
  readonly stuck: boolean;
  readonly landed: number;
  readonly sayKeys: (keys: readonly string[]) => void;
  readonly stick: () => void;
  readonly release: () => void;
  readonly overEnd: number;
  readonly list: RefObject<HTMLDivElement | null>;
  readonly place: ConversationPlace | undefined;
  readonly log: RefObject<HTMLDivElement | null>;
  readonly logEnd: number;
  readonly sayLogEnd: (room: number) => void;
  readonly hold: (rows: RefObject<VirtualRowsHandle | null>) => () => void;
  readonly onScroll: (event: UIEvent<HTMLDivElement>) => void;
}

const ConversationContext = createContext<ConversationScroll | undefined>(undefined);

function useConversation(): ConversationScroll {
  const context = useContext(ConversationContext);

  if (context === undefined)
    throw new Error("Conversation components must be used within Conversation");

  return context;
}

export type ConversationProps = ComponentProps<"div"> & {
  list?: RefObject<HTMLDivElement | null> | undefined;
  onNearTop?: (() => void) | undefined;
  overEnd?: number | undefined;
  keys?: readonly string[] | undefined;
  place?: ConversationPlace | undefined;
};

export function Conversation({
  className,
  children,
  list: handed,
  onNearTop,
  overEnd = 0,
  keys,
  place,
  style,
  ...props
}: ConversationProps): ReactNode {
  const own = useRef<HTMLDivElement>(null);
  const list = handed ?? own;
  const log = useRef<HTMLDivElement>(null);
  const [logEnd, setLogEnd] = useState(0);

  const sayLogEnd = useCallback(
    (room: number) => setLogEnd((was) => (was === room ? was : room)),
    [],
  );

  const rows = useRef<RefObject<VirtualRowsHandle | null> | undefined>(undefined);

  const toEnd = useCallback(() => {
    const run = rows.current?.current;

    if (run === null || run === undefined) return false;
    run.scrollToEnd();

    return true;
  }, []);

  const leftUp = useRef(place?.at !== undefined);

  const { stuck, stick, release } = useEndAnchor({
    scroller: list,
    content: log,
    toEnd,
    opensStuck: !leftUp.current,
  });

  const lines = useRef<readonly string[]>(NO_KEYS);
  const seen = useRef<readonly string[] | undefined>(undefined);
  const [landed, setLanded] = useState(0);

  const sayKeys = useCallback((said: readonly string[]) => {
    lines.current = said;
    const held = seen.current;
    setLanded(held === undefined ? 0 : landedBelow(held, said));
  }, []);

  useLayoutEffect(() => {
    seen.current = stuck ? undefined : lines.current;
    setLanded(0);
  }, [stuck]);

  useLayoutEffect(() => {
    if (keys !== undefined) sayKeys(keys);
  }, [keys, sayKeys]);

  const hold = useCallback(
    (run: RefObject<VirtualRowsHandle | null>) => {
      rows.current = run;

      if (leftUp.current) leftUp.current = false;
      else stick();

      return () => {
        if (rows.current === run) rows.current = undefined;
      };
    },
    [stick],
  );

  const lastTop = useRef(0);
  const nearTop = useRef(onNearTop);
  nearTop.current = onNearTop;

  const keepsToEnd = useRef(stuck);
  keepsToEnd.current = stuck;

  /** When the reader last moved the log with a wheel, a touch, or a key, or a scroll of theirs ran, by the events' clock; and whether they hold a pointer down on it, as on its scrollbar. */
  const readerAt = useRef(Number.NEGATIVE_INFINITY);
  const pressed = useRef(false);

  const askOlder = useCallback(
    (scrolled = false) => {
      const element = list.current;

      if (element === null) return;

      const top =
        keepsToEnd.current && !scrolled
          ? element.scrollHeight - element.clientHeight
          : element.scrollTop;

      if (top >= 0 && top <= element.clientHeight * NEAR_TOP_SCREENS) nearTop.current?.();
    },
    [list],
  );

  // Note that the page above is read only as the reader moves toward it, never as the log opens, grows, or is measured, since a page laid above the rows drawn moves every one of them: a wheel turned up, a touch drawn down, or a key toward the top asks for it at once, which reaches it where the log stands too short to scroll.
  useEffect(() => {
    const box = list.current;

    if (box === null) return undefined;
    const page = box.ownerDocument;
    let touchedAt: number | undefined;

    const moved = (event: Event) => {
      readerAt.current = event.timeStamp;
    };

    const wheeled = (event: WheelEvent) => {
      moved(event);

      if (event.deltaY < 0) askOlder();
    };

    const keyed = (event: KeyboardEvent) => {
      if (typesWords(event.target)) return;
      moved(event);

      if (KEYS_TOWARD_TOP.has(event.key)) askOlder();
    };

    const touched = (event: TouchEvent) => {
      moved(event);
      touchedAt = event.touches[0]?.clientY;
    };

    const drawn = (event: TouchEvent) => {
      moved(event);
      const at = event.touches[0]?.clientY;

      if (touchedAt !== undefined && at !== undefined && at > touchedAt) askOlder();
    };

    const held = () => {
      pressed.current = true;
    };

    const letGo = () => {
      pressed.current = false;
    };

    box.addEventListener("wheel", wheeled, { passive: true });
    box.addEventListener("keydown", keyed, { passive: true });
    box.addEventListener("touchstart", touched, { passive: true });
    box.addEventListener("touchmove", drawn, { passive: true });
    box.addEventListener("pointerdown", held, { passive: true });
    page.addEventListener("pointerup", letGo, { passive: true });
    page.addEventListener("pointercancel", letGo, { passive: true });

    return () => {
      box.removeEventListener("wheel", wheeled);
      box.removeEventListener("keydown", keyed);
      box.removeEventListener("touchstart", touched);
      box.removeEventListener("touchmove", drawn);
      box.removeEventListener("pointerdown", held);
      page.removeEventListener("pointerup", letGo);
      page.removeEventListener("pointercancel", letGo);
    };
  }, [list, askOlder]);

  // Note that a scroll is the reader's only while they hold a pointer on the log or just moved it, each scroll of theirs keeping the next one theirs as it runs on, so a row measured, a link brought in, or the log widening never reads the page above.
  const onScroll = useCallback(
    (event: UIEvent<HTMLDivElement>) => {
      const element = event.currentTarget;
      const up = element.scrollTop < lastTop.current;
      lastTop.current = element.scrollTop;
      const theirs = pressed.current || event.timeStamp - readerAt.current <= READER_SCROLL_MS;

      if (!theirs) return;
      readerAt.current = event.timeStamp;

      if (up) askOlder(true);
    },
    [askOlder],
  );

  const scroll = useMemo<ConversationScroll>(
    () => ({
      stuck,
      landed,
      sayKeys,
      stick,
      release,
      overEnd,
      list,
      place,
      log,
      logEnd,
      sayLogEnd,
      hold,
      onScroll,
    }),
    [
      stuck,
      landed,
      sayKeys,
      stick,
      release,
      overEnd,
      list,
      place,
      logEnd,
      sayLogEnd,
      hold,
      onScroll,
    ],
  );

  return (
    <ConversationContext value={scroll}>
      <Fill
        className={cn("conversation relative", className)}
        style={{
          ...style,
          ...cssCustomProperties({ "--conversation-over-end": `${String(overEnd)}px` }),
        }}
        {...props}
      >
        {children}
      </Fill>
    </ConversationContext>
  );
}

export const CONVERSATION_ALIGN = {
  START: "start",
  END: "end",
} as const;

type ConversationAlign = (typeof CONVERSATION_ALIGN)[keyof typeof CONVERSATION_ALIGN];

const ALIGN_CLASS = {
  [CONVERSATION_ALIGN.START]: "",
  [CONVERSATION_ALIGN.END]: "flex min-h-full flex-col justify-end",
} as const satisfies Record<ConversationAlign, string>;

export interface ConversationContentProps {
  className?: string | undefined;
  streams?: boolean | undefined;
  align?: ConversationAlign | undefined;
  children?: ReactNode;
}

export function ConversationContent({
  className,
  streams = false,
  align = CONVERSATION_ALIGN.START,
  children,
}: ConversationContentProps): ReactNode {
  const { list, log, onScroll, sayLogEnd } = useConversation();
  useLayoutEffect(() => {
    const element = log.current;

    if (element === null) return;
    const said = Number.parseFloat(getComputedStyle(element).getPropertyValue(LOG_END_PROPERTY));
    sayLogEnd(Number.isFinite(said) ? said : 0);
  }, [className, log, sayLogEnd]);

  return (
    <ScrollArea ref={list} role="log" aria-live={streams ? "off" : undefined} onScroll={onScroll}>
      <div
        ref={log}
        className={cn(
          "conversation-log px-content-inset pt-section-gap",
          ALIGN_CLASS[align],
          className,
        )}
      >
        {children}
      </div>
    </ScrollArea>
  );
}

export function ConversationRows({
  keys,
  estimate,
  gap,
  overscan,
  listItems = false,
  className,
  rowClassName,
  "aria-label": label,
  handle,
  ownLast,
  lines,
  children,
}: {
  keys: readonly string[];
  estimate: number;
  gap: number;
  overscan?: number | undefined;
  listItems?: boolean;
  className?: string | undefined;
  rowClassName?: string | ((index: number) => string) | undefined;
  "aria-label"?: string | undefined;
  handle?: RefObject<VirtualRowsHandle | null> | undefined;
  ownLast?: string | undefined;
  lines?: readonly string[] | undefined;
  children: (index: number, place: VirtualRowPlace) => ReactNode;
}): ReactNode {
  const { list, hold, stick, release, overEnd, logEnd, sayKeys, stuck, place } = useConversation();

  const run = useRef<VirtualRowsHandle>(null);
  useLayoutEffect(() => hold(run), [hold]);
  useEffect(() => {
    const box = list.current;

    if (place === undefined || box === null) return undefined;

    const keep = () => {
      place.at = standsAtEnd(box) ? undefined : run.current?.placeAt();
    };

    box.addEventListener("scroll", keep, { passive: true });

    return () => box.removeEventListener("scroll", keep);
  }, [place, list]);
  useEffect(() => {
    if (place !== undefined && stuck) place.at = undefined;
  }, [place, stuck]);

  const keepMeasured = useCallback(
    (measured: VirtualRowMeasurements) => {
      if (place !== undefined) place.measured = measured;
    },
    [place],
  );

  const counted = lines ?? keys;
  useLayoutEffect(() => sayKeys(counted), [counted, sayKeys]);
  const sent = useRef(ownLast);
  useLayoutEffect(() => {
    const was = sent.current;
    sent.current = ownLast;

    if (ownLast !== undefined && was !== undefined && ownLast !== was) stick();
  }, [ownLast, stick]);
  useImperativeHandle(handle, () => {
    const now = () => run.current;

    return {
      bringIn: (key, then) => {
        const lines = now();

        if (lines === null || !lines.keys().includes(key)) return false;
        release();

        return lines.bringIn(key, then);
      },
      rowElement: (key) => now()?.rowElement(key),
      drawnKeys: () => now()?.drawnKeys() ?? [],
      keys: () => now()?.keys() ?? [],
      scrollToEnd: stick,
      scrollBy: (delta) => {
        release();
        now()?.scrollBy(delta);
      },
      placeAt: () => now()?.placeAt(),
    };
  }, [stick, release]);

  return (
    <VirtualRows
      scroller={list}
      anchor={VIRTUAL_ROWS_ANCHOR.END}
      keys={keys}
      estimate={estimate}
      gap={gap}
      overscan={overscan}
      listItems={listItems}
      className={className}
      rowClassName={rowClassName}
      aria-label={label}
      handle={run}
      paddingEnd={logEnd + overEnd}
      opensAt={place?.at}
      measurements={place?.measured}
      onMeasurements={place === undefined ? undefined : keepMeasured}
    >
      {children}
    </VirtualRows>
  );
}

export function ConversationEmptyState({
  wide = false,
  children,
}: {
  wide?: boolean;
  children: ReactNode;
}): ReactNode {
  return (
    <div
      className={cn(
        "conversation-empty m-auto flex max-w-conversation-empty flex-col items-center justify-center gap-block-gap p-card text-center text-body text-muted-foreground",
        wide && "max-w-conversation-empty-wide",
      )}
    >
      {children}
    </div>
  );
}

export function ConversationLead({
  className,
  children,
}: {
  className?: string | undefined;
  children: ReactNode;
}): ReactNode {
  return (
    <Conversation>
      <ConversationContent className={className} streams>
        {children}
      </ConversationContent>
    </Conversation>
  );
}

export function ConversationGap({
  at,
  onReach,
  children,
}: {
  at: string;
  onReach: () => void;
  children: ReactNode;
}): ReactNode {
  const { list } = useConversation();
  const gap = useRef<HTMLDivElement>(null);
  const reach = useRef(onReach);
  reach.current = onReach;
  const reader = useRef(false);

  useEffect(() => {
    const box = list.current;
    const element = gap.current;

    if (box === null || element === null) return undefined;
    let asked = false;

    const near = () => {
      if (!reader.current || asked) return;
      const view = box.getBoundingClientRect();
      const stands = element.getBoundingClientRect();

      if (stands.bottom < view.top - view.height || stands.top > view.bottom + view.height) return;
      asked = true;
      reach.current();
    };

    const moved = () => {
      reader.current = true;
      near();
    };

    for (const kind of READER_SCROLLS) box.addEventListener(kind, moved, { passive: true });
    box.addEventListener("scroll", near, { passive: true });
    near();

    return () => {
      for (const kind of READER_SCROLLS) box.removeEventListener(kind, moved);
      box.removeEventListener("scroll", near);
    };
  }, [list, at]);

  return (
    <div ref={gap} className="ui-conversation-gap flex justify-center py-tight-gap">
      {children}
    </div>
  );
}

export function ConversationLanding({ children }: { children: ReactNode }): ReactNode {
  const { list, log, release } = useConversation();
  const line = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const box = list.current;
    const at = line.current;

    if (box === null || at === null) return undefined;

    const land = () => {
      box.scrollTop += at.getBoundingClientRect().top - box.getBoundingClientRect().top;
    };

    release();
    land();
    const heard = new ResizeObserver(land);
    const inside = log.current;

    if (inside !== null) heard.observe(inside, { box: "border-box" });

    const letGo = () => {
      heard.disconnect();

      for (const kind of READER_SCROLLS) box.removeEventListener(kind, letGo);
    };

    for (const kind of READER_SCROLLS) box.addEventListener(kind, letGo, { passive: true });

    return letGo;
  }, [list, log, release]);

  return <div ref={line}>{children}</div>;
}

export const FLOATING_OVER_LOG_CLASS =
  "absolute left-1/2 -translate-x-1/2 rounded-control shadow-floating-edge";

export function ConversationScrollButton(): ReactNode {
  const { stuck, landed, stick } = useConversation();

  if (stuck) return null;

  return <NewItemsPill toward={NEW_ITEMS_TOWARD.DOWN} count={landed} onShow={stick} />;
}
