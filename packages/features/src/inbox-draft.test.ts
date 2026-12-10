import { describe, expect, it } from "vitest";
import { stepParts } from "./inbox-draft.js";
import { markdownTree } from "./markdown-tree.js";

function commonMarkParts(step: string): ReturnType<typeof stepParts> {
  const fences = markdownTree(step).children.flatMap((node) =>
    node.type === "code" && node.position !== undefined ? [{ node, position: node.position }] : [],
  );

  const ends = [
    0,
    ...fences.flatMap(({ position }) => [position.start.offset ?? 0, position.end.offset ?? 0]),
    step.length,
  ];

  const runs = Array.from({ length: ends.length / 2 }, (_, at) =>
    step.slice(ends[2 * at], ends[2 * at + 1]).trim(),
  );

  return {
    say: runs.filter((run) => run !== "").join("\n\n"),
    fences: fences.map(({ node }) => ({ code: node.value, lang: node.lang ?? undefined })),
  };
}

const STEPS = [
  "Open Settings › Members and press Invite.",
  "Run this:\n\n```sh\npnpm install\npnpm dev\n```\n\nthen open the app.",
  "Run this:\n```sh\npnpm dev\n```",
  "~~~\nplain tilde\n~~~",
  "````md\n```inner```\n````\nafter",
  '```ts title="x.ts"\nconst x = 1;\n```',
  "  ```\n  indented two\n   three\n  ```",
  "Start\n```\nnever closed\nstill code",
  "- one\n- two:\n  ```sh\n  nested in a list\n  ```\n- three",
  "1. step\n\n   ```\n   nested after a blank line\n   ```\n\n```\ntop level again\n```",
  "> quoted\n> ```\n> in a quote\n> ```",
  "``` not`a fence\ntext",
  "```\nfirst\n```\nbetween\n```py\nsecond\n```",
  "Run:\n\n    pnpm dev\n\n    pnpm test\n\nDone.",
  "Not code\n    because it continues the paragraph",
  "- item\n\n    still the item's paragraph",
];

describe("stepParts", () => {
  it.each(STEPS)("splits %j into words and fences as CommonMark does", (step) => {
    expect(stepParts(step)).toEqual(commonMarkParts(step));
  });
});
