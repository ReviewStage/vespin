import { describe, expect, it } from "vitest";
import { selectedMarkdown } from "./selected-markdown.js";

const CHIP = "\uFFFC";

function selected(markdown: string, shown: string, words: string): string {
  const from = shown.indexOf(words);

  return selectedMarkdown({ markdown, shown, from, to: from + words.length });
}

describe("selectedMarkdown", () => {
  it("gives the source as it was written when every word is selected", () => {
    const markdown = "## Plan\n\n* **Ship** it\n* Tell [@Ana](https://vespin.dev/a/person/1)\n";
    const shown = `Plan\nShip it\nTell ${CHIP}`;

    expect(selected(markdown, shown, shown)).toBe(markdown);
  });

  it.each([
    ["words in a line", "Keep the old link.", "Keep the old link.", "old", "old"],
    [
      "part of bold words",
      "Keep **the old** link",
      "Keep the old link",
      "old link",
      "**old** link",
    ],
    ["bold inside italics", "a ***b c*** d", "a b c d", "c", "***c***"],
    [
      "part of a link",
      "See [the docs](https://x.dev/docs).",
      "See the docs.",
      "docs",
      "[docs](https://x.dev/docs)",
    ],
    [
      "inline code",
      "Run `pnpm see` now",
      "Run \u00A0pnpm\u200B see\u2060\u00A0 now",
      "see",
      "`see`",
    ],
    ["an escaped mark", "a \\*b\\* c", "a *b* c", "*b*", "\\*b\\*"],
    [
      "a tag shown as it is written",
      "Use <type> now.",
      "Use <type> now.",
      "<type> now",
      "<type> now",
    ],
    [
      "a tag that is not shown",
      "Press <kbd>Esc</kbd> now.",
      "Press Esc now.",
      "Esc now",
      "Esc</kbd> now",
    ],
    ["a word at the start of an item", "- old link", "old link", "old", "old"],
  ])("keeps the marks around %s", (_, markdown, shown, words, expected) => {
    expect(selected(markdown, shown, words)).toBe(expected);
  });

  it("keeps a chip's link, which shows as one character", () => {
    const markdown = "Ask [@Charles Pan](https://vespin.dev/stage/person/1) to look, then merge.";

    expect(selected(markdown, `Ask ${CHIP} to look, then merge.`, `${CHIP} to look`)).toBe(
      "[@Charles Pan](https://vespin.dev/stage/person/1) to look",
    );
  });

  it("keeps the mark of each heading and item it holds whole", () => {
    const markdown = "Intro\n\n## Plan\n\n1. First one\n2. Second one\n\nEnd";
    const shown = "Intro\nPlan\n1.\nFirst one\n2.\nSecond one\nEnd";

    expect(selected(markdown, shown, "Plan\n1.\nFirst one\n2.\nSecond")).toBe(
      "## Plan\n\n1. First one\n2. Second",
    );
    expect(selected(markdown, shown, "1.\nFirst one")).toBe("1. First one");
  });

  it("starts a nested item at the margin", () => {
    const markdown = "- a\n  - b one\n  - c two\n- d";

    expect(selected(markdown, "a\nb one\nc two\nd", "b one\nc two")).toBe("- b one\n- c two");
  });

  it("fences code only where the selection leaves it or holds it all", () => {
    const markdown = "Run\n\n```sh\npnpm i\npnpm see\n```\n\nDone";
    const shown = "Run\npnpm i\npnpm see\nDone";

    expect(selected(markdown, shown, "pnpm i")).toBe("pnpm i");
    expect(selected(markdown, shown, "pnpm i\npnpm see")).toBe("```sh\npnpm i\npnpm see\n```");
    expect(selected(markdown, shown, "see\nDone")).toBe("```sh\nsee\n```\n\nDone");
  });

  it("gives nothing where only blank space is selected", () => {
    expect(selected("a b", "a b", " ")).toBe("");
  });
});
