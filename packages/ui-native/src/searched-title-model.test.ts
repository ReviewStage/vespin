import { describe, expect, it } from "vitest";
import { markedParts, markedWordsMarkdown } from "./searched-title-model.js";

describe("markedWordsMarkdown", () => {
  it("bolds the spans a search read marked, by their offsets into the words", () => {
    expect(
      markedWordsMarkdown("the flaky deploy check passed", [
        { start: 4, end: 9 },
        { start: 10, end: 16 },
      ]),
    ).toBe("the **flaky** **deploy** check passed");
  });

  it("escapes Markdown in the words around and inside a mark", () => {
    expect(markedWordsMarkdown("fix *main*-branch_ci", [{ start: 5, end: 9 }])).toBe(
      "fix \\***main**\\*\\-branch\\_ci",
    );
  });

  it("merges overlapping marks, orders them, and drops those outside the words", () => {
    expect(
      markedWordsMarkdown("merge queue stalled", [
        { start: 6, end: 11 },
        { start: 0, end: 8 },
        { start: 40, end: 50 },
      ]),
    ).toBe("**merge queue** stalled");
  });

  it("answers nothing when no mark falls on a word", () => {
    expect(markedWordsMarkdown("deploy", [])).toBeUndefined();
    expect(markedWordsMarkdown("a - b", [{ start: 1, end: 4 }])).toBeUndefined();
  });
});

describe("markedParts", () => {
  it("splits the words at their marks, losing none of them", () => {
    expect(
      markedParts("merge queue *stalled*", [
        { start: 13, end: 20 },
        { start: 0, end: 5 },
      ]),
    ).toEqual([
      { text: "merge", marked: true },
      { text: " queue *", marked: false },
      { text: "stalled", marked: true },
      { text: "*", marked: false },
    ]);
  });
});
