import { Schema } from "effect";
import { describe, expect, it } from "vitest";
import { emitJsonSchema } from "../effect/json-schema.js";
import { startBranchSchema } from "./agent-start.js";

const isStartBranch = Schema.is(startBranchSchema);

describe("startBranchSchema", () => {
  it("emits a pattern whose class escapes its opening bracket", () => {
    expect(emitJsonSchema(startBranchSchema)).toMatchObject({
      pattern: String.raw`^[^\s~^:?*\[\\]+$`,
    });
  });

  it.each(["main", "agent/fix-1", "release/v1.2", "feat/a]b", "user@topic", "修正"])(
    "takes %j",
    (branch) => {
      expect(isStartBranch(branch)).toBe(true);
    },
  );

  it.each(["", "a b", "a\tb", "a~b", "a^b", "a:b", "a?b", "a*b", "a[b", "a\\b"])(
    "refuses %j",
    (branch) => {
      expect(isStartBranch(branch)).toBe(false);
    },
  );
});
