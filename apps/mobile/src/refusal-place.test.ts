// refusal-place.test.ts -- a refusal a closed sheet held in place reaches the notice instead.

import { describe, expect, it } from "vitest";
import { heldNote, saidInPlace } from "./refusal-place.js";

describe("heldNote", () => {
  it("leaves a refusal that lands after its screen closed to the notice", () => {
    const notes: string[] = [];
    const note = heldNote((words) => notes.push(words));
    note.letGo();

    expect(saidInPlace(note.inPlace, "The agent could not be renamed.", false)).toBe(false);
    expect(notes).toEqual([]);
  });
});
