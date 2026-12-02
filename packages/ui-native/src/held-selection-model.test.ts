// held-selection-model.test.ts -- a picker's pick stands while the caller still draws the value it stood at, and is let go once the caller's value moves.

import { describe, expect, it } from "vitest";
import { heldPickStanding } from "./held-selection-model.js";

describe("heldPickStanding", () => {
  it("holds the pick while the caller still draws the value it stood at", () => {
    const held = { picked: "Reminders", from: "Open" };

    expect(heldPickStanding(held, "Open")).toBe(held);
  });

  it.each([
    ["to the pick", "Reminders"],
    ["anywhere else", "All"],
  ])("lets the pick go once the caller's value moves %s", (_, chosen) => {
    expect(heldPickStanding({ picked: "Reminders", from: "Open" }, chosen)).toBeNull();
  });
});
