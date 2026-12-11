import { describe, expect, test } from "vitest";
import {
  INLINE_MARK,
  INLINE_SPAN,
  type InlineMark,
  type InlinePiece,
  readInline,
  writeInline,
} from "./composer-markdown.js";

function piecesOf(line: string): InlinePiece[] {
  return readInline(line, []).map((span) => ({
    text: line.slice(span.from, span.to),
    marks: span.kind === INLINE_SPAN.WORDS ? span.marks : [],
    atom: span.kind === INLINE_SPAN.ATOM,
  }));
}

function markNames(marks: readonly InlineMark[]): string[] {
  return marks.map((mark) => mark.name).sort();
}

describe("composer inline code inside formatting marks", () => {
  test.each([
    {
      label: "bold with surrounding words",
      markdown: "**Drop deprecated `inbox_post`**",
      expected: [
        { text: "Drop deprecated ", marks: [INLINE_MARK.BOLD] },
        { text: "inbox_post", marks: [INLINE_MARK.BOLD, INLINE_MARK.CODE] },
      ],
    },
    {
      label: "bold around code alone",
      markdown: "**`inbox_post`**",
      expected: [{ text: "inbox_post", marks: [INLINE_MARK.BOLD, INLINE_MARK.CODE] }],
    },
    {
      label: "italic",
      markdown: "*run `pnpm lint`*",
      expected: [
        { text: "run ", marks: [INLINE_MARK.ITALIC] },
        { text: "pnpm lint", marks: [INLINE_MARK.CODE, INLINE_MARK.ITALIC] },
      ],
    },
    {
      label: "strikethrough",
      markdown: "~~old `foo`~~",
      expected: [
        { text: "old ", marks: [INLINE_MARK.STRIKE] },
        { text: "foo", marks: [INLINE_MARK.CODE, INLINE_MARK.STRIKE] },
      ],
    },
    {
      label: "link",
      markdown: "[`store.ts`](https://example.com/store.ts)",
      expected: [{ text: "store.ts", marks: [INLINE_MARK.CODE, INLINE_MARK.LINK] }],
    },
    {
      label: "link with bold and code",
      markdown: "[**`inbox_post`**](https://example.com)",
      expected: [
        { text: "inbox_post", marks: [INLINE_MARK.BOLD, INLINE_MARK.CODE, INLINE_MARK.LINK] },
      ],
    },
    {
      label: "bold with nested italic code",
      markdown: "**`foo` and *`bar`***",
      expected: [
        { text: "foo", marks: [INLINE_MARK.BOLD, INLINE_MARK.CODE] },
        { text: " and ", marks: [INLINE_MARK.BOLD] },
        { text: "bar", marks: [INLINE_MARK.BOLD, INLINE_MARK.CODE, INLINE_MARK.ITALIC] },
      ],
    },
    {
      label: "adjacent code spans with changing bold",
      markdown: "**`a`**`b`",
      expected: [
        { text: "a", marks: [INLINE_MARK.BOLD, INLINE_MARK.CODE] },
        { text: "b", marks: [INLINE_MARK.CODE] },
      ],
    },
  ])("parses and round-trips inline code inside $label", ({ markdown, expected }) => {
    const pieces = piecesOf(markdown);

    expect(pieces.map((piece) => ({ text: piece.text, marks: markNames(piece.marks) }))).toEqual(
      expected,
    );

    expect(writeInline(pieces).text).toBe(markdown);
  });

  test("keeps markdown delimiters inside inline code literal when nested in another mark", () => {
    const markdown = "**`*not italic* ~~not strike~~ [not link](https://example.com)`**";
    const pieces = piecesOf(markdown);

    expect(pieces.map((piece) => ({ text: piece.text, marks: markNames(piece.marks) }))).toEqual([
      {
        text: "*not italic* ~~not strike~~ [not link](https://example.com)",
        marks: [INLINE_MARK.BOLD, INLINE_MARK.CODE],
      },
    ]);

    expect(writeInline(pieces).text).toBe(markdown);
  });
});
