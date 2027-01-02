import { LAYOUT_SIZE, SPACE, SPACE_OFF_GRID } from "./tokens/space.js";
import { TRANSCRIPT_ITEM, type TranscriptItem } from "./transcript-model.js";

type SaidItem = Extract<TranscriptItem, { kind: typeof TRANSCRIPT_ITEM.SAID }>;

export const CARD_GAP = SPACE_OFF_GRID.S7;

export type LandedEdges = {
  readonly top: number;
  readonly bottom: number;
  readonly marginTop: number;
  readonly marginBottom: number;
};

type LandedLook = { readonly channel: boolean; readonly bubbles: boolean };

const { WRITER_GAP, RUN_GAP, LANDED_ROOM } = LAYOUT_SIZE.MESSAGE;

export function lineOpens(item: SaidItem): boolean {
  return (!item.received || item.sender !== undefined) && !item.joinsAbove;
}

function drawnAsCard(item: SaidItem, look: LandedLook): boolean {
  return item.card !== undefined && !(item.channel !== undefined && look.channel);
}

function gapAbove(item: TranscriptItem, look: LandedLook): number {
  if (item.kind !== TRANSCRIPT_ITEM.SAID) return SPACE.S1;

  if (drawnAsCard(item, look)) return CARD_GAP;

  const inChannel = item.channel !== undefined && look.channel;
  const opens = inChannel || look.bubbles ? !item.joinsAbove : lineOpens(item);

  return opens ? WRITER_GAP : RUN_GAP;
}

function roomIn(gap: number): number {
  return gap >= WRITER_GAP ? LANDED_ROOM.OPEN : LANDED_ROOM.JOINED;
}

export function landedEdges(
  item: TranscriptItem,
  below: TranscriptItem | undefined,
  look: LandedLook,
): LandedEdges {
  const top = gapAbove(item, look);
  const padded = item.kind !== TRANSCRIPT_ITEM.SAID || drawnAsCard(item, look);

  return {
    top,
    bottom: padded ? SPACE.S1 : 0,
    marginTop: -roomIn(top),
    marginBottom: below === undefined ? -LANDED_ROOM.OPEN : -roomIn(gapAbove(below, look)),
  };
}
