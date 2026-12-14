import { describe, expect, it } from "vitest";
import {
  decideSwipeAxis,
  SWIPE_AXIS_DECISION,
  SWIPE_AXIS_LOCK,
  swipeCardDragEnabled,
} from "./swipe-card-model.js";

describe("decideSwipeAxis", () => {
  it("stays undecided on small touch jitter below activation and fail distances", () => {
    expect(decideSwipeAxis(4, 1)).toBe(SWIPE_AXIS_DECISION.UNDECIDED);
    expect(decideSwipeAxis(-10, 2)).toBe(SWIPE_AXIS_DECISION.UNDECIDED);
    expect(decideSwipeAxis(0, -9)).toBe(SWIPE_AXIS_DECISION.UNDECIDED);
    expect(decideSwipeAxis(15, 9)).toBe(SWIPE_AXIS_DECISION.UNDECIDED);
  });

  it("uses 16pt horizontal activation, 10pt vertical fail, and 1.75 slope defaults", () => {
    expect(SWIPE_AXIS_LOCK).toEqual({
      horizontalActivation: 16,
      verticalFail: 10,
      horizontalSlope: 1.75,
    });
  });

  it("fails on pure vertical scroll once vertical fail distance is reached", () => {
    expect(decideSwipeAxis(0, 10)).toBe(SWIPE_AXIS_DECISION.VERTICAL);
    expect(decideSwipeAxis(0, -10)).toBe(SWIPE_AXIS_DECISION.VERTICAL);
  });

  it("fails on diagonal vertical thumb scrolls so the inner scroll view wins", () => {
    expect(decideSwipeAxis(10, 10)).toBe(SWIPE_AXIS_DECISION.VERTICAL);
    expect(decideSwipeAxis(-14, -10)).toBe(SWIPE_AXIS_DECISION.VERTICAL);
    expect(decideSwipeAxis(16, 10)).toBe(SWIPE_AXIS_DECISION.VERTICAL);
    expect(decideSwipeAxis(18, 12)).toBe(SWIPE_AXIS_DECISION.VERTICAL);
  });

  it("locks horizontally on intentional left and right swipes", () => {
    expect(decideSwipeAxis(16, 0)).toBe(SWIPE_AXIS_DECISION.HORIZONTAL);
    expect(decideSwipeAxis(-16, 0)).toBe(SWIPE_AXIS_DECISION.HORIZONTAL);
  });

  it("allows mild vertical drift within the horizontal slope cone", () => {
    expect(decideSwipeAxis(16, 9)).toBe(SWIPE_AXIS_DECISION.HORIZONTAL);
    expect(decideSwipeAxis(-20, -11)).toBe(SWIPE_AXIS_DECISION.HORIZONTAL);
    expect(decideSwipeAxis(30, 12)).toBe(SWIPE_AXIS_DECISION.HORIZONTAL);
  });
});

describe("swipeCardDragEnabled", () => {
  it("enables horizontal card swiping when idle", () => {
    expect(
      swipeCardDragEnabled({
        dictating: false,
        composerFocused: false,
        keyboardUp: false,
      }),
    ).toBe(true);
  });

  it("disables horizontal card swiping while voice dictation or transcription is active", () => {
    expect(
      swipeCardDragEnabled({
        dictating: true,
        composerFocused: false,
        keyboardUp: false,
      }),
    ).toBe(false);
  });

  it("disables horizontal card swiping while the composer is focused or keyboard is up", () => {
    expect(
      swipeCardDragEnabled({
        dictating: false,
        composerFocused: true,
        keyboardUp: false,
      }),
    ).toBe(false);
    expect(
      swipeCardDragEnabled({
        dictating: false,
        composerFocused: false,
        keyboardUp: true,
      }),
    ).toBe(false);
    expect(
      swipeCardDragEnabled({
        dictating: true,
        composerFocused: true,
        keyboardUp: true,
      }),
    ).toBe(false);
  });
});
