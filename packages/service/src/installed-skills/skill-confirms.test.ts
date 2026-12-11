import { SKILL_PASTE_KIND } from "@repo/features/installed-skill-route-wire";
import { parseSkillPaste } from "@repo/features/skill-paste";
import { describe, expect, it } from "vitest";
import { pinnedSkillCommand } from "./skill-confirms.js";

describe("pinnedSkillCommand", () => {
  it("reads back as the source, at the previewed commit, naming the chosen skills", () => {
    const sha = "0123456789abcdef0123456789abcdef01234567";

    const command = pinnedSkillCommand({
      owner: "acme",
      repo: "skills",
      sha,
      path: "skills/web",
      skills: ["release-notes", "pr-style"],
    });

    expect(parseSkillPaste(command)).toEqual({
      kind: SKILL_PASTE_KIND.SOURCE,
      owner: "acme",
      repo: "skills",
      ref: sha,
      path: "skills/web",
      skills: ["release-notes", "pr-style"],
    });
  });
});
