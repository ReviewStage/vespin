import { Schema } from "effect";
import { describe, expect, it } from "vitest";
import { TOOL_CATALOG } from "./catalog.js";
import { unknownKeysRefusal } from "./unknown-keys.js";

const INPUT = Schema.Struct({
  text: Schema.String,
  pairs: Schema.optionalKey(Schema.Array(Schema.Struct({ before: Schema.String }))),
  target: Schema.optionalKey(
    Schema.Union([
      Schema.Struct({ kind: Schema.Literal("point"), x: Schema.Number }),
      Schema.Struct({ kind: Schema.Literal("name"), name: Schema.String }),
    ]),
  ),
});

describe("unknownKeysRefusal", () => {
  it("names each unknown key, where it stands, and what that place takes", () => {
    expect(
      unknownKeysRefusal("send", INPUT, {
        text: "Hi",
        thread_ts: "1",
        pairs: [{ before: "a" }, { before: "b", label: "c" }],
        target: { kind: "point", y: 1 },
      }),
    ).toBe(
      "Not run, and nothing was done: `send` takes no `thread_ts`; it takes `text`, `pairs`, `target`. " +
        "`send.pairs[1]` takes no `label`; it takes `before`. " +
        "`send.target` takes no `y`; it takes `kind`, `x`, `name`.",
    );
  });

  it("leaves known keys, a key of another branch, and a wrong type to the tool", () => {
    for (const input of [
      { text: "Hi", pairs: [{ before: "a" }], target: { kind: "name", name: "b" } },
      { text: "Hi", target: { kind: "point", name: "b" } },
      { text: 1, pairs: "a" },
      "Hi",
    ]) {
      expect(unknownKeysRefusal("send", INPUT, input)).toBeUndefined();
    }
  });

  it("leaves a call to the tool where it names a key the tool refuses in its own words", () => {
    const input = { text: "Hi", message: "Hi" };

    expect(unknownKeysRefusal("send", INPUT, input, ["message"])).toBeUndefined();
    expect(unknownKeysRefusal("send", INPUT, input, ["plan"])).toBeDefined();
  });

  it("refuses an unknown key on every tool agents are served", () => {
    const taken = [...TOOL_CATALOG.values()].filter(
      (tool) => unknownKeysRefusal(tool.name, tool.input, { not_a_key: true }) === undefined,
    );

    expect(taken.map((tool) => tool.name)).toEqual([]);
  });
});
