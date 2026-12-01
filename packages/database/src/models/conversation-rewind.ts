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
import { SqlClient, SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { conversations, messages, recordedSpokenLine, turns } from "../schemas/storage.js";
import { expireTurnApprovals } from "./agent-approvals.js";
import {
  DISPATCH_CLAIM,
  DispatchClaimHeld,
  dispatchClaimStands,
  waitingOutDispatchClaim,
} from "./dispatch-claim.js";
import { switchKeysAlone } from "./handed-switch.js";
import { deleteRewoundManagerChat } from "./manager-chat-messages.js";
import { settleKeptTurn } from "./turn-state.js";
import type { ConversationTarget } from "./writer.js";

/**
 * conversation-rewind.ts -- a coding agent's conversation cut back to just before one of the developer's lines.
 *
 * A rewind drops the line named and everything after it: the turn it
 * opened and every later turn, with every row they wrote, and every row no
 * turn owns from the line on, and, for a Manager, every message of its chat
 * those turns and lines carried (`manager-chat-messages.ts`). A cut at the
 * first line keeps the first turn's row, its rows gone and settled, since
 * an agent with no turn at all reads as one that never started. It counts the journal revision up and marks
 * the conversation rewound at it, so a reader holding an older cursor
 * reads the transcript afresh rather than joining what it holds, and
 * keeps the line's client id for the next launch of a Claude Code or
 * Codex runner to cut the harness's own session before, and clears what
 * that session's turns' messages handed it (`native_handed`), since the
 * cut may drop the turns that handed it, so the next message hands the
 * call's words and the task again. A line no turn
 * took yet never reached the harness's session, so a cut at one leaves a
 * cut still waiting for a launch as it stands, since that one is earlier.
 *
 * Only a line that opened its turn, or awaits one, can be cut at: a line
 * a turn under way took in after its first step sits inside that turn's
 * work, which no harness can cut through.
 */

/** Why a line cannot be cut at. */
export const REWIND_REFUSAL = {
  /** No developer's line of that id stands in the conversation. */
  NOT_FOUND: "not_found",
  /** The line was taken into a turn already under way, or shares its turn with an earlier line. */
  INSIDE_TURN: "inside_turn",
  /** A hand-over to the agent stayed under way for as long as the cut waits for it to end; nothing was cut. */
  BUSY: "busy",
} as const;

export type RewindRefusal = (typeof REWIND_REFUSAL)[keyof typeof REWIND_REFUSAL];

/** What a rewind cut: the line's client id and words' place, and the turns it dropped. */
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

/** The developer's lines a turn took, oldest first, which tells the line that opened it. */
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

/** The rows a cut drops: those of a dropped turn, and those no turn owns from the line on. */
function cutRows({ conversationId, seq, turnIds }: typeof CutRowsSchema.Type) {
  return and(
    eq(messages.conversationId, conversationId),
    or(
      and(isNull(messages.turnId), gte(messages.seq, seq)),
      turnIds.length === 0 ? sql`false` : inArray(messages.turnId, [...turnIds]),
    ),
  );
}

/** The developer's lines a cut drops, and the lines of a call it drops with the key each was recorded under. */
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

/**
 * What the cut drops deleted from the chat of the Manager standing on the
 * conversation, where one does: the messages sent in a dropped turn, a
 * person's on a dropped line, and a call's dropped lines. Note that it runs
 * before the turns go, because a message's turn is set null as its turn is
 * deleted, and it would then be found by nothing.
 */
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

/** The journal counted up and the conversation marked rewound at it, the harness's cut set unless the line was never heard and an earlier cut waits, what its turns' messages handed cleared, and a dropped turn the projection held let go. */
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
          // Note that a switch's own keys outlive the rewind, so no later rewind or fork reaches before the switch.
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

/** The place of one of the account's own conversation's messages, any sender's. */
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

/** The checkout the runner recorded before the turn one of the account's own lines opened, as the turn's row keeps it; none where the line awaits its turn or that turn recorded none. */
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

/** The first checkout a runner recorded before a later turn of the conversation than the one given, by the order the turns were queued in; none where no later turn recorded one. */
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

/** The developer's first line past a place in the conversation, where one stands, passing over a line said on a call that the agent never heard (`recordedSpokenLine`). */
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

/** A line of the same turn as another, read beside it. */
const turnMate = alias(messages, "turn_mate");

/** The first line past a place in the conversation that opened a turn, where one stands: a turn took it, not under way, and no earlier line of that turn's. */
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

/** Where a cut at the line named starts: its row and the instant the turns it drops were queued from; refused where it stands inside a turn. */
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

/**
 * Where the harness's session is cut for a cut at a line: before the line
 * where a turn took it; else before the next line a turn opened on, since
 * that turn goes with the cut, as it does past a line said on a call that
 * no turn took or a line withdrawn; else the line, unheard, for an earlier
 * cut to stand over.
 */
const harnessCut = (
  conversationId: string,
  line: { readonly seq: number; readonly clientId: string; readonly heard: boolean },
) =>
  Effect.gen(function* () {
    if (line.heard) return { clientId: line.clientId, heard: true };
    // Note that a line withdrawn or still queued may stand between, so the next opening line is looked for past them.
    const next = yield* findOpeningLineAfter({ conversationId, seq: line.seq });

    return Option.match(next, {
      onNone: () => ({ clientId: line.clientId, heard: false }),
      onSome: (after) => ({ clientId: after.clientId, heard: true }),
    });
  });

/** The cut, under the conversation's row lock and with no hand-over under way, answering what it cut or why it could not. */
const cut = (target: ConversationTarget, messageId: string, place: number) =>
  Effect.gen(function* () {
    const { conversationId } = target;
    const held = yield* lockConversation(target);

    if (Option.isNone(held)) return Result.fail(REWIND_REFUSAL.NOT_FOUND);

    // A hand-over under way ends first, so the line it hands is cut with the rest after the runtime heard it,
    // and the stop that follows the cut stops whatever it started (`coder-host/rewind.ts`).
    if (yield* dispatchClaimStands(conversationId, place)) return yield* new DispatchClaimHeld();
    const point = yield* cutPoint(conversationId, messageId);

    if (Result.isFailure(point)) return Result.fail(point.failure);
    const { seq, from } = point.success;
    const { clientId, heard } = yield* harnessCut(conversationId, point.success);
    const turnIds = (yield* findTurnsFrom({ conversationId, from })).map((turn) => turn.id);
    yield* deleteCutChat(target, { conversationId, seq, turnIds });
    yield* deleteMessagesFrom({ conversationId, seq, turnIds });
    // Note that a cut dropping every turn keeps the first one's row, its work gone and settled, because
    // an agent with no turn at all reads as one that never started, and fails past its grace.
    const [first, ...later] = turnIds;

    const keepsFirst =
      first !== undefined && (yield* findTurnBefore({ conversationId, from })).length === 0;

    const dropped = keepsFirst ? later : turnIds;

    if (keepsFirst) {
      yield* settleKeptTurn(conversationId, first);
      // The kept turn's asks expire with its work, since no runner holds them now; a dropped turn's go with its row.
      yield* expireTurnApprovals(conversationId, first, new Date(yield* Clock.currentTimeMillis));
    }

    if (dropped.length > 0) yield* deleteTurns({ conversationId, turnIds: dropped });
    // Note that a worker a dropped turn delegated is deleted with it, its own workers by the cascade.
    yield* deleteWorkersFrom({ conversationId, from });
    yield* markRewound({ conversationId, clientId, heard, turnIds });

    return Result.succeed<ConversationRewound>({ clientId, turnIds });
  });

/**
 * Cuts the conversation back to just before the developer's line named, as
 * above, in one transaction, once no hand-over to the agent is under way
 * (`dispatch-claim.ts`), waiting for one as long as a claim can stand, since
 * its caller has already stopped the agent for the cut; refused where the
 * account holds no such line, where the line sits inside a turn, or where
 * hand-overs kept the conversation claimed past that wait.
 */
export function rewindConversation(
  target: ConversationTarget,
  messageId: string,
): Effect.Effect<
  Result.Result<ConversationRewound, RewindRefusal>,
  StoreFailure,
  DatabaseServices
> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    waitingOutDispatchClaim(
      target.conversationId,
      (place) => client.withTransaction(cut(target, messageId, place)),
      DISPATCH_CLAIM.EXPIRY,
    ),
  ).pipe(
    Effect.catchTag("DispatchClaimHeld", () =>
      Effect.succeed(Result.fail<RewindRefusal>(REWIND_REFUSAL.BUSY)),
    ),
  );
}

/** The client id of the line a harness's session is still to be cut before, where a rewind left one; none otherwise. */
export function readNativeRewind(
  target: ConversationTarget,
): Effect.Effect<Option.Option<string>, StoreFailure, DatabaseServices> {
  return Effect.map(findNativeRewind(target), (row) =>
    Option.flatMap(row, ({ nativeRewind }) => Option.fromNullishOr(nativeRewind)),
  );
}

/**
 * Where a harness's session is cut as another agent forks it at one of the
 * conversation's messages, read without cutting anything: just before the
 * developer's first line past that message, where a turn took it as the
 * line that opened it, since the session holds everything up to that line
 * and nothing of the turn it opened; or, where no such line was heard, just
 * before the line a rewind still waits to cut, or nowhere, for a session
 * that ends at the message. Refused where the account holds no such
 * message, and where that line was taken into a turn under way, which no
 * harness can cut through, so the fork is replayed instead.
 */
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

    // Note that a line no turn took never reached the session, so it cuts nothing there.
    return Result.succeed(Option.getOrUndefined(yield* readNativeRewind(target)));
  });
}

/** Lets the harness's cut go once a launch has handed it over, unless a newer rewind replaced it meanwhile. */
export function clearNativeRewindHanded(
  conversationId: string,
  clientId: string,
): Effect.Effect<void, StoreFailure, DatabaseServices> {
  return clearNativeRewind({ conversationId, clientId });
}

/** The journal revision the conversation was last rewound at, which a cursor read before it is stale past; none for one never rewound. */
export function readRewoundRevision(
  target: ConversationTarget,
): Effect.Effect<number | undefined, StoreFailure, DatabaseServices> {
  return Effect.map(findRewoundRevision(target), (row) =>
    Option.getOrUndefined(
      Option.flatMap(row, ({ rewoundRevision }) => Option.fromNullishOr(rewoundRevision)),
    ),
  );
}

/**
 * The checkout as the agent's runner recorded it before the turn the line
 * named opened (`turns.snapshot_*`), which a rewind that restores the files
 * puts the checkout back to; none where the line awaits its turn, or its
 * turn's runner recorded none.
 */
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

/** The two checkouts a turn's changes stand between: the one its runner recorded before it, and the next one recorded, or null for the checkout as it stands. */
export interface TurnCheckoutRange {
  readonly from: string;
  readonly to: string | null;
}

/**
 * The checkouts the changes of the turn one of the account's own lines
 * opened stand between: the one its runner recorded before the turn, and the
 * first one recorded before a later turn, or none, where the checkout as it
 * stands is the other side. Note that a later turn that recorded no checkout
 * is passed over, as a turn that never started or whose snapshot missed, so
 * what such a turn changed reads as this one's. None where the line awaits
 * its turn or that turn recorded none.
 */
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

/**
 * Whether the conversation could be cut back to just before the line named,
 * read without cutting, so a caller stops nothing for a cut that would be
 * refused; the cut itself reads it again under its locks.
 */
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
