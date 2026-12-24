import { useId } from "react";
import { GLYPH, SmartphoneIcon, WrenchIcon } from "../../icons/icons.js";
import { RunAgentsIcon } from "../../icons/lucide-glyphs.js";
import { MARK_PROVIDER, ProviderMark } from "../../marks/provider-mark.js";

const PLATE = { SIDE: 300, DEEP: 44, PITCH: 146 } as const;

const TILE = { SIDE: 68, DEEP: 10, INSET: 18, GLYPH: 36 } as const;

const WORDS = { INSET: 22, SIZE: 21 } as const;

const ROOM = 24;

const ACROSS = Math.cos(Math.PI / 6);

const DOWN = Math.sin(Math.PI / 6);

const VIEW = {
  WIDTH: 2 * PLATE.SIDE * ACROSS,
  HEIGHT: PLATE.SIDE + PLATE.DEEP + 2 * PLATE.PITCH + 2 * ROOM,
} as const;

const NEAR = PLATE.SIDE - TILE.INSET - TILE.SIDE;

const SEAT = {
  LEFT: { across: TILE.INSET, along: NEAR },
  FRONT: { across: NEAR, along: NEAR },
  RIGHT: { across: NEAR, along: TILE.INSET },
} as const;

type Seat = (typeof SEAT)[keyof typeof SEAT];

type StackTile = { readonly id: string; readonly seat: Seat; readonly Glyph: React.ComponentType };

type StackLayer = {
  readonly id: string;
  readonly left: string;
  readonly right: string;
  readonly tiles: readonly StackTile[];
};

function GitHubGlyph(): React.JSX.Element {
  return <ProviderMark provider={MARK_PROVIDER.GITHUB} />;
}

const LAYERS: readonly StackLayer[] = [
  {
    id: "apps",
    left: "Desktop / Web",
    right: "iOS",
    tiles: [
      { id: "desktop", seat: SEAT.LEFT, Glyph: GLYPH.DESKTOP },
      { id: "ios", seat: SEAT.RIGHT, Glyph: SmartphoneIcon },
      { id: "web", seat: SEAT.FRONT, Glyph: GLYPH.WEBSITE },
    ],
  },
  {
    id: "runtime",
    left: "Agents",
    right: "Sandboxes",
    tiles: [
      { id: "agents", seat: SEAT.LEFT, Glyph: RunAgentsIcon },
      { id: "sandboxes", seat: SEAT.RIGHT, Glyph: GLYPH.CLOUD },
    ],
  },
  {
    id: "connections",
    left: "Tools",
    right: "GitHub",
    tiles: [
      { id: "tools", seat: SEAT.LEFT, Glyph: WrenchIcon },
      { id: "github", seat: SEAT.RIGHT, Glyph: GitHubGlyph },
    ],
  },
];

const FACE = {
  TOP: `matrix(${ACROSS} ${DOWN} ${-ACROSS} ${DOWN} 0 0)`,
  LEFT: `matrix(${ACROSS} ${DOWN} 0 1 0 0)`,
  RIGHT: `matrix(${ACROSS} ${-DOWN} 0 1 0 0)`,
} as const;

function movedTo(across: number, along: number): string {
  return `translate(${(across - along) * ACROSS} ${(across + along) * DOWN})`;
}

function Slab({ side, deep }: { side: number; deep: number }): React.JSX.Element {
  return (
    <>
      <g transform={movedTo(0, side)}>
        <rect className="ui-landing-stack-left" transform={FACE.LEFT} width={side} height={deep} />
      </g>
      <g transform={movedTo(side, side)}>
        <rect
          className="ui-landing-stack-right"
          transform={FACE.RIGHT}
          width={side}
          height={deep}
        />
      </g>
      <rect className="ui-landing-stack-top" transform={FACE.TOP} width={side} height={side} />
    </>
  );
}

function Tile({ seat, Glyph }: { seat: Seat; Glyph: React.ComponentType }): React.JSX.Element {
  const inset = (TILE.SIDE - TILE.GLYPH) / 2;

  return (
    <g transform={movedTo(seat.across, seat.along)}>
      <g transform={`translate(0 ${-TILE.DEEP})`}>
        <Slab side={TILE.SIDE} deep={TILE.DEEP} />
        <g transform={FACE.TOP}>
          <svg
            className="ui-landing-stack-glyph"
            aria-hidden="true"
            x={inset}
            y={inset}
            width={TILE.GLYPH}
            height={TILE.GLYPH}
            viewBox="0 0 24 24"
          >
            <Glyph />
          </svg>
        </g>
      </g>
    </g>
  );
}

function Layer({ layer }: { layer: StackLayer }): React.JSX.Element {
  return (
    <g className="ui-landing-stack-layer" data-layer={layer.id}>
      <Slab side={PLATE.SIDE} deep={PLATE.DEEP} />
      {layer.tiles.map((tile) => (
        <Tile key={tile.id} seat={tile.seat} Glyph={tile.Glyph} />
      ))}
      <g transform={movedTo(0, PLATE.SIDE)}>
        <text
          transform={FACE.LEFT}
          x={WORDS.INSET}
          y={PLATE.DEEP / 2}
          dominantBaseline="central"
          fontSize={WORDS.SIZE}
        >
          {layer.left}
        </text>
      </g>
      <g transform={movedTo(PLATE.SIDE, PLATE.SIDE)}>
        <text
          transform={FACE.RIGHT}
          x={PLATE.SIDE - WORDS.INSET}
          y={PLATE.DEEP / 2}
          dominantBaseline="central"
          textAnchor="end"
          fontSize={WORDS.SIZE}
        >
          {layer.right}
        </text>
      </g>
    </g>
  );
}

export function StackScene(): React.JSX.Element {
  const titleId = `${useId()}title`;

  return (
    <div className="ui-landing-scene ui-landing-stack">
      <svg
        className="ui-landing-stack-art"
        viewBox={`${-VIEW.WIDTH / 2 - 1} ${-ROOM} ${VIEW.WIDTH + 2} ${VIEW.HEIGHT}`}
        role="img"
        aria-labelledby={titleId}
      >
        <title id={titleId}>
          Three stacked layers: desktop, web, and iOS on top, agents and sandboxes in the middle,
          tools and GitHub at the base
        </title>
        <g className="ui-landing-stack-layers">
          {LAYERS.map((layer, index) => (
            <g key={layer.id} transform={`translate(0 ${index * PLATE.PITCH})`}>
              <Layer layer={layer} />
            </g>
          )).reverse()}
        </g>
      </svg>
    </div>
  );
}
