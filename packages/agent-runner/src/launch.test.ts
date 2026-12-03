import { describe, expect, it } from "vitest";
import { withheldExcept } from "./launch.js";

const EVERY_CREDENTIAL = [
  "APP_RUNNER_TOKEN",
  "CLAUDE_CODE_OAUTH_TOKEN",
  "ANTHROPIC_API_KEY",
  "OPENAI_API_KEY",
  "CURSOR_API_KEY",
  "GEMINI_API_KEY",
];

describe("withheldExcept", () => {
  it("withholds the bearer and every provider credential but the ones named", () => {
    expect(Object.keys(withheldExcept(["GEMINI_API_KEY"])).sort()).toEqual(
      EVERY_CREDENTIAL.filter((name) => name !== "GEMINI_API_KEY").sort(),
    );
    expect(Object.keys(withheldExcept([])).sort()).toEqual([...EVERY_CREDENTIAL].sort());
  });
});
