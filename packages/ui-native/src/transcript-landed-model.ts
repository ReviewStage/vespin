import { LAYOUT_SIZE, SPACE, SPACE_OFF_GRID } from "./tokens/space.js";
import { TRANSCRIPT_ITEM, type TranscriptItem } from "./transcript-model.js";

type SaidItem = Extract<TranscriptItem, { kind: typeof TRANSCRIPT_ITEM.SAID }>;

export const CARD_GAP = SPACE_OFF_GRID.S7;

export type LandedEdges = { readonly top: number; readonly bottom: number };

const ROW_EDGES: LandedEdges = { top: SPACE.S1, bottom: SPACE.S1 };

export function lineOpens(item: SaidItem): boolean {
  return (!item.received || item.sender !== undefined) && !item.joinsAbove;
}

export function landedEdges(
  item: TranscriptItem,
  look: { readonly channel: boolean; readonly bubbles: boolean },
): LandedEdges {
  if (item.kind !== TRANSCRIPT_ITEM.SAID) return ROW_EDGES;

  const inChannel = item.channel !== undefined && look.channel;

  if (item.card !== undefined && !inChannel) return { top: CARD_GAP, bottom: SPACE.S1 };

  const opens = inChannel || look.bubbles ? !item.joinsAbove : lineOpens(item);

  return {
    top: opens ? LAYOUT_SIZE.MESSAGE.WRITER_GAP : LAYOUT_SIZE.MESSAGE.RUN_GAP,
    bottom: 0,
  };
}
