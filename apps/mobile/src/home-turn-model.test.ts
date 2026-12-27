import { describe, expect, it } from "vitest";
import {
  HOME_TURN_END,
  type HomeTurnLook,
  homeTurnEnd,
  turnLeftBehind,
} from "./home-turn-model.js";

const PORTRAIT = { width: 430, height: 932 };

const LANDSCAPE = { width: 932, height: 430 };

const LANDED: HomeTurnLook = {
  frame: LANDSCAPE,
  windowDrawn: LANDSCAPE,
  windowNow: LANDSCAPE,
  laidOut: { width: 814, height: 366 },
  insets: { top: 0, right: 59, bottom: 21, left: 59 },
  views: [{ name: "UIWindow", x: 0, y: 0, ...LANDSCAPE }],
};

const CLIPPED: HomeTurnLook = {
  ...LANDED,
  views: [...LANDED.views, { name: "HostView", x: 0, y: 0, ...PORTRAIT }],
};

describe("turnLeftBehind", () => {
  it("passes over a turn that landed, bars taken off the height", () => {
    expect(turnLeftBehind(LANDED)).toBe(false);
  });

  it.each([
    ["Home laid out for the turn before", { ...LANDED, laidOut: PORTRAIT }],
    ["a window size Home has not drawn", { ...LANDED, windowDrawn: PORTRAIT }],
    ["a window size that missed the turn", { ...LANDED, windowNow: PORTRAIT }],
    ["a native view left at the old size", CLIPPED],
    [
      "a native view left at the old width alone",
      { ...LANDED, views: [{ name: "HostView", x: 0, y: 0, width: 430, height: 366 }] },
    ],
  ])("finds %s", (_, look) => {
    expect(turnLeftBehind(look)).toBe(true);
  });
});

describe("homeTurnEnd", () => {
  it("tells a size that stuck from one that came late or was not looked at again", () => {
    const turn = { first: CLIPPED, turnedAway: false };

    expect(homeTurnEnd({ ...turn, later: CLIPPED })).toBe(HOME_TURN_END.STUCK);
    expect(homeTurnEnd({ ...turn, later: LANDED })).toBe(HOME_TURN_END.LATE);
    expect(homeTurnEnd({ ...turn, later: undefined })).toBe(HOME_TURN_END.UNSEEN);
  });
});
