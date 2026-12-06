import assert from "node:assert/strict";
import { test } from "vitest";
import { keepMarkdownTree, keptMarkdownTree, markdownTreeKept } from "./markdown-tree.js";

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
