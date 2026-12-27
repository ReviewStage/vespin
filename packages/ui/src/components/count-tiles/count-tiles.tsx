import type { ReactNode } from "react";

const TILES =
  "ui-count-tiles m-0 flex list-none gap-ui-12 overflow-x-auto px-column-inset py-ui-12 [scrollbar-width:none]";

const TILE =
  "ui-count-tile flex min-w-count-tile flex-col gap-ui-8 whitespace-nowrap rounded-ui-10 border border-solid border-card-edge bg-card-surface p-ui-12 text-start text-foreground [font-family:inherit] cursor-press data-[accent=true]:border-count-tile-accent-edge data-[accent=true]:bg-count-tile-accent data-[accent=true]:text-accent-ink";

const TILE_HEAD =
  "flex items-center justify-between text-caption text-muted-foreground tabular-nums in-data-[accent=true]:text-accent-ink [&_svg]:size-ui-16";

const COUNT_HELD_PLACE = "0";

export interface CountTile {
  readonly key: string;
  readonly icon: ReactNode;
  readonly label: string;
  readonly count: number | undefined;
  readonly accent?: boolean | undefined;
  readonly onPress: () => void;
}

export function CountTiles({
  label,
  tiles,
}: {
  label: string;
  tiles: readonly CountTile[];
}): React.JSX.Element {
  return (
    <ul className={TILES} aria-label={label}>
      {tiles.map((tile) => (
        <li key={tile.key} className="flex flex-none">
          <button
            type="button"
            className={TILE}
            data-accent={tile.accent === true ? "true" : undefined}
            aria-label={tile.count === undefined ? tile.label : `${tile.label}, ${tile.count}`}
            onClick={tile.onPress}
          >
            <span className={TILE_HEAD}>
              {tile.icon}
              <span className={tile.count === undefined ? "invisible" : undefined}>
                {tile.count ?? COUNT_HELD_PLACE}
              </span>
            </span>
            <span className="text-body font-emphasis">{tile.label}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
