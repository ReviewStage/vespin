import { describe, expect, it } from "vitest";
import {
  inlineChipDrop,
  inlineChipMaxWidth,
  wordsBesideChips,
  wordsLeadingChip,
} from "./inline-chip-model.js";
import { heardLine, MARKDOWN_BLOCK, MARKDOWN_RUN, markdownBlocks } from "./markdown-model.js";

describe("inlineChipDrop", () => {
  const message = { lineSize: 17, labelSize: 15, edge: 0, pixelRatio: 3 };

  it.each([
    { where: "a 25 pt message line", lineHeight: 25, fontScale: 1, drop: 0.87 },
    { where: "a 25 pt message line at twice the size", lineHeight: 25, fontScale: 2, drop: -1.07 },
    { where: "a line with no room over its face", lineHeight: 20.281, fontScale: 1, drop: 2.32 },
  ])("sits a chip's words on the baseline of $where", ({ lineHeight, fontScale, drop }) => {
    const chip = { ...message, lineHeight, fontScale, markSide: 15 * fontScale };

    expect(inlineChipDrop(chip)).toBeCloseTo(drop, 1);
  });
});

describe("inlineChipMaxWidth", () => {
  it.each([
    { where: "a phone's line", lineWidth: 350, widest: 273 },
    { where: "a narrow column", lineWidth: 140, widest: 120 },
    { where: "a column under the least width", lineWidth: 90, widest: 90 },
  ])("caps a chip in $where", ({ lineWidth, widest }) => {
    expect(inlineChipMaxWidth(lineWidth)).toBeCloseTo(widest);
  });
});

describe("wordsBesideChips", () => {
  const TASK = "[@Inbox tab flow](https://vespin.dev/stage/task/14910)";

  function lineOf(markdown: string, typed = false) {
    const [block] = markdownBlocks(markdown, { repository: null, now: 0, zone: "UTC", typed });

    if (block?.kind !== MARKDOWN_BLOCK.PARAGRAPH) throw new Error("The line is no paragraph.");

    return block.runs;
  }

  function drawn(markdown: string, typed = false): string {
    return lineOf(markdown, typed)
      .map((run, at, runs) =>
        run.kind === MARKDOWN_RUN.WORDS
          ? wordsBesideChips(run.text, runs[at - 1], runs[at + 1]).replaceAll("\u2060", "~")
          : `${wordsLeadingChip(runs[at - 1]).replaceAll("\u2060", "~")}@`,
      )
      .join("");
  }

  it.each([
    [`Cancel (${TASK}, ${TASK}): ${TASK}.`, "Cancel (~@~, @~): @~."],
    [`“${TASK}” and '${TASK}'!`, "“~@~” and '~@~'!"],
    [`See ${TASK} now, (then) rest`, "See @ now, (then) rest"],
    ["Plain (words), alone.", "Plain (words), alone."],
  ])("keeps the punctuation touching a chip on its line in %j", (markdown, words) => {
    expect(drawn(markdown)).toBe(words);
  });

  it.each([
    [`${TASK} is done`, "~@ is done"],
    [`${TASK} ${TASK}`, "~@ @"],
    [`First  \n${TASK}`, "First@~@"],
  ])("opens a line on words where a chip leads it in %j", (markdown, words) => {
    expect(drawn(markdown)).toBe(words);
  });

  it("opens a typed message's new line on words where a chip leads it", () => {
    expect(drawn(`First\n${TASK}`, true)).toBe("First\n~@");
    expect(drawn(`First\n${TASK}`)).toBe("First @");
  });

  it("leaves what VoiceOver reads as written", () => {
    expect(heardLine(lineOf(`Cancel (${TASK}).`))).not.toContain("\u2060");
  });
});
