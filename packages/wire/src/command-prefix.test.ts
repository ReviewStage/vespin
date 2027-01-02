import { expect, it } from "vitest";
import { CommandPrefixSchema } from "./command-prefix.js";
import { emitJsonSchema } from "./effect/json-schema.js";

it("emits a token pattern whose class escapes its opening bracket", () => {
  expect(emitJsonSchema(CommandPrefixSchema)).toMatchObject({
    items: { pattern: expect.stringContaining(String.raw`(){}\[\]*?`) },
  });
});
