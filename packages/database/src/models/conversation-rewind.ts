import type { CheckoutRestoreSnapshot } from "@repo/features/checkout-restore";
import { MESSAGE_ROLE } from "@repo/wire";
import {
  and,
  asc,
  eq,
  exists,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  not,
  or,
  sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Clock, Effect, Option, Result, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { conversations, messages, recordedSpokenLine, turns } from "../schemas/storage.js";
import { expireTurnApprovals } from "./agent-approvals.js";
import { deletingAttachments } from "./attachment-blob-tombstones.js";
import { forgetConversationUsage } from "./conversation-usage.js";
import {
  DISPATCH_CLAIM,
  DispatchClaimHeld,
  dispatchClaimStands,
  waitingOutDispatchClaim,
} from "./dispatch-claim.js";
import { transactionArmingDueChecks } from "./due-checks.js";
import { switchKeysAlone } from "./handed-switch.js";
import { deleteRewoundManagerChat } from "./manager-chat-messages.js";
import { QUIET_TASK_SUBJECT, quietTaskChecksArmed } from "./task-stalls.js";
import { settleKeptTurn } from "./turn-state.js";
import type { ConversationTarget } from "./writer.js";

export const REWIND_REFUSAL = {
  NOT_FOUND: "not_found",
  INSIDE_TURN: "inside_turn",
  BUSY: "busy",
} as const;

export type RewindRefusal = (typeof REWIND_REFUSAL)[keyof typeof REWIND_REFUSAL];

export interface ConversationRewound {
  readonly clientId: string;
  readonly turnIds: readonly string[];
}

const lockConversation = SqlSchema.findOneOption({
  Request: Schema.Struct({ userId: Schema.String, conversationId: Schema.String }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ userId, conversationId }) =>
    Database.use((db) =>
      db
        .select({ id: conversations.id })
        .from(conversations)
        .where(and(eq(conversations.id, conversationId), eq(conversations.userId, userId)))
        .for("update"),
    ),
});

const findLine = SqlSchema.findOneOption({
  Request: Schema.Struct({ conversationId: Schema.String, messageId: Schema.String }),
  Result: Schema.Struct({
    seq: Schema.Number,
    clientId: Schema.String,
    turnId: Schema.NullOr(Schema.String),
    takenAfterStep: Schema.NullOr(Schema.Number),
    createdAt: Schema.Date,
  }),
  execute: ({ conversationId, messageId }) =>
    Database.use((db) =>
      db
        .select({
          seq: messages.seq,
          clientId: messages.clientId,
          turnId: messages.turnId,
          takenAfterStep: messages.takenAfterStep,
          createdAt: messages.createdAt,
        })
        .from(messages)
        .where(
          and(
            eq(messages.conversationId, conversationId),
            eq(messages.id, messageId),
            eq(messages.role, MESSAGE_ROLE.USER),
          ),
        ),
    ),
});

const findTurnLines = SqlSchema.findAll({
  Request: Schema.Struct({ conversationId: Schema.String, turnId: Schema.String }),
  Result: Schema.Struct({ seq: Schema.Number }),
  execute: ({ conversationId, turnId }) =>
    Database.use((db) =>
      db
        .select({ seq: messages.seq })
        .from(messages)
        .where(
          and(
            eq(messages.conversationId, conversationId),
            eq(messages.turnId, turnId),
            eq(messages.role, MESSAGE_ROLE.USER),
          ),
        )
        .orderBy(messages.seq),
    ),
});

const findTurnQueuedAt = SqlSchema.findOneOption({
  Request: Schema.Struct({ conversationId: Schema.String, turnId: Schema.String }),
  Result: Schema.Struct({ queuedAt: Schema.Date }),
  execute: ({ conversationId, turnId }) =>
    Database.use((db) =>
      db
        .select({ queuedAt: turns.queuedAt })
        .from(turns)
        .where(and(eq(turns.conversationId, conversationId), eq(turns.id, turnId))),
    ),
});

const findTurnsFrom = SqlSchema.findAll({
  Request: Schema.Struct({ conversationId: Schema.String, from: Schema.Date }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ conversationId, from }) =>
    Database.use((db) =>
      db
        .select({ id: turns.id })
        .from(turns)
        .where(and(eq(turns.conversationId, conversationId), gte(turns.queuedAt, from)))
        .orderBy(asc(turns.queuedAt), asc(turns.id)),
    ),
});

const findTurnBefore = SqlSchema.findAll({
  Request: Schema.Struct({ conversationId: Schema.String, from: Schema.Date }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ conversationId, from }) =>
    Database.use((db) =>
      db
        .select({ id: turns.id })
        .from(turns)
        .where(and(eq(turns.conversationId, conversationId), lt(turns.queuedAt, from)))
        .limit(1),
    ),
});

const CutRowsSchema = Schema.Struct({
  conversationId: Schema.String,
  seq: Schema.Number,
  turnIds: Schema.Array(Schema.String),
});

function cutRows({ conversationId, seq, turnIds }: typeof CutRowsSchema.Type) {
  return and(
    eq(messages.conversationId, conversationId),
    or(
      and(isNull(messages.turnId), gte(messages.seq, seq)),
      turnIds.length === 0 ? sql`false` : inArray(messages.turnId, [...turnIds]),
    ),
  );
}

const findCutLines = SqlSchema.findAll({
  Request: CutRowsSchema,
  Result: Schema.Struct({
    id: Schema.String,
    role: Schema.String,
    lineKey: Schema.NullOr(Schema.String),
  }),
  execute: (cut) =>
    Database.use((db) => {
      const lineKey = sql<string | null>`${messages.metadata} ->> 'line_key'`;

      return db
        .select({ id: messages.id, role: messages.role, lineKey })
        .from(messages)
        .where(and(cutRows(cut), or(eq(messages.role, MESSAGE_ROLE.USER), isNotNull(lineKey))));
    }),
});

const deleteMessagesFrom = SqlSchema.void({
  Request: CutRowsSchema,
  execute: (cut) => Database.use((db) => db.delete(messages).where(cutRows(cut))),
});

const deleteCutChat = (target: ConversationTarget, cut: typeof CutRowsSchema.Type) =>
  Effect.gen(function* () {
    const lines = yield* findCutLines(cut);

    yield* deleteRewoundManagerChat(target.userId, target.conversationId, {
      turnIds: cut.turnIds,
      lineIds: lines.flatMap((line) => (line.role === MESSAGE_ROLE.USER ? [line.id] : [])),
      lineKeys: lines.flatMap((line) => (line.lineKey === null ? [] : [line.lineKey])),
    });
  });

const deleteTurns = SqlSchema.void({
  Request: Schema.Struct({ conversationId: Schema.String, turnIds: Schema.Array(Schema.String) }),
  execute: ({ conversationId, turnIds }) =>
    Database.use((db) =>
      db
        .delete(turns)
        .where(and(eq(turns.conversationId, conversationId), inArray(turns.id, [...turnIds]))),
    ),
});

const markRewound = SqlSchema.void({
  Request: Schema.Struct({
    conversationId: Schema.String,
    clientId: Schema.String,
    heard: Schema.Boolean,
    turnIds: Schema.Array(Schema.String),
  }),
  execute: ({ conversationId, clientId, heard, turnIds }) =>
    Database.use((db) =>
      db
        .update(conversations)
        .set({
          journalRevision: sql`${conversations.journalRevision} + 1`,
          rewoundRevision: sql`${conversations.journalRevision} + 1`,
          nativeRewind: heard
            ? clientId
            : sql`coalesce(${conversations.nativeRewind}, ${clientId})`,
          nativeHanded: switchKeysAlone,
          nativeProjection:
            turnIds.length === 0
              ? sql`${conversations.nativeProjection}`
              : sql`case when ${conversations.nativeProjection}->'turn'->>'id' in (${sql.join(
                  turnIds.map((id) => sql`${id}`),
                  sql`, `,
                )}) then ${conversations.nativeProjection} - 'turn' else ${conversations.nativeProjection} end`,
        })
        .where(eq(conversations.id, conversationId)),
    ),
});

const deleteWorkersFrom = SqlSchema.void({
  Request: Schema.Struct({ conversationId: Schema.String, from: Schema.Date }),
  execute: ({ conversationId, from }) =>
    Database.use((db) =>
      db
        .delete(conversations)
        .where(
          and(
            eq(conversations.parentConversationId, conversationId),
            gte(conversations.createdAt, from),
          ),
        ),
    ),
});

const clearNativeRewind = SqlSchema.void({
  Request: Schema.Struct({ conversationId: Schema.String, clientId: Schema.String }),
  execute: ({ conversationId, clientId }) =>
    Database.use((db) =>
      db
        .update(conversations)
        .set({ nativeRewind: null })
        .where(and(eq(conversations.id, conversationId), eq(conversations.nativeRewind, clientId))),
    ),
});

const findRewoundRevision = SqlSchema.findOneOption({
  Request: Schema.Struct({ userId: Schema.String, conversationId: Schema.String }),
  Result: Schema.Struct({ rewoundRevision: Schema.NullOr(Schema.Number) }),
  execute: ({ userId, conversationId }) =>
    Database.use((db) =>
      db
        .select({ rewoundRevision: conversations.rewoundRevision })
        .from(conversations)
        .where(and(eq(conversations.id, conversationId), eq(conversations.userId, userId))),
    ),
});

const findNativeRewind = SqlSchema.findOneOption({
  Request: Schema.Struct({ userId: Schema.String, conversationId: Schema.String }),
  Result: Schema.Struct({ nativeRewind: Schema.NullOr(Schema.String) }),
  execute: ({ userId, conversationId }) =>
    Database.use((db) =>
      db
        .select({ nativeRewind: conversations.nativeRewind })
        .from(conversations)
        .where(and(eq(conversations.id, conversationId), eq(conversations.userId, userId))),
    ),
});

const findMessageSeq = SqlSchema.findOneOption({
  Request: Schema.Struct({
    userId: Schema.String,
    conversationId: Schema.String,
    messageId: Schema.String,
  }),
  Result: Schema.Struct({ seq: Schema.Number }),
  execute: ({ userId, conversationId, messageId }) =>
    Database.use((db) =>
      db
        .select({ seq: messages.seq })
        .from(messages)
        .innerJoin(conversations, eq(conversations.id, messages.conversationId))
        .where(
          and(
            eq(conversations.id, conversationId),
            eq(conversations.userId, userId),
            eq(messages.id, messageId),
          ),
        ),
    ),
});

const findLineSnapshot = SqlSchema.findOneOption({
  Request: Schema.Struct({
    userId: Schema.String,
    conversationId: Schema.String,
    messageId: Schema.String,
  }),
  Result: Schema.Struct({
    turnId: Schema.String,
    queuedAt: Schema.Date,
    commit: Schema.NullOr(Schema.String),
    head: Schema.NullOr(Schema.String),
    branch: Schema.NullOr(Schema.String),
  }),
  execute: ({ userId, conversationId, messageId }) =>
    Database.use((db) =>
      db
        .select({
          turnId: turns.id,
          queuedAt: turns.queuedAt,
          commit: turns.snapshotCommit,
          head: turns.snapshotHead,
          branch: turns.snapshotBranch,
        })
        .from(messages)
        .innerJoin(turns, eq(turns.id, messages.turnId))
        .where(
          and(
            eq(messages.conversationId, conversationId),
            eq(messages.userId, userId),
            eq(messages.id, messageId),
            eq(messages.role, MESSAGE_ROLE.USER),
          ),
        ),
    ),
});

const findNextSnapshot = SqlSchema.findOneOption({
  Request: Schema.Struct({
    conversationId: Schema.String,
    turnId: Schema.String,
    queuedAt: Schema.Date,
  }),
  Result: Schema.Struct({ commit: Schema.String }),
  execute: ({ conversationId, turnId, queuedAt }) =>
    Database.use((db) =>
      db
        .select({ commit: sql<string>`${turns.snapshotCommit}` })
        .from(turns)
        .where(
          and(
            eq(turns.conversationId, conversationId),
            isNotNull(turns.snapshotCommit),
            or(
              gt(turns.queuedAt, queuedAt),
              and(eq(turns.queuedAt, queuedAt), gt(turns.id, turnId)),
            ),
          ),
        )
        .orderBy(asc(turns.queuedAt), asc(turns.id))
        .limit(1),
    ),
});

const findLineAfter = SqlSchema.findOneOption({
  Request: Schema.Struct({ conversationId: Schema.String, seq: Schema.Number }),
  Result: Schema.Struct({
    seq: Schema.Number,
    clientId: Schema.String,
    turnId: Schema.NullOr(Schema.String),
    takenAfterStep: Schema.NullOr(Schema.Number),
  }),
  execute: ({ conversationId, seq }) =>
    Database.use((db) =>
      db
        .select({
          seq: messages.seq,
          clientId: messages.clientId,
          turnId: messages.turnId,
          takenAfterStep: messages.takenAfterStep,
        })
        .from(messages)
        .where(
          and(
            eq(messages.conversationId, conversationId),
            eq(messages.role, MESSAGE_ROLE.USER),
            gt(messages.seq, seq),
            not(recordedSpokenLine(messages)),
          ),
        )
        .orderBy(asc(messages.seq))
        .limit(1),
    ),
});

const turnMate = alias(messages, "turn_mate");

const findOpeningLineAfter = SqlSchema.findOneOption({
  Request: Schema.Struct({ conversationId: Schema.String, seq: Schema.Number }),
  Result: Schema.Struct({ clientId: Schema.String }),
  execute: ({ conversationId, seq }) =>
    Database.use((db) =>
      db
        .select({ clientId: messages.clientId })
        .from(messages)
        .where(
          and(
            eq(messages.conversationId, conversationId),
            eq(messages.role, MESSAGE_ROLE.USER),
            gt(messages.seq, seq),
            isNotNull(messages.turnId),
            isNull(messages.takenAfterStep),
            not(
              exists(
                db
                  .select({ seq: turnMate.seq })
                  .from(turnMate)
                  .where(
                    and(
                      eq(turnMate.conversationId, conversationId),
                      eq(turnMate.turnId, messages.turnId),
                      eq(turnMate.role, MESSAGE_ROLE.USER),
                      lt(turnMate.seq, messages.seq),
                    ),
                  ),
              ),
            ),
          ),
        )
        .orderBy(asc(messages.seq))
        .limit(1),
    ),
});

const cutPoint = (conversationId: string, messageId: string) =>
  Effect.gen(function* () {
    const line = yield* findLine({ conversationId, messageId });

    if (Option.isNone(line)) return Result.fail(REWIND_REFUSAL.NOT_FOUND);
    const { seq, clientId, turnId, takenAfterStep, createdAt } = line.value;

    if (takenAfterStep !== null) return Result.fail(REWIND_REFUSAL.INSIDE_TURN);
    let from = createdAt;

    if (turnId !== null) {
      const [opening] = yield* findTurnLines({ conversationId, turnId });

      if (opening !== undefined && opening.seq !== seq) {
        return Result.fail(REWIND_REFUSAL.INSIDE_TURN);
      }

      const turn = yield* findTurnQueuedAt({ conversationId, turnId });

      if (Option.isSome(turn)) from = turn.value.queuedAt;
    }

    return Result.succeed({ seq, clientId, heard: turnId !== null, from });
  });

const harnessCut = (
  conversationId: string,
  line: { readonly seq: number; readonly clientId: string; readonly heard: boolean },
) =>
  Effect.gen(function* () {
    if (line.heard) return { clientId: line.clientId, heard: true };
    const next = yield* findOpeningLineAfter({ conversationId, seq: line.seq });

    return Option.match(next, {
      onNone: () => ({ clientId: line.clientId, heard: false }),
      onSome: (after) => ({ clientId: after.clientId, heard: true }),
    });
  });

const cut = (target: ConversationTarget, messageId: string, place: number) =>
  Effect.gen(function* () {
    const { conversationId } = target;
    const held = yield* lockConversation(target);

    if (Option.isNone(held)) return Result.fail(REWIND_REFUSAL.NOT_FOUND);

    if (yield* dispatchClaimStands(conversationId, place)) return yield* new DispatchClaimHeld();
    const point = yield* cutPoint(conversationId, messageId);

    if (Result.isFailure(point)) return Result.fail(point.failure);
    const { seq, from } = point.success;
    const { clientId, heard } = yield* harnessCut(conversationId, point.success);
    const turnIds = (yield* findTurnsFrom({ conversationId, from })).map((turn) => turn.id);
    yield* deleteCutChat(target, { conversationId, seq, turnIds });
    yield* deleteMessagesFrom({ conversationId, seq, turnIds });
    const [first, ...later] = turnIds;

    const keepsFirst =
      first !== undefined && (yield* findTurnBefore({ conversationId, from })).length === 0;

    const dropped = keepsFirst ? later : turnIds;

    if (keepsFirst) {
      yield* settleKeptTurn(conversationId, first);
      yield* expireTurnApprovals(conversationId, first, new Date(yield* Clock.currentTimeMillis));
    }

    if (dropped.length > 0) yield* deleteTurns({ conversationId, turnIds: dropped });

    if (turnIds.length > 0) {
      yield* quietTaskChecksArmed(QUIET_TASK_SUBJECT.CONVERSATION, conversationId);
    }

    yield* deletingAttachments(deleteWorkersFrom({ conversationId, from }));
    yield* markRewound({ conversationId, clientId, heard, turnIds });
    yield* forgetConversationUsage(conversationId);

    return Result.succeed<ConversationRewound>({ clientId, turnIds });
  });

export function rewindConversation(
  target: ConversationTarget,
  messageId: string,
): Effect.Effect<
  Result.Result<ConversationRewound, RewindRefusal>,
  StoreFailure,
  DatabaseServices
> {
  return waitingOutDispatchClaim(
    target.conversationId,
    (place) => transactionArmingDueChecks(cut(target, messageId, place)),
    DISPATCH_CLAIM.EXPIRY,
  ).pipe(
    Effect.catchTag("DispatchClaimHeld", () =>
      Effect.succeed(Result.fail<RewindRefusal>(REWIND_REFUSAL.BUSY)),
    ),
  );
}

export function readNativeRewind(
  target: ConversationTarget,
): Effect.Effect<Option.Option<string>, StoreFailure, DatabaseServices> {
  return Effect.map(findNativeRewind(target), (row) =>
    Option.flatMap(row, ({ nativeRewind }) => Option.fromNullishOr(nativeRewind)),
  );
}

export function readForkCut(
  target: ConversationTarget,
  messageId: string,
): Effect.Effect<Result.Result<string | undefined, RewindRefusal>, StoreFailure, DatabaseServices> {
  return Effect.gen(function* () {
    const { conversationId } = target;
    const message = yield* findMessageSeq({ ...target, messageId });

    if (Option.isNone(message)) return Result.fail(REWIND_REFUSAL.NOT_FOUND);
    const next = yield* findLineAfter({ conversationId, seq: message.value.seq });

    if (Option.isSome(next) && next.value.turnId !== null) {
      const { seq, clientId, turnId, takenAfterStep } = next.value;

      if (takenAfterStep !== null) return Result.fail(REWIND_REFUSAL.INSIDE_TURN);
      const [opening] = yield* findTurnLines({ conversationId, turnId });

      return opening === undefined || opening.seq === seq
        ? Result.succeed(clientId)
        : Result.fail(REWIND_REFUSAL.INSIDE_TURN);
    }

    return Result.succeed(Option.getOrUndefined(yield* readNativeRewind(target)));
  });
}

export function clearNativeRewindHanded(
  conversationId: string,
  clientId: string,
): Effect.Effect<void, StoreFailure, DatabaseServices> {
  return clearNativeRewind({ conversationId, clientId });
}

export function readRewoundRevision(
  target: ConversationTarget,
): Effect.Effect<number | undefined, StoreFailure, DatabaseServices> {
  return Effect.map(findRewoundRevision(target), (row) =>
    Option.getOrUndefined(
      Option.flatMap(row, ({ rewoundRevision }) => Option.fromNullishOr(rewoundRevision)),
    ),
  );
}

export function readRewindSnapshot(
  target: ConversationTarget,
  messageId: string,
): Effect.Effect<Option.Option<CheckoutRestoreSnapshot>, StoreFailure, DatabaseServices> {
  return Effect.map(findLineSnapshot({ ...target, messageId }), (found) =>
    Option.flatMap(found, (row) =>
      row.commit === null
        ? Option.none()
        : Option.some({ commit: row.commit, head: row.head, branch: row.branch }),
    ),
  );
}

export interface TurnCheckoutRange {
  readonly from: string;
  readonly to: string | null;
}

export function readTurnCheckoutRange(
  target: ConversationTarget,
  messageId: string,
): Effect.Effect<Option.Option<TurnCheckoutRange>, StoreFailure, DatabaseServices> {
  return Effect.gen(function* () {
    const line = yield* findLineSnapshot({ ...target, messageId });

    if (Option.isNone(line) || line.value.commit === null) return Option.none();

    const next = yield* findNextSnapshot({
      conversationId: target.conversationId,
      turnId: line.value.turnId,
      queuedAt: line.value.queuedAt,
    });

    return Option.some({
      from: line.value.commit,
      to: Option.isSome(next) ? next.value.commit : null,
    });
  });
}

export function readRewindable(
  target: ConversationTarget,
  messageId: string,
): Effect.Effect<Result.Result<void, RewindRefusal>, StoreFailure, DatabaseServices> {
  return Effect.gen(function* () {
    const standing = yield* findRewoundRevision(target);

    if (Option.isNone(standing)) return Result.fail(REWIND_REFUSAL.NOT_FOUND);

    return Result.map(yield* cutPoint(target.conversationId, messageId), () => undefined);
  });
}
