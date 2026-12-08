import { LATER_READ, type LaterLiveAnswer, type LaterLiveRow } from "@repo/features/later-live";
import type {
  LaterChangeParams,
  LaterIdParams,
  LaterPutParams,
  LaterRemovedView,
  LaterWrittenView,
} from "@repo/features/later-view";
import { type LIVE_READ, LIVE_SIGNED_OUT } from "@repo/features/live-wire";
import {
  type EntityPool,
  type FieldChange,
  fieldKind,
  type Refused,
  ROW_GONE,
  type RowKind,
  type WriteDeclaration,
  type Written,
} from "@repo/sync";
import { Effect, Equal, Predicate, Schema, type Scope } from "effect";
import { type AppLater, NO_KEYS_HELD } from "./app-state.js";
import { type HeldKept, type HeldKeptStore, keptHeld, NOT_STORED } from "./held-kept.js";
import { type HeldSlice, heldSlice } from "./live-collection.js";
import { followLiveRead, type LiveReadUnanswered } from "./live-read-follow.js";

const KEPT_ACCOUNTS = 1;

const keptLaterSchema = Schema.Array(LATER_READ.parts.items.row);

type LaterSend<Params, Answer> = (params: Params, key: string | undefined) => Effect.Effect<Answer>;

function keptLater(store: HeldKeptStore): HeldKept<string, readonly LaterLiveRow[]> {
  return keptHeld(store, {
    read: "later",
    version: 1,
    entries: KEPT_ACCOUNTS,
    keyOf: (userId: string) => userId,
    schema: keptLaterSchema,
    keptOf: (rows: readonly LaterLiveRow[]) => rows,
    rowsOf: (rows) => rows,
  });
}

const PLAIN = fieldKind((row: LaterLiveRow) => row.id);

const LATER_ROW: RowKind<LaterLiveRow, FieldChange<LaterLiveRow>> = {
  key: PLAIN.key,
  drawn: (change, row) => {
    if (Predicate.isFunction(change) || row === undefined) return PLAIN.drawn(change, row);

    return Equal.equals(row, change.made) ? undefined : change.made;
  },
};

interface LaterLanded {
  readonly item: LaterLiveRow;
  readonly txid?: string | undefined;
}

const LATER_LANDED: WriteDeclaration<LaterLiveRow, FieldChange<LaterLiveRow>, LaterLanded, void> = {
  kind: LATER_ROW,
  keys: (landed) => [landed.item.id],
  change: (landed) => ({ made: landed.item }),
  send: (landed) => Effect.succeed({ answer: undefined, txid: landed.txid }),
};

function answered<Answer extends object & { readonly txid?: string | undefined }>(answer: Answer) {
  return "failure" in answer ? { refused: answer } : { answer, txid: answer.txid };
}

export interface LaterFollowDependencies {
  readonly seal: (
    userId: string,
    poll: boolean,
    after?: string,
  ) => Effect.Effect<LaterLiveAnswer | LiveReadUnanswered>;
  readonly accountId: () => string | undefined;
  readonly gate: () => boolean;
  readonly pool: EntityPool;
  readonly tell: (held: AppLater) => void;
  readonly held?: HeldKeptStore | undefined;
}

export function heldLater(
  dependencies: LaterFollowDependencies,
): Effect.Effect<HeldSlice<string>, never, Scope.Scope> {
  return heldSlice<typeof LIVE_READ.LATER, string>({
    empty: NO_KEYS_HELD,
    path: (userId) => [userId],
    gate: dependencies.gate,
    follow: (userId, answers) =>
      followLiveRead(
        {
          seal: (poll, after) =>
            userId === dependencies.accountId()
              ? dependencies.seal(userId, poll, after)
              : Effect.succeed(LIVE_SIGNED_OUT),
          rows: LATER_READ.rows,
          part: "items",
          pool: dependencies.pool,
          kind: LATER_ROW,
          endsFollow: () => false,
          beside: () => undefined,
          draw: (rows) => rows,
          adopts: () => true,
        },
        answers,
      ),
    tell: dependencies.tell,
    kept: dependencies.held === undefined ? NOT_STORED : keptLater(dependencies.held),
  });
}

export function laterPut(
  pool: EntityPool,
  send: LaterSend<LaterPutParams, LaterWrittenView>,
): WriteDeclaration<LaterLiveRow, FieldChange<LaterLiveRow>, LaterPutParams, LaterWrittenView> {
  return {
    kind: LATER_ROW,
    keys: () => [],
    change: () => () => ({}),
    send: (put, sent) =>
      Effect.flatMap(
        send(put, sent.key),
        (
          answer,
        ): Effect.Effect<
          Written<FieldChange<LaterLiveRow>, LaterWrittenView> | Refused<LaterWrittenView>
        > =>
          "failure" in answer
            ? Effect.succeed({ refused: answer })
            : Effect.as(pool.write(LATER_LANDED, answer), { answer, txid: undefined }),
      ),
  };
}

export function laterChanged(
  send: LaterSend<LaterChangeParams, LaterWrittenView>,
  now: () => number,
): WriteDeclaration<LaterLiveRow, FieldChange<LaterLiveRow>, LaterChangeParams, LaterWrittenView> {
  return {
    kind: LATER_ROW,
    keys: (change) => [change.id],
    change: ({ remindAt, completed }) => {
      const completedAt = completed === true ? now() : null;

      return () => ({
        ...(remindAt === undefined ? undefined : { remindAt }),
        ...(completed === undefined ? undefined : { completedAt }),
      });
    },
    send: (change, sent) => Effect.map(send(change, sent.key), answered),
  };
}

export function laterRemoved(
  send: LaterSend<LaterIdParams, LaterRemovedView>,
): WriteDeclaration<LaterLiveRow, FieldChange<LaterLiveRow>, LaterIdParams, LaterRemovedView> {
  return {
    kind: LATER_ROW,
    keys: (removal) => [removal.id],
    change: () => () => ROW_GONE,
    send: (removal, sent) => Effect.map(send(removal, sent.key), answered),
  };
}
