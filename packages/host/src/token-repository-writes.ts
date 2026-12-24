import type { WorkspaceTokenRepository } from "@repo/features/github-repositories-wire";
import type { TasksWorkspaceTokenRepositoriesSetParams } from "@repo/features/tasks-view";
import { Equal } from "effect";
import type { FetchedChange } from "./fetch-beside.js";
import {
  type SessionListKind,
  type SessionListWrites,
  sessionListWrites,
} from "./session-list-writes.js";

const TOKEN_REPOSITORIES: SessionListKind<readonly WorkspaceTokenRepository[]> = {
  key: (row) => row.workspaceId,
  drawn: (change, row) => {
    if (row === undefined) return undefined;
    const rows = change.listed(row.rows);

    return Equal.equals(rows, row.rows) ? undefined : { ...row, rows };
  },
};

interface TokenRepositoriesSet extends TasksWorkspaceTokenRepositoriesSetParams {
  readonly addedBy: string;
  readonly addedAt: number;
  readonly session: number;
}

export type TokenRepositoryWrites = SessionListWrites<
  readonly WorkspaceTokenRepository[],
  TokenRepositoriesSet
>;

function listedAfter(
  set: TokenRepositoriesSet,
): FetchedChange<readonly WorkspaceTokenRepository[]> {
  const { addedBy, addedAt } = set;
  const named = new Set(set.repositories.map((fullName) => fullName.toLowerCase()));

  return (repositories) => {
    if (!set.added) return repositories.filter((each) => !named.has(each.fullName.toLowerCase()));
    const listed = new Set(repositories.map((each) => each.fullName.toLowerCase()));

    const arrived = set.repositories
      .filter((fullName) => !listed.has(fullName.toLowerCase()))
      .map((fullName) => ({ fullName, addedBy, addedAt, removable: true }));

    return [...arrived, ...repositories];
  };
}

export const tokenRepositoryWrites = sessionListWrites(TOKEN_REPOSITORIES, listedAfter);
