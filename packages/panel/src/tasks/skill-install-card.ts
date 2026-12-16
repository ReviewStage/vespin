import type { InstalledSkillSummary } from "@repo/features/installed-skill-route-wire";
import {
  INSTALLED_SKILL_SCOPE,
  INSTALLED_SKILL_SOURCE,
  type InstalledSkillScope,
  SKILL_SETUP_KEY,
} from "@repo/features/installed-skill-wire";
import { type SkillInstall, skillInstallOf } from "@repo/features/skill-install";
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

const LEAD_VERB = { OPEN: "Install", DONE: "Installed" } as const;

export interface SkillInstallCard {
  readonly lead: string;
  readonly installedLead: string;
  readonly repository: string;
  readonly href: string;
  readonly detail: string;
  readonly scope: InstalledSkillScope;
  readonly source: Omit<SkillInstall, "skills">;
  readonly skills: readonly string[];
}

function leadOf(verb: string, count: number): string {
  return count === 1 ? `${verb} 1 skill from` : `${verb} ${count} skills from`;
}

export function skillInstallCard(
  ask: Parameters<typeof skillInstallOf>[0],
  failure?: string | undefined,
): SkillInstallCard | undefined {
  const install = skillInstallOf(ask);

  if (install === undefined) return undefined;
  const { skills, ...source } = install;
  const { owner, repo, path, sha } = source;
  const folder = path === "" ? "" : `/${path}`;

  const scope =
    ask.key === SKILL_SETUP_KEY.INSTALL_WORKSPACE
      ? INSTALLED_SKILL_SCOPE.WORKSPACE
      : INSTALLED_SKILL_SCOPE.PERSONAL;

  return {
    lead: leadOf(LEAD_VERB.OPEN, skills.length),
    installedLead: leadOf(LEAD_VERB.DONE, skills.length),
    repository: `${owner}/${repo}${folder}`,
    href: `https://github.com/${owner}/${repo}/tree/${sha ?? "HEAD"}${folder}`,
    detail: failure ?? `${SCOPE_WORDS[scope]}: ${skills.join(", ")}`,
    scope,
    source,
    skills,
  };
}

export interface InstalledSkillChip {
  readonly name: string;
  readonly installed: InstalledSkillSummary | undefined;
  readonly skill: SkillOption | undefined;
}

function sameName(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

function installedFrom(
  installed: InstalledSkillSummary,
  from: SkillInstallCard["source"],
): boolean {
  const { source } = installed;

  if (source.type !== INSTALLED_SKILL_SOURCE.GITHUB) return false;

  if (!sameName(source.owner, from.owner) || !sameName(source.repo, from.repo)) return false;

  if (from.sha !== undefined && source.sha !== from.sha) return false;

  return from.path === "" || source.path === from.path || source.path.startsWith(`${from.path}/`);
}

export function installedSkillChips(
  install: Pick<SkillInstallCard, "scope" | "source" | "skills">,
  listed: readonly InstalledSkillSummary[] | undefined,
): readonly InstalledSkillChip[] {
  return install.skills.map((name) => {
    const installed = listed?.find(
      (each) =>
        each.name === name && each.scope === install.scope && installedFrom(each, install.source),
    );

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
