import type { DatabaseServices } from "@repo/database/core/query";
import { type MemberDatabase, memberDb } from "@repo/database/core/scoped-db";
import {
  type InstalledSkill,
  listInstalledSkills,
} from "@repo/database/models/installed-skill-store";
import { readTaskHeader, type TaskStoreFailure } from "@repo/database/models/task-store";
import {
  TASK_FILE_REFUSAL,
  TASK_SKILL_BOUNDS,
  TASK_SKILL_SOURCE,
  TASK_SKILL_SOURCE_OF_SCOPE,
  type TaskSkill,
  type TaskSkillsAnswer,
} from "@repo/features/task-wire";
import { Effect, Option } from "effect";
import type * as HttpClient from "effect/http/HttpClient";
import { readRepositorySkills, skillFilePath } from "../agents/repository-skills.js";
import { type GitHubApp, markRefusedToken } from "../github/github-app.js";
import { GITHUB_API_FAILURE_TAGS, logGitHubReadFailure } from "../github/github-refusal.js";
import { refreshLinkedSkills } from "../installed-skills/linked-skills.js";
import { reachTaskRepository, refused } from "./task-file.js";

function mergedSkills(
  repository: readonly TaskSkill[],
  reserved: ReadonlySet<string>,
  installed: readonly InstalledSkill[],
): readonly TaskSkill[] {
  const offered = installed.flatMap((skill): TaskSkill[] =>
    skill.userInvocable
      ? [
          {
            name: skill.name,
            description: skill.description.slice(0, TASK_SKILL_BOUNDS.MAX_DESCRIPTION_CHARS),
            source: TASK_SKILL_SOURCE_OF_SCOPE[skill.scope],
          },
        ]
      : [],
  );

  const taken = new Set<string>(reserved);
  const merged: TaskSkill[] = [...repository];

  for (const skill of repository) taken.add(skill.name);

  for (const skill of offered) {
    if (taken.has(skill.name)) continue;
    taken.add(skill.name);
    merged.push(skill);
  }

  return merged.slice(0, TASK_SKILL_BOUNDS.MAX_SKILLS);
}

const readRepository = /* @__PURE__ */ Effect.fn("web/taskSkillsRead")(function* (
  organizationId: string,
  repository: string,
  member: string,
) {
  const reach = yield* reachTaskRepository(organizationId, repository, member);

  if ("refused" in reach) return reach.refused;
  const { bearer, repository: confirmed, access } = reach.reached;
  const skills = yield* readRepositorySkills(bearer, confirmed).pipe(markRefusedToken(access));

  return {
    branch: confirmed.defaultBranch,
    reserved: new Set(skills.map((skill) => skill.name)),
    skills: skills
      .filter((skill) => skill.userInvocable)
      .map(
        (skill): TaskSkill => ({
          name: skill.name,
          description: skill.description,
          source: TASK_SKILL_SOURCE.REPOSITORY,
          path: skillFilePath(skill),
        }),
      ),
  };
});

const readInstalled = /* @__PURE__ */ Effect.fnUntraced(function* (
  member: string,
  workspaceId: string,
) {
  const db = yield* memberDb(member);
  yield* refreshLinkedSkills(db, workspaceId);

  return yield* listInstalledSkills(db, workspaceId);
});

export function readTaskSkills(
  db: MemberDatabase,
  taskId: string,
  installed: boolean,
): Effect.Effect<
  Option.Option<TaskSkillsAnswer>,
  TaskStoreFailure,
  DatabaseServices | HttpClient.HttpClient | GitHubApp
> {
  return Effect.gen(function* () {
    const stored = yield* readTaskHeader(db, taskId);

    if (Option.isNone(stored)) return Option.none();

    return Option.some(
      yield* readWorkspaceSkills(
        stored.value.workspaceId,
        stored.value.homeRepository,
        db.userId,
        installed,
      ),
    );
  });
}

export function readWorkspaceSkills(
  workspaceId: string,
  repository: string | null,
  member: string,
  installed: boolean,
): Effect.Effect<
  TaskSkillsAnswer,
  TaskStoreFailure,
  DatabaseServices | HttpClient.HttpClient | GitHubApp
> {
  return Effect.gen(function* () {
    if (repository === null && !installed) return refused(TASK_FILE_REFUSAL.NO_REPOSITORY);

    const read =
      repository === null
        ? { branch: null, reserved: new Set<string>(), skills: [] }
        : yield* readRepository(workspaceId, repository, member).pipe(
            Effect.catchTag(GITHUB_API_FAILURE_TAGS, (failure) =>
              Effect.as(logGitHubReadFailure(failure), refused(TASK_FILE_REFUSAL.UNAVAILABLE)),
            ),
          );

    if ("refusal" in read) return read;

    const offered = installed ? yield* readInstalled(member, workspaceId) : [];

    return {
      skills: {
        repository,
        branch: read.branch,
        skills: mergedSkills(read.skills, read.reserved, offered),
      },
    } satisfies TaskSkillsAnswer;
  });
}
