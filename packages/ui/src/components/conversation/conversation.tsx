import { landedBelow } from "@repo/brand/new-below";
import {
  createContext,
  memo,
  type ReactNode,
  type RefObject,
  type SyntheticEvent,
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
import { ArrowDownIcon } from "../../icons/lucide-glyphs.js";
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
  useMessageScroller,
  useMessageScrollerScrollable,
} from "../../shadcn/message-scroller.js";
import { BUTTON_CORNERS, BUTTON_VARIANT, IconButton } from "../button/button.js";
import { NEW_ITEMS_TOWARD, NewItemsPill } from "../new-above/new-above.js";
import { Tooltip } from "../tooltip/hint.js";
import {
  VIRTUAL_ROWS_ANCHOR,
  type VirtualRowAt,
  type VirtualRowContainOf,
  type VirtualRowMeasurements,
  type VirtualRowPlace,
  VirtualRows,
  type VirtualRowsHandle,
} from "../virtual-rows/virtual-rows.js";

const LOG_END_PROPERTY = "--conversation-log-end";

const END_PX = 2;

const UNMOVED_PX = 1;

const THREAD = "thread";

const NEAR_TOP_SCREENS = 1;

const READER_SCROLLS = ["wheel", "touchstart", "keydown", "pointerdown"] as const;

const READER_SCROLL_MS = 500;

const SCROLL_KEYS: ReadonlySet<string> = new Set([
  "ArrowUp",
  "ArrowDown",
  "PageUp",
  "PageDown",
  "Home",
  "End",
  " ",
]);

const KEYS_TOWARD_TOP: ReadonlySet<string> = new Set(["PageUp", "Home", "ArrowUp"]);

const MAIN_BUTTON = 0;

function gapOf(box: HTMLElement): number {
  return box.scrollHeight - box.clientHeight - box.scrollTop;
}

function standsAtEnd(box: HTMLElement): boolean {
  return gapOf(box) <= END_PX;
}

function canScrollToEnd(box: HTMLElement): boolean {
  return box.dataset.scrollable?.split(" ").includes("end") === true;
}

function typesWords(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || target.tagName === "INPUT" || target.tagName === "TEXTAREA")
  );
}

type SelectionAt = readonly [node: Node | null, offset: number];

const NO_SELECTION: SelectionAt = [null, 0];

function selectionNow(): SelectionAt {
  const selection = document.getSelection();

  return [selection?.focusNode ?? null, selection?.focusOffset ?? 0];
}

function broughtIn(box: HTMLElement, [node, offset]: SelectionAt, was: SelectionAt): boolean {
  if (node === null || !box.contains(node) || (node === was[0] && offset === was[1])) return false;
  const at = document.getSelection()?.getRangeAt(0).getBoundingClientRect();
  const view = box.getBoundingClientRect();

  return at !== undefined && at.bottom > view.top && at.top < view.bottom;
}

interface ReaderMoves {
  readonly theirs: () => boolean;
  readonly take: (up: boolean) => boolean;
  readonly hear: (heard: (towardTop: boolean) => void) => () => void;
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
  readonly virtualized: boolean;
  readonly hold: (rows: RefObject<VirtualRowsHandle | null>) => () => void;
  readonly onScroll: (event: UIEvent<HTMLDivElement>) => void;
  readonly onIntent: (event: SyntheticEvent<HTMLDivElement>) => void;
  readonly reader: ReaderMoves;
}

const ConversationContext = createContext<ConversationScroll | undefined>(undefined);

function useReaderMoves(list: RefObject<HTMLDivElement | null>): ReaderMoves {
  const at = useRef(Number.NEGATIVE_INFINITY);
  const pressed = useRef(false);
  const licensed = useRef(false);
  const licensedUp = useRef(false);
  const listeners = useRef(new Set<(towardTop: boolean) => void>());

  const theirs = useCallback(
    () => pressed.current || performance.now() - at.current <= READER_SCROLL_MS,
    [],
  );

  const take = useCallback(
    (up: boolean) => {
      if (!(up ? licensedUp.current : licensed.current) || !theirs()) return false;
      licensed.current = false;
      licensedUp.current = false;

      return true;
    },
    [theirs],
  );

  const hear = useCallback((heard: (towardTop: boolean) => void) => {
    listeners.current.add(heard);

    return () => {
      listeners.current.delete(heard);
    };
  }, []);

  useEffect(() => {
    const box = list.current;

    if (box === null) return undefined;
    const page = box.ownerDocument;
    const view = page.defaultView;
    let touchedAt: number | undefined;

    const moved = (towardTop: boolean) => {
      at.current = performance.now();
      licensed.current = true;
      licensedUp.current = towardTop;

      for (const heard of listeners.current) heard(towardTop);
    };

    const wheeled = (event: WheelEvent) => moved(event.deltaY < 0);

    const keyed = (event: KeyboardEvent) => {
      if (typesWords(event.target) || !SCROLL_KEYS.has(event.key)) return;
      moved(KEYS_TOWARD_TOP.has(event.key) || (event.key === " " && event.shiftKey));
    };

    const touched = (event: TouchEvent) => {
      touchedAt = event.touches[0]?.clientY;
      moved(false);
    };

    const drawn = (event: TouchEvent) => {
      const y = event.touches[0]?.clientY;

      moved(touchedAt !== undefined && y !== undefined && y > touchedAt);
    };

    const held = (event: PointerEvent) => {
      if (event.button !== MAIN_BUTTON) return;
      pressed.current = true;
      licensed.current = true;
      licensedUp.current = true;
    };

    const letGo = () => {
      pressed.current = false;
    };

    const focused = () => {
      at.current = performance.now();
    };

    box.addEventListener("focusin", focused, { passive: true });
    box.addEventListener("wheel", wheeled, { passive: true });
    box.addEventListener("keydown", keyed, { passive: true });
    box.addEventListener("touchstart", touched, { passive: true });
    box.addEventListener("touchmove", drawn, { passive: true });
    box.addEventListener("pointerdown", held, { passive: true });
    box.addEventListener("lostpointercapture", letGo, { passive: true });
    page.addEventListener("pointerup", letGo, { passive: true });
    page.addEventListener("pointercancel", letGo, { passive: true });
    page.addEventListener("contextmenu", letGo, { passive: true });
    view?.addEventListener("blur", letGo, { passive: true });

    return () => {
      box.removeEventListener("focusin", focused);
      box.removeEventListener("wheel", wheeled);
      box.removeEventListener("keydown", keyed);
      box.removeEventListener("touchstart", touched);
      box.removeEventListener("touchmove", drawn);
      box.removeEventListener("pointerdown", held);
      box.removeEventListener("lostpointercapture", letGo);
      page.removeEventListener("pointerup", letGo);
      page.removeEventListener("pointercancel", letGo);
      page.removeEventListener("contextmenu", letGo);
      view?.removeEventListener("blur", letGo);
    };
  }, [list]);

  return useMemo(() => ({ theirs, take, hear }), [theirs, take, hear]);
}

function useConversation(): ConversationScroll {
  const context = useContext(ConversationContext);

  if (context === undefined)
    throw new Error("Conversation components must be used within Conversation");

  return context;
}

export interface ConversationProps {
  list?: RefObject<HTMLDivElement | null> | undefined;
  onNearTop?: (() => void) | undefined;
  overEnd?: number | undefined;
  keys?: readonly string[] | undefined;
  place?: ConversationPlace | undefined;
  children: ReactNode;
}

export function Conversation(props: ConversationProps): ReactNode {
  return (
    <MessageScrollerProvider autoScroll scrollEdgeThreshold={END_PX}>
      <ConversationFrame {...props} />
    </MessageScrollerProvider>
  );
}

function ConversationFrame({
  children,
  list: handed,
  onNearTop,
  overEnd = 0,
  keys,
  place,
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
  const [virtualized, setVirtualized] = useState(false);

  const { scrollToEnd, scrollToMessage } = useMessageScroller();
  const stuck = !useMessageScrollerScrollable().end;
  const opensAway = useRef(place?.at !== undefined);
  const openedTop = useRef<number | undefined>(undefined);
  const leftUp = useRef(opensAway.current);

  const released = useRef(false);

  const follow = useCallback(() => {
    released.current = false;
    scrollToEnd();
  }, [scrollToEnd]);

  const stick = useCallback(() => {
    if (place !== undefined) place.at = undefined;
    follow();
    rows.current?.current?.scrollToEnd();
  }, [place, follow]);

  const release = useCallback(() => {
    const box = list.current;

    if (box === null || (box.clientHeight > 0 && box.scrollHeight <= box.clientHeight)) return;

    if (released.current && canScrollToEnd(box)) return;
    released.current = true;
    scrollToMessage(THREAD, { scrollMargin: -box.scrollTop });
  }, [list, scrollToMessage]);

  useLayoutEffect(() => {
    const box = list.current;

    if (!opensAway.current || box === null) return;

    if (openedTop.current !== undefined) box.scrollTop = openedTop.current;
    release();
  }, [list, release]);

  useEffect(() => {
    const box = list.current;
    const inside = log.current;

    if (box === null || inside === null) return undefined;

    const beforePaint = new ResizeObserver(() => {
      if (!released.current && !canScrollToEnd(box)) follow();
    });

    beforePaint.observe(box);
    beforePaint.observe(inside, { box: "border-box" });

    return () => beforePaint.disconnect();
  }, [list, follow]);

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
      setVirtualized(true);

      if (leftUp.current) {
        leftUp.current = false;
        openedTop.current = list.current?.scrollTop;
      } else stick();

      return () => {
        if (rows.current === run) {
          rows.current = undefined;
          setVirtualized(false);
        }
      };
    },
    [list, stick],
  );

  const lastTop = useRef(0);
  const lastSelection = useRef(NO_SELECTION);
  const nearTop = useRef(onNearTop);
  nearTop.current = onNearTop;

  const keepsToEnd = useRef(stuck);
  keepsToEnd.current = stuck;

  const reader = useReaderMoves(list);

  const askOlder = useCallback(
    (scrolled = false) => {
      const element = list.current;

      if (element === null) return;

      const top =
        keepsToEnd.current && !scrolled
          ? element.scrollHeight - element.clientHeight
          : element.scrollTop;

      if (top < 0 || top > element.clientHeight * NEAR_TOP_SCREENS) return;

      if (nearTop.current !== undefined && reader.take(true)) nearTop.current();
    },
    [list, reader],
  );

  useEffect(
    () => reader.hear((towardTop) => (towardTop ? askOlder() : undefined)),
    [reader, askOlder],
  );

  const onScroll = useCallback(
    (event: UIEvent<HTMLDivElement>) => {
      const element = event.currentTarget;
      const up = element.scrollTop < lastTop.current;
      lastTop.current = element.scrollTop;
      const selection = selectionNow();
      const found = broughtIn(element, selection, lastSelection.current);
      lastSelection.current = selection;

      if (gapOf(element) < UNMOVED_PX || (!up && standsAtEnd(element))) follow();
      else if (up && (found || reader.theirs())) release();

      if (up && reader.theirs()) askOlder(true);
    },
    [reader, askOlder, follow, release],
  );

  useEffect(
    () =>
      reader.hear((towardTop) => {
        const box = list.current;

        if (towardTop) release();
        else if (box !== null && gapOf(box) < UNMOVED_PX) follow();
      }),
    [reader, list, follow, release],
  );

  const onIntent = useCallback(
    (event: SyntheticEvent<HTMLDivElement>) => {
      if (!released.current && gapOf(event.currentTarget) < UNMOVED_PX) follow();
    },
    [follow],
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
      virtualized,
      hold,
      onScroll,
      onIntent,
      reader,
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
      virtualized,
      hold,
      onScroll,
      onIntent,
      reader,
    ],
  );

  return (
    <ConversationContext value={scroll}>
      <MessageScroller
        className="conversation"
        style={cssCustomProperties({ "--conversation-over-end": `${String(overEnd)}px` })}
      >
        {children}
      </MessageScroller>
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
  const { list, log, onScroll, onIntent, sayLogEnd, virtualized } = useConversation();
  useLayoutEffect(() => {
    const element = log.current;

    if (element === null) return;
    const said = Number.parseFloat(getComputedStyle(element).getPropertyValue(LOG_END_PROPERTY));
    sayLogEnd(Number.isFinite(said) ? said : 0);
  }, [className, log, sayLogEnd]);

  return (
    <MessageScrollerViewport
      ref={list}
      role="log"
      aria-live={streams ? "off" : undefined}
      preserveScrollOnPrepend={false}
      onScroll={onScroll}
      onWheel={onIntent}
      onTouchMove={onIntent}
      onKeyDown={onIntent}
    >
      <MessageScrollerContent
        ref={log}
        role="presentation"
        data-virtualized={virtualized ? "true" : undefined}
        className={cn(
          "conversation-log px-content-inset pt-section-gap",
          ALIGN_CLASS[align],
          className,
        )}
      >
        <MessageScrollerItem messageId={THREAD} className="conversation-thread">
          {children}
        </MessageScrollerItem>
      </MessageScrollerContent>
    </MessageScrollerViewport>
  );
}

export function ConversationRows({
  keys,
  estimate,
  gap,
  contain,
  rowClassName,
  handle,
  ownLast,
  lines,
  children,
}: {
  keys: readonly string[];
  estimate: number;
  gap: number;
  contain?: VirtualRowContainOf | undefined;
  rowClassName?: string | ((index: number) => string) | undefined;
  handle?: RefObject<VirtualRowsHandle | null> | undefined;
  ownLast?: string | undefined;
  lines?: readonly string[] | undefined;
  children: (index: number, place: VirtualRowPlace) => ReactNode;
}): ReactNode {
  const { list, hold, stick, release, overEnd, logEnd, sayKeys, place } = useConversation();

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
      blockElement: () => now()?.blockElement(),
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
      contain={contain}
      rowClassName={rowClassName}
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

export function ConversationEmptyState({ children }: { children: ReactNode }): ReactNode {
  return (
    <div className="conversation-empty m-auto flex max-w-conversation-empty-wide flex-col items-center justify-center gap-block-gap p-card text-center text-body text-muted-foreground">
      {children}
    </div>
  );
}

export function ConversationLead({ children }: { children: ReactNode }): ReactNode {
  return (
    <Conversation>
      <ConversationContent streams>{children}</ConversationContent>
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
  const { list, reader } = useConversation();
  const gap = useRef<HTMLDivElement>(null);
  const reach = useRef(onReach);
  reach.current = onReach;

  useEffect(() => {
    const box = list.current;
    const element = gap.current;

    if (box === null || element === null) return undefined;
    let asked = false;

    const near = () => {
      if (asked || !reader.theirs()) return;
      const view = box.getBoundingClientRect();
      const stands = element.getBoundingClientRect();

      if (stands.bottom < view.top - view.height || stands.top > view.bottom + view.height) return;

      if (!reader.take(false)) return;
      asked = true;
      reach.current();
    };

    const unhear = reader.hear(near);
    box.addEventListener("scroll", near, { passive: true });
    near();

    return () => {
      unhear();
      box.removeEventListener("scroll", near);
    };
  }, [list, reader, at]);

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

const NEWEST_LABEL = "Scroll to the newest line";

export const ConversationScrollButton = memo(function ConversationScrollButton(): ReactNode {
  const { stuck, landed, stick } = useConversation();

  if (stuck) return null;

  if (landed > 0) {
    return <NewItemsPill toward={NEW_ITEMS_TOWARD.DOWN} count={landed} onShow={stick} />;
  }

  return (
    <div className="conversation-scroll absolute right-conversation-scroll-end bottom-conversation-scroll flex rounded-disc bg-button-ground shadow-menu [--ui-button-ground:var(--ui-color-well)]">
      <Tooltip label={NEWEST_LABEL} fixedCopy>
        <MessageScrollerButton
          behavior="auto"
          onClick={stick}
          render={
            <IconButton
              label={NEWEST_LABEL}
              corners={BUTTON_CORNERS.ROUND}
              variant={BUTTON_VARIANT.OUTLINE}
              icon={<ArrowDownIcon aria-hidden="true" />}
            />
          }
        />
      </Tooltip>
    </div>
  );
});
