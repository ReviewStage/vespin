import type { ButtonHTMLAttributes, PointerEventHandler, ReactNode, RefCallback } from "react";

const TILE_COLUMN = "ui-tile-column flex min-h-0 flex-col items-center gap-section-gap";

const TILE_COLUMN_LIST = "ui-tile-column-list";

const TILE_COLUMN_ITEM = "ui-tile-column-item";

const WORKSPACE_TILE_PRESS =
  "ui-workspace-tile-press relative flex size-workspace-tile flex-none items-center justify-center rounded-ui-10 border-0 bg-transparent p-0 cursor-press transition-[box-shadow] duration-(--ui-duration-hover) ease-plain aria-[current=page]:shadow-workspace-tile-current";

const TILE_COLUMN_ACTION =
  "ui-tile-column-action flex size-workspace-tile flex-none items-center justify-center rounded-ui-10 border-0 bg-muted p-0 text-muted-foreground cursor-press transition-colors duration-(--ui-duration-hover) ease-plain hover:text-foreground";

type TileHintProps = Pick<
  ButtonHTMLAttributes<HTMLButtonElement>,
  "onPointerEnter" | "onPointerLeave" | "onPointerDown" | "onFocus" | "onBlur" | "aria-describedby"
>;

export interface TileColumnProps {
  label: string;
  children: ReactNode;
}

export function TileColumn({ label, children }: TileColumnProps): React.JSX.Element {
  return (
    <nav className={TILE_COLUMN} aria-label={label}>
      {children}
    </nav>
  );
}

export type TileColumnListProps = {
  children: ReactNode;
  onPointerDown?: PointerEventHandler<HTMLElement> | undefined;
  ref?: RefCallback<HTMLElement> | undefined;
} & { readonly [attribute: `data-${string}`]: string | undefined };

export function TileColumnList({
  children,
  onPointerDown,
  ref,
  ...marks
}: TileColumnListProps): React.JSX.Element {
  return (
    <ul ref={ref} className={TILE_COLUMN_LIST} onPointerDown={onPointerDown} {...marks}>
      {children}
    </ul>
  );
}

export function TileColumnItem({ children }: { children: ReactNode }): React.JSX.Element {
  return <li className={TILE_COLUMN_ITEM}>{children}</li>;
}

export type WorkspaceTilePressProps = TileHintProps & {
  label: string;
  children: ReactNode;
  current?: boolean | undefined;
  onPress: () => void;
};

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

export type TileColumnActionProps = TileHintProps & {
  label: string;
  icon: React.JSX.Element;
  onPress: () => void;
};

export function TileColumnAction({
  label,
  icon,
  onPress,
  ...hint
}: TileColumnActionProps): React.JSX.Element {
  return (
    <button
      type="button"
      className={TILE_COLUMN_ACTION}
      aria-label={label}
      {...hint}
      onClick={onPress}
    >
      {icon}
    </button>
  );
}
