import { RADIUS, SPACE } from "./tokens/space.js";

const CARD_REACH = { ACROSS: SPACE.S2, WASHED: SPACE.S1, DOWN: SPACE.S1 } as const;

export interface HeldMenuFrame {
  readonly across: number;
  readonly down: number;
  readonly corner: number;
}

export function heldMenuFrame(
  ground: readonly string[] | undefined,
  reaches: boolean,
): HeldMenuFrame {
  if (ground === undefined) return { across: 0, down: 0, corner: 0 };

  const across = !reaches ? 0 : ground.length > 1 ? CARD_REACH.WASHED : CARD_REACH.ACROSS;
  const down = reaches ? CARD_REACH.DOWN : 0;

  return { across, down, corner: RADIUS.L };
}
