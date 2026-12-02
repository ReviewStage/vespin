import { describe, expect, it } from "vitest";
import { standsSideRail, WINDOW_SIZE_CLASS, windowSizeClass } from "./window-size-class.js";

describe("windowSizeClass", () => {
  // A phone's window either way up and a third of an iPad stay compact; an
  // iPad's window and half of one are regular.
  it.each([
    {
      window: "an iPhone in portrait",
      width: 402,
      height: 874,
      sizeClass: WINDOW_SIZE_CLASS.COMPACT,
    },
    {
      window: "an iPhone on its side",
      width: 874,
      height: 402,
      sizeClass: WINDOW_SIZE_CLASS.COMPACT,
    },
    {
      window: "a third of an iPad in Split View",
      width: 375,
      height: 1024,
      sizeClass: WINDOW_SIZE_CLASS.COMPACT,
    },
    {
      window: "half of an iPad in Split View",
      width: 678,
      height: 1024,
      sizeClass: WINDOW_SIZE_CLASS.REGULAR,
    },
    {
      window: "an iPad in portrait",
      width: 834,
      height: 1194,
      sizeClass: WINDOW_SIZE_CLASS.REGULAR,
    },
  ])("reads $window as $sizeClass", ({ width, height, sizeClass }) => {
    expect(windowSizeClass(width, height)).toBe(sizeClass);
  });
});

describe("standsSideRail", () => {
  // The folded iPhone Duo stands its bars down the outer display's trailing
  // side, insetting that side alone; an iPhone insets neither side upright
  // and both alike on its side; a regular window stands no compact rail.
  it.each([
    {
      window: "an iPhone in portrait",
      sizeClass: WINDOW_SIZE_CLASS.COMPACT,
      left: 0,
      right: 0,
      rail: false,
    },
    {
      window: "an iPhone on its side",
      sizeClass: WINDOW_SIZE_CLASS.COMPACT,
      left: 62,
      right: 62,
      rail: false,
    },
    {
      window: "the folded iPhone Duo",
      sizeClass: WINDOW_SIZE_CLASS.COMPACT,
      left: 0,
      right: 88,
      rail: true,
    },
    {
      window: "a regular window",
      sizeClass: WINDOW_SIZE_CLASS.REGULAR,
      left: 0,
      right: 88,
      rail: false,
    },
  ])("reads $window as standing a rail: $rail", ({ sizeClass, left, right, rail }) => {
    expect(standsSideRail(sizeClass, { left, right })).toBe(rail);
  });
});
