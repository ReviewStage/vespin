import { describe, expect, it } from "vitest";
import { caretBareContext, sameBareContext } from "./caret-at-word.js";

describe("caretBareContext", () => {
  it("returns the bare-word context when no text is selected and bareBefore is non-empty", () => {
    expect(
      caretBareContext({
        bareBefore: " good charles",
        bareAfter: "",
        caret: 19,
        selected: false,
      }),
    ).toEqual({
      before: " good charles",
      after: "",
      caret: 19,
    });
  });

  it("returns undefined when text is selected or bareBefore is empty", () => {
    expect(
      caretBareContext({
        bareBefore: "charles",
        bareAfter: "",
        caret: 7,
        selected: true,
      }),
    ).toBeUndefined();

    expect(
      caretBareContext({
        bareBefore: "",
        bareAfter: "",
        caret: 7,
        selected: false,
      }),
    ).toBeUndefined();
  });

  it("compares two bare-word contexts by before, after, and caret", () => {
    const one = { before: "charles", after: "", caret: 7 };
    expect(sameBareContext(one, { before: "charles", after: "", caret: 7 })).toBe(true);
    expect(sameBareContext(one, { before: "charles", after: "", caret: 8 })).toBe(false);
    expect(sameBareContext(one, undefined)).toBe(false);
  });
});
