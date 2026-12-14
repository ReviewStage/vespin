import { LAYOUT_MARGIN, MARK_SIZE, ROW_INSET, SPACE_OFF_GRID } from "./tokens/space.js";

export type RowInset = {
  readonly margin: number;
  readonly dotted: number;
  readonly lead: number;
  readonly text: number;
  readonly cardText: number;
};

function layoutMargin(width: number): number {
  return width >= LAYOUT_MARGIN.WIDE_MIN_WIDTH ? LAYOUT_MARGIN.WIDE : LAYOUT_MARGIN.NARROW;
}

export function rowInsetForWidth(width: number, railWidth: number = MARK_SIZE.ROW_RAIL): RowInset {
  const margin = layoutMargin(width);
  const lead = margin + ROW_INSET.GUTTER;

  return {
    margin,
    dotted: margin - MARK_SIZE.UNREAD,
    lead,
    text: lead + MARK_SIZE.LEAD + SPACE_OFF_GRID.S2_5,
    cardText: ROW_INSET.CARD_HORIZONTAL + railWidth + SPACE_OFF_GRID.S2_5,
  };
}
