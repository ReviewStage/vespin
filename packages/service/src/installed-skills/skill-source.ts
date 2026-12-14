import type { DatabaseServices } from "@repo/database/core/query";
import type { SkillFile } from "@repo/features/installed-skill-check";
import {
  INSTALLED_SKILL_MAIN_FILE,
  INSTALLED_SKILL_REFUSAL,
} from "@repo/features/installed-skill-wire";
import { repositoryParts } from "@repo/wire";
import { Effect, Option, Schema } from "effect";
import type * as HttpClient from "effect/http/HttpClient";
import { GitHubApp, type GitHubBearer, githubRead } from "../github/github-app.js";
import { githubReachOrRefusal } from "../github/github-refusal.js";
import {
  ARCHIVE_PICK,
  ARCHIVE_UNREAD,
  type RepositoryArchive,
  readRepositoryArchive,
} from "../github/repository-archive.js";
import { repositorySegments } from "../github/repository-file.js";
import { readRepositorySubtree } from "../github/repository-subtree.js";
import { HOSTED_REFUSAL, type HostedRefusal, installedSkillRefused } from "../http/http-effect.js";

const DEFAULT_REF = "HEAD";

const RepositoryVisibilitySchema = Schema.Struct({
  private: Schema.Boolean,
  default_branch: Schema.String,
});

const SKIPPED_FOLDERS: ReadonlySet<string> = new Set(["node_modules", ".git", "dist", "build"]);

export interface SkillRepository {
  readonly owner: string;
  readonly name: string;
  readonly fullName: string;
  readonly defaultBranch: string;
  readonly bearer: GitHubBearer | null;
  readonly public: boolean;
}

export interface SkillFolder {
  readonly path: string;
  readonly main: SkillFile | undefined;
  readonly fileCount: number;
  readonly bytes: number;
}

export const reachSkillRepository = /* @__PURE__ */ Effect.fnUntraced(function* (
  workspaceId: string,
  owner: string,
  repo: string,
  member: string,
): Effect.fn.Return<
  SkillRepository,
  HostedRefusal,
  GitHubApp | HttpClient.HttpClient | DatabaseServices
> {
  const app = yield* GitHubApp;

  const reached = yield* githubReachOrRefusal(
    app.repositoryReadToken(workspaceId, `${owner}/${repo}`, member),
  );

  if (Option.isNone(reached)) {
    return {
      owner,
      name: repo,
      fullName: `${owner}/${repo}`,
      defaultBranch: DEFAULT_REF,
      bearer: null,
      public: true,
    };
  }

  const { repository, bearer } = reached.value;

  return {
    owner: repository.owner,
    name: repository.name,
    fullName: repository.fullName,
    defaultBranch: repository.defaultBranch,
    bearer,
    public: !repository.private,
  };
});

function skillPick(folder: string) {
  return (path: string) => {
    if (!within(path, folder)) return ARCHIVE_PICK.SKIP;

    const skill = skillFolderOf(path);

    return skill === undefined || skill.split("/").some((segment) => SKIPPED_FOLDERS.has(segment))
      ? ARCHIVE_PICK.SIZE
      : ARCHIVE_PICK.BYTES;
  };
}

function readSkillArchive(
  repository: SkillRepository,
  ref: string,
  folder: string,
): Effect.Effect<RepositoryArchive, HostedRefusal, HttpClient.HttpClient> {
  return Effect.mapError(
    readRepositoryArchive(repository, repository.bearer, ref, skillPick(folder)),
    ({ reason }): HostedRefusal => {
      switch (reason) {
        case ARCHIVE_UNREAD.NOT_FOUND:
          return HOSTED_REFUSAL.REPOSITORY_NOT_REACHABLE;
        case ARCHIVE_UNREAD.TOO_LARGE:
          return installedSkillRefused(
            HOSTED_REFUSAL.SKILL_FILES_REFUSED,
            repository.fullName,
            INSTALLED_SKILL_REFUSAL.TOO_LARGE,
          );
        case ARCHIVE_UNREAD.UNANSWERED:
          return HOSTED_REFUSAL.GITHUB_UNANSWERED;
      }
    },
  );
}

function visibilityOf(bearer: GitHubBearer, repository: SkillRepository) {
  return githubRead(
    bearer.client.request("GET /repos/{owner}/{repo}", repositoryParts(repository.fullName)),
    RepositoryVisibilitySchema,
  );
}

const memberRead = /* @__PURE__ */ Effect.fnUntraced(function* (
  repository: SkillRepository,
  ref: string,
  folder: string,
  member: string,
) {
  const app = yield* GitHubApp;

  const bearer = yield* Effect.catch(app.userToken(member), () => Effect.succeed(undefined));

  if (bearer === undefined) return Option.none<RepositoryArchive>();
  const before = yield* visibilityOf(bearer, repository);

  if (before.private) return Option.none<RepositoryArchive>();

  const read = yield* readRepositorySubtree(
    bearer,
    repository,
    ref === DEFAULT_REF ? before.default_branch : ref,
    folder,
    skillPick(folder),
  );

  const after = yield* visibilityOf(bearer, repository);

  return after.private ? Option.none<RepositoryArchive>() : read;
});

const folderRead = /* @__PURE__ */ Effect.fnUntraced(function* (
  repository: SkillRepository,
  ref: string,
  folder: string,
  member: string,
) {
  const read =
    repository.bearer === null
      ? memberRead(repository, ref, folder, member)
      : readRepositorySubtree(repository.bearer, repository, ref, folder, skillPick(folder));

  return yield* Effect.catch(read, (failure) =>
    Effect.as(
      Effect.logWarning(`A skill folder was read from its archive instead: ${failure._tag}`),
      Option.none<RepositoryArchive>(),
    ),
  );
});

export const readSkillSource = /* @__PURE__ */ Effect.fnUntraced(function* (
  repository: SkillRepository,
  ref: string,
  folder: string,
  member: string,
): Effect.fn.Return<
  RepositoryArchive,
  HostedRefusal,
  GitHubApp | HttpClient.HttpClient | DatabaseServices
> {
  const read =
    folder === ""
      ? Option.none<RepositoryArchive>()
      : yield* folderRead(repository, ref, folder, member);

  return Option.isSome(read) ? read.value : yield* readSkillArchive(repository, ref, folder);
});

function skillFolderOf(path: string): string | undefined {
  if (path === INSTALLED_SKILL_MAIN_FILE) return "";

  return path.endsWith(`/${INSTALLED_SKILL_MAIN_FILE}`)
    ? path.slice(0, -INSTALLED_SKILL_MAIN_FILE.length - 1)
    : undefined;
}

function within(path: string, folder: string): boolean {
  return folder === "" || path.startsWith(`${folder}/`);
}

export function skillFolders(archive: RepositoryArchive, folder: string): readonly SkillFolder[] {
  const paths = [...archive.files.keys()].filter(
    (path) => !path.includes("\\") && repositorySegments(path) !== undefined,
  );

  const found = paths.flatMap((path) => {
    const skill = skillFolderOf(path);

    if (skill === undefined || !within(path, folder)) return [];

    return skill.split("/").some((segment) => SKIPPED_FOLDERS.has(segment)) ? [] : [skill];
  });

  const outermost = found.filter(
    (skill) => !found.some((other) => other !== skill && within(skill, other)),
  );

  return outermost.sort().map((skill) => {
    const inside = paths.filter((path) => within(path, skill));

    const mainBytes = archive.files.get(
      skill === "" ? INSTALLED_SKILL_MAIN_FILE : `${skill}/${INSTALLED_SKILL_MAIN_FILE}`,
    )?.bytes;

    return {
      path: skill,
      main:
        mainBytes === undefined ? undefined : { path: INSTALLED_SKILL_MAIN_FILE, bytes: mainBytes },
      fileCount: inside.length,
      bytes: inside.reduce((total, path) => total + (archive.files.get(path)?.size ?? 0), 0),
    };
  });
}
