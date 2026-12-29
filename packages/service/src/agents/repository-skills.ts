import {
  readSkillFile,
  SKILL_FILE_BOUNDS,
  SKILL_KEY,
  SKILL_NAME_RULE,
} from "@repo/features/skill-file";
import { TASK_SKILL_BOUNDS } from "@repo/features/task-wire";
import type { GitHubFailure } from "@repo/github";
import { Effect } from "effect";
import type { GitHubBearer } from "../github/github-app.js";
import { readRepositoryFile } from "../github/repository-file.js";
import { GIT_ENTRY, readRepositoryFolder } from "../github/repository-folder.js";

const SKILL_ROOT = {
  AGENTS: ".agents/skills",
  CLAUDE: ".claude/skills",
} as const;

type SkillRoot = (typeof SKILL_ROOT)[keyof typeof SKILL_ROOT];

const REPOSITORY_SKILLS = {
  MAX_SKILLS: TASK_SKILL_BOUNDS.MAX_SKILLS,
  MAX_READS: 128,
  MAX_FILE_BYTES: SKILL_FILE_BOUNDS.MAX_FILE_BYTES,
  MAX_DESCRIPTION_CHARS: TASK_SKILL_BOUNDS.MAX_DESCRIPTION_CHARS,
  READ_CONCURRENCY: 8,
} as const;

const SKILL_FILE = "SKILL.md";

export interface RepositorySkill {
  readonly name: string;
  readonly description: string;
  readonly folder: string;
  readonly userInvocable: boolean;
  readonly markdown: string;
  readonly bytes: Uint8Array;
}

function skillOf(root: SkillRoot, name: string, bytes: Uint8Array): RepositorySkill | undefined {
  const text = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  const file = readSkillFile(text);

  if (file === undefined) return undefined;
  const declared = file.keys.get(SKILL_KEY.NAME)?.trim();

  if (declared !== undefined && declared !== name) return undefined;
  const description = file.keys.get(SKILL_KEY.DESCRIPTION)?.trim() ?? "";

  if (description === "") return undefined;

  return {
    name,
    description: description.slice(0, REPOSITORY_SKILLS.MAX_DESCRIPTION_CHARS),
    folder: `${root}/${name}`,
    userInvocable: file.keys.get(SKILL_KEY.USER_INVOCABLE)?.trim() !== "false",
    markdown: file.body,
    bytes,
  };
}

interface SkillFolder {
  readonly root: SkillRoot;
  readonly name: string;
}

function rootFolders(
  bearer: GitHubBearer,
  repository: { readonly fullName: string },
  ref: string,
  root: SkillRoot,
): Effect.Effect<readonly SkillFolder[], GitHubFailure> {
  return Effect.map(readRepositoryFolder(bearer, repository, ref, root), (folder) =>
    folder.found
      ? folder.entries
          .filter((entry) => entry.type === GIT_ENTRY.TREE && SKILL_NAME_RULE.test(entry.name))
          .map((entry) => ({ root, name: entry.name }))
          .sort((a, b) => a.name.localeCompare(b.name))
      : [],
  );
}

function readSkill(
  bearer: GitHubBearer,
  repository: { readonly fullName: string },
  ref: string,
  folder: SkillFolder,
): Effect.Effect<RepositorySkill | undefined, GitHubFailure> {
  const path = `${folder.root}/${folder.name}/${SKILL_FILE}`;

  return Effect.map(readRepositoryFile(bearer, repository, ref, path), (file) => {
    if (!file.regular || file.content === undefined) return undefined;

    if (file.bytes > REPOSITORY_SKILLS.MAX_FILE_BYTES) return undefined;

    return skillOf(folder.root, folder.name, file.content);
  });
}

export function skillFilePath(skill: Pick<RepositorySkill, "folder">): string {
  return `${skill.folder}/${SKILL_FILE}`;
}

export function readRepositorySkill(
  bearer: GitHubBearer,
  repository: { readonly fullName: string },
  ref: string,
  path: string,
): Effect.Effect<RepositorySkill | undefined, GitHubFailure> {
  const root = Object.values(SKILL_ROOT).find((each) => path.startsWith(`${each}/`));
  const name = root === undefined ? "" : path.slice(root.length + 1);

  if (root === undefined || !SKILL_NAME_RULE.test(name)) return Effect.succeed(undefined);

  return readSkill(bearer, repository, ref, { root, name });
}

export function readRepositorySkills(
  bearer: GitHubBearer,
  repository: { readonly fullName: string; readonly defaultBranch: string },
  ref: string = repository.defaultBranch,
): Effect.Effect<readonly RepositorySkill[], GitHubFailure> {
  return Effect.gen(function* () {
    const listed = yield* Effect.forEach(Object.values(SKILL_ROOT), (root) =>
      rootFolders(bearer, repository, ref, root),
    );

    const folders = listed
      .flat()
      .sort((a, b) => a.name.localeCompare(b.name))
      .slice(0, REPOSITORY_SKILLS.MAX_READS);

    const read = yield* Effect.forEach(
      folders,
      (folder) => readSkill(bearer, repository, ref, folder),
      {
        concurrency: REPOSITORY_SKILLS.READ_CONCURRENCY,
      },
    );

    const byName = new Map<string, RepositorySkill>();

    for (const skill of read) {
      if (skill !== undefined && !byName.has(skill.name)) byName.set(skill.name, skill);
    }

    return [...byName.values()].slice(0, REPOSITORY_SKILLS.MAX_SKILLS);
  });
}
