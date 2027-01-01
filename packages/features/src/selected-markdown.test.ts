import { describe, expect, it } from "vitest";
import { selectedMarkdown } from "./selected-markdown.js";

function chip(name: string): string {
  return `\uFFFC${name}\uFFFC`;
}

function selected(markdown: string, shown: string, words: string): string {
  const from = shown.indexOf(words);

  return selectedMarkdown({ markdown, shown, from, to: from + words.length });
}

describe("selectedMarkdown", () => {
  it("gives the source as it was written when every word is selected", () => {
    const markdown = "## Plan\n\n* **Ship** it\n* Tell [@Ana](https://vespin.dev/a/person/1)\n";
    const shown = `Plan\nShip it\nTell ${chip("Ana")}`;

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
    ["a character written as a reference", "a &lt; b &amp; c", "a < b & c", "<", "&lt;"],
    ["an ampersand written as a reference", "a &lt; b &amp; c", "a < b & c", "b &", "b &amp;"],
    ["words after a reference", "a&nbsp;&lt; b &copy; c", "a\u00A0< b © c", "b © c", "b &copy; c"],
    ["words that only look like a reference", "a &foo; b", "a &foo; b", "foo", "foo"],
    ["a word at the start of an item", "- old link", "old link", "old", "old"],
  ])("keeps the marks around %s", (_, markdown, shown, words, expected) => {
    expect(selected(markdown, shown, words)).toBe(expected);
  });

  it("keeps the whole link of a chip", () => {
    const markdown = "Ask [@Charles Pan](https://vespin.dev/stage/person/1) to look, then merge.";

    expect(
      selected(
        markdown,
        `Ask ${chip("Charles Pan")} to look, then merge.`,
        `${chip("Charles Pan")} to look`,
      ),
    ).toBe("[@Charles Pan](https://vespin.dev/stage/person/1) to look");
  });

  it("tells chips side by side apart", () => {
    const first = "[@#128 Resend an invite](https://github.com/acme/app/pull/128)";
    const second = "[@#131](https://github.com/acme/app/pull/131)";
    const shown = `${chip("#128")} ${chip("#131")} are up`;

    expect(selected(`${first} ${second} are up`, shown, chip("#128"))).toBe(first);
    expect(selected(`${first} ${second} are up`, shown, chip("#131"))).toBe(second);
    expect(
      selected(`- ${first}\n- ${second}`, `${chip("#128")}\n${chip("#131")}`, chip("#131")),
    ).toBe(`- ${second}`);
  });

  it("tells chips side by side apart where their links say neither live name", () => {
    const first = "[@ab](https://vespin.dev/acme/task/1)";
    const second = "[@cd](https://vespin.dev/acme/task/2)";
    const shown = `See ${chip("XX")} ${chip("YY")} now.`;

    expect(selected(`See ${first} ${second} now.`, shown, chip("XX"))).toBe(first);
    expect(selected(`See ${first} ${second} now.`, shown, chip("YY"))).toBe(second);
  });

  it("keeps a chip whose live name its link does not say", () => {
    const markdown = "See [@task](https://vespin.dev/acme/task/7) first.";

    expect(selected(markdown, `See ${chip("QQ")} first.`, chip("QQ"))).toBe(
      "[@task](https://vespin.dev/acme/task/7)",
    );
  });

  it("keeps a picture named in a line", () => {
    const markdown = "Look at ![shot.png](https://x.dev/shot.png) now";

    expect(selected(markdown, `Look at ${chip("shot.png")} now`, `${chip("shot.png")} now`)).toBe(
      "![shot.png](https://x.dev/shot.png) now",
    );
  });

  it("keeps the link of a card after words", () => {
    const link = "[@#128](https://github.com/acme/app/pull/128)";

    expect(
      selected(
        `It is up:\n\n${link}`,
        `It is up:\n${chip("#128 Resend an invite")}`,
        `up:\n${chip("#128 Resend an invite")}`,
      ),
    ).toBe(`up:\n\n${link}`);
  });

  it("keeps a table that is selected whole", () => {
    const table = "| Flow | Result |\n| --- | --- |\n| invite | passed |";
    const shown = "Ran:\nFlow\nResult\ninvite\npassed\nDone";

    expect(
      selected(`Ran:\n\n${table}\n\nDone`, shown, "Ran:\nFlow\nResult\ninvite\npassed"),
    ).toMatch(/^Ran:\n\n\| Flow \| Result \|\n\| --- \| --- \|\n\| invite \| passed/);
    expect(selected(`Ran:\n\n${table}\n\nDone`, shown, "Flow\nResult\ninvite\npassed")).toBe(table);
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
