import { describe, expect, it } from "vitest";
import { cutText } from "./text-cut.js";

describe("cutText", () => {
  it("drops the space left before the ellipsis when asked to trim", () => {
    expect(cutText("one two three", 5, { trimEnd: true })).toBe("one…");
    expect(cutText("one two three", 5)).toBe("one …");
  });

  it("leaves text within the bound alone", () => {
    expect(cutText("one two", 7, { trimEnd: true })).toBe("one two");
  });
});
