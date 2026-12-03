import {
  BLOCK_KIND,
  documentBlocks,
  type EditedBlock,
  INLINE_RUN,
  writtenPieces,
} from "@repo/features/document-blocks";
import { describe, expect, it } from "vitest";
import {
  anchoredSpans,
  blockThreads,
  commentableBlocks,
  commentPlace,
  keptWrites,
  readSpans,
  writtenSpans,
} from "./document-field-comments.js";

/** A description of four blocks: Context's heading and words, then Flow's heading, which a thread is on, and its words. */
const OPENED = "## Context\n\nOnly an admin can add someone.\n\n## Flow\n\nThe invite ends here.\n";

/** The words typed above Flow, long enough to move its heading past where it stood. */
const TYPED = "A line typed well above the flow, so its heading moves down.";

describe("blockThreads", () => {
  it("stands a thread re-anchored against a save on the block its words are in", () => {
    const read = documentBlocks(OPENED);

    // A paragraph typed between Context's words and Flow's heading, every block as read kept as it stood.
    const typed: EditedBlock = {
      kind: BLOCK_KIND.PARAGRAPH,
      lines: [{ runs: [{ kind: INLINE_RUN.WORDS, text: TYPED, marks: [] }] }],
    };

    const kept = read.map((block, at): EditedBlock => ({ ...block, from: at }));
    const edited = [...kept.slice(0, 2), typed, ...kept.slice(2)];

    const wrote = writtenSpans(
      writtenPieces(OPENED, edited, undefined, read),
      edited.map((block) => block.from),
    );

    // The service moves the thread with its words on the save, so it is anchored on Flow's heading as the save wrote it.
    const saved = `## Context\n\nOnly an admin can add someone.\n\n${TYPED}\n\n## Flow\n\nThe invite ends here.\n`;
    const threads = [{ at: saved.indexOf("## Flow"), onOpen: () => undefined }];
    const opened = { markdown: OPENED, spans: readSpans(read) };
    const spans = anchoredSpans(saved, opened, keptWrites(wrote, [], [saved]));

    const counted =
      spans === undefined
        ? []
        : blockThreads(spans, {
            markdown: saved,
            threads,
            heard: (count) => `${count} comment`,
            onBlockComment: () => undefined,
          }).marks;

    // Flow's heading is the third block of the description as opened, the one the field's lines name it by.
    expect(counted).toEqual([{ block: 2, count: 1, heard: "1 comment" }]);
  });

  // Note that saves wait for a pause in typing, and typing goes on while one is out, so many writes can follow the one the threads are anchored against, and the one a save still out sends, before the next lands.
  it("keeps the saved and the sent writes' places however many writes follow them", () => {
    const read = documentBlocks(OPENED);
    const kept = read.map((block, at): EditedBlock => ({ ...block, from: at }));

    const typedWrite = (words: string) => {
      const typed: EditedBlock = {
        kind: BLOCK_KIND.PARAGRAPH,
        lines: [{ runs: [{ kind: INLINE_RUN.WORDS, text: words, marks: [] }] }],
      };

      const edited = [...kept.slice(0, 2), typed, ...kept.slice(2)];

      return writtenSpans(
        writtenPieces(OPENED, edited, undefined, read),
        edited.map((block) => block.from),
      );
    };

    const saved = typedWrite("A");
    const sent = typedWrite("AB");
    const anchoring = [saved.markdown, sent.markdown];
    let written = keptWrites(sent, keptWrites(saved, [], anchoring), anchoring);

    for (const words of ["C", "D", "E", "F", "G", "H", "I", "J", "K"])
      written = keptWrites(typedWrite(`AB${words}`), written, anchoring);

    const opened = { markdown: OPENED, spans: readSpans(read) };

    expect(anchoredSpans(saved.markdown, opened, written)).toEqual(saved.spans);
    expect(anchoredSpans(sent.markdown, opened, written)).toEqual(sent.spans);
  });
});

describe("commentPlace", () => {
  it("starts a thread on the sheet's own span and words of the block, never the blank line after it", () => {
    const markdown = "First paragraph\n\nSecond paragraph";
    const first = readSpans(documentBlocks(markdown))[0];

    expect(first === undefined ? undefined : commentPlace(markdown, first)).toEqual({
      from: 0,
      to: 15,
      quote: "First paragraph",
    });
  });
});

describe("commentableBlocks", () => {
  it("offers a thread on each block with words, never on a rule", () => {
    const markdown = "First paragraph\n\n---\n\nSecond paragraph";

    expect(commentableBlocks(markdown, readSpans(documentBlocks(markdown)))).toEqual([0, 2]);
  });
});
