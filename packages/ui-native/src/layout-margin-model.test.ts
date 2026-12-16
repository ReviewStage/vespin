import { describe, expect, it } from "vitest";
import { rowInsetForWidth } from "./layout-margin-model.js";
import { LAYOUT_MARGIN, MARK_SIZE, ROW_INSET, SPACE_OFF_GRID } from "./tokens/space.js";

describe("rowInsetForWidth", () => {
  it("aligns the inset-grouped card text rail across narrow and wide widths", () => {
    const narrow = rowInsetForWidth(390);
    const wide = rowInsetForWidth(430);

    expect(narrow.margin).toBe(LAYOUT_MARGIN.NARROW);
    expect(wide.margin).toBe(LAYOUT_MARGIN.WIDE);
    expect(narrow.cardText).toBe(ROW_INSET.CARD_TEXT);
    expect(wide.cardText).toBe(ROW_INSET.CARD_TEXT);
    expect(ROW_INSET.CARD_TEXT).toBe(
      ROW_INSET.CARD_HORIZONTAL + MARK_SIZE.ROW_RAIL + SPACE_OFF_GRID.S2_5,
    );
  });

  it("scales the card separator inset when Dynamic Type widens the leading rail", () => {
    const scaledRail = MARK_SIZE.ROW_RAIL * 1.5;
    const inset = rowInsetForWidth(390, scaledRail);

    expect(inset.cardText).toBe(ROW_INSET.CARD_HORIZONTAL + scaledRail + SPACE_OFF_GRID.S2_5);
  });

  it("keeps the unread pip clear inside the card horizontal padding without shifting the rail", () => {
    expect(ROW_INSET.CARD_PIP_OFFSET).toBeLessThan(ROW_INSET.CARD_HORIZONTAL);
    expect(ROW_INSET.CARD_HORIZONTAL - ROW_INSET.CARD_PIP_OFFSET).toBeGreaterThanOrEqual(
      MARK_SIZE.DOT / 2,
    );
  });
});
