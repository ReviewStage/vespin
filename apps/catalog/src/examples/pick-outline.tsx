/**
 * pick-outline.tsx -- picking an element on a remote surface: the outline over the element under the pointer, naming it.
 */

import {
  BUTTON_SIZE,
  BUTTON_VARIANT,
  Button,
  GAP,
  type PickBox,
  PickOutline,
  type RemotePoint,
  RemoteSurface,
  Stack,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
} from "@repo/ui";
import { useState } from "react";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const WIDTH = 320;
const HEIGHT = 180;

/** The stand-in page's elements: a grid of boxes, four across and two down. */
const CELL = { width: WIDTH / 4, height: HEIGHT / 2 } as const;

/** The stand-in element under a point: the cell of the grid it falls in, inset a little. */
function cellAt(point: RemotePoint): PickBox {
  const column = Math.min(3, Math.floor(point.x / CELL.width));
  const row = Math.min(1, Math.floor(point.y / CELL.height));

  return {
    x: column * CELL.width + 8,
    y: row * CELL.height + 8,
    width: CELL.width - 16,
    height: CELL.height - 16,
  };
}

function PickOutlines(): React.JSX.Element {
  const [picking, setPicking] = useState(false);
  const [hovered, setHovered] = useState<PickBox | undefined>(undefined);
  const [picked, setPicked] = useState<PickBox | undefined>(undefined);

  return (
    <CatalogSection id="pick-outline-picking" title="Picking an element">
      <Stack gap={GAP.FIELD}>
        <Button
          size={BUTTON_SIZE.COMPACT}
          variant={picking ? BUTTON_VARIANT.PRIMARY : BUTTON_VARIANT.OUTLINE}
          onClick={() => setPicking((on) => !on)}
        >
          Comment
        </Button>
        <div className="catalog-anchor" style={{ width: WIDTH, height: HEIGHT }}>
          <RemoteSurface
            label="The page"
            width={WIDTH}
            height={HEIGHT}
            driving={false}
            onPointer={() => undefined}
            onWheel={() => undefined}
            onKey={() => false}
            onPaste={() => undefined}
            picking={
              picking
                ? {
                    onInspect: (point) =>
                      setHovered(point === undefined ? undefined : cellAt(point)),
                    onPick: (point) => setPicked(cellAt(point)),
                    onEnd: () => {
                      setPicking(false);
                      setHovered(undefined);
                    },
                  }
                : undefined
            }
          />
          {picking && hovered !== undefined ? (
            <PickOutline box={hovered} label={`div.cell · ${String(CELL.width - 16)}×74`} />
          ) : null}
        </div>
        <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
          {picked === undefined
            ? picking
              ? "Press a box to comment on it · Escape stops"
              : "Comment, then a box"
            : `Picked the box at ${String(picked.x)},${String(picked.y)}`}
        </Text>
      </Stack>
    </CatalogSection>
  );
}

export const PICK_OUTLINE_EXAMPLE: Example = {
  id: "pick-outline",
  title: "Pick outline",
  Render: PickOutlines,
};
