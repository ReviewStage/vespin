// column-width-model.test.ts -- a list column keeps its own widths up to the accessibility sizes, and past them grows with its words only as far as leaves the page a phone's width, in the window and in the screen held upright.

import { describe, expect, it } from "vitest";
import { listColumnWidth } from "./column-width-model.js";

const BASE = { min: 280, ideal: 340, max: 480 };

/** An 11-inch iPad's screen held upright, in points. */
const IPAD = { width: 834, height: 1210 };

/** A screen with room to spare, so the window's own width alone bounds the column. */
const ROOMY = { width: 2000, height: 2000 };

describe("listColumnWidth", () => {
  it.each([
    {
      case: "a standard size keeps the column's own widths",
      scale: 1.2,
      window: 1210,
      screen: ROOMY,
      width: BASE,
    },
    {
      case: "twice the largest standard size doubles the column in a wide window",
      scale: 2.8,
      window: 1210,
      screen: ROOMY,
      width: { min: 680, ideal: 680, max: 835 },
    },
    {
      case: "an upright window leaves the page 375 pt",
      scale: 2.8,
      window: 834,
      screen: IPAD,
      width: { min: 459, ideal: 459, max: 459 },
    },
    {
      case: "a full-screen iPad turned wide keeps the widths it stood at upright",
      scale: 3.571,
      window: 1210,
      screen: { width: 1210, height: 834 },
      width: { min: 459, ideal: 459, max: 459 },
    },
    {
      case: "a half-width window with no room past the column's own width keeps it",
      scale: 2.8,
      window: 678,
      screen: IPAD,
      width: BASE,
    },
  ])("$case", ({ scale, window, screen, width }) => {
    expect(listColumnWidth(BASE, scale, window, screen)).toEqual(width);
  });
});
