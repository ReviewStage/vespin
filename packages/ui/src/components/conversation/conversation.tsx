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

/**
 * conversation.tsx -- AI Elements' Conversation: a log of messages that keeps to its newest line while the reader is there.
 *
 * Copied from the AI Elements registry (https://elements.ai-sdk.dev) and
 * restyled to our tokens. One change of substance: the registry's
 * Conversation scrolls on `use-stick-to-bottom`, which animates the scroll
 * on timings of its own, where docs/DESIGN.md has content land at once. So
 * the log here draws its lines through `ConversationRows`, TanStack
 * Virtual's run (`@repo/ui/virtual-rows`), and keeps to its newest line
 * through `@repo/ui/end-anchor`, the registry's contract without its
 * animation: the log opens at its end and keeps to it, whatever lands,
 * grows, or moves it, until the reader scrolls away, and lines put before
 * the first leave the reader's place where it was. The context the children
 * read is the registry's: whether the log keeps to its end (`stuck`), and a
 * way back there (`stick`).
 *
 * As the guide's log does, the log's scroll box holds nothing after the
 * rows: a line that stands after the messages, as an agent's working line
 * does, is drawn inside the last of them, which grows as the guide's
 * streaming reply grows, or is the run's last row, as an Inbox thread's
 * reply box is; and the log's room at its end is the virtualizer's own (`paddingEnd`), read from the theme (`--conversation-log-end`, a
 * length the stylesheet registers), and, where something floats over the
 * log's end, as the apps' windows an agent is using do, that much more
 * (`overEnd`), above which the way back to the newest line stands. The log
 * goes back to its end as the reader's own line lands (`ownLast`), as the
 * guide's example does on a send, and lets go of it as it is scrolled for
 * the reader to one of its lines (its handle's `bringIn` and `scrollBy`).
 *
 * A line landing while the reader has scrolled up the log never moves them,
 * and the way back to the newest line counts it, "↓ 3 new" (`@repo/ui`'s
 * `NewItemsPill`): a line counts where it stands after the last line the log
 * held as the reader left its end and was not among those, so older lines
 * read in above and lines opened up among those held count nothing, and the
 * count lets go as the log keeps to its end again. The lines are known by their keys, which `ConversationRows`
 * says, or the caller hands where it draws its lines itself (`keys`).
 *
 * A log handed a place to keep (`ConversationPlace`), as a Manager's chat
 * is by its page, keeps where the reader left it, as a chat app keeps a
 * channel's: let go while the reader stands scrolled up it, it opens on the
 * same line at the same height when it is drawn again, let go of its end,
 * and left at its end it opens at its end and keeps to it. A log handed
 * none opens at its end, as every log does.
 *
 * The log scrolls in `@repo/ui`'s `ScrollArea`, and holds its lines in one
 * block of its own inside it
 * (`.conversation-log`), which carries the log's padding. That block is
 * not a flex column. A flex item of a container with a definite height has
 * a definite height of its own once flexed, so a percentage height anywhere
 * inside a message would resolve against the message rather than fall back
 * to its content; a block child keeps the height it draws, whatever is
 * inside it.
 */

/** The theme's room at a log's end (`conversation.css`), registered as a length so it reads in pixels. */
const LOG_END_PROPERTY = "--conversation-log-end";

/** How near its top, in screens of the box, a log asks for the lines older than its first (`onNearTop`): one, so they land before the reader reaches them. */
const NEAR_TOP_SCREENS = 1;

/** No lines, as a log stands before any are said. */
const NO_KEYS: readonly string[] = [];

/**
 * Where a log was left, kept by whoever outlives it, as a page keeps it
 * across its visits: the line the reader stood scrolled to, none while
 * the log was left at its newest line or not yet left, and what its run
 * measured, which it lays its lines out by as it opens on that line.
 */
export class ConversationPlace {
  at: VirtualRowAt | undefined = undefined;
  measured: VirtualRowMeasurements = [];
}

interface ConversationScroll {
  /** Whether the log keeps to its end (`@repo/ui/end-anchor`). */
  readonly stuck: boolean;
  /** How many lines landed below the reader since they left the end. */
  readonly landed: number;
  /** Says the log's lines by their keys, first to last, as its run draws them. */
  readonly sayKeys: (keys: readonly string[]) => void;
  /** Takes the log to its end and keeps it there. */
  readonly stick: () => void;
  /** Lets go of the end, as the log is scrolled for the reader to one of its lines. */
  readonly release: () => void;
  /** The room, in pixels, what floats over the log's end takes (`overEnd`). */
  readonly overEnd: number;
  /** The scroll box, which `ConversationContent` is. */
  readonly list: RefObject<HTMLDivElement | null>;
  /** Where the log was left, which its run opens on and keeps as it is let go; none where nothing keeps it. */
  readonly place: ConversationPlace | undefined;
  /** The block the lines stand in inside the scroll box, which says the log's room at its end (`--conversation-log-end`). */
  readonly log: RefObject<HTMLDivElement | null>;
  /** The log's room at its end, in pixels, as its block last said it (`ConversationContent`). */
  readonly logEnd: number;
  /** Says the log's room at its end, as its block reads it from the theme. */
  readonly sayLogEnd: (room: number) => void;
  /** Holds the log's run of lines while it stands (`ConversationRows`); the answer lets it go. */
  readonly hold: (rows: RefObject<VirtualRowsHandle | null>) => () => void;
  /** Asks for older lines where the reader is near the top, or the lines do not fill the box. */
  readonly askOlder: () => void;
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
  /** The scroll box's ref, where the caller reads the box too; one of the log's own where none is handed. */
  list?: RefObject<HTMLDivElement | null> | undefined;
  /**
   * Asked for the lines older than its first, once the reader nears its top
   * or its lines do not fill it; none where no older lines stand. Lines put
   * before the first keep the reader's place.
   */
  onNearTop?: (() => void) | undefined;
  /**
   * The room, in pixels, what floats over the log's end takes, as the apps'
   * windows an agent is using do; none where nothing does. The log's end
   * makes that much more room, the way back to the newest line stands above
   * it, and a log standing at its end keeps to it as the room changes.
   */
  overEnd?: number | undefined;
  /**
   * The keys of its lines, first to last, where the caller draws them as
   * children of its own rather than through `ConversationRows`, which says
   * its own; the way back to the newest line counts those landing below the
   * reader.
   */
  keys?: readonly string[] | undefined;
  /** Where the log was left, kept by whoever outlives it, which it opens on and keeps as it is let go; none where the log opens at its end each time. */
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
  // The log's room at its end, as its block says it (`ConversationContent`).
  const [logEnd, setLogEnd] = useState(0);

  const sayLogEnd = useCallback(
    (room: number) => setLogEnd((was) => (was === room ? was : room)),
    [],
  );

  // The log's run of lines, while one stands.
  const rows = useRef<RefObject<VirtualRowsHandle | null> | undefined>(undefined);

  // The log is taken to its end by its run where one stands, so the virtualizer stays the one writer of its place.
  const toEnd = useCallback(() => {
    const run = rows.current?.current;

    if (run === null || run === undefined) return false;
    run.scrollToEnd();

    return true;
  }, []);

  // Whether the log opens on a line the reader left it scrolled to, rather than at its end.
  const leftUp = useRef(place?.at !== undefined);

  const { stuck, stick, release } = useEndAnchor({
    scroller: list,
    content: log,
    toEnd,
    opensStuck: !leftUp.current,
  });

  // The log's lines as last said, and those it held as the reader left its end, none while it keeps to it.
  const lines = useRef<readonly string[]>(NO_KEYS);
  const seen = useRef<readonly string[] | undefined>(undefined);
  const [landed, setLanded] = useState(0);

  const sayKeys = useCallback((said: readonly string[]) => {
    lines.current = said;
    const held = seen.current;
    setLanded(held === undefined ? 0 : landedBelow(held, said));
  }, []);

  // Note that the lines are taken as the reader leaves the end, and let go as the log keeps to it again, which clears the count.
  useLayoutEffect(() => {
    seen.current = stuck ? undefined : lines.current;
    setLanded(0);
  }, [stuck]);

  useLayoutEffect(() => {
    if (keys !== undefined) sayKeys(keys);
  }, [keys, sayKeys]);

  // Note that a run standing anew opens at its end, as an Inbox item's thread does in the box the item before it was scrolled in, but for the first of a log left scrolled up, which opens where it was left.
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

  // Where the log last stood, so a scroll is read as up or down from there.
  const lastTop = useRef(0);
  const nearTop = useRef(onNearTop);
  nearTop.current = onNearTop;

  const askOlder = useCallback(() => {
    const element = list.current;

    if (element === null) return;
    // Note that a scroll past the top, as Safari's bounce reports, is no place the reader stands, as the docs' example says.
    const top = element.scrollTop;

    if (top >= 0 && top <= element.clientHeight * NEAR_TOP_SCREENS) nearTop.current?.();
  }, [list]);

  // Note that the log asks as it opens too, since lines drawn before its scroll box stood asked of no box,
  // and a log that opens on all its lines draws none anew; its own effects run once its box's ref is set.
  useLayoutEffect(() => {
    askOlder();
  }, [askOlder]);

  const onScroll = useCallback(
    (event: UIEvent<HTMLDivElement>) => {
      const element = event.currentTarget;
      const up = element.scrollTop < lastTop.current;
      lastTop.current = element.scrollTop;

      if (up) askOlder();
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
      askOlder,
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
      askOlder,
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

export interface ConversationContentProps {
  /** The pane's own class on the block the lines stand in, which holds the log's padding. */
  className?: string | undefined;
  /**
   * Whether its lines are written as they stream in, as an agent's reply is,
   * so the log is no live region: a reader would hear each chunk as it
   * landed, and its owner says the line once it is whole instead.
   */
  streams?: boolean | undefined;
  children?: ReactNode;
}

/** The scroll box, a log of what follows, its lines in one block inside it. */
export function ConversationContent({
  className,
  streams = false,
  children,
}: ConversationContentProps): ReactNode {
  const { list, log, onScroll, sayLogEnd } = useConversation();
  // The log's room at its end, as the theme says it for the class its block wears, in pixels: a registered length, so it reads as one.
  // Note that it is read as the block stands and as its class changes, never on each render, because a style read just after React's changes makes the window restyle and lay out there and then: once for every write an agent's stream makes, and once for every key typed.
  useLayoutEffect(() => {
    const element = log.current;

    if (element === null) return;
    const said = Number.parseFloat(getComputedStyle(element).getPropertyValue(LOG_END_PROPERTY));
    sayLogEnd(Number.isFinite(said) ? said : 0);
  }, [className, log, sayLogEnd]);

  return (
    <ScrollArea ref={list} role="log" aria-live={streams ? "off" : undefined} onScroll={onScroll}>
      <div ref={log} className={cn("conversation-log px-content-inset pt-section-gap", className)}>
        {children}
      </div>
    </ScrollArea>
  );
}

/**
 * The log's lines, drawn only near the view (`@repo/ui/virtual-rows`), in
 * the log's own scroll box. The log keeps to its newest line as its header
 * says, and the run keeps the reader's place as lines land before its first.
 */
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
  /** The height a line is taken to have before it is drawn, in pixels. */
  estimate: number;
  /** The room between two lines, in pixels. */
  gap: number;
  /** How many lines past each edge of the view are drawn. */
  overscan?: number | undefined;
  /** Whether each line is a list item of the caller's own, wearing the place it is handed (`VirtualRows`' `listItems`). */
  listItems?: boolean;
  className?: string | undefined;
  /** The class each line wears, or the class the line at an index wears. */
  rowClassName?: string | ((index: number) => string) | undefined;
  /** What the lines are called, to a reader. */
  "aria-label"?: string | undefined;
  handle?: RefObject<VirtualRowsHandle | null> | undefined;
  /** The key of the reader's own newest line, which takes the log to its end as it lands; none where the reader has written none. */
  ownLast?: string | undefined;
  /**
   * The keys, first to last, of the rows that are lines landing in the log,
   * which the way back to the newest line counts, where some rows are not,
   * as a reply box's row and the reader's own replies on their way or not
   * delivered, which stand after the lines landing before them; every key
   * where none is handed.
   */
  lines?: readonly string[] | undefined;
  /** Draws the line at an index, which wears `place` where the lines are list items of the caller's own. */
  children: (index: number, place: VirtualRowPlace) => ReactNode;
}): ReactNode {
  const { list, hold, askOlder, stick, release, overEnd, logEnd, sayKeys, stuck, place } =
    useConversation();

  const run = useRef<VirtualRowsHandle>(null);
  useLayoutEffect(() => hold(run), [hold]);
  // Note that where the log stands is kept each time it scrolls, by where it stands alone, never as it is let go: by then its box may be hidden, as a thread drawn over a chat hides it, and read no scroll, so the place it was last shown at stands. None at its end, else the line it stands scrolled to.
  // The box is heard once it stands, after the run's own layout effects, since its ref is an ancestor's.
  useEffect(() => {
    const box = list.current;

    if (place === undefined || box === null) return undefined;

    const keep = () => {
      place.at = standsAtEnd(box) ? undefined : run.current?.placeAt();
    };

    box.addEventListener("scroll", keep, { passive: true });

    return () => box.removeEventListener("scroll", keep);
  }, [place, list]);
  // A log keeping to its end again, as one whose lines all fit does with no scroll to say so, keeps no place, so it opens at its end the next time.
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
  // The reader's own line landing takes the log back to its end; the line the log opened on does not, since the log opens there.
  const sent = useRef(ownLast);
  useLayoutEffect(() => {
    const was = sent.current;
    sent.current = ownLast;

    if (ownLast !== undefined && was !== undefined && ownLast !== was) stick();
  }, [ownLast, stick]);
  // Note that a scroll the caller asks for away from the end lets go of it first, so the log stays where it was taken; one to the end keeps to it.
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
  // Note that the lines changing may leave the box unfilled, which no scroll would say.
  useLayoutEffect(() => {
    askOlder();
  }, [keys, askOlder]);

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

/** What the log says instead of messages: a wait, or the line the caller draws, on a wider measure where `wide` says so. */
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

/**
 * What the log says at its top before its first line lands, as a line on
 * its way's working line, standing on the log's own inset where that line
 * will, so it stands still whatever docks over the composer. Its words are
 * no live region, since a working line says itself.
 */
export function ConversationLead({
  className,
  children,
}: {
  /** The pane's own class on the block the line stands in, as the log's. */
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

/** The reader's input that scrolls a log, which ends a landing's hold on its line. */
const READER_SCROLLS = ["wheel", "touchstart", "keydown", "pointerdown"] as const;

/**
 * A line the log opens on rather than its end, as a thread opened at its
 * New rule does: as it first stands, the log lets go of its end and brings
 * the line to its top, so the reader starts on the first unread words
 * however long they run. It keeps the line there as what stands above it
 * takes its size, a picture loading, until the reader scrolls the log
 * themselves. A line that stands later than the log lands it then.
 */
export function ConversationLanding({ children }: { children: ReactNode }): ReactNode {
  const { list, log, release } = useConversation();
  const line = useRef<HTMLDivElement>(null);

  // Note that it lands once every ref of the commit it stands in is set, the log's scroller among them, which a line drawn with its log is set after.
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

/**
 * What floats over a log in a slot of its own, centered across it, on a
 * ground of its own ringed and lifted off the lines: the line saying earlier
 * lines could not be read, over its top, so it moves no row of the log as it
 * comes and goes.
 */
export const FLOATING_OVER_LOG_CLASS =
  "absolute left-1/2 -translate-x-1/2 rounded-control shadow-floating-edge";

/**
 * The way back to the newest line, shown while the reader has scrolled away
 * from it, counting the lines landed below them since: `@repo/ui`'s one
 * pill, pointing down (`NewItemsPill`), "↓ 3 new" over the log's foot once
 * lines landed, the quiet "↓" in its bottom right corner while none did.
 */
export function ConversationScrollButton(): ReactNode {
  const { stuck, landed, stick } = useConversation();

  if (stuck) return null;

  return <NewItemsPill toward={NEW_ITEMS_TOWARD.DOWN} count={landed} onShow={stick} />;
}
