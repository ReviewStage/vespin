import {
  memo,
  type ReactNode,
  type RefObject,
  useCallback,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { cn } from "../../cn.js";
import { comboboxOptionId } from "../combobox/combobox.js";
import { useComboboxField } from "../combobox/use-combobox-field.js";
import { dropBelowStart, MENU_DETAIL, Menu, type MenuEntry, useMenu } from "../menu/menu.js";
import { MENU_SURFACE_FLOW, MenuSurface } from "../menu/menu-surface.js";
import { OneLine } from "../one-line/one-line.js";

export interface TranscriptRailMark {
  readonly key: string;
  readonly sender: string;
  readonly words: string;
  readonly face?: React.JSX.Element | undefined;
  readonly tag?: ReactNode;
  readonly shown: boolean;
}

const RAIL_LABEL = "Messages to the agent";

const PRESS_LABEL = "Go to a message";

const FEWEST = 2;

const BUBBLE_PAD = 2;

const COLUMN =
  "ui-transcript-rail pointer-events-none absolute inset-y-0 left-0 z-1 flex w-ui-16 items-center";

const PRESS =
  "pointer-events-auto flex max-h-full w-full cursor-default appearance-none flex-col border-0 bg-transparent p-0 py-ui-12";

const LINE_SLOT = "flex h-ui-8 min-h-ui-2 w-full shrink items-center pl-ui-4";

const LINE = "block h-ui-2 w-ui-8 rounded-ui-full bg-muted-foreground opacity-60";

const BUBBLE =
  "pointer-events-none absolute inset-y-0 left-0 w-ui-16 bg-secondary transition-[clip-path,opacity] duration-(--ui-duration-pane) ease-pane";

const STACK_REACH = 3;

const STACK =
  "pointer-events-none absolute top-0 left-ui-16 transition-transform duration-(--ui-duration-pane) ease-spring";

const PILL_PLACE =
  "group/pill pointer-events-none absolute top-0 left-0 cursor-press py-ui-2 pl-ui-4 transition-transform duration-(--ui-duration-pane) ease-spring";

const PILL_WORDS =
  "flex max-w-popover-wide items-center gap-icon-gap-compact px-ui-4 text-caption group-data-[far=1]/pill:opacity-80 group-data-[far=2]/pill:opacity-60 group-data-[far=3]/pill:opacity-40 group-hover/pill:opacity-100!";

const NARROW_PRESS =
  "pointer-events-auto flex max-h-full w-full cursor-press appearance-none flex-col items-start overflow-hidden border-0 bg-transparent p-0 py-ui-8 pl-ui-4";

const NARROW_SLOT = "flex h-ui-6 min-h-ui-2 shrink items-center";

interface BubbleClip {
  readonly top: number;
  readonly bottom: number;
}

interface BubbleState {
  readonly clip: BubbleClip | undefined;
  readonly shown: boolean;
}

interface RailLayout {
  readonly middles: readonly number[];
  readonly room: number;
  readonly top: number;
}

function sheetEntries(
  marks: readonly TranscriptRailMark[],
  onJump: (key: string) => void,
): MenuEntry[][] {
  return [
    marks.map((mark) => ({
      key: mark.key,
      ...(mark.face === undefined ? undefined : { icon: mark.face }),
      label: mark.sender,
      tag: mark.tag,
      detail: mark.words,
      detailPlace: MENU_DETAIL.CLAMPED,
      onSelect: () => onJump(mark.key),
    })),
  ];
}

function readLayout(box: HTMLElement, slots: readonly (HTMLElement | null)[]): RailLayout {
  return {
    middles: slots.map((slot) => (slot === null ? 0 : slot.offsetTop + slot.offsetHeight / 2)),
    room: box.clientHeight,
    top: box.getBoundingClientRect().top,
  };
}

function nearestLine(middles: readonly number[], y: number): number {
  let best = 0;

  for (let index = 1; index < middles.length; index++) {
    if (Math.abs((middles[index] ?? 0) - y) < Math.abs((middles[best] ?? 0) - y)) best = index;
  }

  return best;
}

function lastShown(marks: readonly TranscriptRailMark[]): number {
  const at = marks.findLastIndex((mark) => mark.shown);

  return at === -1 ? marks.length - 1 : at;
}

function useBubble(
  column: RefObject<HTMLElement | null>,
  slots: RefObject<(HTMLElement | null)[]>,
  marks: readonly TranscriptRailMark[],
): BubbleState {
  const [clip, setClip] = useState<BubbleClip | undefined>(undefined);
  const shown = marks.flatMap((mark, index) => (mark.shown ? [index] : []));
  const first = shown[0];
  const last = shown[shown.length - 1];

  useLayoutEffect(() => {
    const box = column.current;

    if (box === null) return;

    const read = () => {
      const from = first === undefined ? null : slots.current[first];
      const to = last === undefined ? null : slots.current[last];

      if (from == null || to == null) return;
      const top = Math.max(from.offsetTop - BUBBLE_PAD, 0);
      const bottom = Math.max(box.clientHeight - (to.offsetTop + to.offsetHeight) - BUBBLE_PAD, 0);

      setClip((was) => (was?.top === top && was.bottom === bottom ? was : { top, bottom }));
    };

    read();
    const sized = new ResizeObserver(read);
    sized.observe(box);

    return () => sized.disconnect();
  }, [column, slots, first, last, marks.length]);

  return { clip, shown: first !== undefined };
}

function Bubble({ bubble }: { bubble: BubbleState }): React.JSX.Element {
  const { clip } = bubble;

  return (
    <span
      aria-hidden
      className={cn(BUBBLE, bubble.shown && clip !== undefined ? "opacity-100" : "opacity-0")}
      style={
        clip === undefined
          ? undefined
          : { clipPath: `inset(${clip.top}px 0 ${clip.bottom}px 0 round var(--radius-ui-6))` }
      }
    />
  );
}

function NarrowRail({
  marks,
  onJump,
}: {
  marks: readonly TranscriptRailMark[];
  onJump: (key: string) => void;
}): React.JSX.Element {
  const menu = useMenu(true);
  const column = useRef<HTMLDivElement | null>(null);
  const slots = useRef<(HTMLElement | null)[]>([]);
  const bubble = useBubble(column, slots, marks);

  return (
    <div ref={column} className={COLUMN}>
      <Bubble bubble={bubble} />
      <button
        type="button"
        aria-label={RAIL_LABEL}
        className={NARROW_PRESS}
        {...menu.trigger(dropBelowStart)}
      >
        {marks.map((mark, index) => (
          <span
            key={mark.key}
            ref={(slot) => {
              slots.current[index] = slot;
            }}
            className={NARROW_SLOT}
          >
            <span className={LINE} />
          </span>
        ))}
      </button>
      {menu.drawn === undefined ? null : (
        <Menu
          label={RAIL_LABEL}
          menu={menu.drawn}
          groups={sheetEntries(marks, onJump)}
          onClose={menu.close}
        />
      )}
    </div>
  );
}

const StackPill = memo(function StackPill({
  mark,
}: {
  mark: TranscriptRailMark;
}): React.JSX.Element {
  return (
    <MenuSurface flow={MENU_SURFACE_FLOW.TOOLBAR}>
      <span className={PILL_WORDS}>
        {mark.face === undefined ? null : <span className="flex flex-none">{mark.face}</span>}
        <OneLine className="min-w-0 flex-none" words={mark.sender}>
          {mark.sender}
        </OneLine>
        <OneLine className="min-w-0 text-muted-foreground" words={mark.words}>
          {mark.words}
        </OneLine>
      </span>
    </MenuSurface>
  );
});

function stackPlace(index: number, active: number): number {
  return Math.max(-STACK_REACH - 1, Math.min(index - active, STACK_REACH + 1));
}

function placeStack(
  pills: readonly (HTMLElement | null)[],
  from: number,
  to: number,
  open: boolean,
  pill: number,
): void {
  const reach = STACK_REACH + 1;
  const first = Math.max(0, Math.min(from, to) - reach);
  const last = Math.min(pills.length - 1, Math.max(from, to) + reach);

  for (let index = first; index <= last; index++) {
    const at = stackPlace(index, to);
    const element = pills[index];

    if (element == null) continue;
    const shown = open && Math.abs(index - to) <= STACK_REACH;

    element.style.transform = `translateY(${at * pill - pill / 2}px)`;
    element.style.opacity = shown ? "1" : "0";
    element.style.pointerEvents = shown ? "auto" : "none";
    element.dataset.far = String(Math.abs(index - to));
  }
}

const RailLine = memo(function RailLine({
  index,
  slots,
}: {
  index: number;
  slots: RefObject<(HTMLElement | null)[]>;
}): React.JSX.Element {
  const hold = useCallback(
    (slot: HTMLElement | null) => {
      slots.current[index] = slot;
    },
    [index, slots],
  );

  return (
    <span ref={hold} className={LINE_SLOT}>
      <span className={LINE} />
    </span>
  );
});

const PILL_WAITING: React.CSSProperties = { opacity: 0, transform: "translateY(0px)" };

const StackOption = memo(function StackOption({
  mark,
  index,
  id,
  selected,
  pills,
  onChoose,
}: {
  mark: TranscriptRailMark;
  index: number;
  id: string;
  selected: boolean;
  pills: RefObject<(HTMLElement | null)[]>;
  onChoose: (index: number) => void;
}): React.JSX.Element {
  const hold = useCallback(
    (element: HTMLElement | null) => {
      pills.current[index] = element;
    },
    [index, pills],
  );

  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: the rail's press reads the keys and names this option active, as a field steers a menu.
    <div
      ref={hold}
      id={id}
      role="option"
      tabIndex={-1}
      aria-selected={selected}
      className={PILL_PLACE}
      style={PILL_WAITING}
      onClick={() => onChoose(index)}
    >
      <StackPill mark={mark} />
    </div>
  );
});

function WideRail({
  marks,
  onJump,
}: {
  marks: readonly TranscriptRailMark[];
  onJump: (key: string) => void;
}): React.JSX.Element {
  const [pointed, setPointed] = useState(false);
  const [focused, setFocused] = useState(false);
  const [shut, setShut] = useState(false);
  const [active, setActive] = useState(-1);
  const column = useRef<HTMLElement | null>(null);
  const slots = useRef<(HTMLElement | null)[]>([]);
  const pills = useRef<(HTMLElement | null)[]>([]);
  const stack = useRef<HTMLDivElement | null>(null);
  const inFront = useRef(-1);
  const layout = useRef<RailLayout | undefined>(undefined);
  const pillHeight = useRef(0);
  const opened = useRef(false);
  const [armed, setArmed] = useState(false);
  const listId = useId();
  const bubble = useBubble(column, slots, marks);
  const open = (pointed || focused) && !shut;

  const measure = (): RailLayout | undefined => {
    const box = column.current;

    if (box === null) return undefined;
    layout.current = readLayout(box, slots.current);

    return layout.current;
  };

  const moveTo = (to: number) => {
    const read = layout.current ?? measure();
    const box = stack.current;

    if (read === undefined || box === null || to < 0) return;

    if (pillHeight.current === 0) pillHeight.current = pills.current[0]?.offsetHeight ?? 0;

    const pill = pillHeight.current;
    const span = STACK_REACH * pill + pill;
    const center = Math.max(span, Math.min(read.middles[to] ?? 0, read.room - span));
    placeStack(pills.current, inFront.current < 0 ? to : inFront.current, to, opened.current, pill);
    box.style.transform = `translateY(${center}px)`;
    inFront.current = to;
  };

  useLayoutEffect(() => {
    const box = column.current;

    if (box === null) return;

    const sized = new ResizeObserver(() => {
      layout.current = undefined;
    });

    sized.observe(box);

    return () => sized.disconnect();
  }, []);

  useLayoutEffect(() => {
    const last = marks.length - 1;

    layout.current = undefined;
    inFront.current = Math.min(inFront.current, last);
    setActive((was) => Math.min(was, last));

    if (opened.current) moveTo(inFront.current);
  }, [marks]);

  useLayoutEffect(() => {
    opened.current = open;
    moveTo(inFront.current);
  }, [open]);

  const choose = useCallback(
    (index: number) => {
      const mark = marks[index];

      if (mark === undefined) return;
      setShut(true);
      onJump(mark.key);
    },
    [marks, onJump],
  );

  const field = useComboboxField({
    open,
    active,
    count: marks.length,
    controls: open ? listId : undefined,
    activeId: open && focused && active >= 0 ? comboboxOptionId(listId, active) : undefined,
    onActiveChange: (to) => {
      moveTo(to);
      setActive(to);
    },
    onChoose: choose,
    onEnter: () => setShut(false),
    onEscape: () => setShut(true),
    onKey: (event) => {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") setShut(false);
    },
  });

  const selected = open && focused ? active : -1;

  const lines = useMemo(
    () => marks.map((mark, index) => <RailLine key={mark.key} index={index} slots={slots} />),
    [marks],
  );

  const options = useMemo(
    () =>
      armed &&
      marks.map((mark, index) => (
        <StackOption
          key={mark.key}
          mark={mark}
          index={index}
          id={comboboxOptionId(listId, index)}
          selected={index === selected}
          pills={pills}
          onChoose={choose}
        />
      )),
    [armed, marks, listId, selected, choose],
  );

  const point = (clientY: number) => {
    const read = layout.current ?? measure();

    if (read === undefined) return;
    const at = nearestLine(read.middles, clientY - read.top);

    if (at !== inFront.current) moveTo(at);
  };

  return (
    <nav
      ref={column}
      aria-label={RAIL_LABEL}
      className={COLUMN}
      onPointerEnter={(event) => {
        setArmed(true);
        measure();
        point(event.clientY);
        setShut(false);
        setPointed(true);
      }}
      onPointerMove={(event) => {
        if (event.target instanceof Node && stack.current?.contains(event.target)) return;
        point(event.clientY);
      }}
      onPointerLeave={() => setPointed(false)}
    >
      <Bubble bubble={bubble} />
      <button
        type="button"
        aria-label={PRESS_LABEL}
        className={PRESS}
        {...field.field}
        onKeyDown={(event) => field.onKeyDown(event)}
        onFocus={() => {
          setArmed(true);
          measure();
          const target = pointed ? inFront.current : lastShown(marks);

          moveTo(target);
          setActive(target);
          setShut(false);
          setFocused(true);
        }}
        onBlur={() => setFocused(false)}
        onClick={() => {
          if (open) choose(inFront.current);
        }}
      >
        {lines}
      </button>
      <div
        ref={stack}
        id={listId}
        role="listbox"
        aria-label={RAIL_LABEL}
        aria-hidden={!open}
        className={STACK}
      >
        {options}
      </div>
    </nav>
  );
}

export function TranscriptRail({
  marks,
  narrow,
  onJump,
}: {
  marks: readonly TranscriptRailMark[];
  narrow: boolean;
  onJump: (key: string) => void;
}): React.JSX.Element | null {
  if (marks.length < FEWEST) return null;

  if (narrow) return <NarrowRail marks={marks} onJump={onJump} />;

  return <WideRail marks={marks} onJump={onJump} />;
}
