import assert from "node:assert/strict";
import { test } from "vitest";
import { clippedMarkdownLine } from "./markdown-plain-text.js";

test("a clipped line counts a link and a picture by the words they show, and never cuts through either", () => {
  const line =
    "[Picture 1] Ask [@Fix ledger rounding](https://vespin.dev/acme/agent/8c1a6a4f-3d2e-4d8b-8b66-6f4c7a2e3b21) to ship the invitations this week";

  assert.equal(
    clippedMarkdownLine(line, 50),
    "[Picture 1] Ask [@Fix ledger rounding](https://vespin.dev/acme/agent/8c1a6a4f-3d2e-4d8b-8b66-6f4c7a2e3b21) to ship the…",
  );
  assert.equal(clippedMarkdownLine(line, 20), "[Picture 1] Ask…");
  assert.equal(clippedMarkdownLine("[Picture 1] shipped", 50), "[Picture 1] shipped");
});

test("a clipped line keeps a mention whose label escapes a bracket whole, and hard-cuts a word longer than the line", () => {
  const mention = "[@Fix \\[beta\\] rounding now](https://vespin.dev/acme/task/42)";

  assert.equal(clippedMarkdownLine(`See ${mention} today`, 30), `See ${mention}…`);
  assert.equal(clippedMarkdownLine("x".repeat(60), 10), `${"x".repeat(9)}…`);
  assert.equal(clippedMarkdownLine(`${"y".repeat(30)} tail`, 10), `${"y".repeat(9)}…`);
});
