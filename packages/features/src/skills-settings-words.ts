import type { InstalledSkillSummary } from "./installed-skill-route-wire.js";
import {
  INSTALLED_SKILL_CALL_FAILURE,
  type InstalledSkillCallFailure,
  type InstalledSkillFailedView,
} from "./installed-skill-view.js";
import {
  INSTALLED_SKILL_BOUNDS,
  INSTALLED_SKILL_LINK,
  INSTALLED_SKILL_SCOPE,
  INSTALLED_SKILL_SOURCE,
  type InstalledSkillSource,
} from "./installed-skill-wire.js";
import { fencedBlock } from "./markdown-fence.js";
import { TASK_SKILL_SOURCE, type TaskSkillSource } from "./task-wire.js";
import { withoutTrailingNewlines } from "./trailing-newlines.js";
import { loadingWords, noneYetWords, TERM } from "./words.js";
import type { Workspace, WorkspaceMember } from "./workspace-wire.js";

const SHORT_SHA = 7;

export const SKILLS_LINE = {
  NONE: noneYetWords(TERM.SKILL),
  READ_FAILED: "Couldn't load your skills.",
  READING: loadingWords("the skill"),
  UNSUPPORTED: "Paste a SKILL.md, a GitHub link, or an npx skills add line.",
  ONLY_YOU: "Only you",
  VIEW: "Open",
  REMOVE: "Delete",
  FILES: "Files",
  VIEW_FAILED: "Couldn't load the skill.",
  GONE: "This skill is no longer here.",
  NAME: "Name",
  NAME_HINT: "Lowercase words joined by hyphens, such as pr-style.",
  NEW_SKILL: "New skill",
  CREATE_SKILL: "Create skill",
  EDIT_SKILL: "Edit skill",
  EDIT: "Edit",
  DESCRIPTION: "Description",
  DESCRIPTION_PLACEHOLDER: "Describe when an agent should use this skill",
  INSTRUCTIONS: "Instructions",
  INSTRUCTIONS_PLACEHOLDER: "Write in Markdown, or paste a SKILL.md.",
  SOURCE: "Paste an npx skills command or GitHub link to prefill",
  OR_BY_HAND: "or fill it in yourself",
  SOURCE_PLACEHOLDER: "npx skills add vercel-labs/agent-skills --skill frontend-design",
  FILL: "Fill",
  CREATE: "Create",
  CREATING: "Creating",
  SAVE: "Save",
  SAVING: "Saving",
  CHOOSE: "Pick one skill to prefill",
  PICK_SKILLS: "Pick the skills to add",
  SELECT_ALL: "Select all",
  ADD_ONE: "Add skill",
  ADDING: "Adding",
  HOW: "How to create it",
  FROM_LINK: "From a link",
  BY_HAND: "Write it yourself",
  FROM_REPOSITORY: "Link from GitHub repo",
  REPOSITORY: "Repository",
  PICK_LINKED: "Pick the skills to link",
  LINK_SKILL: "Link skill",
  LINKING: "Linking",
  ALREADY_ADDED: "Already added",
  TOO_MANY_LINKED: `Link up to ${INSTALLED_SKILL_BOUNDS.MAX_LINKED_AT_ONCE} skills at a time.`,
  UNLINK: "Unlink",
  LINK: "Paste an npx skills command or GitHub link",
  LINK_ONLY: "Paste a GitHub link or an npx skills add line, or write the skill yourself.",
  SKILL_FOR: "Who can use it",
  LEFT_OUT:
    "This skill's scripts aren't included; commit it to your repo's .claude/skills or .agents/skills to use them",
} as const;

export function addSkillsVerb(count: number): string {
  return count === 1 ? SKILLS_LINE.ADD_ONE : `Add ${count} skills`;
}

export function linkSkillsVerb(count: number): string {
  return count === 1 ? SKILLS_LINE.LINK_SKILL : `Link ${count} skills`;
}

export function noLinkableSkillsIn(repository: string): string {
  return `No skills found in ${repository}'s .agents/skills or .claude/skills.`;
}

export function noSkillsIn(owner: string, repo: string): string {
  return `No skills found in ${owner}/${repo}.`;
}

export function everyoneIn(workspace: Pick<Workspace, "name">): string {
  return `Everyone in ${workspace.name}`;
}

function linkOf(source: InstalledSkillSource) {
  return source.type === INSTALLED_SKILL_SOURCE.GITHUB ? source.link : undefined;
}

export function skillLinked(skill: Pick<InstalledSkillSummary, "source">): boolean {
  return linkOf(skill.source) !== undefined;
}

export function skillEditable(
  skill: Pick<InstalledSkillSummary, "manageable" | "source">,
): boolean {
  return skill.manageable && !skillLinked(skill);
}

function sourceLine(source: InstalledSkillSource): string | undefined {
  if (source.type === INSTALLED_SKILL_SOURCE.TEXT) {
    return source.mac === undefined ? undefined : `From ${source.mac.folder} on your Mac`;
  }

  const repository = `${source.owner}/${source.repo}`;
  const sha = source.sha.slice(0, SHORT_SHA);

  switch (source.link) {
    case undefined:
      return `${repository} @ ${sha}`;
    case INSTALLED_SKILL_LINK.LIVE:
      return `Linked to ${repository} · ${source.ref} · ${sha}`;
    case INSTALLED_SKILL_LINK.MISSING:
      return `Missing from ${repository} · ${source.ref} · ${sha}`;
  }
}

export interface SkillRow {
  readonly skill: InstalledSkillSummary;
  readonly source: TaskSkillSource;
  readonly line: string | undefined;
  readonly missing: boolean;
}

export interface SkillGroups {
  readonly workspace: readonly SkillRow[];
  readonly personal: readonly SkillRow[];
}

function installerOf(
  skill: InstalledSkillSummary,
  readerId: string | undefined,
  members: readonly WorkspaceMember[] | undefined,
): string | undefined {
  if (skill.installedBy === null) return undefined;

  if (skill.installedBy === readerId) return "you";

  return members?.find((each) => each.userId === skill.installedBy)?.name;
}

function rowOf(
  skill: InstalledSkillSummary,
  readerId: string | undefined,
  members: readonly WorkspaceMember[] | undefined,
): SkillRow {
  const workspace = skill.scope === INSTALLED_SKILL_SCOPE.WORKSPACE;
  const installer = workspace ? installerOf(skill, readerId, members) : undefined;
  const from = sourceLine(skill.source);

  const line =
    installer === undefined
      ? from
      : from === undefined
        ? `Added by ${installer}`
        : `${from}, added by ${installer}`;

  return {
    skill,
    source: workspace ? TASK_SKILL_SOURCE.WORKSPACE : TASK_SKILL_SOURCE.PERSONAL,
    line,
    missing: linkOf(skill.source) === INSTALLED_SKILL_LINK.MISSING,
  };
}

export function skillGroups(
  skills: readonly InstalledSkillSummary[],
  readerId: string | undefined,
  members: readonly WorkspaceMember[] | undefined,
): SkillGroups {
  const sorted = [...skills].sort((one, other) => one.name.localeCompare(other.name));
  const rows = sorted.map((skill) => rowOf(skill, readerId, members));

  return {
    workspace: rows.filter((row) => row.skill.scope === INSTALLED_SKILL_SCOPE.WORKSPACE),
    personal: rows.filter((row) => row.skill.scope === INSTALLED_SKILL_SCOPE.PERSONAL),
  };
}

export const SKILL_ACTION = {
  VIEW: "view",
  EDIT: "edit",
  REMOVE: "remove",
  UNLINK: "unlink",
} as const;

export type SkillAction = (typeof SKILL_ACTION)[keyof typeof SKILL_ACTION];

export function skillActions(row: SkillRow): readonly (readonly SkillAction[])[] {
  if (!row.skill.manageable) return [[SKILL_ACTION.VIEW]];

  if (skillLinked(row.skill)) return [[SKILL_ACTION.VIEW], [SKILL_ACTION.UNLINK]];

  return [[SKILL_ACTION.EDIT], [SKILL_ACTION.REMOVE]];
}

type RemoveQuestionResult = {
  readonly title: string;
  readonly body: string;
  readonly verb: string;
  readonly running: string;
};

export function removeSkillQuestion(
  skill: Pick<InstalledSkillSummary, "name" | "scope"> &
    Partial<Pick<InstalledSkillSummary, "source">>,
  workspace: Pick<Workspace, "name">,
): RemoveQuestionResult {
  const shared = skill.scope === INSTALLED_SKILL_SCOPE.WORKSPACE;

  if (skill.source !== undefined && linkOf(skill.source) !== undefined) {
    return {
      title: `Unlink ${skill.name}?`,
      body: shared
        ? `${everyoneIn(workspace)} loses ${skill.name}: agents they start afterwards no longer load it. The repository keeps its files.`
        : "Agents started afterwards no longer load it. The repository keeps its files.",
      verb: "Unlink skill",
      running: "Unlinking",
    };
  }

  return {
    title: `Delete ${skill.name}?`,
    body: shared
      ? `${everyoneIn(workspace)} loses ${skill.name}: agents they start afterwards no longer load it, and its files are deleted.`
      : "Its files are deleted, and agents started afterwards no longer load it.",
    verb: "Delete skill",
    running: "Deleting",
  };
}

export function fencedSkillFile(text: string): string {
  return fencedBlock(withoutTrailingNewlines(text), "markdown");
}

const FAILURE_WORDS = {
  [INSTALLED_SKILL_CALL_FAILURE.UNANSWERED]: () =>
    "Could not connect. Check your internet connection and try again.",
  [INSTALLED_SKILL_CALL_FAILURE.NOT_FOUND]: () =>
    "You no longer have access to that skill or workspace.",
  [INSTALLED_SKILL_CALL_FAILURE.NOT_PERMITTED]: () =>
    "Only whoever added this skill, or the workspace's owners and admins, can change or remove it.",
  [INSTALLED_SKILL_CALL_FAILURE.INVALID]: () =>
    "The skill could not be installed. Check what you pasted.",
  [INSTALLED_SKILL_CALL_FAILURE.NAME_TAKEN]: () =>
    "That name is already taken there. Choose another.",
  [INSTALLED_SKILL_CALL_FAILURE.REPOSITORY_NOT_REACHABLE]: () =>
    "That repository or branch could not be reached on GitHub. A private repository needs the workspace's GitHub connected.",
  [INSTALLED_SKILL_CALL_FAILURE.GITHUB_UNANSWERED]: () =>
    "GitHub didn't answer, or is limiting requests. Try again later.",
  [INSTALLED_SKILL_CALL_FAILURE.NO_SKILL_FILE]: (skill: string) =>
    `${skill} has no SKILL.md in its folder.`,
  [INSTALLED_SKILL_CALL_FAILURE.SKILL_FILE_INVALID]: (skill: string) =>
    `${skill} needs a valid name and a description in its SKILL.md.`,
  [INSTALLED_SKILL_CALL_FAILURE.TOO_LARGE]: (skill: string) => `${skill} is too large to install.`,
  [INSTALLED_SKILL_CALL_FAILURE.CREDENTIAL]: (skill: string) =>
    `${skill} holds what looks like a credential. A skill must never carry one.`,
} as const satisfies Record<InstalledSkillCallFailure, (skill: string) => string>;

export function failureLine(
  failed: Pick<InstalledSkillFailedView, "failure" | "skillName">,
): string {
  return FAILURE_WORDS[failed.failure](failed.skillName ?? "This skill");
}

const LINK_FAILURE_WORDS: Partial<Record<InstalledSkillCallFailure, (skill: string) => string>> = {
  [INSTALLED_SKILL_CALL_FAILURE.INVALID]: () => "Those skills could not be linked.",
  [INSTALLED_SKILL_CALL_FAILURE.NAME_TAKEN]: (skill) =>
    `${skill} is already added there, so nothing was linked.`,
};

export function linkFailureLine(
  failed: Pick<InstalledSkillFailedView, "failure" | "skillName">,
): string {
  return (
    LINK_FAILURE_WORDS[failed.failure]?.(failed.skillName ?? "A skill by one of those names") ??
    failureLine(failed)
  );
}
