import type { InstalledSkillSummary } from "@repo/features/installed-skill-route-wire";
import {
  INSTALLED_SKILL_SCOPE,
  type InstalledSkillScope,
  SKILL_SETUP_KEY,
} from "@repo/features/installed-skill-wire";
import { skillInstallOf } from "@repo/features/skill-install";
import type { SkillOption } from "@repo/features/skill-mention";
import { TASK_SKILL_SOURCE } from "@repo/features/task-wire";

const SCOPE_WORDS = {
  [INSTALLED_SKILL_SCOPE.PERSONAL]: "For you",
  [INSTALLED_SKILL_SCOPE.WORKSPACE]: "For everyone in the workspace",
} as const satisfies Record<InstalledSkillScope, string>;

const SOURCE_OF_SCOPE = {
  [INSTALLED_SKILL_SCOPE.PERSONAL]: TASK_SKILL_SOURCE.PERSONAL,
  [INSTALLED_SKILL_SCOPE.WORKSPACE]: TASK_SKILL_SOURCE.WORKSPACE,
} as const satisfies Record<InstalledSkillScope, SkillOption["source"]>;

export interface SkillInstallCard {
  readonly lead: string;
  readonly repository: string;
  readonly href: string;
  readonly detail: string;
  readonly scope: InstalledSkillScope;
  readonly skills: readonly string[];
}

export function skillInstallCard(
  ask: Parameters<typeof skillInstallOf>[0],
  failure?: string | undefined,
): SkillInstallCard | undefined {
  const install = skillInstallOf(ask);

  if (install === undefined) return undefined;
  const { owner, repo, path, sha, skills } = install;
  const folder = path === "" ? "" : `/${path}`;

  const scope =
    ask.key === SKILL_SETUP_KEY.INSTALL_WORKSPACE
      ? INSTALLED_SKILL_SCOPE.WORKSPACE
      : INSTALLED_SKILL_SCOPE.PERSONAL;

  return {
    lead: skills.length === 1 ? "Install 1 skill from" : `Install ${skills.length} skills from`,
    repository: `${owner}/${repo}${folder}`,
    href: `https://github.com/${owner}/${repo}/tree/${sha ?? "HEAD"}${folder}`,
    detail: failure ?? `${SCOPE_WORDS[scope]}: ${skills.join(", ")}`,
    scope,
    skills,
  };
}

export interface InstalledSkillChip {
  readonly name: string;
  readonly installed: InstalledSkillSummary | undefined;
  readonly skill: SkillOption | undefined;
}

export function installedSkillChips(
  install: Pick<SkillInstallCard, "scope" | "skills">,
  listed: readonly InstalledSkillSummary[] | undefined,
): readonly InstalledSkillChip[] {
  return install.skills.map((name) => {
    const installed = listed?.find((each) => each.name === name && each.scope === install.scope);

    return {
      name,
      installed,
      skill:
        installed === undefined
          ? undefined
          : {
              name: installed.name,
              description: installed.description,
              source: SOURCE_OF_SCOPE[installed.scope],
            },
    };
  });
}
