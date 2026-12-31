import assert from "node:assert/strict";
import { test } from "vitest";
import {
  growingMarkdownTree,
  keepMarkdownTree,
  keptMarkdownTree,
  markdownTree,
  markdownTreeKept,
} from "./markdown-tree.js";

test("a screen of messages stays parsed, until a read past the size bound pushes the oldest out", () => {
  const messages = Array.from(
    { length: 12 },
    (_, at) => `Round **${at}** to even, as the ledger does.`,
  );

  const first = messages.map((words) => keptMarkdownTree(words));

  assert.deepEqual(
    messages.map((words, at) => keptMarkdownTree(words) === first[at]),
    messages.map(() => true),
  );

  const description = "x".repeat(1_000_000);
  keepMarkdownTree(description, { type: "root", children: [] });

  assert.deepEqual(
    messages.map((words) => markdownTreeKept(words)),
    messages.map(() => false),
  );
  assert.equal(markdownTreeKept(description), true);
});

const OPENS = "First words.\n\nSecond words.\n\n";

const GROWN = {
  "a setext heading": "Title\nmore\n===\n\nafter\n---\n",
  "a rule that turns into bold words": "Words\n***bold*** on\n\n* * *\n\nend",
  "a lazy line": "> quoted\nlazy\n\n> again\n\n- item\nlazy\n",
  "a table": "| a | b |\n| - | :-: |\n| 1 | 2 |\nrow\n\nafter",
  "nested lists": "- a\n  1. b\n\n     c\n  2. d\n\n- e\n\n2. f\n\n    code\n- ",
  "a list open past blank lines": "- a\n\n\n  still a\n\n- b\n\nout\n\n- c",
  "an open fence": "```\n\n- no\n\n[a\n\n# no",
  "an interrupted list": "x\n1. 2) \n1. (y)\n\n* \n\n    code\n- \n",
  "indented code": "    code\n\n1. \n| a |\n",
  "a closed fence": "```ts\n\n# no\n\n```\n\nafter\n\n~~~\nopen\n\n- no",
  html: "<div>\n\n*in*\n\n</div>\n\n<!-- a\n\nb -->\n\n<pre>\n\nc</pre>\n\nd",
  "a reference defined late": "[a] and ![b][a]\n\nmore\n\n[a]: /url\n'title'\n\nend [a]",
  "a footnote": "word[^1]\n\nmore\n\n[^1]: note\n\n    more note\n\nend[^1]",
  "windows lines": "a\r\n\r\n- b\r\n- c\r\n\r\nd\r\n===\r\n",
  "characters of many units": "日本 👩‍💻\n\n**é** a@b.co https://x.io\n\n\uFEFFmark\n\nend 👍",
};

test.each(Object.entries(GROWN))("%s grows into the tree of the whole text", (_, words) => {
  for (const step of [1, 5]) {
    const text = `Step ${step}. ${OPENS}${words}`;

    for (let end = step; end < text.length + step; end += step) {
      const grown = text.slice(0, end);
      assert.deepEqual(growingMarkdownTree(grown), markdownTree(grown), JSON.stringify(grown));
    }

    const edited = text.replace("Second", "2nd");
    assert.deepEqual(growingMarkdownTree(edited), markdownTree(edited));
  }
});

test("a growing text keeps the blocks above the one being written", () => {
  const before = growingMarkdownTree("Kept as it is.\n\nStill\nbeing");
  const after = growingMarkdownTree("Kept as it is.\n\nStill\nbeing written");

  assert.equal(after.children[0], before.children[0]);
  assert.notEqual(after.children[1], before.children[1]);
});
