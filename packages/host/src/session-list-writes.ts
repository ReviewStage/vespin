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
import { Effect, type Scope } from "effect";
import type { AppHostRead } from "./app-state.js";
import { drawnByKey, type FetchedChange } from "./fetch-beside.js";

interface SessionListRow<Rows> {
  readonly workspaceId: string;
  readonly rows: Rows;
}

interface SessionListChange<Rows> {
  readonly workspaceId: string;
  readonly listed: FetchedChange<Rows>;
}

export type SessionListKind<Rows> = RowKind<SessionListRow<Rows>, SessionListChange<Rows>>;

type SessionLists<Rows> = Readonly<Record<string, AppHostRead<Rows>>>;

interface SessionListSet {
  readonly workspaceId: string;
  readonly session: number;
}

type SessionListSetWritten<Rows, Answer> =
  | { readonly answer: Answer; readonly rows: Rows }
  | { readonly refused: Answer };

export interface SessionListWritesDependencies<Rows> {
  readonly pool: EntityPool;
  readonly fetched: () => SessionLists<Rows>;
  readonly tell: Effect.Effect<void>;
  readonly answered: (workspaceId: string, rows: Rows) => Effect.Effect<void>;
}

export interface SessionListWrites<Rows, ListSet extends SessionListSet> {
  readonly drawn: (lists: SessionLists<Rows>) => SessionLists<Rows>;
  readonly set: <Answer, Input extends ListSet>(
    send: (set: Input) => Effect.Effect<SessionListSetWritten<Rows, Answer>>,
    unsent: Answer,
  ) => WriteDeclaration<SessionListRow<Rows>, SessionListChange<Rows>, Input, Answer>;
  readonly session: () => number;
  readonly letGo: Effect.Effect<void>;
}

export function sessionListWrites<Rows, ListSet extends SessionListSet>(
  kind: SessionListKind<Rows>,
  listedAfter: (set: ListSet) => FetchedChange<Rows>,
): (
  dependencies: SessionListWritesDependencies<Rows>,
) => Effect.Effect<SessionListWrites<Rows, ListSet>, never, Scope.Scope> {
  type Sent<Answer> = Written<SessionListChange<Rows>, Answer> | Refused<Answer>;

  return Effect.fnUntraced(function* (dependencies: SessionListWritesDependencies<Rows>) {
    let session = 0;

    const beside: HeldRows<
      SessionListRow<Rows>,
      SessionListChange<Rows>
    > = yield* dependencies.pool.stand(kind, {
      kept: ephemeral(NOT_KEPT.HOLDER),
      redraw: () => dependencies.tell,
      confirmation: () => undefined,
      beside: {
        shows: (workspaceId) => dependencies.fetched()[workspaceId]?.rows !== undefined,
        take: () => undefined,
      },
    });

    const drawn = (lists: SessionLists<Rows>): SessionLists<Rows> =>
      drawnByKey(
        lists,
        beside.standing().map((change) => ({ key: change.workspaceId, change: change.listed })),
      );

    const set = <Answer, Input extends ListSet>(
      send: (set: Input) => Effect.Effect<SessionListSetWritten<Rows, Answer>>,
      unsent: Answer,
    ): WriteDeclaration<SessionListRow<Rows>, SessionListChange<Rows>, Input, Answer> => ({
      kind,
      keys: ({ workspaceId }) => [workspaceId],
      change: (input) => {
        const listed = listedAfter(input);

        return {
          workspaceId: input.workspaceId,
          listed: (rows) => (session === input.session ? listed(rows) : rows),
        };
      },
      send: (input) =>
        Effect.suspend((): Effect.Effect<Sent<Answer>> => {
          if (session !== input.session) return Effect.succeed({ refused: unsent });

          return Effect.flatMap(send(input), (sent): Effect.Effect<Sent<Answer>> => {
            if ("refused" in sent) return Effect.succeed(sent);
            const kept = { answer: sent.answer, txid: undefined };

            if (session !== input.session) return Effect.succeed(kept);

            return Effect.as(dependencies.answered(input.workspaceId, sent.rows), kept);
          });
        }),
    });

    const letGo = Effect.sync(() => {
      session += 1;
    });

    return { drawn, set, session: () => session, letGo };
  });
}
