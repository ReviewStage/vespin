import type { ButtonHTMLAttributes, MouseEvent, ReactNode } from "react";
import { SearchIcon } from "../../icons/lucide-glyphs.js";
import { type BarCount, BarItemCount } from "../bar-item/bar-item.js";

/**
 * rail.tsx -- a window's rail of places, as a chat app's left rail stands them: each place's glyph in a tile over its name, and beside it a column of tiles, one to a workspace.
 *
 * A Rail is a column the height of the window's work: its places from the
 * top, each a `RailItem`, and its `foot` held to its bottom, as the account
 * stands at a chat app's. A RailItem is its glyph in a rounded tile with
 * its name in the caption's type under it; the place shown
 * (`current`, announced as the page) fills its tile with the selection's
 * fill and its name in the primary ink, the rest are muted, and a hover
 * fills the tile alone. A `count` of what waits on the reader there stands
 * on the tile's corner, as a phone's bar draws it (`BarItemCount`).
 *
 * A RailTile is a press around a mark that is its own picture, a
 * workspace's tile or the account's face, a tile's size and named by
 * `label` alone. The one shown is ringed. Either drops a menu where it is
 * handed `useMenu().trigger()`'s props (`menu`) in place of `onPress`, and
 * takes what a `Tooltip` hands the control it wraps.
 *
 * A TitleSearch is the window's search as it stands in a title bar: a press
 * drawn as a field, its glyph, its words, and the chord that opens it, which
 * opens the search wherever it is laid. It takes the room its row gives it.
 */

/** The rail's column: its places from the top, its foot at the bottom. */
const RAIL =
  "ui-rail flex h-full min-h-0 w-rail flex-none flex-col items-center gap-ui-12 pb-ui-12";

/** A place: its tile over its name, the tile alone lit under the pointer, both lit while it is the place shown. */
const RAIL_ITEM =
  "ui-rail-item group/rail-item flex w-rail flex-col items-center gap-ui-4 border-0 bg-transparent p-0 [font-family:inherit] text-tag font-tag text-sidebar-ink cursor-press aria-[current=page]:text-foreground aria-expanded:text-foreground";

/** A place's tile: its glyph centered in a rounded square, filled under the pointer, and the stronger fill while it is the place shown. */
const RAIL_ITEM_TILE =
  "relative flex size-rail-tile items-center justify-center rounded-ui-10 transition-[background-color] duration-(--ui-duration-hover) ease-plain group-hover/rail-item:bg-fill-hover group-aria-[current=page]/rail-item:bg-fill-selected group-aria-expanded/rail-item:bg-fill-selected [&_svg]:size-ui-20";

/** A mark's press: the mark is its whole face, a tile's size, ringed while it is the one shown. */
const RAIL_TILE =
  "ui-rail-tile relative flex size-rail-tile items-center justify-center rounded-ui-10 border-0 bg-transparent p-0 cursor-press transition-[box-shadow,opacity] duration-(--ui-duration-hover) ease-plain opacity-rail-rest hover:opacity-100 aria-[current=page]:opacity-100 aria-[current=page]:shadow-rail-current";

/** The search: a field's ground and edge, its glyph and words in the muted ink, the chord at its end. */
const TITLE_SEARCH =
  "ui-title-search flex h-control-compact w-full min-w-0 items-center gap-ui-8 rounded-control border border-solid border-border bg-field px-ui-8 [font-family:inherit] text-body text-muted-foreground cursor-press transition-[background-color,border-color] duration-(--ui-duration-hover) ease-plain hover:border-border-strong [&_svg]:size-control-icon";

/** What `useMenu().trigger()` hands the press its menu drops from. */
export interface RailMenuTrigger {
  readonly "aria-haspopup": "menu";
  readonly "aria-expanded": boolean;
  readonly onClick: (event: MouseEvent<HTMLElement>) => void;
}

/** What a `Tooltip` hands the control it wraps. */
type RailHintProps = Pick<
  ButtonHTMLAttributes<HTMLButtonElement>,
  "onPointerEnter" | "onPointerLeave" | "onPointerDown" | "onFocus" | "onBlur" | "aria-describedby"
>;

export interface RailProps {
  /** What the rail is, as a reader hears it. */
  label: string;
  /** Its places, from the top. */
  children: ReactNode;
  /** What stands at its bottom: the account. */
  foot?: ReactNode;
}

/** The rail's column; see the module's head. */
export function Rail({ label, children, foot }: RailProps): React.JSX.Element {
  return (
    <nav className={RAIL} aria-label={label}>
      {children}
      {foot === undefined ? null : (
        <div className="mt-auto flex flex-col items-center gap-ui-12">{foot}</div>
      )}
    </nav>
  );
}

export type RailItemProps = RailHintProps & {
  /** The glyph in its tile, decoration a reader is not told. */
  icon: ReactNode;
  /** Its name. */
  children: ReactNode;
  /** Whether it is the place shown. */
  current?: boolean | undefined;
  /** What waits on the reader there, drawn on its tile and said after its name; left out at none. */
  count?: BarCount | undefined;
  /** The menu it drops, in place of `onPress`. */
  menu?: RailMenuTrigger | undefined;
  onPress?: (() => void) | undefined;
};

/** A place on the rail; see the module's head. */
export function RailItem({
  icon,
  children,
  current = false,
  count,
  menu,
  onPress,
  ...hint
}: RailItemProps): React.JSX.Element {
  const counted = count !== undefined && count.value > 0;

  return (
    <button
      type="button"
      className={RAIL_ITEM}
      aria-current={current ? "page" : undefined}
      aria-expanded={menu?.["aria-expanded"]}
      aria-haspopup={menu?.["aria-haspopup"]}
      {...hint}
      onClick={menu?.onClick ?? onPress}
    >
      <span className={RAIL_ITEM_TILE} aria-hidden="true">
        {icon}
        {counted ? <BarItemCount count={count} /> : null}
      </span>
      <span>
        {children}
        {counted ? (
          <span className="ui-visually-hidden">
            {count.noun === undefined ? `, ${count.value}` : `, ${count.value} ${count.noun}`}
          </span>
        ) : null}
      </span>
    </button>
  );
}

export type RailTileProps = RailHintProps & {
  /** What it is, as a reader hears it, since its mark says nothing to one. */
  label: string;
  /** The mark that is its face: a workspace's tile, the account's face. */
  children: ReactNode;
  /** Whether it is the one shown, which rings it. */
  current?: boolean | undefined;
  /** The menu it drops, in place of `onPress`. */
  menu?: RailMenuTrigger | undefined;
  onPress?: (() => void) | undefined;
};

/** A mark's press on the rail; see the module's head. */
export function RailTile({
  label,
  children,
  current = false,
  menu,
  onPress,
  ...hint
}: RailTileProps): React.JSX.Element {
  return (
    <button
      type="button"
      className={RAIL_TILE}
      aria-label={label}
      aria-current={current ? "page" : undefined}
      aria-expanded={menu?.["aria-expanded"]}
      aria-haspopup={menu?.["aria-haspopup"]}
      {...hint}
      onClick={menu?.onClick ?? onPress}
    >
      {children}
    </button>
  );
}

export type TitleSearchProps = RailHintProps & {
  /** Its words, which say what it searches. */
  children: ReactNode;
  /** The chord that opens it, drawn at its end. */
  shortcut?: ReactNode;
  onPress: () => void;
};

/** The window's search in its title bar; see the module's head. */
export function TitleSearch({
  children,
  shortcut,
  onPress,
  ...hint
}: TitleSearchProps): React.JSX.Element {
  return (
    <button type="button" className={TITLE_SEARCH} {...hint} onClick={onPress}>
      <SearchIcon aria-hidden="true" />
      <span className="min-w-0 flex-1 whitespace-nowrap text-start">{children}</span>
      {shortcut === undefined ? null : <span className="flex-none">{shortcut}</span>}
    </button>
  );
}
