import {
  GITHUB_ACCESS,
  type GitHubRepositoriesAnswer,
  type GitHubRepository,
} from "@repo/features/github-repositories-wire";
import type { TasksWorkspaceAppRepositorySetParams } from "@repo/features/tasks-view";
import {
  type EntityPool,
  ephemeral,
  type HeldRows,
  NOT_KEPT,
  type Refused,
  type RowKind,
  type WriteDeclaration,
  type Written,
} from "@repo/sync";
import { sameRepository } from "@repo/wire";
import { Effect, type Scope } from "effect";
import type { AppRepositoryLists } from "./app-state.js";

interface RepositoryListRow {
  readonly workspaceId: string;
  readonly listing: GitHubRepositoriesAnswer;
}

interface RepositoryListChange {
  readonly workspaceId: string;
  readonly listed: (listing: GitHubRepositoriesAnswer) => GitHubRepositoriesAnswer;
}

const REPOSITORY_LISTS: RowKind<RepositoryListRow, RepositoryListChange> = {
  key: (row) => row.workspaceId,
  drawn: (change, row) => {
    if (row === undefined) return undefined;
    const listing = change.listed(row.listing);

    return listing === row.listing ? undefined : { ...row, listing };
  },
};

interface AppRepositorySet extends TasksWorkspaceAppRepositorySetParams {
  readonly session: number;
}

type AppRepositorySetWritten<Answer> =
  | { readonly answer: Answer; readonly listing: GitHubRepositoriesAnswer }
  | { readonly refused: Answer };

export interface AppRepositoryWritesDependencies {
  readonly pool: EntityPool;
  readonly fetched: () => AppRepositoryLists;
  readonly tell: Effect.Effect<void>;
  readonly answered: (
    workspaceId: string,
    listing: GitHubRepositoriesAnswer,
  ) => Effect.Effect<void>;
}

export interface AppRepositoryWrites {
  readonly drawn: (lists: AppRepositoryLists) => AppRepositoryLists;
  readonly set: <Answer>(
    send: (set: AppRepositorySet) => Effect.Effect<AppRepositorySetWritten<Answer>>,
    unsent: Answer,
  ) => WriteDeclaration<RepositoryListRow, RepositoryListChange, AppRepositorySet, Answer>;
  readonly session: () => number;
  readonly letGo: Effect.Effect<void>;
}

function listedAfter(set: AppRepositorySet): RepositoryListChange["listed"] {
  const named = (each: GitHubRepository) =>
    each.access === GITHUB_ACCESS.APP && sameRepository(each.fullName, set.repository);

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

export function appRepositoryWrites(
  dependencies: AppRepositoryWritesDependencies,
): Effect.Effect<AppRepositoryWrites, never, Scope.Scope> {
  return Effect.gen(function* () {
    let session = 0;

    const beside: HeldRows<RepositoryListRow, RepositoryListChange> =
      yield* dependencies.pool.stand(REPOSITORY_LISTS, {
        kept: ephemeral(NOT_KEPT.HOLDER),
        redraw: () => dependencies.tell,
        confirmation: () => undefined,
        beside: {
          shows: (workspaceId) => dependencies.fetched()[workspaceId]?.rows !== undefined,
          take: () => undefined,
        },
      });

    const drawn = (lists: AppRepositoryLists): AppRepositoryLists => {
      const standing = beside.standing();

      if (standing.length === 0) return lists;

      return Object.fromEntries(
        Object.entries(lists).map(([workspaceId, read]) => {
          const { rows } = read;

          if (rows === undefined) return [workspaceId, read];

          const listed = standing
            .filter((change) => change.workspaceId === workspaceId)
            .reduce((each, change) => change.listed(each), rows);

          return [workspaceId, listed === rows ? read : { ...read, rows: listed }];
        }),
      );
    };

    const set = <Answer>(
      send: (set: AppRepositorySet) => Effect.Effect<AppRepositorySetWritten<Answer>>,
      unsent: Answer,
    ): WriteDeclaration<RepositoryListRow, RepositoryListChange, AppRepositorySet, Answer> => ({
      kind: REPOSITORY_LISTS,
      keys: ({ workspaceId }) => [workspaceId],
      change: (input) => {
        const listed = listedAfter(input);

        return {
          workspaceId: input.workspaceId,
          listed: (listing) => (session === input.session ? listed(listing) : listing),
        };
      },
      send: (input) =>
        Effect.suspend(
          (): Effect.Effect<Written<RepositoryListChange, Answer> | Refused<Answer>> => {
            if (session !== input.session) return Effect.succeed({ refused: unsent });

            return Effect.flatMap(
              send(input),
              (sent): Effect.Effect<Written<RepositoryListChange, Answer> | Refused<Answer>> => {
                if ("refused" in sent) return Effect.succeed(sent);
                const kept = { answer: sent.answer, txid: undefined };

                if (session !== input.session) return Effect.succeed(kept);

                return Effect.as(dependencies.answered(input.workspaceId, sent.listing), kept);
              },
            );
          },
        ),
    });

    const letGo = Effect.sync(() => {
      session += 1;
    });

    return { drawn, set, session: () => session, letGo };
  });
}
