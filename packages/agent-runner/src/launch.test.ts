import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { toolEnvOf, withheldExcept } from "./launch.js";
import { RUNNER_ENV, RUNNER_PLACE } from "./protocol.js";

describe("withheldExcept", () => {
  it("names every provider credential but the ones kept, and never the bearer", () => {
    expect(Object.keys(withheldExcept(["GEMINI_API_KEY"])).sort()).toEqual([
      "ANTHROPIC_API_KEY",
      "CLAUDE_CODE_OAUTH_TOKEN",
      "CURSOR_API_KEY",
      "OPENAI_API_KEY",
    ]);
    expect(Object.keys(withheldExcept([])).sort()).toEqual([
      "ANTHROPIC_API_KEY",
      "CLAUDE_CODE_OAUTH_TOKEN",
      "CURSOR_API_KEY",
      "GEMINI_API_KEY",
      "OPENAI_API_KEY",
    ]);
  });
});

describe("toolEnvOf", () => {
  it("puts a sandbox's temporary files on its data disk, unless it has none or names its own", () => {
    const disk = tmpdir();

    expect(toolEnvOf({}, disk)).toMatchObject({ TMPDIR: disk });
    expect(toolEnvOf({}, join(disk, "never-made"))).not.toHaveProperty("TMPDIR");
    expect(toolEnvOf({ TMPDIR: "/own" }, disk)).not.toHaveProperty("TMPDIR");
    expect(toolEnvOf({ [RUNNER_ENV.PLACE]: RUNNER_PLACE.HOST }, disk)).toEqual({});
  });
});
