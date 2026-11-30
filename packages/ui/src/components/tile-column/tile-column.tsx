import type { ButtonHTMLAttributes, ReactNode } from "react";

/**
 * tile-column.tsx -- the window's column of workspaces, as a chat app stands
 * them down its left edge: one tile to a workspace, the one shown ringed.
 *
 * A TileColumn is a labeled navigation landmark holding its tiles from the
 * top, a section's gap apart. A WorkspaceTilePress is a press around a mark
 * that is its own picture (a workspace's tile), a tile's size and named by
 * `label` alone, since its mark says nothing to a reader. The one shown
 * (`current`) is announced as the page and ringed: a gap of the frame's
 * ground, then the primary ink. It takes what a `Tooltip` hands the control
 * it wraps, and no class or style.
 */

/** The column: its tiles from the top, centered on its axis. */
const TILE_COLUMN = "ui-tile-column flex min-h-0 flex-col items-center gap-section-gap";

/** A tile's press: the mark is its whole face, ringed while it is the one shown. */
const WORKSPACE_TILE_PRESS =
  "ui-workspace-tile-press relative flex size-workspace-tile flex-none items-center justify-center rounded-ui-10 border-0 bg-transparent p-0 cursor-press transition-[box-shadow] duration-(--ui-duration-hover) ease-plain aria-[current=page]:shadow-workspace-tile-current";

/** What a `Tooltip` hands the control it wraps. */
type TileHintProps = Pick<
  ButtonHTMLAttributes<HTMLButtonElement>,
  "onPointerEnter" | "onPointerLeave" | "onPointerDown" | "onFocus" | "onBlur" | "aria-describedby"
>;

export interface TileColumnProps {
  /** What the column is, as a reader hears it. */
  label: string;
  /** Its tiles, from the top. */
  children: ReactNode;
}

/** The column of workspaces; see the module's head. */
export function TileColumn({ label, children }: TileColumnProps): React.JSX.Element {
  return (
    <nav className={TILE_COLUMN} aria-label={label}>
      {children}
    </nav>
  );
}

export type WorkspaceTilePressProps = TileHintProps & {
  /** What it is, as a reader hears it. */
  label: string;
  /** The mark that is its face: the workspace's tile. */
  children: ReactNode;
  /** Whether it is the workspace shown, which rings it. */
  current?: boolean | undefined;
  onPress: () => void;
};

/** One workspace's tile in the column; see the module's head. */
export function WorkspaceTilePress({
  label,
  children,
  current = false,
  onPress,
  ...hint
}: WorkspaceTilePressProps): React.JSX.Element {
  return (
    <button
      type="button"
      className={WORKSPACE_TILE_PRESS}
      aria-label={label}
      aria-current={current ? "page" : undefined}
      {...hint}
      onClick={onPress}
    >
      {children}
    </button>
  );
}
