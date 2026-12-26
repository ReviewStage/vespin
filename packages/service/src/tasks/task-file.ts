import type { DatabaseServices } from "@repo/database/core/query";
import type { MemberDatabase } from "@repo/database/core/scoped-db";
import { readTaskHeader, type TaskStoreFailure } from "@repo/database/models/task-store";
import { commitShaSchema } from "@repo/features/link-grammar";
import {
  isSecretFile,
  TASK_FILE_BOUNDS,
  TASK_FILE_REFUSAL,
  type TaskFileAnswer,
  type TaskFileRefusal,
  type TaskFileRequest,
} from "@repo/features/task-wire";
import { Effect, Option, Schema } from "effect";
import type * as HttpClient from "effect/http/HttpClient";
import {
  GitHubApp,
  type GitHubRepositoryToken,
  type GitHubWorkspaceReadFailure,
  markRefusedToken,
} from "../github/github-app.js";
import { logGitHubReadFailure, logWorkspaceReadFailure } from "../github/github-refusal.js";
import { readBranchHead, readRepositoryFile } from "../github/repository-file.js";

const SHOWN_FILE_BOUNDS = {
  MAX_FILE_BYTES: 1024 * 1024,
  TEXT_PROBE_BYTES: 8192,
} as const;

export type TaskFileRefused = Extract<TaskFileAnswer, { readonly refusal: TaskFileRefusal }>;

export function refused(refusal: TaskFileRefusal): TaskFileRefused {
  return { refusal };
}

function reachRefusal(failure: GitHubWorkspaceReadFailure): Effect.Effect<TaskFileRefused> {
  return Effect.as(logWorkspaceReadFailure(failure), refused(TASK_FILE_REFUSAL.UNAVAILABLE));
}

export function readTaskFile(
  db: MemberDatabase,
  taskId: string,
  request: TaskFileRequest,
): Effect.Effect<
  Option.Option<TaskFileAnswer>,
  TaskStoreFailure,
  DatabaseServices | HttpClient.HttpClient | GitHubApp
> {
  return Effect.gen(function* () {
    const stored = yield* readTaskHeader(db, taskId);

    if (Option.isNone(stored)) return Option.none();
    const repository = stored.value.homeRepository;

    if (repository === null) return Option.some(refused(TASK_FILE_REFUSAL.NO_REPOSITORY));

    return Option.some(
      yield* readRepositoryFileWindow(stored.value.workspaceId, repository, db.userId, request),
    );
  });
}

export function readRepositoryFileWindow(
  workspaceId: string,
  repository: string,
  member: string,
  request: TaskFileRequest,
): Effect.Effect<TaskFileAnswer, never, DatabaseServices | HttpClient.HttpClient | GitHubApp> {
  if (isSecretFile(request.path)) return Effect.succeed(refused(TASK_FILE_REFUSAL.SECRET));

  return readWindow(workspaceId, repository, member, request).pipe(
    Effect.catch((failure) =>
      Effect.as(logGitHubReadFailure(failure), refused(TASK_FILE_REFUSAL.UNAVAILABLE)),
    ),
  );
}

type TaskRepositoryReach =
  | { readonly reached: GitHubRepositoryToken }
  | { readonly refused: TaskFileRefused };

export const reachTaskRepository = /* @__PURE__ */ Effect.fn("web/reachTaskRepository")(function* (
  organizationId: string,
  repository: string,
  member: string,
) {
  const app = yield* GitHubApp;

  return yield* app.repositoryReadToken(organizationId, repository, member).pipe(
    Effect.map((token) =>
      Option.isSome(token)
        ? ({ reached: token.value } satisfies TaskRepositoryReach)
        : ({ refused: refused(TASK_FILE_REFUSAL.NOT_REACHABLE) } satisfies TaskRepositoryReach),
    ),
    Effect.catch((failure) =>
      Effect.map(
        reachRefusal(failure),
        (answer) => ({ refused: answer }) satisfies TaskRepositoryReach,
      ),
    ),
  );
});

function rawText(content: Uint8Array): string | undefined {
  try {
    return new TextDecoder("utf-8", { ignoreBOM: true, fatal: true }).decode(content);
  } catch {
    return undefined;
  }
}

const readWindow = /* @__PURE__ */ Effect.fn("web/taskFileWindow")(function* (
  organizationId: string,
  repository: string,
  member: string,
  request: TaskFileRequest,
) {
  const reach = yield* reachTaskRepository(organizationId, repository, member);

  if ("refused" in reach) return reach.refused;
  const { bearer, repository: confirmed, access } = reach.reached;
  const branch = request.ref ?? confirmed.defaultBranch;

  const commit = Schema.is(commitShaSchema)(branch)
    ? branch
    : yield* readBranchHead(bearer, confirmed, branch).pipe(
        Effect.catch(() => Effect.succeed(undefined)),
      );

  const at = commit ?? branch;

  const file = yield* readRepositoryFile(bearer, confirmed, at, request.path).pipe(
    markRefusedToken(access),
  );

  if (!file.regular) {
    return file.notFound
      ? ({ refusal: TASK_FILE_REFUSAL.MISSING, branch } satisfies TaskFileAnswer)
      : refused(TASK_FILE_REFUSAL.MISSING);
  }

  const { content } = file;

  if (
    content === undefined ||
    file.bytes > SHOWN_FILE_BOUNDS.MAX_FILE_BYTES ||
    content.subarray(0, SHOWN_FILE_BOUNDS.TEXT_PROBE_BYTES).includes(0)
  ) {
    return refused(TASK_FILE_REFUSAL.NOT_TEXT);
  }

  if (request.raw === true) {
    const raw = rawText(content);

    if (raw === undefined) return refused(TASK_FILE_REFUSAL.NOT_TEXT);

    return {
      text: { path: request.path, repository, branch, text: raw },
    } satisfies TaskFileAnswer;
  }

  const all = new TextDecoder().decode(content).split(/\r?\n/u);

  const lines = all
    .slice(request.firstLine - 1, request.lastLine)
    .map((line) => line.slice(0, TASK_FILE_BOUNDS.MAX_LINE_CHARS));

  const window = {
    path: request.path,
    repository,
    branch,
    firstLine: request.firstLine,
    lineCount: all.length,
    lines,
  };

  return { file: commit === undefined ? window : { ...window, commit } } satisfies TaskFileAnswer;
});
