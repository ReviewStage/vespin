import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Effect } from "effect";
import { highlightSnippet } from "./task-code.js";

const SNIPPET = "const answer = 42;";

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
