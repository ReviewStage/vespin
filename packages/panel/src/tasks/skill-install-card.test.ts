import { SKILL_SETUP_KEY } from "@repo/features/installed-skill-wire";
import { describe, expect, it } from "vitest";
import { skillInstallCard } from "./skill-install-card.js";

const SHA = "4f2c9d1e8b7a6c5d4e3f2a1b0c9d8e7f6a5b4c3d";

const NAMES = ["release-notes", "changelog-voice", "test-plan", "screenshot-diff", "triage-labels"];

function command(skills: readonly string[], folder = ""): string {
  const link = `https://github.com/acme/skills/tree/${SHA}${folder}`;

  return ["npx skills add", link, ...skills.map((name) => `--skill ${name}`)].join(" ");
}

describe("skillInstallCard", () => {
  it("counts the skills in the title and names every one of them", () => {
    expect(
      skillInstallCard({
        key: SKILL_SETUP_KEY.INSTALL_PERSONAL,
        change: { to: command(NAMES) },
      }),
    ).toEqual({
      lead: "Install 5 skills from",
      repository: "acme/skills",
      href: `https://github.com/acme/skills/tree/${SHA}`,
      detail: "For you: release-notes, changelog-voice, test-plan, screenshot-diff, triage-labels",
    });
  });

  it("names a lone skill in the title and links its folder at the pinned commit", () => {
    expect(
      skillInstallCard({
        key: SKILL_SETUP_KEY.INSTALL_WORKSPACE,
        change: { to: command(["release-notes"], "/skills/release-notes") },
      }),
    ).toEqual({
      lead: "Install release-notes from",
      repository: "acme/skills/skills/release-notes",
      href: `https://github.com/acme/skills/tree/${SHA}/skills/release-notes`,
      detail: "For everyone in the workspace",
    });
  });

  it("leaves a removal to the plain card", () => {
    expect(skillInstallCard({ key: SKILL_SETUP_KEY.REMOVE, change: { to: "" } })).toBeUndefined();
  });
});
