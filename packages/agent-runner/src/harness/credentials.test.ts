import { describe, expect, it } from "vitest";
import { withheldExcept } from "./credentials.js";

describe("withheldExcept", () => {
  it("names every provider credential but the ones kept, and never the bearer", () => {
    expect(Object.keys(withheldExcept(["GEMINI_API_KEY"])).sort()).toEqual([
      "ANTHROPIC_API_KEY",
      "CLAUDE_CODE_OAUTH_TOKEN",
      "CURSOR_API_KEY",
      "GROK_BUILD_API_KEY",
      "OPENAI_API_KEY",
    ]);
    expect(Object.keys(withheldExcept([])).sort()).toEqual([
      "ANTHROPIC_API_KEY",
      "CLAUDE_CODE_OAUTH_TOKEN",
      "CURSOR_API_KEY",
      "GEMINI_API_KEY",
      "GROK_BUILD_API_KEY",
      "OPENAI_API_KEY",
    ]);
  });
});
