import { LATER_READ, type LaterLiveAnswer, type LaterLiveRow } from "@repo/features/later-live";
import type {
  LaterChangeParams,
  LaterIdParams,
  LaterPutParams,
  LaterRemovedView,
  LaterWrittenView,
} from "@repo/features/later-view";
import { LATER_BOUNDS, LATER_SUBJECT, type LaterSubject } from "@repo/features/later-wire";
import { LIVE_READ, LIVE_SIGNED_OUT } from "@repo/features/live-wire";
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
import { type HeldKeeping, type HeldKeptStore, keptAsIs } from "./held-kept.js";
import { INBOX_ITEM, INBOX_THREAD } from "./inbox-collections.js";
import { type HeldSlice, heldSlice } from "./live-collection.js";
import { followLiveRead, type LiveReadUnanswered } from "./live-read-follow.js";
import { chatMessage, MESSAGE, type PooledMessage } from "./messages-pool.js";
import { AGENT } from "./task-list-collections.js";

const KEPT_ACCOUNTS = 1;

const keptLaterSchema = Schema.Array(LATER_READ.parts.items.row);

type LaterSend<Params, Answer> = (params: Params, key: string | undefined) => Effect.Effect<Answer>;

function keptLater(store: HeldKeptStore | undefined): HeldKeeping<string, readonly LaterLiveRow[]> {
  return keptAsIs(store, {
    read: "later",
    version: 2,
    entries: KEPT_ACCOUNTS,
    keyOf: (userId: string) => userId,
    schema: keptLaterSchema,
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
    after: string | undefined,
    sync: string,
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
    slice: LIVE_READ.LATER,
    empty: NO_KEYS_HELD,
    path: (userId) => [userId],
    gate: dependencies.gate,
    follow: (userId, answers) =>
      followLiveRead(
        {
          seal: (poll, after, sync) =>
            userId === dependencies.accountId()
              ? dependencies.seal(userId, poll, after, sync)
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
    kept: keptLater(dependencies.held),
  });
}

export interface LaterSaved {
  readonly put: LaterPutParams;
  readonly drawn: LaterLiveRow | undefined;
}

export interface LaterDrawing {
  readonly pool: EntityPool;
  readonly createId: () => string;
  readonly now: () => number;
}

function laterMessage(pool: EntityPool, subject: LaterSubject) {
  if ("chatId" in subject) return chatMessage(pool, subject.agentId, subject.chatId);

  return Effect.sync(() => {
    const message = pool.row(MESSAGE, subject.messageId);

    return message?.itemId === subject.itemId ? message : undefined;
  });
}

function savedOn(
  pool: EntityPool,
  subject: LaterSubject,
  message: PooledMessage,
): Pick<LaterLiveRow, "workspaceId" | "subject"> | undefined {
  const itemId = "itemId" in subject ? subject.itemId : message.itemId;

  const item =
    itemId === null ? undefined : (pool.row(INBOX_THREAD, itemId) ?? pool.row(INBOX_ITEM, itemId));

  const agentId = message.agentId ?? item?.agentId ?? null;
  const agent = agentId === null ? undefined : pool.row(AGENT, agentId);

  if (agent === undefined) return undefined;

  return {
    workspaceId: agent.workspaceId,
    subject: {
      kind: LATER_SUBJECT.MESSAGE,
      messageId: message.id,
      agentId,
      chatId: message.chatId,
      threadRoot: message.threadRoot,
      itemId,
      taskId: item?.taskId ?? null,
      title: item?.title ?? agent.title,
      authorUserId: message.userId,
      authorName: message.name ?? agent.title,
      preview: message.text.slice(0, LATER_BOUNDS.PREVIEW_CHARS),
      sentAt: message.createdAt,
    },
  };
}

export function laterSaved(
  { pool, createId, now }: LaterDrawing,
  { subject, remindAt }: LaterPutParams,
): Effect.Effect<LaterSaved> {
  return Effect.map(laterMessage(pool, subject), (message) => {
    const id = createId();
    const on = message === undefined ? undefined : savedOn(pool, subject, message);

    return {
      put: { id, subject, remindAt },
      drawn:
        on === undefined ? undefined : { id, ...on, savedAt: now(), remindAt, completedAt: null },
    };
  });
}

export function laterPut(
  pool: EntityPool,
  send: LaterSend<LaterPutParams, LaterWrittenView>,
): WriteDeclaration<LaterLiveRow, FieldChange<LaterLiveRow>, LaterSaved, LaterWrittenView> {
  return {
    kind: LATER_ROW,
    keys: ({ drawn }) => (drawn === undefined ? [] : [drawn.id]),
    change: ({ drawn }) => (drawn === undefined ? () => ({}) : { made: drawn }),
    send: ({ put, drawn }, sent) =>
      Effect.flatMap(
        send(put, sent.key),
        (
          answer,
        ): Effect.Effect<
          Written<FieldChange<LaterLiveRow>, LaterWrittenView> | Refused<LaterWrittenView>
        > => {
          if ("failure" in answer) return Effect.succeed({ refused: answer });
          const { item, txid } = answer;

          if (item.id === drawn?.id) {
            const landed = { made: item };

            return Effect.succeed({ answer, txid, standsAs: landed, taken: landed });
          }

          return Effect.as(pool.write(LATER_LANDED, answer), {
            answer,
            txid: undefined,
            settled: true as const,
          });
        },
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
