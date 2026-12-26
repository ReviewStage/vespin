import { describe, expect, it } from "vitest";
import { swipeCardDragEnabled } from "./swipe-card-model.js";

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
