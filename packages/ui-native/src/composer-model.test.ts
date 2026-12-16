import { describe, expect, it } from "vitest";
import { composerFieldInsets, pillStandsApart } from "./composer-model.js";
import { ROW_INSET, SPACE } from "./tokens/space.js";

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

describe("composerFieldInsets", () => {
  it("drops bottom inset and balances horizontal padding when standing apart", () => {
    expect(composerFieldInsets({ page: false, pill: true, apart: true, leads: false })).toEqual({
      top: ROW_INSET.VERTICAL,
      bottom: 0,
      leading: SPACE.S3,
      trailing: SPACE.S3,
    });
  });

  it("centers vertically and leaves tight trailing gap when inline beside controls", () => {
    expect(composerFieldInsets({ page: false, pill: true, apart: false, leads: true })).toEqual({
      top: ROW_INSET.VERTICAL,
      bottom: ROW_INSET.VERTICAL,
      leading: 0,
      trailing: SPACE.S1,
    });
  });

  it("uses zero insets on page fields", () => {
    expect(composerFieldInsets({ page: true, pill: false, apart: false, leads: false })).toEqual({
      top: 0,
      bottom: 0,
      leading: 0,
      trailing: 0,
    });
  });
});
