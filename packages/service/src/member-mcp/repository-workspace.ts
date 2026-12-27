import { memberDb } from "@repo/database/core/scoped-db";
import { workspaceTokenRepositoryAdder } from "@repo/database/models/workspace-token-repository-store";
import { MEMBER_MCP_TOOL } from "@repo/features/member-mcp-tool";
import type { Workspace } from "@repo/features/workspace-wire";
import { Effect, Option, Result } from "effect";
import { GitHubApp } from "../github/github-app.js";
import { logWorkspaceReadFailure } from "../github/github-refusal.js";
import { listWorkspaces } from "../live/reads/workspaces.js";

const REPOSITORY_WORKSPACE_REFUSAL = {
  NONE: "Not run: the member belongs to no workspace yet.",
  HELD_BY_NONE: (repository: string, choices: string) =>
    `Not run: no workspace of the member's reaches ${repository} on GitHub, so name the one ` +
    `meant in workspace by the slug ${MEMBER_MCP_TOOL.LIST_WORKSPACES} answered: ${choices}.`,
  HELD_BY_SEVERAL: (repository: string, choices: string) =>
    `Not run: ${repository} stands in more than one of the member's workspaces (${choices}); ` +
    "name the one meant in workspace by its slug.",
} as const;

const choiceOf = (one: Workspace) => `${one.slug ?? one.id} (${one.name})`;

const installedOnOwner = (one: Workspace, owner: string) =>
  (one.githubInstallations ?? []).some(
    (installation) =>
      installation.active && installation.login.toLowerCase() === owner.toLowerCase(),
  );

const reachesThroughApp = (one: Workspace, repository: string) =>
  Effect.flatMap(GitHubApp, (app) =>
    app.repositoryReach(one.id, repository, undefined).pipe(
      Effect.map(Result.isSuccess),
      Effect.tapError(logWorkspaceReadFailure),
      Effect.orElseSucceed(() => true),
    ),
  );

export const repositoryWorkspace = (userId: string, repository: string) =>
  Effect.gen(function* () {
    const db = yield* memberDb(userId);
    const workspaces = yield* listWorkspaces(userId);
    const [only] = workspaces;

    if (only === undefined) return Result.fail(REPOSITORY_WORKSPACE_REFUSAL.NONE);
    const [owner = ""] = repository.split("/");

    const holding = yield* Effect.filter(workspaces, (one) =>
      installedOnOwner(one, owner)
        ? Effect.succeed(true)
        : Effect.map(workspaceTokenRepositoryAdder(db, one.id, repository), Option.isSome),
    );

    const reaching =
      holding.length > 1
        ? yield* Effect.filter(holding, (one) =>
            installedOnOwner(one, owner)
              ? reachesThroughApp(one, repository)
              : Effect.succeed(true),
          )
        : holding;

    const [held] = reaching;

    if (held !== undefined && reaching.length === 1) return Result.succeed(held.id);

    if (holding.length > 1) {
      const several = reaching.length > 1 ? reaching : holding;

      return Result.fail(
        REPOSITORY_WORKSPACE_REFUSAL.HELD_BY_SEVERAL(repository, several.map(choiceOf).join(", ")),
      );
    }

    if (workspaces.length === 1) return Result.succeed(only.id);

    return Result.fail(
      REPOSITORY_WORKSPACE_REFUSAL.HELD_BY_NONE(repository, workspaces.map(choiceOf).join(", ")),
    );
  });
