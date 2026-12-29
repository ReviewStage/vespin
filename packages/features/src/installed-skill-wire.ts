import { INSTALLED_SKILL_BOUNDS } from "@repo/wire/installed-skills";

export {
  INSTALLED_SKILL_BOUNDS,
  INSTALLED_SKILL_LINK,
  INSTALLED_SKILL_REFUSAL,
  INSTALLED_SKILL_SCOPE,
  INSTALLED_SKILL_SOURCE,
  type InstalledSkillRefusal,
  type InstalledSkillScope,
  type InstalledSkillSource,
  installedSkillScopeSchema,
  installedSkillSourceSchema,
  MAC_SKILL_APP,
} from "@repo/wire/installed-skills";

export const INSTALLED_SKILL_MAIN_FILE = "SKILL.md";

export function holdsFileTooLarge(sizes: readonly number[]): boolean {
  return sizes.some((bytes) => bytes > INSTALLED_SKILL_BOUNDS.MAX_FILE_BYTES);
}

export const SKILL_SETUP_KEY = {
  INSTALL_PERSONAL: "skill-install-personal",
  INSTALL_WORKSPACE: "skill-install-workspace",
  REMOVE: "skill-remove",
} as const;
