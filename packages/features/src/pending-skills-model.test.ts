import { expect, it } from "vitest";
import type { InstalledSkillSummary } from "./installed-skill-route-wire.js";
import { INSTALLED_SKILL_SCOPE, INSTALLED_SKILL_SOURCE } from "./installed-skill-wire.js";
import {
  isPendingSkill,
  type PendingSkill,
  pendingSkillAsked,
  pendingSkillMade,
  skillsWithPending,
} from "./pending-skills-model.js";

const WORKSPACE_ID = "workspace-1";

const LISTED: InstalledSkillSummary = {
  id: "5e1d2c3b-4a59-4687-9a1b-2c3d4e5f6071",
  scope: INSTALLED_SKILL_SCOPE.WORKSPACE,
  name: "pr-style",
  description: "How we write pull requests",
  userInvocable: true,
  source: { type: INSTALLED_SKILL_SOURCE.TEXT },
  enabled: true,
  workspaceId: WORKSPACE_ID,
  installedBy: null,
  manageable: true,
  createdAt: 1,
  updatedAt: 1,
};

const ASKED: PendingSkill = {
  key: "create-1",
  workspaceId: WORKSPACE_ID,
  scope: INSTALLED_SKILL_SCOPE.WORKSPACE,
  name: "release-notes",
  description: "Write the release notes",
  at: 2,
};

it("a skill asked for stands as its own row in its workspace until the list carries the skill it became, and is left out in that very read", () => {
  const asked = pendingSkillAsked([], ASKED);
  const going = skillsWithPending([LISTED], asked, WORKSPACE_ID);
  const row = going.skills.find(isPendingSkill);

  expect([row?.id, row?.name, row?.description]).toEqual([
    "create-1",
    "release-notes",
    "Write the release notes",
  ]);
  expect(skillsWithPending([LISTED], asked, "workspace-2").skills).toEqual([LISTED]);

  const made = pendingSkillMade(asked, "create-1", "6f2e3d4c-5b6a-4798-8b2c-3d4e5f607182");
  expect(skillsWithPending([LISTED], made, WORKSPACE_ID).skills.some(isPendingSkill)).toBe(true);

  const notes = { ...LISTED, id: "6f2e3d4c-5b6a-4798-8b2c-3d4e5f607182", name: "release-notes" };
  const carried = skillsWithPending([LISTED, notes], made, WORKSPACE_ID);

  expect(carried.skills).toEqual([LISTED, notes]);
  expect(carried.carried.map((each) => each.key)).toEqual(["create-1"]);
});

it("a skill the list carries before the service's answer reaches the client takes the pending row's place by its scope and name", () => {
  const notes = { ...LISTED, id: "6f2e3d4c-5b6a-4798-8b2c-3d4e5f607182", name: "release-notes" };
  const carried = skillsWithPending([LISTED, notes], pendingSkillAsked([], ASKED), WORKSPACE_ID);

  expect(carried.skills).toEqual([LISTED, notes]);
  expect(carried.carried.map((each) => each.key)).toEqual(["create-1"]);
});

it("a personal skill asked for stands in every workspace's list, as the skill it becomes does", () => {
  const personal = pendingSkillAsked([], {
    ...ASKED,
    workspaceId: undefined,
    scope: INSTALLED_SKILL_SCOPE.PERSONAL,
  });

  expect(skillsWithPending([], personal, "workspace-2").skills.map((each) => each.name)).toEqual([
    "release-notes",
  ]);
});
