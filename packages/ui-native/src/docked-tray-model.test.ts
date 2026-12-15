import { describe, expect, test } from "vitest";
import { trayBodyContentWidth, trayBodyMaxHeight, trayColumnWidth } from "./docked-tray-model.js";
import { LAYOUT_SIZE, READING_WIDTH, SPACE } from "./tokens/space.js";

describe("trayBodyMaxHeight", () => {
  test("caps expanded body height on iPhone while keeping at least 25% of the page visible", () => {
    const height = trayBodyMaxHeight({
      windowHeight: 874,
      keyboardOverlap: 0,
      safeTop: 62,
      safeBottom: 34,
      headHeight: 44,
    });

    expect(height).toBeGreaterThanOrEqual(LAYOUT_SIZE.DOCKED_TRAY.BODY_MIN);
    expect(height).toBeLessThanOrEqual(LAYOUT_SIZE.DOCKED_TRAY.BODY_MAX);
    expect(height).toBeLessThanOrEqual(Math.round((874 - 62 - 34 - 44) * 0.75));
  });

  test("caps expanded body height to BODY_MAX on tall iPad screens", () => {
    const height = trayBodyMaxHeight({
      windowHeight: 1210,
      keyboardOverlap: 0,
      safeTop: 24,
      safeBottom: 20,
      headHeight: 44,
    });

    expect(height).toBe(LAYOUT_SIZE.DOCKED_TRAY.BODY_MAX);
  });

  test("shrinks tray body height when the keyboard is open", () => {
    const resting = trayBodyMaxHeight({
      windowHeight: 874,
      keyboardOverlap: 0,
      safeTop: 62,
      safeBottom: 34,
      headHeight: 44,
    });

    const typing = trayBodyMaxHeight({
      windowHeight: 874,
      keyboardOverlap: 336,
      safeTop: 62,
      safeBottom: 34,
      headHeight: 44,
    });

    expect(typing).toBeLessThan(resting);
    expect(typing).toBeGreaterThan(0);
  });

  test("keeps a usable body height on short landscape windows when the keyboard is open", () => {
    const landscapeTyping = trayBodyMaxHeight({
      windowHeight: 402,
      keyboardOverlap: 220,
      safeTop: 0,
      safeBottom: 21,
      headHeight: 44,
    });

    expect(landscapeTyping).toBeGreaterThan(0);
    expect(landscapeTyping).toBeLessThanOrEqual(402 - 220 - 44);
  });
});

describe("trayColumnWidth", () => {
  test("uses full safe width on compact iPhone and aligns inner content to READING_WIDTH on iPad", () => {
    const ipadColumn = trayColumnWidth({ windowWidth: 1194, safeLeft: 0, safeRight: 0 });

    expect(trayColumnWidth({ windowWidth: 402, safeLeft: 0, safeRight: 0 })).toBe(402);
    expect(ipadColumn).toBe(READING_WIDTH + SPACE.S4 + SPACE.S4);
    expect(trayBodyContentWidth(ipadColumn)).toBe(READING_WIDTH);
    expect(trayBodyContentWidth(402)).toBe(402 - SPACE.S4 - SPACE.S4);
  });
});
