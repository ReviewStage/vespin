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

function movedTo(
  checked: boolean,
  repositories: readonly string[],
): FetchedChange<GitHubRepositoriesAnswer> {
  const names = new Set(repositories.map((fullName) => fullName.toLowerCase()));

  const named = (each: GitHubRepository) =>
    each.access === GITHUB_ACCESS.APP && names.has(each.fullName.toLowerCase());

  const byRecent = (left: GitHubRepository, right: GitHubRepository) =>
    right.updatedAt - left.updatedAt;

  return (listing) => {
    const unchecked = listing.unchecked ?? [];
    const from = checked ? unchecked : listing.repositories;
    const moved = from.filter(named);

    if (moved.length === 0) return listing;
    const marked = moved.map((each) => ({ ...each, checked }));
    const kept = from.filter((each) => !named(each));
    const to = checked ? listing.repositories : unchecked;
    const arrived = [...to, ...marked].sort(byRecent);

    return checked
      ? { ...listing, repositories: arrived, unchecked: kept }
      : { ...listing, repositories: kept, unchecked: arrived };
  };
}

function listedAfter(set: AppRepositoriesSet): FetchedChange<GitHubRepositoriesAnswer> {
  const named = movedTo(set.checked, set.repositories);
  const unchecked = movedTo(false, set.alsoUnchecked ?? []);

  return (listing) => unchecked(named(listing));
}

export const appRepositoryWrites = sessionListWrites(REPOSITORY_LISTS, listedAfter);
