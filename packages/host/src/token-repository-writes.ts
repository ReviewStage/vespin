import type { WorkspaceTokenRepository } from "@repo/features/github-repositories-wire";
import type { TasksWorkspaceTokenRepositoriesSetParams } from "@repo/features/tasks-view";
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
import { Effect, Equal, type Scope } from "effect";
import type { AppTokenRepositories } from "./app-state.js";
import { drawnByKey } from "./fetch-beside.js";

interface TokenRepositoriesRow {
  readonly workspaceId: string;
  readonly repositories: readonly WorkspaceTokenRepository[];
}

interface TokenRepositoriesChange {
  readonly workspaceId: string;
  readonly listed: (
    repositories: readonly WorkspaceTokenRepository[],
  ) => readonly WorkspaceTokenRepository[];
}

const TOKEN_REPOSITORIES: RowKind<TokenRepositoriesRow, TokenRepositoriesChange> = {
  key: (row) => row.workspaceId,
  drawn: (change, row) => {
    if (row === undefined) return undefined;
    const repositories = change.listed(row.repositories);

    return Equal.equals(repositories, row.repositories) ? undefined : { ...row, repositories };
  },
};

interface TokenRepositoriesSet extends TasksWorkspaceTokenRepositoriesSetParams {
  readonly addedBy: string;
  readonly addedAt: number;
  readonly session: number;
}

type TokenRepositoriesSetWritten<Answer> =
  | { readonly answer: Answer; readonly repositories: readonly WorkspaceTokenRepository[] }
  | { readonly refused: Answer };

export interface TokenRepositoryWritesDependencies {
  readonly pool: EntityPool;
  readonly fetched: () => AppTokenRepositories;
  readonly tell: Effect.Effect<void>;
  readonly answered: (
    workspaceId: string,
    repositories: readonly WorkspaceTokenRepository[],
  ) => Effect.Effect<void>;
}

export interface TokenRepositoryWrites {
  readonly drawn: (lists: AppTokenRepositories) => AppTokenRepositories;
  readonly set: <Answer, Input extends TokenRepositoriesSet>(
    send: (set: Input) => Effect.Effect<TokenRepositoriesSetWritten<Answer>>,
    unsent: Answer,
  ) => WriteDeclaration<TokenRepositoriesRow, TokenRepositoriesChange, Input, Answer>;
  readonly session: () => number;
  readonly letGo: Effect.Effect<void>;
}

function listedAfter(set: TokenRepositoriesSet): TokenRepositoriesChange["listed"] {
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

export function tokenRepositoryWrites(
  dependencies: TokenRepositoryWritesDependencies,
): Effect.Effect<TokenRepositoryWrites, never, Scope.Scope> {
  return Effect.gen(function* () {
    let session = 0;

    const beside: HeldRows<TokenRepositoriesRow, TokenRepositoriesChange> =
      yield* dependencies.pool.stand(TOKEN_REPOSITORIES, {
        kept: ephemeral(NOT_KEPT.HOLDER),
        redraw: () => dependencies.tell,
        confirmation: () => undefined,
        beside: {
          shows: (workspaceId) => dependencies.fetched()[workspaceId]?.rows !== undefined,
          take: () => undefined,
        },
      });

    const drawn = (lists: AppTokenRepositories): AppTokenRepositories =>
      drawnByKey(
        lists,
        beside.standing().map((change) => ({ key: change.workspaceId, change: change.listed })),
      );

    const set = <Answer, Input extends TokenRepositoriesSet>(
      send: (set: Input) => Effect.Effect<TokenRepositoriesSetWritten<Answer>>,
      unsent: Answer,
    ): WriteDeclaration<TokenRepositoriesRow, TokenRepositoriesChange, Input, Answer> => ({
      kind: TOKEN_REPOSITORIES,
      keys: ({ workspaceId }) => [workspaceId],
      change: (input) => {
        const listed = listedAfter(input);

        return {
          workspaceId: input.workspaceId,
          listed: (repositories) =>
            session === input.session ? listed(repositories) : repositories,
        };
      },
      send: (input) =>
        Effect.suspend(
          (): Effect.Effect<Written<TokenRepositoriesChange, Answer> | Refused<Answer>> => {
            if (session !== input.session) return Effect.succeed({ refused: unsent });

            return Effect.flatMap(
              send(input),
              (sent): Effect.Effect<Written<TokenRepositoriesChange, Answer> | Refused<Answer>> => {
                if ("refused" in sent) return Effect.succeed(sent);
                const kept = { answer: sent.answer, txid: undefined };

                if (session !== input.session) return Effect.succeed(kept);

                return Effect.as(dependencies.answered(input.workspaceId, sent.repositories), kept);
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
