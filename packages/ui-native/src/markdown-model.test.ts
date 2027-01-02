import { ENTITY_KIND } from "@repo/features/entity-kind";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  columnWidths,
  heardLine,
  keptMarkdownBlocks,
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

describe("keptMarkdownBlocks", () => {
  const reading = { repository: null };

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("hands back the blocks already read for the same words read the same way", () => {
    const first = keptMarkdownBlocks("Ship `it`", reading);

    expect(keptMarkdownBlocks("Ship `it`", { ...reading })).toBe(first);

    for (const way of [
      { typed: true },
      { quoteLines: true },
      { githubWords: true },
      { diagrams: true },
      { repository: "acme/app" },
    ]) {
      const other = keptMarkdownBlocks("Ship `it`", { ...reading, ...way });

      expect(other).not.toBe(first);
      expect(keptMarkdownBlocks("Ship `it`", { ...reading, ...way })).toBe(other);
    }

    expect(keptMarkdownBlocks("Ship `it`", reading)).toBe(first);
    expect(keptMarkdownBlocks("Ship `it`", { ...reading, pictures: new Set() })).not.toBe(first);
  });

  it("lets go of the reading used longest ago past 200", () => {
    const oldest = keptMarkdownBlocks("oldest", reading);
    const used = keptMarkdownBlocks("used", reading);

    for (let index = 0; index < 199; index++) {
      keptMarkdownBlocks(`words ${index}`, reading);
      keptMarkdownBlocks("used", reading);
    }

    expect(keptMarkdownBlocks("used", reading)).toBe(used);
    expect(keptMarkdownBlocks("oldest", reading)).not.toBe(oldest);
  });

  it("lets go of the reading used longest ago past 500,000 characters", () => {
    const long = "a".repeat(200_000);
    const oldest = keptMarkdownBlocks(long, reading);
    const typed = keptMarkdownBlocks(long, { ...reading, typed: true });

    keptMarkdownBlocks("b".repeat(200_000), reading);

    expect(keptMarkdownBlocks(long, { ...reading, typed: true })).toBe(typed);
    expect(keptMarkdownBlocks(long, reading)).not.toBe(oldest);
  });

  it("reads a day's words anew once the reader's day turns", () => {
    vi.useFakeTimers({ now: new Date(2026, 11, 28, 0, 0) });
    const today = keptMarkdownBlocks("Due soon", reading);

    vi.setSystemTime(new Date(2026, 11, 28, 23, 59));
    expect(keptMarkdownBlocks("Due soon", reading)).toBe(today);

    vi.setSystemTime(new Date(2026, 11, 29, 0, 0));
    expect(keptMarkdownBlocks("Due soon", reading)).not.toBe(today);
  });

  it("reads words anew once the reader's zone changes", () => {
    const here = keptMarkdownBlocks("Due soon", reading);

    vi.spyOn(Date.prototype, "getTimezoneOffset").mockReturnValue(
      new Date().getTimezoneOffset() + 1,
    );

    expect(keptMarkdownBlocks("Due soon", reading)).not.toBe(here);
  });
});

describe("columnWidths", () => {
  it("stands each column at its widest cell, where rows differ in length", () => {
    expect(columnWidths([[40, 90], [60], [50, 70, 30]])).toEqual([60, 90, 30]);
  });
});
