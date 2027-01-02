import { describe, expect, it } from "vitest";
import { composerFieldInsets, pillStandsApart, stashHandBack } from "./composer-model.js";
import { ROW_INSET, SPACE, SPACE_OFF_GRID } from "./tokens/space.js";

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
  it("drops bottom inset, adds top room, and balances horizontal padding when standing apart", () => {
    expect(composerFieldInsets({ pill: true, apart: true, leads: false })).toEqual({
      top: SPACE_OFF_GRID.S3_5,
      bottom: 0,
      leading: SPACE.S3,
      trailing: SPACE.S3,
    });
  });

  it("centers vertically and leaves tight trailing gap when inline beside controls", () => {
    expect(composerFieldInsets({ pill: true, apart: false, leads: true })).toEqual({
      top: ROW_INSET.VERTICAL,
      bottom: ROW_INSET.VERTICAL,
      leading: 0,
      trailing: SPACE.S1,
    });
  });
});

describe("stashHandBack", () => {
  it("keeps a refused message's words and pictures in the draft a canceled rewrite restores", () => {
    const rewritingA = {
      line: { messageId: "message-a", words: "Ship it today" },
      words: "Then update the changelog",
      pictures: ["own-draft.png"],
    };

    const refusedB = { words: "Check the failing build", pictures: ["build.png"] };

    const laid = stashHandBack({ editing: undefined, rewriting: rewritingA }, refusedB);

    expect(laid?.(rewritingA)).toEqual({
      line: rewritingA.line,
      words: "Check the failing build\nThen update the changelog",
      pictures: ["build.png", "own-draft.png"],
    });
  });
});
