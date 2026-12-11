import { Option, Schema } from "effect";
import { describe, expect, it } from "vitest";
import { withPageScripts } from "./page-find.js";
import {
  hasPageOutline,
  normalizeHeadingWords,
  PAGE_OUTLINE_EVENT,
  PAGE_OUTLINE_MAX_HEADINGS,
  PAGE_OUTLINE_MAX_LABEL_CHARS,
  PAGE_OUTLINE_MIN_HEADINGS,
  PAGE_OUTLINE_TYPE,
  type PageOutlineHeading,
  pageOutlineAnswerSchema,
} from "./page-outline.js";
import { PAGE_THEME_SCHEME, type PageTheme } from "./page-theme.js";
import { sealedPageDocument } from "./sealed-page.js";

const decodeAnswer = Schema.decodeUnknownOption(pageOutlineAnswerSchema);

function makeHeadings(count: number): PageOutlineHeading[] {
  return Array.from({ length: count }, (_, at) => ({
    key: String(at),
    words: `Section ${at + 1}`,
    level: at === 0 ? 1 : 2,
  }));
}

const THEME: PageTheme = {
  scheme: PAGE_THEME_SCHEME.LIGHT,
  // SAFETY: nothing under test reads a variable of the theme.
  variables: {} as PageTheme["variables"],
  inset: "16px",
  narrowInset: "16px",
};

describe("hasPageOutline", () => {
  it("hides the outline below the minimum heading threshold and shows it at or above", () => {
    expect(PAGE_OUTLINE_MIN_HEADINGS).toBe(3);
    expect(hasPageOutline(makeHeadings(0))).toBe(false);
    expect(hasPageOutline(makeHeadings(1))).toBe(false);
    expect(hasPageOutline(makeHeadings(2))).toBe(false);
    expect(hasPageOutline(makeHeadings(3))).toBe(true);
    expect(hasPageOutline(makeHeadings(8))).toBe(true);
  });
});

describe("normalizeHeadingWords", () => {
  it("normalizes heading whitespace and caps label length within bounds", () => {
    expect(normalizeHeadingWords("  Hello\n   world  ")).toBe("Hello world");
    expect(normalizeHeadingWords("a".repeat(PAGE_OUTLINE_MAX_LABEL_CHARS + 50))).toHaveLength(
      PAGE_OUTLINE_MAX_LABEL_CHARS,
    );
  });
});

describe("pageOutlineAnswerSchema", () => {
  it("accepts bounded full outline and scroll-only active heading messages", () => {
    const full = decodeAnswer({
      type: PAGE_OUTLINE_TYPE,
      kind: PAGE_OUTLINE_EVENT.OUTLINE,
      headings: makeHeadings(3),
      current: "1",
    });

    expect(Option.isSome(full)).toBe(true);

    const active = decodeAnswer({
      type: PAGE_OUTLINE_TYPE,
      kind: PAGE_OUTLINE_EVENT.CURRENT,
      current: "2",
    });

    expect(Option.isSome(active)).toBe(true);

    const cleared = decodeAnswer({
      type: PAGE_OUTLINE_TYPE,
      kind: PAGE_OUTLINE_EVENT.CURRENT,
      current: null,
    });

    expect(Option.isSome(cleared)).toBe(true);
  });

  it("rejects out-of-range levels and oversized heading payloads", () => {
    expect(
      Option.isNone(
        decodeAnswer({
          type: PAGE_OUTLINE_TYPE,
          kind: PAGE_OUTLINE_EVENT.OUTLINE,
          headings: [{ key: "0", words: "Bad level", level: 4 }],
          current: "0",
        }),
      ),
    ).toBe(true);

    expect(
      Option.isNone(
        decodeAnswer({
          type: PAGE_OUTLINE_TYPE,
          kind: PAGE_OUTLINE_EVENT.OUTLINE,
          headings: makeHeadings(PAGE_OUTLINE_MAX_HEADINGS + 1),
          current: "0",
        }),
      ),
    ).toBe(true);
  });
});

describe("page outline script injection", () => {
  it("injects the outline script into both hosted and sealed page documents", () => {
    const html = "<!doctype html><html><body><h1>Title</h1></body></html>";

    expect(withPageScripts(html)).toContain(PAGE_OUTLINE_TYPE);
    expect(sealedPageDocument(html, THEME)).toContain(PAGE_OUTLINE_TYPE);
  });
});
