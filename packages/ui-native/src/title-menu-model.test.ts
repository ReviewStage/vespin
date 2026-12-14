import { describe, expect, it } from "vitest";
import { titleMenuWidth } from "./title-menu-model.js";
import { LAYOUT_SIZE } from "./tokens/space.js";

describe("titleMenuWidth", () => {
  it("leaves room for both leading and trailing bar buttons on compact iPhone widths", () => {
    expect(titleMenuWidth(402, { left: 0, right: 0 }, false)).toBe(258);
    expect(titleMenuWidth(375, { left: 0, right: 0 }, false)).toBe(231);
  });

  it("uses the full safe content width up to the cap on folded iPhone Duo where bar buttons live on the side rail", () => {
    expect(titleMenuWidth(466, { left: 0, right: 83 }, true)).toBe(320);
    expect(titleMenuWidth(400, { left: 0, right: 80 }, true)).toBe(272);
  });

  it("caps width cleanly on regular iPad widths so long titles truncate instead of spanning the column", () => {
    expect(titleMenuWidth(834, { left: 0, right: 0 }, false)).toBe(320);
    expect(titleMenuWidth(1194, { left: 0, right: 0 }, false)).toBe(320);
  });

  it("never drops below the minimum title menu width on very narrow containers", () => {
    expect(titleMenuWidth(120, { left: 0, right: 0 }, false)).toBe(LAYOUT_SIZE.TITLE_MENU.WIDTH);
  });
});
