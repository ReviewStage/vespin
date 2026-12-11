import { describe, expect, it } from "vitest";
import { SKILL_PASTE_KIND } from "./installed-skill-route-wire.js";
import { parseSkillPaste } from "./skill-paste.js";

describe("parseSkillPaste", () => {
  it.each([
    ["npx skills add acme/kit --skill one -s two", ["one", "two"]],
    [
      "npx skills@latest add mattpocock/skills --skill=grill-me --skill=grilling",
      ["grill-me", "grilling"],
    ],
    ["npx skills add acme/kit -s=one --skill= two", ["one"]],
  ])("names the skills %s picks", (paste, skills) => {
    expect(parseSkillPaste(paste)).toMatchObject({ kind: SKILL_PASTE_KIND.SOURCE, skills });
  });
});
