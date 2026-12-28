import { ENTITY_KIND } from "@repo/features/entity-kind";
import { describe, expect, it } from "vitest";
import {
  heardLine,
  lineLinkCard,
  MARKDOWN_BLOCK,
  MARKDOWN_RUN,
  type MarkdownBlock,
  type MarkdownChip,
  markdownBlocks,
  markdownPlain,
  onlyWords,
} from "./markdown-model.js";

const PAGE_LINK =
  "[@Release plan](https://vespin.dev/personal/task/0f6a2c4e-8b1d-4e3f-9a57-1c2b3d4e5f60/page/5b8f1d2e-3c4a-4e6f-8a9b-0c1d2e3f4a5b)";

const READING = { repository: null, now: 0, zone: "UTC" } as const;

function cardOf(words: string): MarkdownChip | undefined {
  const [block] = markdownBlocks(words, READING);

  return block?.kind === MARKDOWN_BLOCK.PARAGRAPH ? lineLinkCard(block.runs) : undefined;
}

describe("lineLinkCard", () => {
  it("draws a line holding one link alone as a card", () => {
    expect(cardOf(` ${PAGE_LINK} `)?.name).toBe("Release plan");
  });

  it.each([
    ["a link among words", `See ${PAGE_LINK} before Friday.`],
    ["a person", "[@Grace Hopper](https://vespin.dev/personal/person/user-grace)"],
  ])("keeps %s in the line", (_, words) => {
    expect(cardOf(words)).toBeUndefined();
  });
});

describe("heardLine", () => {
  it("reads inline code as written, on one line", () => {
    const [block] = markdownBlocks("Run `git push\n--force` now", READING);

    expect(block?.kind === MARKDOWN_BLOCK.PARAGRAPH && heardLine(block.runs)).toBe(
      "Run git push --force now",
    );
  });
});

describe("onlyWords", () => {
  it.each([
    ["## Plan\n\nShip it today.\n\nThen rest.", true],
    ["Run this:\n\n```sh\npnpm test\n```", false],
    ["| a | b |\n| - | - |\n| 1 | 2 |", false],
    ["- one\n- two", false],
  ])("reads whether %j can shrink to its words", (words, shrinks) => {
    expect(onlyWords(markdownBlocks(words, READING))).toBe(shrinks);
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

describe("markdownBlocks", () => {
  it("titles every fence, and copies a suggestion's added lines alone", () => {
    expect(markdownBlocks("```\nls\n```", READING)).toMatchObject([
      { kind: MARKDOWN_BLOCK.CODE, text: "ls", title: "text", copied: undefined },
    ]);
    expect(markdownBlocks("```suggested-change\n-old\n+new\n```", READING)).toMatchObject([
      { kind: MARKDOWN_BLOCK.CODE, title: "Suggested change", copied: "new" },
    ]);
  });

  it("keeps a quote's lines apart where a paragraph's run on, only where quote lines are asked", () => {
    const words = "Changes\nbelow:\n\n> Merged it:\n> • pinned";

    const quotedOf = (quoteLines: boolean) => {
      const [, quote] = markdownBlocks(words, { ...READING, quoteLines });

      return quote?.kind === MARKDOWN_BLOCK.QUOTE ? quote.blocks[0] : undefined;
    };

    const textOf = (block: MarkdownBlock | undefined) =>
      block?.kind === MARKDOWN_BLOCK.PARAGRAPH
        ? block.runs.map((run) => ("text" in run ? run.text : "")).join("")
        : undefined;

    const [paragraph] = markdownBlocks(words, { ...READING, quoteLines: true });

    expect([textOf(paragraph), textOf(quotedOf(true)), textOf(quotedOf(false))]).toEqual([
      "Changes below:",
      "Merged it:\n• pinned",
      "Merged it: • pinned",
    ]);
  });

  it("draws a Slack user group's mention as a chip named by its handle", () => {
    const [block] = markdownBlocks(
      "Hi again [@design](mention://slack-usergroup/S0123456789)",
      READING,
    );

    const chips =
      block?.kind === MARKDOWN_BLOCK.PARAGRAPH
        ? block.runs.flatMap((run) =>
            run.kind === MARKDOWN_RUN.CHIP ? [[run.chip.entity, run.chip.name]] : [],
          )
        : [];

    expect(chips).toEqual([[ENTITY_KIND.SLACK_USERGROUP, "design"]]);
  });
});
