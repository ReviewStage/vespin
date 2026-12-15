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

const { PERSONAL, WORKSPACE } = INSTALLED_SKILL_SCOPE;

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
      installedLead: "Installed 5 skills from",
      repository: "acme/skills",
      href: `https://github.com/acme/skills/tree/${SHA}`,
      detail: "For you: release-notes, changelog-voice, test-plan, screenshot-diff, triage-labels",
      scope: INSTALLED_SKILL_SCOPE.PERSONAL,
      source: { owner: "acme", repo: "skills", path: "", sha: SHA },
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
      installedLead: "Installed 1 skill from",
      repository: "acme/skills/skills/release-notes",
      href: `https://github.com/acme/skills/tree/${SHA}/skills/release-notes`,
      detail: "For everyone in the workspace: release-notes",
      scope: INSTALLED_SKILL_SCOPE.WORKSPACE,
      source: { owner: "acme", repo: "skills", path: "skills/release-notes", sha: SHA },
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

const FROM_ACME = { owner: "acme", repo: "skills", path: "", sha: SHA } as const;

function installed(
  id: string,
  name: string,
  scope: InstalledSkillScope,
  source: InstalledSkillSummary["source"] = {
    type: INSTALLED_SKILL_SOURCE.GITHUB,
    owner: "acme",
    repo: "skills",
    path: `skills/${name}`,
    ref: "main",
    sha: SHA,
  },
): InstalledSkillSummary {
  return {
    id,
    scope,
    name,
    description: `${name} for the team`,
    userInvocable: true,
    source,
    enabled: true,
    installedBy: null,
    manageable: true,
    createdAt: 0,
    updatedAt: 0,
  };
}

describe("installedSkillChips", () => {
  it("chips each skill the card installed and leaves another scope's as words", () => {
    const notes = installed("9c1e2d3f-4a5b-4c6d-8e7f-0a1b2c3d4e51", "release-notes", PERSONAL);
    const plan = installed("9c1e2d3f-4a5b-4c6d-8e7f-0a1b2c3d4e52", "test-plan", WORKSPACE);

    expect(
      installedSkillChips(
        { scope: PERSONAL, source: FROM_ACME, skills: ["release-notes", "test-plan"] },
        [notes, plan],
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

  it("leaves a name as words once another skill took it from elsewhere", () => {
    const pasted = installed("9c1e2d3f-4a5b-4c6d-8e7f-0a1b2c3d4e53", "release-notes", PERSONAL, {
      type: INSTALLED_SKILL_SOURCE.TEXT,
    });

    const otherCommit = installed("9c1e2d3f-4a5b-4c6d-8e7f-0a1b2c3d4e54", "changelog", PERSONAL, {
      type: INSTALLED_SKILL_SOURCE.GITHUB,
      owner: "acme",
      repo: "skills",
      path: "skills/changelog",
      ref: "main",
      sha: "0000000000000000000000000000000000000000",
    });

    expect(
      installedSkillChips(
        { scope: PERSONAL, source: FROM_ACME, skills: ["release-notes", "changelog"] },
        [pasted, otherCommit],
      ).map((chip) => chip.installed),
    ).toEqual([undefined, undefined]);
  });
});
