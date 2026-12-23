import { fileMarker } from "@repo/features/file-marker";
import { SCHEME_LINK_HOST, schemeLinkOf } from "@repo/features/link-grammar";
import { describe, expect, it } from "vitest";
import {
  createMarkdownBlockCache,
  lineWords,
  MARKDOWN_BLOCK,
  MARKDOWN_RUN,
  type MarkdownBlock,
} from "./markdown-model.js";

const READING = { repository: null, now: 0, zone: "UTC" } as const;

function firstLine(blocks: readonly MarkdownBlock[]): string | undefined {
  const [block] = blocks;

  return block?.kind === MARKDOWN_BLOCK.PARAGRAPH ? lineWords(block.runs) : undefined;
}

describe("createMarkdownBlockCache", () => {
  it("reuses a model for the same words and effective reading", () => {
    const read = createMarkdownBlockCache();
    const first = read("**Hello**", READING);

    read("Another row", READING);

    expect(firstLine(first)).toBe("Hello");
    expect(
      read("**Hello**", { ...READING, typed: false, marked: [], now: 3, zone: "Asia/Tokyo" }),
    ).toBe(first);
    expect(read("Hello", READING)).not.toBe(first);
  });

  it("caches empty output", () => {
    const read = createMarkdownBlockCache();
    const empty = read("", READING);

    expect(empty).toEqual([]);
    expect(read("", READING)).toBe(empty);
  });

  it.each([
    ["Line one\nLine two", { typed: true }],
    ["> Line one\n> Line two", { quoteLines: true }],
    ["@octocat", { githubWords: true }],
    ["```mermaid\ngraph LR\n```", { diagrams: true }],
  ])("distinguishes reading flags for %j and keeps both variants", (words, options) => {
    const read = createMarkdownBlockCache();
    const first = read(words, READING);
    const next = read(words, { ...READING, ...options });

    expect(next).not.toEqual(first);
    expect(read(words, READING)).toBe(first);
    expect(read(words, { ...READING, ...options })).toBe(next);
  });

  it("distinguishes repositories used for GitHub issue links", () => {
    const read = createMarkdownBlockCache();
    const reading = { ...READING, githubWords: true };
    const first = read("See #17", { ...reading, repository: "owner/one" });
    const second = read("See #17", { ...reading, repository: "owner/two" });

    expect(second).not.toEqual(first);
    expect(read("See #17", { ...reading, repository: "owner/one" })).toBe(first);
  });

  it("reuses picture models for equivalent membership and misses when membership changes", () => {
    const read = createMarkdownBlockCache();
    const name = "sketch.png";
    const words = fileMarker(name);
    const pictures = new Map([[name, { source: "first" }]]);
    const unpictured = read(words, { ...READING, pictures: new Set() });
    const pictured = read(words, { ...READING, pictures });

    expect(pictured).toEqual([
      { kind: MARKDOWN_BLOCK.PARAGRAPH, runs: [{ kind: MARKDOWN_RUN.PICTURE, name }] },
    ]);
    expect(firstLine(unpictured)).toBe(words);
    expect(read(words, { ...READING, pictures: new Set([name, "unused.png"]) })).toBe(pictured);
    pictures.delete(name);
    expect(read(words, { ...READING, pictures })).toBe(unpictured);
  });

  it("distinguishes marked span coordinates, IDs and the order of overlapping spans", () => {
    const read = createMarkdownBlockCache();
    const words = "One two";
    const first = { from: 0, to: 3, id: "first" };
    const second = { from: 0, to: 3, id: "second" };
    const original = read(words, { ...READING, marked: [first, second] });

    expect(original).toMatchObject([
      { runs: [{ text: "One", marked: "first" }, { text: " two" }] },
    ]);
    expect(read(words, { ...READING, marked: [{ ...first }, { ...second }] })).toBe(original);
    expect(read(words, { ...READING, marked: [second, first] })).not.toEqual(original);
    expect(read(words, { ...READING, marked: [{ ...first, from: 1, to: 4 }, second] })).not.toEqual(
      original,
    );
    expect(read(words, { ...READING, marked: [{ ...first, id: "new" }, second] })).not.toEqual(
      original,
    );
  });

  it("refreshes nested date chips at the reader's local day or zone change", () => {
    const read = createMarkdownBlockCache();
    const date = schemeLinkOf(SCHEME_LINK_HOST.DATE, "2026-07-06");
    const words = `> [ship](${date})`;
    const now = Date.UTC(2026, 6, 6, 0, 30);
    const reading = { ...READING, now };
    const today = read(words, reading);

    expect(today).toMatchObject([{ blocks: [{ runs: [{ chip: { name: "Today" } }] }] }]);
    expect(read(words, { ...reading, now: now + 60_000 })).toBe(today);
    expect(read(words, { ...reading, now: now - 3_600_000 })).toMatchObject([
      { blocks: [{ runs: [{ chip: { name: "Tomorrow" } }] }] },
    ]);
    expect(read(words, { ...reading, zone: "America/Los_Angeles" })).toMatchObject([
      { blocks: [{ runs: [{ chip: { name: "Tomorrow" } }] }] },
    ]);
  });

  it("evicts the least recently used variant when the cache is full", () => {
    const read = createMarkdownBlockCache(2);
    const oldest = read("first", READING);
    const other = read("second", READING);

    expect(read("first", READING)).toBe(oldest);
    read("first", { ...READING, typed: true });

    expect(read("first", READING)).toBe(oldest);
    expect(read("second", READING)).not.toBe(other);
  });

  it("does not retain a partial entry when reading throws", () => {
    const read = createMarkdownBlockCache();
    const name = "Picture 1";
    const words = fileMarker(name);

    expect(() =>
      read(words, {
        ...READING,
        pictures: {
          has() {
            throw new Error("picture lookup failed");
          },
        },
      }),
    ).toThrow("picture lookup failed");
    expect(read(words, { ...READING, pictures: new Set([name]) })).toEqual([
      { kind: MARKDOWN_BLOCK.PARAGRAPH, runs: [{ kind: MARKDOWN_RUN.PICTURE, name }] },
    ]);
  });
});
