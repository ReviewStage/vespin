import { refusedAnswer } from "@repo/features/shown-failure";
import { describe, expect, it } from "vitest";
import { heldNote, saidInPlace } from "./refusal-place.js";

describe("heldNote", () => {
  it("leaves a refusal that lands after its screen closed to the notice", () => {
    const notes: string[] = [];
    const note = heldNote((words) => notes.push(words));
    note.letGo();

    expect(
      saidInPlace(note.inPlace, "The agent could not be renamed.", false, refusedAnswer({})),
    ).toBe(false);
    expect(notes).toEqual([]);
  });
});
