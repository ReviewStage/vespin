import type { ReactNode } from "react";
import { cn } from "../../cn.js";
import { STATUS_TONE } from "../../status-tone.js";
import { cappedCount } from "../count-figure/count-figure.js";

/**
 * bar-item.tsx -- one place in a phone's bar of places: its glyph over its name.
 *
 * A BarItem is a press that goes somewhere or opens something, standing in
 * a row of its kind (a flex row, which it shares equally). The place shown
 * (`current`) is announced as the page (`aria-current="page"`) and drawn in
 * the accent's ink on the selection's fill; the rest are muted. One that opens something says
 * whether it stands open (`expanded`), and one the room around it has made
 * inert takes no press. `onPointerDown` lets its caller mark the press
 * before the click lands. It takes no class or style.
 *
 * A `count` of what waits on the reader there stands as a badge on the
 * glyph's top corner, the figure alone, drawn "99+" past 99 (`cappedCount`), and is said after the item's name
 * with its noun ("Inbox, 3 need you"); it is left out at none. It is a
 * NavItem's count turned inside out, in its tone: the needs-you fill
 * (`STATUS_TONE.ATTENTION`) unless it is a tally (`STATUS_TONE.NEUTRAL`),
 * drawn in the muted ink's fill, so a place reads the same in the bar as in
 * a column of places.
 *
 * A phone's bar floats its places in one pill (`BarItems`), beside the one
 * action the bar offers (`BarAction`), a round press in the primary fill,
 * as a phone's own bars float their tabs beside a compose button.
 */

/** The press: a share of the bar, its glyph over its name in the caption's type, muted until it is the place shown, which stands on the selection's fill. */
const BAR_ITEM =
  "ui-bar-item flex min-h-ui-48 flex-1 basis-0 flex-col items-center justify-center gap-ui-2 border-0 bg-transparent [font-family:inherit] [font-style:inherit] [font-weight:inherit] text-caption text-muted-foreground rounded-ui-full aria-[current=page]:bg-fill-selected aria-[current=page]:text-accent-ink";

/** The pill a phone's places float in: a share of the bar's row, on the ground, lifted off the work by a floating edge. */
const BAR_ITEMS =
  "ui-bar-items flex min-w-0 flex-1 items-center rounded-ui-full bg-ground p-ui-4 shadow-floating-edge";

/** The bar's one action: a round press in the primary fill, as tall as the pill beside it, lifted as the pill is. */
const BAR_ACTION =
  "ui-bar-action flex size-bar-action flex-none items-center justify-center rounded-ui-full border-0 bg-primary text-primary-foreground shadow-floating-edge disabled:opacity-disabled [&_svg]:size-ui-24";

/**
 * What a place counts, as a badge on the glyph's top corner: a NavItem's
 * count turned inside out, in even figures, growing away from the glyph as
 * it lengthens. A ring of the ground the bar stands on parts it from the
 * glyph's strokes.
 */
const BAR_ITEM_COUNT =
  "absolute -top-ui-4 left-bar-count-reach h-caption-leading min-w-caption-leading rounded-ui-full px-ui-4 text-center text-caption font-emphasis tabular-nums shadow-bar-count-ring";

/** The tones a bar's count is drawn in: what needs the reader in white on the needs-you fill the "!" disc is drawn in, and a tally in the ground's ink on the muted ink. */
const BAR_COUNT_TONE = {
  [STATUS_TONE.ATTENTION]: "bg-attention-fill text-on-attention",
  [STATUS_TONE.NEUTRAL]: "bg-muted-foreground text-ground",
} as const;

/** The tone a bar's count is drawn in. */
export type BarCountTone = keyof typeof BAR_COUNT_TONE;

/** What a place counts: its figure, what it counts, as a reader hears it after the figure, and its tone. */
export interface BarCount {
  readonly value: number;
  /** Said after the figure to a reader, "need you"; the figure alone where absent. */
  readonly noun?: string | undefined;
  /** What needs the reader where absent; neutral for a tally. */
  readonly tone?: BarCountTone | undefined;
}

export interface BarItemProps {
  /** The glyph over its name, decoration a reader is not told. */
  icon: ReactNode;
  /** Its name, as drawn. */
  children: ReactNode;
  /** The name a reader is told, where the words drawn are a short form of it, as "Chief" for "Chief of Staff"; the words drawn where absent. */
  label?: string | undefined;
  /** Whether it is the place shown. */
  current?: boolean | undefined;
  /** Whether what it opens stands open; absent where it opens nothing. */
  expanded?: boolean | undefined;
  /** What waits on the reader there, drawn on its glyph and said after its name; left out at none. */
  count?: BarCount | undefined;
  /** Whether the room around it is inert, so it takes no press. */
  inert?: boolean | undefined;
  onPointerDown?: (() => void) | undefined;
  onPress: () => void;
}

/** What a count adds to its item's name, as a reader hears it: its figure, then its noun where it has one. */
function countWords(count: BarCount): string {
  return count.noun === undefined ? `, ${count.value}` : `, ${count.value} ${count.noun}`;
}

/** A place in a phone's bar; see the module's head. */
export function BarItem({
  icon,
  children,
  label,
  current = false,
  expanded,
  count,
  inert = false,
  onPointerDown,
  onPress,
}: BarItemProps): React.JSX.Element {
  const counted = count !== undefined && count.value > 0;
  const said = counted ? countWords(count) : "";

  return (
    <button
      type="button"
      className={BAR_ITEM}
      aria-label={label === undefined ? undefined : `${label}${said}`}
      aria-current={current ? "page" : undefined}
      aria-expanded={expanded}
      inert={inert}
      onPointerDown={onPointerDown}
      onClick={onPress}
    >
      <span className="relative flex [&_svg]:size-ui-20" aria-hidden="true">
        {icon}
        {counted ? (
          <span className={cn(BAR_ITEM_COUNT, BAR_COUNT_TONE[count.tone ?? STATUS_TONE.ATTENTION])}>
            {cappedCount(count.value)}
          </span>
        ) : null}
      </span>
      <span>
        {children}
        {counted ? <span className="ui-visually-hidden">{said}</span> : null}
      </span>
    </button>
  );
}

/** A phone bar's places, floating in one pill; see the module's head. */
export function BarItems({ children }: { children: ReactNode }): React.JSX.Element {
  return <div className={BAR_ITEMS}>{children}</div>;
}

export interface BarActionProps {
  /** The glyph, decoration a reader is not told. */
  icon: ReactNode;
  /** What the press does, the name a reader is told. */
  label: string;
  /** Whether it takes no press, as while no one is signed in. */
  disabled?: boolean | undefined;
  onPress: () => void;
}

/** A phone bar's one action, beside its places; see the module's head. */
export function BarAction({
  icon,
  label,
  disabled = false,
  onPress,
}: BarActionProps): React.JSX.Element {
  return (
    <button
      type="button"
      className={BAR_ACTION}
      aria-label={label}
      disabled={disabled}
      onClick={onPress}
    >
      <span className="flex" aria-hidden="true">
        {icon}
      </span>
    </button>
  );
}
