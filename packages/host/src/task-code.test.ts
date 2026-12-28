import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Effect } from "effect";
import { highlightSnippet } from "./task-code.js";

const SNIPPET = "const answer = 42;";

it.effect("the first blocks, asked for at once, are each colored by their own grammar", () =>
  Effect.gen(function* () {
    const blocks = [
      ["ruby", "def answer = 42"],
      ["xml", "<answer>42</answer>"],
      ["py", "answer = 42"],
      ["python", "answer = 42"],
    ] as const;

    const colored = yield* Effect.forEach(
      blocks,
      ([language, code]) => highlightSnippet(language, code),
      { concurrency: "unbounded" },
    );

    for (const [index, [, code]] of blocks.entries()) {
      const line = colored[index]?.[0];

      assert.equal(line?.map((token) => token.text).join(""), code);
      assert.ok(line?.some((token) => token.color !== undefined));
    }
  }),
);

it.effect(
  "a fence named by a grammar's alias is colored, and one no grammar names is drawn plain",
  () =>
    Effect.gen(function* () {
      const [aliased] = yield* highlightSnippet("TS", SNIPPET);
      const [unknown] = yield* highlightSnippet("cobol", SNIPPET);

      assert.equal(aliased?.map((token) => token.text).join(""), SNIPPET);
      assert.ok(aliased?.some((token) => token.color !== undefined));
      assert.deepEqual(unknown, [{ text: SNIPPET }]);
    }),
);

it.effect("the Ruby inside a Haml block is colored", () =>
  Effect.gen(function* () {
    const [line] = yield* highlightSnippet("haml", '= puts "hello"');

    assert.ok(line?.some((token) => token.text.includes("hello") && token.color !== undefined));
  }),
);
