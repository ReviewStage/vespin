import { randomUUID } from "node:crypto";
import { HOSTED_API_ERROR, type HostedApiError } from "@repo/features";
import { BOOT_HOLD, BOOT_PHASE, type BootPhase, bootHold } from "@repo/features/agent-boot";
import { AGENT_QUEUE_BOUNDS, QUEUE_PAUSE, type QueuePause } from "@repo/features/agent-queue-wire";
import { AGENT_ATTACHMENT_TYPE, type AgentAttachment } from "@repo/features/agent-wire";
import { and, asc, count, eq, exists, isNotNull, isNull, lte, max, or, sql } from "drizzle-orm";
import { DateTime, Effect, Option, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { agentTable } from "../schemas/agent.js";
import { agentBootTable } from "../schemas/agent-boot.js";
import { agentQueue, queuedMessage } from "../schemas/agent-queue.js";
import type { HandedFile } from "./attached-file-parts.js";
import { StoredAttachmentSchema } from "./attachment-body.js";
import { agentReachableBy } from "./workspace-store.js";
import type { AwaitingLineMetadata, LineSender } from "./writer.js";

type AgentQueueEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

const QueuedFileSchema = Schema.Struct({
  name: Schema.String,
  mediaType: Schema.Literals(Object.values(AGENT_ATTACHMENT_TYPE)),
  data: Schema.String,
  id: Schema.String,
  kept: Schema.optionalKey(
    Schema.Struct({
      id: Schema.String,
      width: Schema.optionalKey(Schema.Int),
      height: Schema.optionalKey(Schema.Int),
    }),
  ),
  stored: Schema.optionalKey(StoredAttachmentSchema),
});

const QueuedRowSchema = Schema.Struct({
  id: Schema.String,
  userId: Schema.String,
  text: Schema.String,
  attachments: Schema.NullOr(Schema.Array(Schema.Unknown)),
  editing: Schema.Boolean,
  claimedAt: Schema.NullOr(Schema.Date),
  sendKey: Schema.NullOr(Schema.String),
  line: Schema.NullOr(Schema.Unknown),
});

const ROW_COLUMNS = {
  id: queuedMessage.id,
  userId: queuedMessage.userId,
  text: queuedMessage.text,
  attachments: queuedMessage.attachments,
  editing: queuedMessage.editing,
  claimedAt: queuedMessage.claimedAt,
  sendKey: queuedMessage.sendKey,
  line: queuedMessage.line,
};

type QueuedFile = typeof QueuedFileSchema.Type;

export interface QueuedLine {
  readonly sender: LineSender;
  readonly metadata?: AwaitingLineMetadata | undefined;
  readonly serverWords?: string | undefined;
  readonly mentionWords?: string | undefined;
  readonly adopts?: readonly string[] | undefined;
  readonly chat?:
    | {
        readonly id: string;
        readonly threadRoot: string | null;
        readonly text?: string | undefined;
        readonly inboxMessageId?: string | undefined;
      }
    | undefined;
}

export interface QueuedMessageRow {
  readonly id: string;
  readonly userId: string;
  readonly text: string;
  readonly attachments: readonly QueuedFile[];
  readonly editing: boolean;
  readonly claimedAt: Date | undefined;
  readonly sendKey: string | undefined;
  readonly line: QueuedLine | undefined;
}

interface QueuePauseRow {
  readonly because: QueuePause;
  readonly refusal: HostedApiError | undefined;
}

export interface AgentQueueRead {
  readonly messages: readonly QueuedMessageRow[];
  readonly paused: QueuePauseRow | undefined;
  readonly revision: number;
}

export const QUEUE_OUTCOME = {
  QUEUED: "queued",
  REPEATED: "repeated",
  FULL: "full",
} as const;

export type QueueOutcome = (typeof QUEUE_OUTCOME)[keyof typeof QUEUE_OUTCOME];

const PAUSES: readonly QueuePause[] = Object.values(QUEUE_PAUSE);

function messageOf(row: typeof QueuedRowSchema.Type): QueuedMessageRow {
  // SAFETY: the column is written only by `filesColumn`, from a queue change's files, which their schema read.
  const attachments = (row.attachments ?? []) as readonly QueuedFile[];

  return {
    ...row,
    attachments,
    claimedAt: row.claimedAt ?? undefined,
    sendKey: row.sendKey ?? undefined,
    // SAFETY: the column is written only by `queueWhileBooting` and a queued message spoken on a call, from their own lines.
    line: (row.line ?? undefined) as QueuedLine | undefined,
  };
}

function unclaimedAt(now: Date) {
  return or(
    isNull(queuedMessage.claimedAt),
    lte(queuedMessage.claimedAt, new Date(now.getTime() - AGENT_QUEUE_BOUNDS.CLAIM_MS)),
  );
}

const findReached = SqlSchema.findAll({
  Request: Schema.Struct({ userId: Schema.String, agentId: Schema.String }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ userId, agentId }) =>
    Database.use((db) =>
      db
        .select({ id: agentTable.id })
        .from(agentTable)
        .where(and(eq(agentTable.id, agentId), agentReachableBy(userId))),
    ),
});

const findMessages = SqlSchema.findAll({
  Request: Schema.Struct({ agentId: Schema.String }),
  Result: QueuedRowSchema,
  execute: ({ agentId }) =>
    Database.use((db) =>
      db
        .select(ROW_COLUMNS)
        .from(queuedMessage)
        .where(eq(queuedMessage.agentId, agentId))
        .orderBy(asc(queuedMessage.position), asc(queuedMessage.createdAt)),
    ),
});

const findQueueRow = SqlSchema.findAll({
  Request: Schema.Struct({ agentId: Schema.String }),
  Result: Schema.Struct({
    revision: Schema.Number,
    pausedBecause: Schema.NullOr(Schema.Literals(PAUSES)),
    pausedRefusal: Schema.NullOr(Schema.String),
  }),
  execute: ({ agentId }) =>
    Database.use((db) =>
      db
        .select({
          revision: agentQueue.revision,
          pausedBecause: agentQueue.pausedBecause,
          pausedRefusal: agentQueue.pausedRefusal,
        })
        .from(agentQueue)
        .where(eq(agentQueue.agentId, agentId)),
    ),
});

const findTail = SqlSchema.findAll({
  Request: Schema.Struct({ agentId: Schema.String }),
  Result: Schema.Struct({ size: Schema.Number, last: Schema.NullOr(Schema.Number) }),
  execute: ({ agentId }) =>
    Database.use((db) =>
      db
        .select({ size: count(), last: max(queuedMessage.position) })
        .from(queuedMessage)
        .where(eq(queuedMessage.agentId, agentId)),
    ),
});

const insertMessage = SqlSchema.findAll({
  Request: Schema.Struct({
    agentId: Schema.String,
    userId: Schema.String,
    position: Schema.Number,
    id: Schema.String,
    text: Schema.String,
    attachments: Schema.NullOr(Schema.Array(QueuedFileSchema)),
    sendKey: Schema.NullOr(Schema.String),
    line: Schema.NullOr(Schema.Unknown),
    now: Schema.Date,
  }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ attachments, now, ...row }) =>
    Database.use((db) =>
      db
        .insert(queuedMessage)
        .values({
          ...row,
          attachments,
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoNothing()
        .returning({ id: queuedMessage.id }),
    ),
});

const findBootPhase = SqlSchema.findAll({
  Request: Schema.Struct({ agentId: Schema.String }),
  Result: Schema.Struct({ phase: Schema.Literals(Object.values(BOOT_PHASE)) }),
  execute: ({ agentId }) =>
    Database.use((db) =>
      db
        .select({ phase: agentBootTable.phase })
        .from(agentBootTable)
        .where(eq(agentBootTable.agentId, agentId)),
    ),
});

const withoutAdoptedLines = () => sql`${queuedMessage.line} - 'adopts'`;

const updateEdit = SqlSchema.findAll({
  Request: Schema.Struct({
    agentId: Schema.String,
    messageId: Schema.String,
    text: Schema.String,
    attachments: Schema.NullOr(Schema.Array(QueuedFileSchema)),
    now: Schema.Date,
  }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ agentId, messageId, text, attachments, now }) =>
    Database.use((db) =>
      db
        .update(queuedMessage)
        .set({
          text,
          attachments,
          line: withoutAdoptedLines(),
          editing: false,
          updatedAt: now,
        })
        .where(
          and(
            eq(queuedMessage.agentId, agentId),
            eq(queuedMessage.id, messageId),
            unclaimedAt(now),
          ),
        )
        .returning({ id: queuedMessage.id }),
    ),
});

const updateHold = SqlSchema.findAll({
  Request: Schema.Struct({
    agentId: Schema.String,
    messageId: Schema.String,
    editing: Schema.Boolean,
    now: Schema.Date,
  }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ agentId, messageId, editing, now }) =>
    Database.use((db) =>
      db
        .update(queuedMessage)
        .set({ editing, updatedAt: now })
        .where(
          and(
            eq(queuedMessage.agentId, agentId),
            eq(queuedMessage.id, messageId),
            unclaimedAt(now),
          ),
        )
        .returning({ id: queuedMessage.id }),
    ),
});

const updateClaim = SqlSchema.findAll({
  Request: Schema.Struct({
    agentId: Schema.String,
    messageId: Schema.String,
    edit: Schema.NullOr(
      Schema.Struct({
        text: Schema.String,
        attachments: Schema.NullOr(Schema.Array(QueuedFileSchema)),
      }),
    ),
    now: Schema.Date,
  }),
  Result: QueuedRowSchema,
  execute: ({ agentId, messageId, edit, now }) =>
    Database.use((db) =>
      db
        .update(queuedMessage)
        .set({
          claimedAt: now,
          editing: false,
          updatedAt: now,
          ...(edit === null
            ? undefined
            : {
                text: edit.text,
                attachments: edit.attachments,
                line: withoutAdoptedLines(),
              }),
        })
        .where(
          and(
            eq(queuedMessage.agentId, agentId),
            eq(queuedMessage.id, messageId),
            unclaimedAt(now),
          ),
        )
        .returning(ROW_COLUMNS),
    ),
});

const updateRelease = SqlSchema.findAll({
  Request: Schema.Struct({
    agentId: Schema.String,
    messageId: Schema.String,
    claimedAt: Schema.Date,
    now: Schema.Date,
  }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ agentId, messageId, claimedAt, now }) =>
    Database.use((db) =>
      db
        .update(queuedMessage)
        .set({ claimedAt: null, updatedAt: now })
        .where(
          and(
            eq(queuedMessage.agentId, agentId),
            eq(queuedMessage.id, messageId),
            eq(queuedMessage.claimedAt, claimedAt),
          ),
        )
        .returning({ id: queuedMessage.id }),
    ),
});

const updatePosition = SqlSchema.void({
  Request: Schema.Struct({
    agentId: Schema.String,
    messageId: Schema.String,
    position: Schema.Number,
    now: Schema.Date,
  }),
  execute: ({ agentId, messageId, position, now }) =>
    Database.use((db) =>
      db
        .update(queuedMessage)
        .set({ position, updatedAt: now })
        .where(
          and(
            eq(queuedMessage.agentId, agentId),
            eq(queuedMessage.id, messageId),
            sql`${queuedMessage.position} is distinct from ${position}`,
          ),
        ),
    ),
});

const deleteMessage = SqlSchema.findAll({
  Request: Schema.Struct({
    agentId: Schema.String,
    messageId: Schema.String,
    unclaimedAt: Schema.NullOr(Schema.Date),
    claimedAt: Schema.NullOr(Schema.Date),
  }),
  Result: QueuedRowSchema,
  execute: ({ agentId, messageId, unclaimedAt: now, claimedAt }) =>
    Database.use((db) =>
      db
        .delete(queuedMessage)
        .where(
          and(
            eq(queuedMessage.agentId, agentId),
            eq(queuedMessage.id, messageId),
            now === null ? undefined : unclaimedAt(now),
            claimedAt === null ? undefined : eq(queuedMessage.claimedAt, claimedAt),
          ),
        )
        .returning(ROW_COLUMNS),
    ),
});

const findFileHolder = SqlSchema.findAll({
  Request: Schema.Struct({ agentId: Schema.String, fileId: Schema.String }),
  Result: Schema.Struct({ attachments: Schema.NullOr(Schema.Array(Schema.Unknown)) }),
  execute: ({ agentId, fileId }) =>
    Database.use((db) =>
      db
        .select({ attachments: queuedMessage.attachments })
        .from(queuedMessage)
        .where(
          and(
            eq(queuedMessage.agentId, agentId),
            sql`${queuedMessage.attachments} @> ${JSON.stringify([{ id: fileId }])}::jsonb`,
          ),
        )
        .limit(1),
    ),
});

const deletePauseIfEmpty = SqlSchema.void({
  Request: Schema.Struct({ agentId: Schema.String }),
  execute: ({ agentId }) =>
    Database.use((db) =>
      db
        .update(agentQueue)
        .set({ pausedBecause: null, pausedRefusal: null })
        .where(
          and(
            eq(agentQueue.agentId, agentId),
            sql`not ${exists(
              db
                .select({ id: queuedMessage.id })
                .from(queuedMessage)
                .where(eq(queuedMessage.agentId, agentId)),
            )}`,
          ),
        ),
    ),
});

const deletePause = SqlSchema.findAll({
  Request: Schema.Struct({ agentId: Schema.String }),
  Result: Schema.Struct({ agentId: Schema.String }),
  execute: ({ agentId }) =>
    Database.use((db) =>
      db
        .update(agentQueue)
        .set({ pausedBecause: null, pausedRefusal: null })
        .where(and(eq(agentQueue.agentId, agentId), isNotNull(agentQueue.pausedBecause)))
        .returning({ agentId: agentQueue.agentId }),
    ),
});

const insertPause = SqlSchema.findAll({
  Request: Schema.Struct({
    agentId: Schema.String,
    because: Schema.Literals(PAUSES),
    refusal: Schema.NullOr(Schema.Literals(Object.values(HOSTED_API_ERROR))),
  }),
  Result: Schema.Struct({ agentId: Schema.String }),
  execute: ({ agentId, because, refusal }) =>
    Database.use((db) =>
      db
        .update(agentQueue)
        .set({ pausedBecause: because, pausedRefusal: refusal })
        .where(
          and(
            eq(agentQueue.agentId, agentId),
            isNull(agentQueue.pausedBecause),
            exists(
              db
                .select({ id: queuedMessage.id })
                .from(queuedMessage)
                .where(eq(queuedMessage.agentId, agentId)),
            ),
          ),
        )
        .returning({ agentId: agentQueue.agentId }),
    ),
});

const bumpRevision = SqlSchema.void({
  Request: Schema.Struct({ agentId: Schema.String }),
  execute: ({ agentId }) =>
    Database.use((db) =>
      db
        .insert(agentQueue)
        .values({ agentId, revision: 1 })
        .onConflictDoUpdate({
          target: agentQueue.agentId,
          set: { revision: sql`${agentQueue.revision} + 1` },
        }),
    ),
});

function reaches(userId: string, agentId: string): AgentQueueEffect<boolean> {
  return Effect.map(findReached({ userId, agentId }), (rows) => rows.length > 0);
}

export function agentQueueNow(agentId: string): AgentQueueEffect<AgentQueueRead> {
  return Effect.gen(function* () {
    const [row] = yield* findQueueRow({ agentId });
    const rows = yield* findMessages({ agentId });

    return {
      messages: rows.map(messageOf),
      paused:
        row?.pausedBecause === null || row === undefined
          ? undefined
          : {
              because: row.pausedBecause,
              // SAFETY: the column is written only from a hosted refusal's word for itself.
              refusal: (row.pausedRefusal ?? undefined) as HostedApiError | undefined,
            },
      revision: row?.revision ?? 0,
    };
  });
}

export function underAgentQueueLock<A>(
  agentId: string,
  body: AgentQueueEffect<A>,
  changed: (answer: A) => boolean,
): AgentQueueEffect<A> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        yield* client`select pg_advisory_xact_lock(hashtextextended(${agentId}, 7))`;
        const answer = yield* body;

        if (changed(answer)) yield* bumpRevision({ agentId });

        return answer;
      }),
    ),
  );
}

const changedSome = (answer: Option.Option<boolean>) => Option.getOrElse(answer, () => false);

export function readQueuedFile(
  agentId: string,
  fileId: string,
): AgentQueueEffect<Option.Option<AgentAttachment>> {
  return Effect.map(findFileHolder({ agentId, fileId }), ([holder]) => {
    // SAFETY: the column is written only by `filesColumn`, from a queue change's files, which their schema read.
    const files = (holder?.attachments ?? []) as readonly QueuedFile[];
    const file = files.find((each) => each.id === fileId);

    return file === undefined
      ? Option.none()
      : Option.some({ name: file.name, mediaType: file.mediaType, data: file.data });
  });
}

export function readAgentQueue(
  userId: string,
  agentId: string,
): AgentQueueEffect<Option.Option<AgentQueueRead>> {
  return Effect.gen(function* () {
    if (!(yield* reaches(userId, agentId))) return Option.none();

    return Option.some(yield* agentQueueNow(agentId));
  });
}

export function queueAgentMessage(
  userId: string,
  agentId: string,
  message: {
    readonly id: string;
    readonly text: string;
    readonly attachments?: readonly HandedFile[] | undefined;
    readonly line?: QueuedLine | undefined;
  },
): AgentQueueEffect<Option.Option<QueueOutcome>> {
  let inserted = false;

  return underAgentQueueLock(
    agentId,
    Effect.gen(function* () {
      if (!(yield* reaches(userId, agentId))) return Option.none();

      const queued = yield* queueLineInLock(agentId, userId, {
        ...message,
        sendKey: undefined,
        line: message.line,
      });

      inserted = queued.inserted;

      return Option.some(queued.outcome);
    }),
    () => inserted,
  );
}

function bootPhaseInLock(agentId: string): AgentQueueEffect<BootPhase | undefined> {
  return Effect.map(findBootPhase({ agentId }), ([row]) => row?.phase);
}

export function queueLineInLock(
  agentId: string,
  userId: string,
  message: {
    readonly id: string;
    readonly sendKey: string | undefined;
    readonly text: string;
    readonly attachments?: readonly HandedFile[] | undefined;
    readonly line: QueuedLine | undefined;
  },
): AgentQueueEffect<{ readonly outcome: QueueOutcome; readonly inserted: boolean }> {
  return Effect.gen(function* () {
    const [tail] = yield* findTail({ agentId });

    if ((tail?.size ?? 0) >= AGENT_QUEUE_BOUNDS.MAX_MESSAGES) {
      return { outcome: QUEUE_OUTCOME.FULL, inserted: false };
    }

    const rows = yield* insertMessage({
      agentId,
      userId,
      position: (tail?.last ?? -1) + 1,
      id: message.id,
      text: message.text,
      attachments: filesColumn(message.attachments ?? []),
      sendKey: message.sendKey ?? null,
      line: message.line ?? null,
      now: yield* DateTime.nowAsDate,
    });

    const inserted = rows.length > 0;

    return { outcome: inserted ? QUEUE_OUTCOME.QUEUED : QUEUE_OUTCOME.REPEATED, inserted };
  });
}

const findSendKeyHolder = SqlSchema.findOneOption({
  Request: Schema.Struct({ agentId: Schema.String, sendKey: Schema.String }),
  Result: Schema.Struct({ userId: Schema.String, chatId: Schema.NullOr(Schema.String) }),
  execute: ({ agentId, sendKey }) =>
    Database.use((db) =>
      db
        .select({
          userId: queuedMessage.userId,
          chatId: sql<string | null>`${queuedMessage.line} -> 'chat' ->> 'id'`,
        })
        .from(queuedMessage)
        .where(and(eq(queuedMessage.agentId, agentId), eq(queuedMessage.sendKey, sendKey))),
    ),
});

export function readQueuedSendKeyHolder(
  agentId: string,
  sendKey: string,
): AgentQueueEffect<Option.Option<{ readonly userId: string; readonly chatId: string | null }>> {
  return findSendKeyHolder({ agentId, sendKey });
}

export function queueWhileBooting(
  agentId: string,
  userId: string,
  message: {
    readonly id: string;
    readonly sendKey: string;
    readonly text: string;
    readonly attachments?: readonly HandedFile[] | undefined;
    readonly line: QueuedLine;
  },
): AgentQueueEffect<Option.Option<QueueOutcome>> {
  let inserted = false;

  return underAgentQueueLock(
    agentId,
    Effect.gen(function* () {
      const phase = yield* bootPhaseInLock(agentId);

      if (bootHold(phase) === BOOT_HOLD.NONE) return Option.none();
      const queued = yield* queueLineInLock(agentId, userId, message);
      inserted = queued.inserted;

      if (inserted && phase === BOOT_PHASE.FAILED) {
        yield* bumpRevision({ agentId });
        yield* pauseInLock(agentId, QUEUE_PAUSE.BOOT_FAILED);
      }

      return Option.some(queued.outcome);
    }),
    () => inserted,
  );
}

export function queueSentLine(
  agentId: string,
  userId: string,
  message: {
    readonly id: string;
    readonly sendKey: string;
    readonly text: string;
    readonly attachments?: readonly HandedFile[] | undefined;
    readonly line: QueuedLine;
  },
): AgentQueueEffect<QueueOutcome> {
  let inserted = false;

  return underAgentQueueLock(
    agentId,
    Effect.map(queueLineInLock(agentId, userId, message), (queued) => {
      inserted = queued.inserted;

      return queued.outcome;
    }),
    () => inserted,
  );
}

export function pauseInLock(
  agentId: string,
  because: QueuePause,
  refusal?: HostedApiError,
): AgentQueueEffect<boolean> {
  return Effect.map(
    insertPause({ agentId, because, refusal: refusal ?? null }),
    (paused) => paused.length > 0,
  );
}

export function resumeInLock(agentId: string, because: QueuePause): AgentQueueEffect<boolean> {
  return Effect.gen(function* () {
    const [row] = yield* findQueueRow({ agentId });

    if (row?.pausedBecause !== because) return false;

    return (yield* deletePause({ agentId })).length > 0;
  });
}

export function queueHandsOnInLock(agentId: string): AgentQueueEffect<boolean> {
  return Effect.gen(function* () {
    const [tail] = yield* findTail({ agentId });

    if ((tail?.size ?? 0) === 0) return false;
    const [row] = yield* findQueueRow({ agentId });

    return (row?.pausedBecause ?? null) === null;
  });
}

function storedPart(file: HandedFile): Pick<QueuedFile, "kept" | "stored"> | undefined {
  if (file.stored === undefined || file.kept === undefined || !("id" in file.kept)) {
    return undefined;
  }

  const { id, width, height } = file.kept;
  const { phone, ...stored } = file.stored;

  return {
    kept: {
      id,
      ...(width === undefined || height === undefined ? undefined : { width, height }),
    },
    stored: phone === undefined ? stored : { ...stored, phone },
  };
}

function filesColumn(attachments: readonly HandedFile[]): readonly QueuedFile[] | null {
  return attachments.length === 0
    ? null
    : attachments.map((file) => ({
        name: file.name,
        mediaType: file.mediaType,
        data: file.data,
        id: randomUUID(),
        ...storedPart(file),
      }));
}

export function editQueuedMessage(
  userId: string,
  agentId: string,
  messageId: string,
  text: string,
  attachments: readonly AgentAttachment[] = [],
): AgentQueueEffect<Option.Option<boolean>> {
  return underAgentQueueLock(
    agentId,
    Effect.gen(function* () {
      if (!(yield* reaches(userId, agentId))) return Option.none();
      const now = yield* DateTime.nowAsDate;

      const updated = yield* updateEdit({
        agentId,
        messageId,
        text,
        attachments: filesColumn(attachments),
        now,
      });

      return Option.some(updated.length > 0);
    }),
    changedSome,
  );
}

export function holdQueuedMessage(
  userId: string,
  agentId: string,
  messageId: string,
  held: boolean,
): AgentQueueEffect<Option.Option<boolean>> {
  return underAgentQueueLock(
    agentId,
    Effect.gen(function* () {
      if (!(yield* reaches(userId, agentId))) return Option.none();
      const now = yield* DateTime.nowAsDate;
      const updated = yield* updateHold({ agentId, messageId, editing: held, now });

      return Option.some(updated.length > 0);
    }),
    changedSome,
  );
}

export function takeQueuedMessage(
  userId: string,
  agentId: string,
  messageId: string,
): AgentQueueEffect<Option.Option<Option.Option<QueuedMessageRow>>> {
  return underAgentQueueLock(
    agentId,
    Effect.gen(function* () {
      if (!(yield* reaches(userId, agentId))) return Option.none();
      const now = yield* DateTime.nowAsDate;

      const [taken] = yield* deleteMessage({
        agentId,
        messageId,
        unclaimedAt: now,
        claimedAt: null,
      });

      yield* deletePauseIfEmpty({ agentId });

      return Option.some(Option.map(Option.fromNullishOr(taken), messageOf));
    }),
    (answer) => Option.isSome(Option.flatten(answer)),
  );
}

export function claimQueuedMessage(
  userId: string,
  agentId: string,
  messageId: string,
  edit?: { readonly text: string; readonly attachments?: readonly AgentAttachment[] | undefined },
): AgentQueueEffect<Option.Option<Option.Option<QueuedMessageRow>>> {
  return underAgentQueueLock(
    agentId,
    Effect.gen(function* () {
      if (!(yield* reaches(userId, agentId))) return Option.none();
      const now = yield* DateTime.nowAsDate;

      const [claimed] = yield* updateClaim({
        agentId,
        messageId,
        edit:
          edit === undefined
            ? null
            : { text: edit.text, attachments: filesColumn(edit.attachments ?? []) },
        now,
      });

      return Option.some(Option.map(Option.fromNullishOr(claimed), messageOf));
    }),
    (answer) => Option.isSome(Option.flatten(answer)),
  );
}

export function reorderAgentQueue(
  userId: string,
  agentId: string,
  order: readonly string[],
  unlisted: ReadonlySet<string> = new Set(),
): AgentQueueEffect<Option.Option<boolean>> {
  return underAgentQueueLock(
    agentId,
    Effect.gen(function* () {
      if (!(yield* reaches(userId, agentId))) return Option.none();
      const now = yield* DateTime.nowAsDate;
      const rows = (yield* findMessages({ agentId })).map(messageOf);
      const open = rows.filter((row) => !claimedAt(row, now));

      const isUnlisted = (row: QueuedMessageRow) =>
        row.sendKey !== undefined && unlisted.has(row.sendKey);

      const kept = open.filter(isUnlisted).map((row) => row.id);
      const standing = new Set(open.filter((row) => !isUnlisted(row)).map((row) => row.id));
      const named = new Set(order);

      const same =
        named.size === order.length &&
        named.size === standing.size &&
        order.every((id) => standing.has(id));

      if (!same) return Option.some(false);

      for (const [position, messageId] of [...kept, ...order].entries()) {
        yield* updatePosition({ agentId, messageId, position, now });
      }

      return Option.some(true);
    }),
    changedSome,
  );
}

export function resumeAgentQueue(
  userId: string,
  agentId: string,
): AgentQueueEffect<Option.Option<boolean>> {
  return underAgentQueueLock(
    agentId,
    Effect.gen(function* () {
      if (!(yield* reaches(userId, agentId))) return Option.none();

      return Option.some((yield* deletePause({ agentId })).length > 0);
    }),
    changedSome,
  );
}

export function pauseAgentQueue(
  agentId: string,
  because: QueuePause,
  refusal?: HostedApiError,
): AgentQueueEffect<void> {
  return Effect.asVoid(
    underAgentQueueLock(agentId, pauseInLock(agentId, because, refusal), (paused) => paused),
  );
}

export function claimQueueHead(agentId: string): AgentQueueEffect<Option.Option<QueuedMessageRow>> {
  return underAgentQueueLock(
    agentId,
    Effect.gen(function* () {
      if (bootHold(yield* bootPhaseInLock(agentId)) === BOOT_HOLD.DIVERT_AND_WAIT) {
        return Option.none();
      }

      const queue = yield* agentQueueNow(agentId);
      const now = yield* DateTime.nowAsDate;

      if (queue.paused !== undefined) return Option.none();

      if (queue.messages.some((message) => claimedAt(message, now))) return Option.none();
      const [head] = queue.messages;

      if (head === undefined || head.editing) return Option.none();
      const [claimed] = yield* updateClaim({ agentId, messageId: head.id, edit: null, now });

      return Option.map(Option.fromNullishOr(claimed), messageOf);
    }),
    Option.isSome,
  );
}

export function releaseQueuedMessage(
  agentId: string,
  message: Pick<QueuedMessageRow, "id" | "claimedAt">,
): AgentQueueEffect<void> {
  return Effect.asVoid(
    underAgentQueueLock(agentId, released(agentId, message), (wasReleased) => wasReleased),
  );
}

function released(
  agentId: string,
  message: Pick<QueuedMessageRow, "id" | "claimedAt">,
): AgentQueueEffect<boolean> {
  return Effect.gen(function* () {
    if (message.claimedAt === undefined) return false;
    const now = yield* DateTime.nowAsDate;

    const rows = yield* updateRelease({
      agentId,
      messageId: message.id,
      claimedAt: message.claimedAt,
      now,
    });

    return rows.length > 0;
  });
}

export function refuseQueuedMessage(
  agentId: string,
  message: Pick<QueuedMessageRow, "id" | "claimedAt">,
  refusal: HostedApiError,
): AgentQueueEffect<void> {
  return Effect.asVoid(
    underAgentQueueLock(
      agentId,
      Effect.gen(function* () {
        const wasReleased = yield* released(agentId, message);
        const paused = yield* pauseInLock(agentId, QUEUE_PAUSE.REFUSED, refusal);

        return wasReleased || paused;
      }),
      (changed) => changed,
    ),
  );
}

export function claimedAt(message: QueuedMessageRow, now: Date): boolean {
  return (
    message.claimedAt !== undefined &&
    message.claimedAt.getTime() > now.getTime() - AGENT_QUEUE_BOUNDS.CLAIM_MS
  );
}

export function dropQueuedMessage(
  agentId: string,
  message: Pick<QueuedMessageRow, "id" | "claimedAt">,
): AgentQueueEffect<void> {
  return Effect.asVoid(
    underAgentQueueLock(
      agentId,
      Effect.gen(function* () {
        const dropped = yield* deleteMessage({
          agentId,
          messageId: message.id,
          unclaimedAt: null,
          claimedAt: message.claimedAt ?? null,
        });

        yield* deletePauseIfEmpty({ agentId });

        return dropped.length > 0;
      }),
      (dropped) => dropped,
    ),
  );
}
