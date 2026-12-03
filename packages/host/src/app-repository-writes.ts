/**
 * app-repository-writes.ts -- an App repository's check or uncheck drawn over its workspace's repository list the moment it is asked, through the sync engine's pool, over the lists the host fetches for the windows.
 *
 * A workspace's repositories are fetched rather than followed
 * (`held-fetch.ts`), and laid whole from each check's or uncheck's own
 * answer, so the fetch keeps them as it answered them: its read stands
 * beside the pool (`PoolRead.beside`), holding none of the kind's rows, and
 * every change standing is drawn over the lists it tells (`drawn`), on the
 * App's repository it names alone. A change names its workspace, since the
 * read beside the pool takes it with no key of its own, and is drawn over
 * that workspace's own list, never the account's first one listed with no
 * workspace named, which the answer wakes instead. The service answers each
 * write with the list as it then stands, which its send lays on the fetch
 * before the write stands down, so a refusal takes back only what the write
 * drew. A write asked in one session draws and lays nothing once it ends
 * (`letGo`), so one still out at a sign-out never reaches the next account's
 * lists.
 */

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

/** One workspace's repositories, as its list answered them. */
interface RepositoryListRow {
  readonly workspaceId: string;
  readonly listing: GitHubRepositoriesAnswer;
}

/** A change to one workspace's repositories: the list as it leaves it. */
interface RepositoryListChange {
  readonly workspaceId: string;
  readonly listed: (listing: GitHubRepositoriesAnswer) => GitHubRepositoriesAnswer;
}

/** A workspace's repositories, by the workspace, every check and uncheck a change of its list. */
const REPOSITORY_LISTS: RowKind<RepositoryListRow, RepositoryListChange> = {
  key: (row) => row.workspaceId,
  drawn: (change, row) => {
    if (row === undefined) return undefined;
    const listing = change.listed(row.listing);

    return listing === row.listing ? undefined : { ...row, listing };
  },
};

/** A check or an uncheck as it is asked. */
interface AppRepositorySet extends TasksWorkspaceAppRepositorySetParams {
  /** The session it was asked in (`AppRepositoryWrites.session`), which it is drawn and sent for alone. */
  readonly session: number;
}

/** What a check's or an uncheck's service answered: the caller's answer and the list as it then stands, or the caller's answer for a refusal. */
type AppRepositorySetWritten<Answer> =
  | { readonly answer: Answer; readonly listing: GitHubRepositoriesAnswer }
  | { readonly refused: Answer };

export interface AppRepositoryWritesDependencies {
  readonly pool: EntityPool;
  /** The lists as the fetch last told them, with no write drawn over them. */
  readonly fetched: () => AppRepositoryLists;
  /** Tells the lists again, as `drawn` draws them now. */
  readonly tell: Effect.Effect<void>;
  /** Lays the list the service answered as the workspace's, as the fetch's own answer would, with whatever else the answer moves; only for the session the write was asked in. */
  readonly answered: (
    workspaceId: string,
    listing: GitHubRepositoriesAnswer,
  ) => Effect.Effect<void>;
}

/** The App repository writes, and the lists drawn with them. */
export interface AppRepositoryWrites {
  /** `lists` with every change standing drawn over its workspace's list. */
  readonly drawn: (lists: AppRepositoryLists) => AppRepositoryLists;
  /**
   * A check or an uncheck sent as `send` asks, drawn on its workspace's list
   * at once, standing until the service answers its list; one whose session
   * ended before it was sent is refused as `unsent`, never sent.
   */
  readonly set: <Answer>(
    send: (set: AppRepositorySet) => Effect.Effect<AppRepositorySetWritten<Answer>>,
    unsent: Answer,
  ) => WriteDeclaration<RepositoryListRow, RepositoryListChange, AppRepositorySet, Answer>;
  /** The session writes are asked in now. */
  readonly session: () => number;
  /** Ends the session: every write asked in it draws, sends, and lays nothing from now on. */
  readonly letGo: Effect.Effect<void>;
}

/**
 * The list as `set` leaves it: the App's repository it names moved from
 * `repositories` to `unchecked` for an uncheck, or back for a check, its
 * mark flipped, each list most recently updated first; the list itself where
 * nothing moved. A repository that `repositories` holds on a token stays
 * there, as the service lists it.
 */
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

/** The App repository writes, their read standing beside the pool for the caller's scope. */
export function appRepositoryWrites(
  dependencies: AppRepositoryWritesDependencies,
): Effect.Effect<AppRepositoryWrites, never, Scope.Scope> {
  return Effect.gen(function* () {
    /** The session writes are asked in, moved on as each ends. */
    let session = 0;

    const beside: HeldRows<RepositoryListRow, RepositoryListChange> =
      yield* dependencies.pool.stand(REPOSITORY_LISTS, {
        kept: ephemeral(NOT_KEPT.HOLDER),
        redraw: () => dependencies.tell,
        confirmation: () => undefined,
        beside: {
          shows: (workspaceId) => dependencies.fetched()[workspaceId]?.rows !== undefined,
          // Note that the write's send lays the list the service answered itself (`answered`), so nothing is taken here.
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
