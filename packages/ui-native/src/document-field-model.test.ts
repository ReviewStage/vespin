// document-field-model.test.ts -- a document laid into a rich field's lines and told back unchanged writes the same bytes, and a Return typed in it makes the block a rich editor's Return makes.

import {
  BLOCK_KIND,
  documentBlocks,
  INLINE_RUN,
  writtenDocument,
} from "@repo/features/document-blocks";
import { describe, expect, it } from "vitest";
import { editedBlocks, editedLines, type FieldLine, fieldLines } from "./document-field-model.js";

/** A description holding each block the field draws, and a table it stands as a card. */
const DOCUMENT = [
  "# Plan",
  "",
  "Ship the **invite** flow.",
  "",
  "- [x] Model",
  "- [ ] Screen",
  "",
  "> Owners may withdraw.",
  "",
  "```ts",
  "const days = 7;",
  "",
  "export { days };",
  "```",
  "",
  "---",
  "",
  "| a | b |",
  "| - | - |",
  "| 1 | 2 |",
  "",
].join("\n");

describe("editedBlocks", () => {
  it("tells a document laid in and left alone back as its same bytes", () => {
    expect(writtenDocument(DOCUMENT, editedBlocks(fieldLines(documentBlocks(DOCUMENT))))).toBe(
      DOCUMENT,
    );
  });

  it("lays a field's lines back out of the blocks they write, its edge spaces and empty paragraph kept", () => {
    const markdown = "# Plan\n\nBody.\n";
    const laid = fieldLines(documentBlocks(markdown));

    const typed: FieldLine[] = [
      ...laid,
      { block: laid.length, kind: BLOCK_KIND.PARAGRAPH, runs: [] },
      {
        block: laid.length + 1,
        kind: BLOCK_KIND.PARAGRAPH,
        runs: [{ kind: INLINE_RUN.WORDS, text: "Ask ", marks: [] }],
      },
    ];

    const edited = editedBlocks(typed);

    expect(editedBlocks(editedLines(edited))).toEqual(edited);
    expect(writtenDocument(markdown, editedBlocks(editedLines(edited)))).toBe(
      writtenDocument(markdown, edited),
    );
  });
});
