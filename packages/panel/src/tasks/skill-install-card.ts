import { SKILL_SETUP_KEY } from "@repo/features/installed-skill-wire";
import { skillInstallOf } from "@repo/features/skill-install";

const SCOPE_WORDS = {
  PERSONAL: "For you",
  WORKSPACE: "For everyone in the workspace",
} as const;

export interface SkillInstallCard {
  readonly lead: string;
  readonly repository: string;
  readonly href: string;
  readonly detail: string;
}

export function skillInstallCard(
  ask: Parameters<typeof skillInstallOf>[0],
): SkillInstallCard | undefined {
  const install = skillInstallOf(ask);

  if (install === undefined) return undefined;
  const { owner, repo, path, sha, skills } = install;
  const folder = path === "" ? "" : `/${path}`;

  const scope =
    ask.key === SKILL_SETUP_KEY.INSTALL_WORKSPACE ? SCOPE_WORDS.WORKSPACE : SCOPE_WORDS.PERSONAL;

  const [only] = skills;

  return {
    lead:
      skills.length === 1 && only !== undefined
        ? `Install ${only} from`
        : `Install ${skills.length} skills from`,
    repository: `${owner}/${repo}${folder}`,
    href: `https://github.com/${owner}/${repo}/tree/${sha ?? "HEAD"}${folder}`,
    detail: skills.length === 1 ? scope : `${scope}: ${skills.join(", ")}`,
  };
}
