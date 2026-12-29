import { WORKSPACE_ROLE, type Workspace } from "@repo/features/workspace-wire";
import { expect, test } from "vitest";
import { SECTION, settingsSectionEntries } from "./settings-sections.js";

const TEAM: Workspace = {
  id: "workspace-acme",
  slug: "acme",
  name: "Acme",
  role: WORKSPACE_ROLE.OWNER,
  github: null,
};

const listed = (workspace: Workspace) =>
  settingsSectionEntries({ accountDrawn: true, workspace }).map((entry) => entry.id);

test("search lists the workspace's API keys and skills for a team workspace only", () => {
  expect(listed(TEAM)).toEqual(
    expect.arrayContaining([
      SECTION.PROVIDERS,
      SECTION.WORKSPACE_API_KEYS,
      SECTION.SKILLS_FIRST,
      SECTION.SKILLS_WORKSPACE,
    ]),
  );
  expect(listed({ ...TEAM, personal: true })).toContain(SECTION.PROVIDERS);
  expect(listed({ ...TEAM, personal: true })).toContain(SECTION.SKILLS_FIRST);
  expect(listed({ ...TEAM, personal: true })).not.toContain(SECTION.WORKSPACE_API_KEYS);
  expect(listed({ ...TEAM, personal: true })).not.toContain(SECTION.SKILLS_WORKSPACE);
});
