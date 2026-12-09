import { describe, expect, it } from "vitest";
import {
  lineLinkCard,
  linkCardLine,
  MARKDOWN_BLOCK,
  type MarkdownChip,
  markdownBlocks,
  markdownPlain,
} from "./markdown-model.js";

const PAGE_LINK =
  "[@Release plan](https://vespin.dev/personal/task/0f6a2c4e-8b1d-4e3f-9a57-1c2b3d4e5f60/page/5b8f1d2e-3c4a-4e6f-8a9b-0c1d2e3f4a5b)";

const READING = { repository: null, now: 0, zone: "UTC" } as const;

function cardOf(words: string): MarkdownChip | undefined {
  const [block] = markdownBlocks(words, READING);

  return block?.kind === MARKDOWN_BLOCK.PARAGRAPH ? lineLinkCard(block.runs) : undefined;
}

describe("lineLinkCard", () => {
  it("draws a line holding one link alone as a card, its kind under its name", () => {
    const card = cardOf(` ${PAGE_LINK} `);

    expect(card === undefined ? undefined : [card.name, linkCardLine(card)]).toEqual([
      "Release plan",
      "Page",
    ]);
  });

  it.each([
    ["a link among words", `See ${PAGE_LINK} before Friday.`],
    ["a person", "[@Grace Hopper](https://vespin.dev/personal/person/user-grace)"],
  ])("keeps %s in the line", (_, words) => {
    expect(cardOf(words)).toBeUndefined();
  });
});

describe("markdownPlain", () => {
  it.each([
    ["a bare web address", "www.example.com", false],
    ["a link", "[the plan](https://example.com)", false],
    ["bold words", "**Ship** it", false],
    ["plain words", "Ship without it", true],
  ])("reads %s as plain: %s", (_, words, plain) => {
    expect(markdownPlain(words, null)).toBe(plain);
  });
});
