import { describe, expect, it } from "vitest";
import { pillStandsApart } from "./composer-model.js";

describe("pillStandsApart", () => {
  it("stays on one row when unfocused and empty", () => {
    expect(pillStandsApart({ pill: true, oneLine: false, focused: false, words: "" })).toBe(false);
  });

  it("opens to two rows when focused or holding a draft", () => {
    expect(pillStandsApart({ pill: true, oneLine: false, focused: true, words: "" })).toBe(true);
    expect(
      pillStandsApart({ pill: true, oneLine: false, focused: false, words: "Wait until Monday" }),
    ).toBe(true);
  });

  it("stays single-row when not a pill or forced to one line", () => {
    expect(pillStandsApart({ pill: false, oneLine: false, focused: true, words: "Hello" })).toBe(
      false,
    );
    expect(pillStandsApart({ pill: true, oneLine: true, focused: true, words: "Hello" })).toBe(
      false,
    );
  });
});
