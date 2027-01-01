import { describe, expect, it } from "vitest";
import { inlineCodeWords } from "./inline-code-model.js";

function drawn(code: string): string {
  return inlineCodeWords(code).replaceAll("\u200B", "¦").replaceAll("\u2060", "");
}

describe("inlineCodeWords", () => {
  it.each([
    ["a short name", "fseventsd", "fseventsd"],
    ["a short path", "src/index.ts", "src/index.ts"],
    ["a command, at its spaces alone", "git push --force", "git push --force"],
    [
      "a path, after its slashes",
      "packages/ui-native/src/markdown.tsx",
      "packages/¦ui-¦native/¦src/¦markdown.tsx",
    ],
    ["a camelCase name", "useRecycledRowState", "use¦Recycled¦Row¦State"],
    ["a snake_case name", "idle_in_transaction_timeout", "idle_¦in_¦transaction_¦timeout"],
    ["a long flag, past its dashes", "--force-with-lease", "--force-¦with-¦lease"],
    ["a dotted name", "relay.internal.example", "relay¦.internal¦.example"],
    [
      "a commit, anywhere",
      "a1b2c3d4e5f6a7b8c9d0e1f2a3b4",
      [..."a1b2c3d4e5f6a7b8c9d0e1f2a3b4"].join("¦"),
    ],
  ])("breaks %s", (_, code, words) => {
    expect(drawn(code)).toBe(words);
  });

  it("keeps the dashes of a flag too long to stay whole on its first letter", () => {
    expect(inlineCodeWords(`--${"a".repeat(30)}`)).toMatch(/^\u2060-\u2060-\u2060a\u200Ba\u200B/u);
  });

  it("keeps a flag's dashes on its name and each pad on the word beside it", () => {
    expect(inlineCodeWords("-p")).toBe("\u2060-\u2060p\u2060");
  });
});
