import assert from "node:assert/strict";
import { test } from "vitest";
import {
  DESCRIPTION_HEAD_MOST,
  descriptionBlocks,
  descriptionHeadBlocks,
  drawnSpan,
} from "./description-blocks.js";

// A comment's anchor must stand over its block's own Markdown, measured as the service measures it, or the thread lands on the wrong words.
test("each block's span stands over its own Markdown, its quote its words with no Markdown and a hard break as a line, and a rule is drawn with nothing to quote", () => {
  const text = "## Goal\n\nInvite by\\\n**email**.\n\n---\n\n- one\n- `two`\n";

  assert.deepEqual(descriptionBlocks(text), [
    { from: 0, to: 7, drawn: "## Goal", quote: "Goal" },
    { from: 9, to: 30, drawn: "Invite by\\\n**email**.", quote: "Invite by\nemail." },
    { from: 32, to: 35, drawn: "---", quote: undefined },
    { from: 37, to: 50, drawn: "- one\n- `two`", quote: "one\ntwo" },
  ]);
});

// A block drawn alone must still find a link's address defined elsewhere in the description, or its link reads as plain words, and must not carry every other definition, or a long description is drawn once over for each block.
test("a block is drawn with the link definitions it names after it, and a definition is no block of its own", () => {
  const text =
    "See [the spec][s].\n\nPlain.\n\n[s]: https://example.com/spec\n[t]: https://example.com/t\n";

  assert.deepEqual(descriptionBlocks(text), [
    {
      from: 0,
      to: 18,
      drawn: "See [the spec][s].\n\n[s]: https://example.com/spec",
      quote: "See the spec.",
    },
    { from: 20, to: 26, drawn: "Plain.", quote: "Plain." },
  ]);
});

// A long description's page draws its head first, so a block it draws, and a thread on it, must stand where the whole description puts it.
test("a long description's head holds its first blocks whole, each at its place in the whole, ending at a blank line", () => {
  const section = (at: number) => `## Section ${at}\n\n${"Words of the section. ".repeat(40)}`;
  const text = Array.from({ length: 12 }, (_, at) => section(at)).join("\n\n");
  const head = descriptionHeadBlocks(text);
  const whole = descriptionBlocks(text);

  assert.ok(text.length > DESCRIPTION_HEAD_MOST);
  assert.ok(head.length > 0 && head.length < whole.length);
  assert.deepEqual(head, whole.slice(0, head.length));
});

// A thread started on words selected in the phone's rich field must anchor the same words in the Markdown, or it lands beside them once the field's look (bold, a link, a list's marker) has taken the syntax out.
test("words selected in the drawn field stand over the same words in the Markdown, syntax and all", () => {
  const markdown = "## Goal\n\nInvite by **email** or [link](https://example.com).\n\n- resend\n";
  const drawn = "Goal\nInvite by email or link.\nresend";
  const from = drawn.indexOf("email or link");
  const span = drawnSpan(drawn, markdown, from, from + "email or link".length);

  assert.deepEqual(span, {
    from: markdown.indexOf("email"),
    to: markdown.indexOf("link") + "link".length,
    quote: "email or link",
  });

  // A short word between two marks stands over its own letters, not nothing.
  assert.deepEqual(drawnSpan("Status: OK", "Status: **OK**", 8, 10), {
    from: 10,
    to: 12,
    quote: "OK",
  });

  // A letter selected stands over the words it is, never a mark that spells the same letter, such as a ticked box's.
  assert.deepEqual(drawnSpan("x", "- [x] **x**", 0, 1), { from: 8, to: 9, quote: "x" });
  assert.deepEqual(drawnSpan("x", "\uFEFF- [x] **x**", 0, 1), { from: 9, to: 10, quote: "x" });
});
