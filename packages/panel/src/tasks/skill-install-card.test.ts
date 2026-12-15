import type { InstalledSkillSummary } from "@repo/features/installed-skill-route-wire";
import {
  INSTALLED_SKILL_SCOPE,
  INSTALLED_SKILL_SOURCE,
  type InstalledSkillScope,
  SKILL_SETUP_KEY,
} from "@repo/features/installed-skill-wire";
import { TASK_SKILL_SOURCE } from "@repo/features/task-wire";
import { describe, expect, it } from "vitest";
import { installedSkillChips, skillInstallCard } from "./skill-install-card.js";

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
      scope: INSTALLED_SKILL_SCOPE.PERSONAL,
      skills: NAMES,
    });
  });

  it("lists a lone skill under the title and links its folder at the pinned commit", () => {
    expect(
      skillInstallCard({
        key: SKILL_SETUP_KEY.INSTALL_WORKSPACE,
        change: { to: command(["release-notes"], "/skills/release-notes") },
      }),
    ).toEqual({
      lead: "Install 1 skill from",
      repository: "acme/skills/skills/release-notes",
      href: `https://github.com/acme/skills/tree/${SHA}/skills/release-notes`,
      detail: "For everyone in the workspace: release-notes",
      scope: INSTALLED_SKILL_SCOPE.WORKSPACE,
      skills: ["release-notes"],
    });
  });

  it("shows why a pressed install failed in place of the skill list", () => {
    expect(
      skillInstallCard(
        { key: SKILL_SETUP_KEY.INSTALL_PERSONAL, change: { to: command(NAMES) } },
        "Couldn't install: acme/skills is private",
      )?.detail,
    ).toBe("Couldn't install: acme/skills is private");
  });

  it("leaves a removal to the plain card", () => {
    expect(skillInstallCard({ key: SKILL_SETUP_KEY.REMOVE, change: { to: "" } })).toBeUndefined();
  });
});

function installed(name: string, scope: InstalledSkillScope): InstalledSkillSummary {
  return {
    id: "9c1e2d3f-4a5b-4c6d-8e7f-0a1b2c3d4e51",
    scope,
    name,
    description: `${name} for the team`,
    userInvocable: true,
    source: { type: INSTALLED_SKILL_SOURCE.TEXT },
    enabled: true,
    installedBy: null,
    manageable: true,
    createdAt: 0,
    updatedAt: 0,
  };
}

describe("installedSkillChips", () => {
  it("chips each installed skill of the card's scope and leaves the rest as words", () => {
    const notes = installed("release-notes", INSTALLED_SKILL_SCOPE.PERSONAL);
    const listed = [notes, installed("test-plan", INSTALLED_SKILL_SCOPE.WORKSPACE)];

    expect(
      installedSkillChips(
        { scope: INSTALLED_SKILL_SCOPE.PERSONAL, skills: ["release-notes", "test-plan"] },
        listed,
      ),
    ).toEqual([
      {
        name: "release-notes",
        installed: notes,
        skill: {
          name: "release-notes",
          description: "release-notes for the team",
          source: TASK_SKILL_SOURCE.PERSONAL,
        },
      },
      { name: "test-plan", installed: undefined, skill: undefined },
    ]);
  });
});
