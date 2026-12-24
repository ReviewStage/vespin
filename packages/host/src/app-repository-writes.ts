import {
  GITHUB_ACCESS,
  type GitHubRepositoriesAnswer,
  type GitHubRepository,
} from "@repo/features/github-repositories-wire";
import type { TasksWorkspaceAppRepositoriesSetParams } from "@repo/features/tasks-view";
import type { FetchedChange } from "./fetch-beside.js";
import {
  type SessionListKind,
  type SessionListWrites,
  sessionListWrites,
} from "./session-list-writes.js";

const REPOSITORY_LISTS: SessionListKind<GitHubRepositoriesAnswer> = {
  key: (row) => row.workspaceId,
  drawn: (change, row) => {
    if (row === undefined) return undefined;
    const rows = change.listed(row.rows);

    return rows === row.rows ? undefined : { ...row, rows };
  },
};

interface AppRepositoriesSet extends TasksWorkspaceAppRepositoriesSetParams {
  readonly session: number;
}

export type AppRepositoryWrites = SessionListWrites<GitHubRepositoriesAnswer, AppRepositoriesSet>;

function listedAfter(set: AppRepositoriesSet): FetchedChange<GitHubRepositoriesAnswer> {
  const names = new Set(set.repositories.map((fullName) => fullName.toLowerCase()));

  const named = (each: GitHubRepository) =>
    each.access === GITHUB_ACCESS.APP && names.has(each.fullName.toLowerCase());

  const byRecent = (left: GitHubRepository, right: GitHubRepository) =>
    right.updatedAt - left.updatedAt;

  return (listing) => {
    const unchecked = listing.unchecked ?? [];
    const from = set.checked ? unchecked : listing.repositories;
    const moved = from.filter(named);

    if (moved.length === 0) return listing;
    const marked = moved.map((each) => ({ ...each, checked: set.checked }));
    const kept = from.filter((each) => !named(each));
    const to = set.checked ? listing.repositories : unchecked;
    const arrived = [...to, ...marked].sort(byRecent);

    return set.checked
      ? { ...listing, repositories: arrived, unchecked: kept }
      : { ...listing, repositories: kept, unchecked: arrived };
  };
}

export const appRepositoryWrites = sessionListWrites(REPOSITORY_LISTS, listedAfter);
