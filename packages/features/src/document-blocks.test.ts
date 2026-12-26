import { expect, test } from "vitest";
import { BLOCK_KIND, documentBlocks, INLINE_RUN, writtenPieces } from "./document-blocks.js";

test("an edited code block keeps its language on the fence and its code in the body", () => {
  const markdown = "```ts\nconst one = 1;\n```\n";
  const [code] = documentBlocks(markdown);

  if (code?.kind !== BLOCK_KIND.CODE) throw new Error("The fixture reads as a code block");

  const edited = {
    ...code,
    from: 0,
    lines: [{ runs: [{ kind: INLINE_RUN.WORDS, text: "const two = 2;", marks: [] }] }],
  };

  expect(writtenPieces(markdown, [edited])).toEqual(["```ts\nconst two = 2;\n```\n"]);
});
