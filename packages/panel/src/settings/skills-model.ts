import type { InstalledSkillSummary } from "@repo/features/installed-skill-route-wire";
import { removeSkillQuestion } from "@repo/features/skills-settings-words";
import type { Workspace } from "@repo/features/workspace-wire";
import { CONFIRM_LOSS } from "@repo/ui";

export function removeQuestion(
  skill: Pick<InstalledSkillSummary, "name" | "scope">,
  workspace: Pick<Workspace, "name">,
) {
  return {
    ...removeSkillQuestion(skill, workspace),
    loss: CONFIRM_LOSS.IRREVERSIBLE,
  };
}
