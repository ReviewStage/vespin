import { closedChipNote } from "@repo/features/chip-reach";
import type { EntityKind } from "@repo/features/entity-kind";
import { GLYPH } from "./glyph.js";
import { type LongPressGroup, ROW_ACTION_TONE } from "./row-menu-model.js";

const STAY = (): void => undefined;

export function closedChipMenu(kind: EntityKind): readonly LongPressGroup[] {
  return [
    [
      {
        label: closedChipNote(kind),
        symbol: GLYPH.CLOSED_CHIP,
        tone: ROW_ACTION_TONE.NEUTRAL,
        onPress: STAY,
        disabled: true,
      },
    ],
  ];
}
