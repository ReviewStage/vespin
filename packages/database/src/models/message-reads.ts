import {
  GITHUB_LINE_EVENT,
  MESSAGE_CHANNEL,
  MESSAGE_ROLE,
  type MessageRole,
  type SchemaPath,
  type SchemaRead,
  type SchemaRefusal,
  TURN_OPEN,
  TURN_TERMINAL,
  TURN_UNFINISHED,
  unparsedWire,
  type WireBoundaryInput,
  WireValueSchema,
} from "@repo/wire";
import {
  readStoredUIMessages,
  SESSION_CLEARED_PART,
  type StoredUIMessage,
  UNREGISTERED_TOOL_PART,
} from "@repo/wire/ui-messages";
import type { ToolSet } from "ai";
import {
  and,
  asc,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  max,
  ne,
  not,
  notInArray,
  or,
  type SQL,
  type SQLWrapper,
  sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { DateTime, Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import {
  Database,
  type DatabaseClient,
  type DatabaseServices,
  MessagesUnreadable,
  queryBuilder,
  type StoreFailure,
} from "../core/query.js";
import { findRows, type RowOf, type SelectedRow } from "../core/rows.js";
import { agentTable } from "../schemas/agent.js";
import {
  conversations,
  messages,
  recordedSpokenLine,
  type StoredTurnUsage,
  standingLine,
  turns,
} from "../schemas/storage.js";
import { MESSAGE_SENDER } from "../storage-vocabulary.js";
import {
  EpochMillisColumnSchema,
  InstantColumnSchema,
  optionalField,
  TurnUsageColumnSchema,
} from "./columns.js";
import { claimExpiredBefore } from "./dispatch-claim.js";
import { forkCheckpointStands } from "./fork-checkpoints.js";
import { HANDED_SWITCH_KEY } from "./handed-switch.js";
import { holdsPart, partsOf } from "./message-parts.js";
import { ownedBy } from "./owned-by.js";
import type { ConversationTarget } from "./writer.js";

const MessageRoleSchema = Schema.Literals(Object.values(MESSAGE_ROLE));

const MAXIMUM_READ_PAGE = 200;

export interface StoredMessageRecord {
  readonly id: string;
  readonly conversationId: string;
  readonly seq: number;
  readonly turnId?: string;
  readonly clientId: string;
  readonly createdAt: Date;
  readonly placedAt: Date;
  readonly finishedAt?: Date;
  readonly revision?: number;
  readonly message: StoredUIMessage;
}

export type MessageListRead =
  | { readonly ok: true; readonly value: readonly StoredMessageRecord[] }
  | {
      readonly ok: false;
      readonly refusal: SchemaRefusal;
      readonly conversationId: string;
      readonly seq: number;
      readonly path: SchemaPath;
    };

export function readRecords(
  read: MessageListRead,
): Effect.Effect<readonly StoredMessageRecord[], MessagesUnreadable> {
  if (read.ok) return Effect.succeed(read.value);
  const { conversationId, seq, refusal } = read;

  return Effect.fail(new MessagesUnreadable({ conversationId, seq, refusal }));
}

type MessageRow = {
  readonly id: string;
  readonly conversationId: string;
  readonly seq: number;
  readonly turnId: string | null;
  readonly clientId: string;
  readonly createdAt: Date;
  readonly placedAt: Date;
  readonly finishedAt: Date | null;
  readonly revision: number | null;
  readonly stored: WireBoundaryInput;
};

type RefusedPage = Exclude<MessageListRead, { ok: true }>;

function refusedRow(
  rows: readonly MessageRow[],
  read: Exclude<SchemaRead<unknown>, { ok: true }>,
  tools: ToolSet,
): Effect.Effect<RefusedPage> {
  const [index, ...path] = read.path;
  const named = rows.find((_, position) => position === index);

  if (named !== undefined) {
    return Effect.succeed({
      ok: false,
      refusal: read.refusal,
      conversationId: named.conversationId,
      seq: named.seq,
      path,
    });
  }

  return Effect.gen(function* () {
    for (const row of rows) {
      const single = yield* readStoredUIMessages(
        unparsedWire([row.stored]),
        tools,
        UNREGISTERED_TOOL_PART.DROP,
      );

      if (!single.ok) {
        const [, ...inner] = single.path;

        return {
          ok: false,
          refusal: single.refusal,
          conversationId: row.conversationId,
          seq: row.seq,
          path: inner,
        };
      }
    }

    return yield* Effect.die(
      new Error(
        `Reading messages failed: the page of ${rows.length} rows from conversation ${rows[0]?.conversationId} was refused, but each row read on its own`,
      ),
    );
  });
}

function bySeq(first: { readonly seq: number }, second: { readonly seq: number }): number {
  return first.seq - second.seq;
}

function pageLimit(cursor: { readonly limit?: number }): number {
  return Math.min(Math.max(cursor.limit ?? MAXIMUM_READ_PAGE, 1), MAXIMUM_READ_PAGE);
}

const MESSAGE_CONVERSATION_STANDS = and(
  eq(conversations.id, messages.conversationId),
  standingLine(messages),
);

const TURN_CONVERSATION_STANDS = eq(conversations.id, turns.conversationId);

const MESSAGE_FIELDS = {
  id: messages.id,
  conversationId: messages.conversationId,
  seq: messages.seq,
  turnId: messages.turnId,
  clientId: messages.clientId,
  role: messages.role,
  parts: partsOf(messages),
  metadata: messages.metadata,
  createdAt: messages.createdAt,
  placedAt: messages.placedAt,
  finishedAt: messages.finishedAt,
  revision: messages.revision,
};

const MESSAGE_ROW_DECODERS = {
  parts: WireValueSchema,
  metadata: Schema.NullOr(WireValueSchema),
};

type SelectedMessage = SelectedRow<typeof MESSAGE_FIELDS, typeof MESSAGE_ROW_DECODERS>;

function readSelected(
  selected: readonly SelectedMessage[],
  tools: ToolSet,
): Effect.Effect<MessageListRead> {
  const rows: MessageRow[] = selected.map(({ role, parts, metadata, ...row }) => ({
    ...row,
    stored: { id: row.id, role, parts, ...optionalField("metadata", metadata) },
  }));

  const read = readStoredUIMessages(
    unparsedWire(rows.map((row) => row.stored)),
    tools,
    UNREGISTERED_TOOL_PART.DROP,
  );

  return Effect.flatMap(read, (read): Effect.Effect<MessageListRead> => {
    if (!read.ok) return refusedRow(rows, read, tools);

    return Effect.succeed({
      ok: true,
      value: read.value.map((message, index) => {
        const row = rows[index];

        if (row === undefined) throw new Error("a read answered more messages than rows");

        return {
          id: row.id,
          conversationId: row.conversationId,
          seq: row.seq,
          ...optionalField("turnId", row.turnId),
          clientId: row.clientId,
          createdAt: row.createdAt,
          placedAt: row.placedAt,
          ...optionalField("finishedAt", row.finishedAt),
          ...optionalField("revision", row.revision),
          message,
        };
      }),
    });
  });
}

interface OwnConversation {
  readonly conversationId: string;
  readonly userId: string;
}

const ownMessages = (
  db: DatabaseClient,
  { conversationId, userId }: OwnConversation,
  ...where: readonly SQL[]
) =>
  db
    .select(MESSAGE_FIELDS)
    .from(messages)
    .innerJoin(conversations, MESSAGE_CONVERSATION_STANDS)
    .where(
      and(eq(messages.conversationId, conversationId), ownedBy(messages.userId, userId), ...where),
    );

const findRecentMessages = findRows({
  Request: Schema.Struct({
    conversationId: Schema.String,
    userId: Schema.String,
    limit: Schema.Number,
  }),
  decode: MESSAGE_ROW_DECODERS,
  execute: (options) =>
    Database.use((db) =>
      ownMessages(
        db,
        options,
        isNotNull(messages.finishedAt),
        inArray(messages.role, [MESSAGE_ROLE.USER, MESSAGE_ROLE.ASSISTANT]),
      )
        .orderBy(desc(messages.seq))
        .limit(options.limit),
    ),
});

export function listRecentMessages(
  userId: string,
  conversationId: string,
  tools: ToolSet,
  limit: number,
): Effect.Effect<MessageListRead, StoreFailure, DatabaseServices> {
  return Effect.flatMap(
    findRecentMessages({ conversationId, userId, limit: pageLimit({ limit }) }),
    (selected) => readSelected([...selected].reverse(), tools),
  );
}

const findTurnOpeners = findRows({
  Request: Schema.Struct({
    conversationId: Schema.String,
    userId: Schema.String,
    turnIds: Schema.Array(Schema.String),
  }),
  decode: MESSAGE_ROW_DECODERS,
  execute: (options) =>
    Database.use((db) =>
      db
        .selectDistinctOn([messages.turnId], MESSAGE_FIELDS)
        .from(messages)
        .innerJoin(conversations, MESSAGE_CONVERSATION_STANDS)
        .where(
          and(
            eq(messages.conversationId, options.conversationId),
            ownedBy(messages.userId, options.userId),
            inArray(messages.turnId, [...options.turnIds]),
            isNotNull(messages.finishedAt),
            eq(messages.role, MESSAGE_ROLE.USER),
          ),
        )
        .orderBy(messages.turnId, asc(messages.seq)),
    ),
});

export function listTurnOpeners(
  userId: string,
  conversationId: string,
  tools: ToolSet,
  turnIds: readonly string[],
): Effect.Effect<MessageListRead, StoreFailure, DatabaseServices> {
  if (turnIds.length === 0) return Effect.succeed({ ok: true, value: [] });

  return Effect.flatMap(findTurnOpeners({ conversationId, userId, turnIds }), (selected) =>
    readSelected(
      selected.toSorted((first, second) => first.seq - second.seq),
      tools,
    ),
  );
}

const findTurnMessages = findRows({
  Request: Schema.Struct({ userId: Schema.String, turnIds: Schema.Array(Schema.String) }),
  decode: MESSAGE_ROW_DECODERS,
  execute: ({ userId, turnIds }) =>
    Database.use((db) =>
      db
        .select(MESSAGE_FIELDS)
        .from(messages)
        .innerJoin(conversations, MESSAGE_CONVERSATION_STANDS)
        .where(and(ownedBy(messages.userId, userId), inArray(messages.turnId, [...turnIds])))
        .orderBy(asc(messages.conversationId), asc(messages.seq)),
    ),
});

export function listTurnMessages(
  { userId, turnIds }: { readonly userId: string; readonly turnIds: readonly string[] },
  tools: ToolSet,
): Effect.Effect<MessageListRead, StoreFailure, DatabaseServices> {
  if (turnIds.length === 0) return Effect.succeed({ ok: true, value: [] });

  return Effect.flatMap(findTurnMessages({ userId, turnIds }), (selected) =>
    readSelected(selected, tools),
  );
}

const findMessagesBefore = findRows({
  Request: Schema.Struct({
    conversationId: Schema.String,
    userId: Schema.String,
    before: Schema.Number,
    limit: Schema.Number,
  }),
  decode: MESSAGE_ROW_DECODERS,
  execute: (options) =>
    Database.use((db) =>
      ownMessages(db, options, lt(messages.seq, options.before))
        .orderBy(desc(messages.seq))
        .limit(options.limit),
    ),
});

export function listMessagesBefore(
  userId: string,
  conversationId: string,
  tools: ToolSet,
  before: number,
  limit?: number,
): Effect.Effect<MessageListRead, StoreFailure, DatabaseServices> {
  return Effect.flatMap(
    findMessagesBefore({
      conversationId,
      userId,
      before,
      limit: pageLimit({ ...(limit === undefined ? undefined : { limit }) }),
    }),
    (selected) => readSelected([...selected].reverse(), tools),
  );
}

const findMessagesFrom = findRows({
  Request: Schema.Struct({
    conversationId: Schema.String,
    userId: Schema.String,
    from: Schema.Number,
    limit: Schema.Number,
  }),
  decode: MESSAGE_ROW_DECODERS,
  execute: (options) =>
    Database.use((db) =>
      ownMessages(db, options, gte(messages.seq, options.from))
        .orderBy(asc(messages.seq))
        .limit(options.limit),
    ),
});

export function listMessagesFrom(
  userId: string,
  conversationId: string,
  tools: ToolSet,
  from: number,
  limit?: number,
): Effect.Effect<MessageListRead, StoreFailure, DatabaseServices> {
  return Effect.flatMap(
    findMessagesFrom({
      conversationId,
      userId,
      from,
      limit: pageLimit({ ...(limit === undefined ? undefined : { limit }) }),
    }),
    (selected) => readSelected(selected, tools),
  );
}

const findMessageSeq = SqlSchema.findOneOption({
  Request: Schema.Struct({
    conversationId: Schema.String,
    userId: Schema.String,
    messageId: Schema.String,
    role: MessageRoleSchema,
  }),
  Result: Schema.Struct({ seq: Schema.Number }),
  execute: (options) =>
    Database.use((db) =>
      db
        .select({ seq: messages.seq })
        .from(messages)
        .innerJoin(conversations, MESSAGE_CONVERSATION_STANDS)
        .where(
          and(
            eq(messages.conversationId, options.conversationId),
            ownedBy(messages.userId, options.userId),
            eq(messages.id, options.messageId),
            eq(messages.role, options.role),
          ),
        ),
    ),
});

export function messageSeqOf(
  userId: string,
  conversationId: string,
  messageId: string,
  role: MessageRole,
): Effect.Effect<Option.Option<number>, StoreFailure, DatabaseServices> {
  return Effect.map(
    findMessageSeq({ conversationId, userId, messageId, role }),
    Option.map((row) => row.seq),
  );
}

export interface MessageCursor {
  readonly seq: number;
  readonly revision: number;
}

export interface MessagePagePast {
  readonly read: MessageListRead;
  readonly cursor: MessageCursor;
}

const RANKED_PAST = "ranked_past";

const findMessagesPast = findRows({
  Request: Schema.Struct({
    conversationId: Schema.String,
    userId: Schema.String,
    seq: Schema.Number,
    revision: Schema.Number,
    limit: Schema.Number,
  }),
  decode: { ...MESSAGE_ROW_DECODERS, place: EpochMillisColumnSchema },
  execute: (options) =>
    Database.use((db) => {
      const ranked = db.$with(RANKED_PAST).as(
        db
          .select({
            id: messages.id,
            revision: messages.revision,
            changed: sql<boolean>`${messages.seq} <= ${options.seq}`.as("changed"),
            place:
              sql<number>`row_number() over (order by ${messages.seq} > ${options.seq}, case when ${messages.seq} <= ${options.seq} then ${messages.revision} end, ${messages.seq})`.as(
                "place",
              ),
          })
          .from(messages)
          .innerJoin(conversations, MESSAGE_CONVERSATION_STANDS)
          .where(
            and(
              eq(messages.conversationId, options.conversationId),
              ownedBy(messages.userId, options.userId),
              or(
                gt(messages.seq, options.seq),
                and(lte(messages.seq, options.seq), gt(messages.revision, options.revision)),
              ),
            ),
          ),
      );

      const cutoff = sql`(select ${ranked.revision} from ${ranked} where ${ranked.place} = ${options.limit} and ${ranked.changed})`;

      return db
        .with(ranked)
        .select({ ...MESSAGE_FIELDS, changed: ranked.changed, place: ranked.place })
        .from(messages)
        .innerJoin(ranked, eq(ranked.id, messages.id))
        .where(
          or(lte(ranked.place, options.limit), and(ranked.changed, eq(ranked.revision, cutoff))),
        )
        .orderBy(asc(ranked.place));
    }),
});

const findJournalRevision = SqlSchema.findOneOption({
  Request: Schema.Struct({ conversationId: Schema.String, userId: Schema.String }),
  Result: Schema.Struct({ journalRevision: EpochMillisColumnSchema }),
  execute: (options) =>
    Database.use((db) =>
      db
        .select({ journalRevision: conversations.journalRevision })
        .from(conversations)
        .where(
          and(
            eq(conversations.id, options.conversationId),
            ownedBy(conversations.userId, options.userId),
          ),
        ),
    ),
});

function cursorPast(
  cursor: MessageCursor,
  selected: readonly {
    readonly seq: number;
    readonly revision: number | null;
    readonly changed: boolean;
    readonly place: number;
  }[],
  pageSize: number,
  journalRevision: number,
): MessageCursor {
  const last = selected.find((row) => row.place === pageSize);

  if (last === undefined) {
    const seq = selected.reduce(
      (highest, row) => (row.changed ? highest : Math.max(highest, row.seq)),
      cursor.seq,
    );

    return { seq, revision: journalRevision };
  }

  if (!last.changed) return { seq: last.seq, revision: journalRevision };

  if (last.revision === null) throw new Error("a changed row past the cursor holds no revision");

  return { seq: cursor.seq, revision: last.revision };
}

export function listMessagesPast(
  userId: string,
  conversationId: string,
  tools: ToolSet,
  cursor: MessageCursor,
  limit?: number,
): Effect.Effect<MessagePagePast, StoreFailure, DatabaseServices> {
  return Effect.gen(function* () {
    const standing = yield* findJournalRevision({ conversationId, userId });

    if (Option.isNone(standing)) return { read: { ok: true, value: [] }, cursor };

    const pageSize = pageLimit({ ...(limit === undefined ? undefined : { limit }) });

    const selected = yield* findMessagesPast({
      conversationId,
      userId,
      seq: cursor.seq,
      revision: cursor.revision,
      limit: pageSize,
    });

    const read = yield* readSelected(
      selected.map(({ changed: _changed, place: _place, ...row }) => row).toSorted(bySeq),
      tools,
    );

    return { read, cursor: cursorPast(cursor, selected, pageSize, standing.value.journalRevision) };
  });
}

export interface MessageStanding {
  readonly cursor: MessageCursor;
  readonly rewound: Option.Option<number>;
}

const findMessageStanding = SqlSchema.findOneOption({
  Request: Schema.Struct({ conversationId: Schema.String, userId: Schema.String }),
  Result: Schema.Struct({
    seq: EpochMillisColumnSchema,
    revision: EpochMillisColumnSchema,
    rewound: Schema.NullOr(EpochMillisColumnSchema),
  }),
  execute: (options) =>
    Database.use((db) =>
      db
        .select({
          seq: sql<number>`(
            select coalesce(max(${messages.seq}), 0) from ${messages}
            where ${eq(messages.conversationId, conversations.id)}
          )`,
          revision: conversations.journalRevision,
          rewound: conversations.rewoundRevision,
        })
        .from(conversations)
        .where(
          and(
            eq(conversations.id, options.conversationId),
            ownedBy(conversations.userId, options.userId),
          ),
        ),
    ),
});

export function messageStandingNow(
  userId: string,
  conversationId: string,
): Effect.Effect<MessageStanding, StoreFailure, DatabaseServices> {
  return Effect.map(
    findMessageStanding({ conversationId, userId }),
    Option.match({
      onNone: () => ({ cursor: { seq: 0, revision: 0 }, rewound: Option.none() }),
      onSome: (row) => ({
        cursor: { seq: row.seq, revision: row.revision },
        rewound: Option.fromNullishOr(row.rewound),
      }),
    }),
  );
}

export function messageCursorNow(
  userId: string,
  conversationId: string,
): Effect.Effect<MessageCursor, StoreFailure, DatabaseServices> {
  return Effect.map(messageStandingNow(userId, conversationId), ({ cursor }) => cursor);
}

const newestMessage = alias(messages, "newest_message");

const findNewestJournalOf = findRows({
  Request: Schema.Struct({ conversationIds: Schema.Array(Schema.String) }),
  decode: MESSAGE_ROW_DECODERS,
  execute: ({ conversationIds }) =>
    Database.use((db) => {
      const newest = db
        .selectDistinctOn([newestMessage.conversationId], { id: newestMessage.id })
        .from(newestMessage)
        .where(
          and(
            inArray(newestMessage.conversationId, [...conversationIds]),
            eq(newestMessage.role, MESSAGE_ROLE.ASSISTANT),
            standingLine(newestMessage),
          ),
        )
        .orderBy(newestMessage.conversationId, desc(newestMessage.seq));

      return db
        .select(MESSAGE_FIELDS)
        .from(messages)
        .innerJoin(conversations, MESSAGE_CONVERSATION_STANDS)
        .where(inArray(messages.id, newest));
    }),
});

export function newestJournalsOfReached(
  conversationIds: readonly string[],
  tools: ToolSet,
): Effect.Effect<ReadonlyMap<string, StoredMessageRecord>, StoreFailure, DatabaseServices> {
  if (conversationIds.length === 0) return Effect.succeed(new Map());

  return Effect.flatMap(findNewestJournalOf({ conversationIds }), (selected) =>
    Effect.map(
      Effect.forEach(selected, (row) => readSelected([row], tools)),
      (reads) =>
        new Map(
          reads
            .flatMap((read) => (read.ok ? read.value : []))
            .map((record) => [record.conversationId, record]),
        ),
    ),
  );
}

const findMessageByClientIdRow = findRows({
  Request: Schema.Struct({
    conversationId: Schema.String,
    userId: Schema.String,
    clientId: Schema.String,
  }),
  decode: MESSAGE_ROW_DECODERS,
  execute: (options) =>
    Database.use((db) =>
      db
        .select(MESSAGE_FIELDS)
        .from(messages)
        .innerJoin(conversations, MESSAGE_CONVERSATION_STANDS)
        .where(
          and(
            eq(messages.conversationId, options.conversationId),
            ownedBy(messages.userId, options.userId),
            eq(messages.clientId, options.clientId),
          ),
        ),
    ),
});

export function readMessageByClientId(
  userId: string,
  conversationId: string,
  tools: ToolSet,
  clientId: string,
): Effect.Effect<MessageListRead, StoreFailure, DatabaseServices> {
  return Effect.flatMap(
    findMessageByClientIdRow({ conversationId, userId, clientId }),
    (selected) => readSelected(selected, tools),
  );
}

const findMessageByIdRow = findRows({
  Request: Schema.Struct({
    conversationId: Schema.String,
    userId: Schema.String,
    messageId: Schema.String,
  }),
  decode: MESSAGE_ROW_DECODERS,
  execute: (options) =>
    Database.use((db) =>
      db
        .select(MESSAGE_FIELDS)
        .from(messages)
        .innerJoin(conversations, MESSAGE_CONVERSATION_STANDS)
        .where(
          and(
            eq(messages.conversationId, options.conversationId),
            ownedBy(messages.userId, options.userId),
            eq(messages.id, options.messageId),
          ),
        ),
    ),
});

export function readMessageById(
  userId: string,
  conversationId: string,
  tools: ToolSet,
  messageId: string,
): Effect.Effect<MessageListRead, StoreFailure, DatabaseServices> {
  return Effect.flatMap(findMessageByIdRow({ conversationId, userId, messageId }), (selected) =>
    readSelected(selected, tools),
  );
}

export interface LatestTurn {
  readonly conversationId: string;
  readonly id: string;
  readonly status: string;
  readonly runtimeTurnId: string | null;
  readonly failure: string | null;
  readonly failureDetail: string | null;
  readonly cancelRequestedAt: Date | null;
  readonly queuedAt: Date;
  readonly startedAt: Date | null;
  readonly settledAt: Date | null;
  readonly leaseUntil?: Date | null;
  readonly waitsUntil?: Date | null;
  readonly waitsOnCap?: boolean;
  readonly waitsOnDevice?: boolean;
  readonly model: string | null;
  readonly usage: StoredTurnUsage | null;
  readonly fastRefused: boolean;
}

const LATEST_TURN_ROW_DECODERS = {
  usage: Schema.NullOr(TurnUsageColumnSchema),
};

const ConversationsReadSchema = Schema.Struct({
  userId: Schema.NullOr(Schema.String),
  conversationIds: Schema.Array(Schema.String),
});

const findLatestTurns = findRows({
  Request: ConversationsReadSchema,
  decode: LATEST_TURN_ROW_DECODERS,
  execute: ({ userId, conversationIds }) =>
    Database.use((db) =>
      db
        .selectDistinctOn([turns.conversationId], {
          conversationId: turns.conversationId,
          id: turns.id,
          status: turns.status,
          runtimeTurnId: turns.runtimeTurnId,
          failure: turns.failure,
          failureDetail: turns.failureDetail,
          cancelRequestedAt: turns.cancelRequestedAt,
          queuedAt: turns.queuedAt,
          startedAt: turns.startedAt,
          settledAt: turns.settledAt,
          leaseUntil: turns.leaseUntil,
          waitsUntil: turns.waitsUntil,
          waitsOnCap: turns.waitsOnCap,
          waitsOnDevice: turns.waitsOnDevice,
          model: turns.model,
          usage: turns.usage,
          fastRefused: turns.fastRefused,
        })
        .from(turns)
        .where(
          and(
            userId === null ? undefined : ownedBy(turns.userId, userId),
            inArray(turns.conversationId, [...conversationIds]),
          ),
        )
        .orderBy(turns.conversationId, desc(turns.queuedAt), desc(turns.id)),
    ),
});

export type TurnUsageRow = Pick<LatestTurn, "model" | "fastRefused"> & {
  readonly usage: StoredTurnUsage;
};

function latestTurnsRead(
  userId: string | null,
  conversationIds: readonly string[],
): Effect.Effect<ReadonlyMap<string, LatestTurn>, StoreFailure, DatabaseServices> {
  if (conversationIds.length === 0) return Effect.succeed(new Map());

  return Effect.map(
    findLatestTurns({ userId, conversationIds }),
    (rows) => new Map(rows.map((row) => [row.conversationId, row])),
  );
}

const findTurnSenders = SqlSchema.findAll({
  Request: Schema.Struct({
    conversationId: Schema.String,
    userId: Schema.String,
    turnId: Schema.String,
  }),
  Result: Schema.Struct({ sender: Schema.String, senderUserId: Schema.NullOr(Schema.String) }),
  execute: ({ conversationId, userId, turnId }) =>
    Database.use((db) =>
      db
        .selectDistinct({
          sender: sql<string>`${messages.sender}`,
          senderUserId: messages.senderUserId,
        })
        .from(messages)
        .where(
          and(
            eq(messages.conversationId, conversationId),
            ownedBy(messages.userId, userId),
            or(eq(messages.turnId, turnId), eq(messages.awaitsTurnId, turnId)),
            eq(messages.role, MESSAGE_ROLE.USER),
            isNotNull(messages.sender),
          ),
        ),
    ),
});

export function turnSendersOf(
  userId: string,
  conversationId: string,
  turnId: string,
): Effect.Effect<ReadonlySet<string>, StoreFailure, DatabaseServices> {
  return Effect.map(
    findTurnSenders({ userId, conversationId, turnId }),
    (rows) => new Set(rows.map((row) => row.sender)),
  );
}

const findOpenTurns = SqlSchema.findAll({
  Request: Schema.Struct({ userId: Schema.String, conversationId: Schema.String }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ userId, conversationId }) =>
    Database.use((db) => {
      const own = and(ownedBy(turns.userId, userId), eq(turns.conversationId, conversationId));

      const newestStarted = db
        .select({ id: turns.id })
        .from(turns)
        .where(and(own, isNotNull(turns.startedAt)))
        .orderBy(desc(turns.startedAt), desc(turns.queuedAt))
        .limit(1);

      return db
        .select({ id: turns.id })
        .from(turns)
        .where(
          and(
            own,
            or(inArray(turns.status, [...TURN_UNFINISHED]), inArray(turns.id, newestStarted)),
          ),
        );
    }),
});

export function openTurnIdsOf(
  target: ConversationTarget,
): Effect.Effect<readonly string[], StoreFailure, DatabaseServices> {
  return Effect.map(findOpenTurns(target), (rows) => rows.map((row) => row.id));
}

export function turnPeopleOf(
  target: ConversationTarget,
  turnId: string,
): Effect.Effect<ReadonlySet<string | null>, StoreFailure, DatabaseServices> {
  return Effect.map(
    findTurnSenders({ ...target, turnId }),
    (rows) =>
      new Set(
        rows
          .filter(
            (row) => row.sender === MESSAGE_SENDER.MEMBER || row.sender === MESSAGE_SENDER.SLACK,
          )
          .map((row) => row.senderUserId),
      ),
  );
}

export function latestTurnsOf(
  userId: string,
  conversationIds: readonly string[],
): Effect.Effect<ReadonlyMap<string, LatestTurn>, StoreFailure, DatabaseServices> {
  return latestTurnsRead(userId, conversationIds);
}

export function latestTurnsOfReached(
  conversationIds: readonly string[],
): Effect.Effect<ReadonlyMap<string, LatestTurn>, StoreFailure, DatabaseServices> {
  return latestTurnsRead(null, conversationIds);
}

export function latestTurnOf(
  userId: string,
  conversationId: string,
): Effect.Effect<LatestTurn | undefined, StoreFailure, DatabaseServices> {
  return Effect.map(latestTurnsOf(userId, [conversationId]), (turns) => turns.get(conversationId));
}

export function latestTurnOfReached(
  conversationId: string,
): Effect.Effect<LatestTurn | undefined, StoreFailure, DatabaseServices> {
  return Effect.map(latestTurnsOfReached([conversationId]), (turns) => turns.get(conversationId));
}

const findTurnStoppedUnder = SqlSchema.findAll({
  Request: Schema.Struct({ conversationId: Schema.String, key: Schema.String }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ conversationId, key }) =>
    Database.use((db) =>
      db
        .select({ id: turns.id })
        .from(turns)
        .where(and(eq(turns.conversationId, conversationId), eq(turns.cancelRequestKey, key)))
        .limit(1),
    ),
});

export function turnStoppedUnderReached(
  conversationId: string,
  key: string,
): Effect.Effect<boolean, StoreFailure, DatabaseServices> {
  return Effect.map(findTurnStoppedUnder({ conversationId, key }), (rows) => rows.length > 0);
}

const findSessionClearedMark = SqlSchema.findAll({
  Request: Schema.Struct({ userId: Schema.String, conversationId: Schema.String }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ userId, conversationId }) =>
    Database.use((db) =>
      db
        .select({ id: messages.id })
        .from(messages)
        .where(
          and(
            ownedBy(messages.userId, userId),
            eq(messages.conversationId, conversationId),
            holdsPart(messages, sql`held.part ->> 'type' = ${SESSION_CLEARED_PART}`),
          ),
        )
        .limit(1),
    ),
});

const findSwitched = SqlSchema.findAll({
  Request: Schema.Struct({ userId: Schema.String, conversationId: Schema.String }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ userId, conversationId }) =>
    Database.use((db) =>
      db
        .select({ id: conversations.id })
        .from(conversations)
        .where(
          and(
            eq(conversations.id, conversationId),
            ownedBy(conversations.userId, userId),
            sql`(${conversations.nativeHanded} -> ${HANDED_SWITCH_KEY.BEFORE}::text) is not null`,
          ),
        )
        .limit(1),
    ),
});

export function holdsSessionClearedMark(target: {
  readonly userId: string;
  readonly conversationId: string;
}): Effect.Effect<boolean, StoreFailure, DatabaseServices> {
  return Effect.gen(function* () {
    if ((yield* findSessionClearedMark(target)).length > 0) return true;

    return (yield* findSwitched(target)).length > 0;
  });
}

const findMessageBeforeSwitch = SqlSchema.findAll({
  Request: Schema.Struct({
    userId: Schema.String,
    conversationId: Schema.String,
    messageId: Schema.String,
  }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ userId, conversationId, messageId }) =>
    Database.use((db) =>
      db
        .select({ id: messages.id })
        .from(messages)
        .innerJoin(conversations, eq(conversations.id, messages.conversationId))
        .where(
          and(
            ownedBy(messages.userId, userId),
            eq(messages.conversationId, conversationId),
            eq(messages.id, messageId),
            sql`${messages.seq} < (${conversations.nativeHanded} ->> ${HANDED_SWITCH_KEY.BEFORE}::text)::bigint`,
          ),
        )
        .limit(1),
    ),
});

export function standsBeforeSwitch(
  target: { readonly userId: string; readonly conversationId: string },
  messageId: string,
): Effect.Effect<boolean, StoreFailure, DatabaseServices> {
  return Effect.map(findMessageBeforeSwitch({ ...target, messageId }), (rows) => rows.length > 0);
}

export function lastSettledTurnAt(conversationId: SQLWrapper): SQL<Date | null> {
  return sql<Date | null>`(${queryBuilder
    .select({ settledAt: sql<Date | null>`max(${turns.settledAt})` })
    .from(turns)
    .where(eq(turns.conversationId, conversationId))})`;
}

export function lastMessagedByReaderAt(
  conversationId: SQLWrapper,
  userId: string,
): SQL<Date | null> {
  return sql<Date | null>`(${queryBuilder
    .select({ messagedAt: sql<Date | null>`max(${messages.createdAt})` })
    .from(messages)
    .where(
      and(
        eq(messages.conversationId, conversationId),
        eq(messages.role, MESSAGE_ROLE.USER),
        eq(messages.sender, MESSAGE_SENDER.MEMBER),
        eq(messages.senderUserId, userId),
        isNull(messages.withdrawnAt),
      ),
    )})`;
}

const LAST_SETTLED_TURN_ROW_DECODERS = {
  settledAt: InstantColumnSchema,
};

const findLastSettledTurns = findRows({
  Request: Schema.Struct({ conversationIds: Schema.Array(Schema.String) }),
  decode: LAST_SETTLED_TURN_ROW_DECODERS,
  execute: ({ conversationIds }) =>
    Database.use((db) =>
      db
        .select({ conversationId: turns.conversationId, settledAt: max(turns.settledAt) })
        .from(turns)
        .where(and(inArray(turns.conversationId, [...conversationIds]), isNotNull(turns.settledAt)))
        .groupBy(turns.conversationId),
    ),
});

export function lastSettledTurnsOfReached(
  conversationIds: readonly string[],
): Effect.Effect<ReadonlyMap<string, Date>, StoreFailure, DatabaseServices> {
  if (conversationIds.length === 0) return Effect.succeed(new Map());

  return Effect.map(
    findLastSettledTurns({ conversationIds }),
    (rows) => new Map(rows.map((row) => [row.conversationId, row.settledAt])),
  );
}

const findSentLine = SqlSchema.findOneOption({
  Request: Schema.Struct({
    userId: Schema.String,
    conversationId: Schema.String,
    clientId: Schema.String,
    claimExpiredBefore: Schema.Date,
  }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: (key) =>
    Database.use((db) =>
      db
        .select({ id: messages.id })
        .from(messages)
        .innerJoin(conversations, eq(conversations.id, messages.conversationId))
        .where(
          and(
            eq(messages.conversationId, key.conversationId),
            ownedBy(messages.userId, key.userId),
            eq(messages.clientId, key.clientId),
            standingLine(messages),
            not(recordedSpokenLine(messages)),
            sql`not (${conversations.dispatchLine} is not distinct from ${messages.id} and ${conversations.dispatchClaimedAt} > ${key.claimExpiredBefore})`,
          ),
        )
        .limit(1),
    ),
});

export function sentLineStands(
  userId: string,
  conversationId: string,
  clientId: string,
): Effect.Effect<boolean, StoreFailure, DatabaseServices> {
  return Effect.flatMap(DateTime.nowAsDate, (now) =>
    Effect.map(
      findSentLine({
        userId,
        conversationId,
        clientId,
        claimExpiredBefore: claimExpiredBefore(now),
      }),
      Option.isSome,
    ),
  );
}

const TURN_CHANGED_AT = sql`
  greatest(
    ${turns.queuedAt},
    coalesce(${turns.startedAt}, ${turns.queuedAt}),
    coalesce(${turns.settledAt}, ${turns.queuedAt}),
    coalesce(${turns.cancelRequestedAt}, ${turns.queuedAt})
  )
`;

const TURN_FIELDS = {
  id: turns.id,
  userId: turns.userId,
  conversationId: turns.conversationId,
  origin: turns.origin,
  status: turns.status,
  runtimeTurnId: turns.runtimeTurnId,
  model: turns.model,
  reasoningEffort: turns.reasoningEffort,
  promptHash: turns.promptHash,
  toolSetHash: turns.toolSetHash,
  responseIds: turns.responseIds,
  usage: turns.usage,
  queuedAt: turns.queuedAt,
  startedAt: turns.startedAt,
  settledAt: turns.settledAt,
  failure: turns.failure,
  cancelRequestedAt: turns.cancelRequestedAt,
  fastRefused: turns.fastRefused,
  files: turns.files,
};

const TURN_ROW_DECODERS = {
  responseIds: Schema.NullOr(Schema.Array(Schema.String)),
  usage: Schema.NullOr(WireValueSchema),
  files: Schema.NullOr(WireValueSchema),
};

export type StoredTurnRecord = RowOf<typeof findTurnsBefore>;

const findTurnsNamed = findRows({
  Request: Schema.Struct({ userId: Schema.String, turnIds: Schema.Array(Schema.String) }),
  decode: TURN_ROW_DECODERS,
  execute: ({ userId, turnIds }) =>
    Database.use((db) =>
      db
        .select(TURN_FIELDS)
        .from(turns)
        .innerJoin(conversations, TURN_CONVERSATION_STANDS)
        .where(and(ownedBy(turns.userId, userId), inArray(turns.id, [...turnIds])))
        .orderBy(asc(TURN_CHANGED_AT), asc(turns.id)),
    ),
});

export function turnsNamed(
  userId: string,
  turnIds: readonly string[],
): Effect.Effect<readonly StoredTurnRecord[], StoreFailure, DatabaseServices> {
  return turnIds.length === 0 ? Effect.succeed([]) : findTurnsNamed({ userId, turnIds });
}

const ForkHeardSchema = Schema.Struct({ conversationId: Schema.String, until: Schema.Date });

const findSettledForkTurns = SqlSchema.findAll({
  Request: Schema.Struct({
    userId: Schema.String,
    agentId: Schema.String,
    except: Schema.Array(Schema.String),
    heard: Schema.UndefinedOr(ForkHeardSchema),
  }),
  Result: Schema.Struct({
    id: Schema.String,
    conversationId: Schema.String,
    forkKey: Schema.String,
    status: Schema.Literals(TURN_TERMINAL),
    settledAt: Schema.NullOr(Schema.Date),
  }),
  execute: ({ userId, agentId, except, heard }) =>
    Database.use((db) =>
      db
        .select({
          id: turns.id,
          conversationId: turns.conversationId,
          forkKey: agentTable.forkKey,
          status: turns.status,
          settledAt: turns.settledAt,
        })
        .from(turns)
        .innerJoin(agentTable, eq(agentTable.conversationId, turns.conversationId))
        .where(
          and(
            eq(agentTable.forkOf, agentId),
            ownedBy(agentTable.userId, userId),
            ownedBy(turns.userId, userId),
            inArray(turns.status, [...TURN_TERMINAL]),
            heard === undefined
              ? or(eq(turns.checkpointed, false), not(forkCheckpointStands(agentId)))
              : and(
                  gt(turns.settledAt, heard.until),
                  ne(turns.conversationId, heard.conversationId),
                ),
            except.length === 0 ? undefined : notInArray(turns.id, [...except]),
          ),
        )
        .orderBy(asc(TURN_CHANGED_AT), asc(turns.id)),
    ),
});

export type SettledForkTurn = Effect.Success<ReturnType<typeof findSettledForkTurns>>[number];

export function settledForkTurnsOf(
  manager: { readonly id: string; readonly userId: string },
  except: readonly string[],
): Effect.Effect<readonly SettledForkTurn[], StoreFailure, DatabaseServices> {
  return findSettledForkTurns({
    userId: manager.userId,
    agentId: manager.id,
    except,
    heard: undefined,
  });
}

export function forkTurnsSettledSince(
  manager: { readonly id: string; readonly userId: string },
  heard: typeof ForkHeardSchema.Type,
): Effect.Effect<readonly SettledForkTurn[], StoreFailure, DatabaseServices> {
  return findSettledForkTurns({ userId: manager.userId, agentId: manager.id, except: [], heard });
}

const findOpenForkTurns = SqlSchema.findAll({
  Request: Schema.Struct({
    userId: Schema.String,
    agentId: Schema.String,
    besides: Schema.String,
  }),
  Result: Schema.Struct({
    id: Schema.String,
    conversationId: Schema.String,
    forkKey: Schema.String,
  }),
  execute: ({ userId, agentId, besides }) =>
    Database.use((db) =>
      db
        .select({ id: turns.id, conversationId: turns.conversationId, forkKey: agentTable.forkKey })
        .from(turns)
        .innerJoin(agentTable, eq(agentTable.conversationId, turns.conversationId))
        .where(
          and(
            eq(agentTable.forkOf, agentId),
            ownedBy(agentTable.userId, userId),
            ownedBy(turns.userId, userId),
            inArray(turns.status, [...TURN_OPEN]),
            isNull(turns.cancelRequestedAt),
            ne(turns.conversationId, besides),
          ),
        )
        .orderBy(asc(turns.queuedAt), asc(turns.id)),
    ),
});

export function openForkTurnsOf(
  manager: { readonly id: string; readonly userId: string },
  besides: string,
): Effect.Effect<
  readonly { readonly id: string; readonly conversationId: string; readonly forkKey: string }[],
  StoreFailure,
  DatabaseServices
> {
  return findOpenForkTurns({ userId: manager.userId, agentId: manager.id, besides });
}

const findTurnQueuedAt = SqlSchema.findOneOption({
  Request: Schema.Struct({
    userId: Schema.String,
    conversationId: Schema.String,
    turnId: Schema.String,
  }),
  Result: Schema.Struct({ queuedAt: InstantColumnSchema }),
  execute: ({ userId, conversationId, turnId }) =>
    Database.use((db) =>
      db
        .select({ queuedAt: turns.queuedAt })
        .from(turns)
        .where(
          and(
            ownedBy(turns.userId, userId),
            eq(turns.conversationId, conversationId),
            eq(turns.id, turnId),
          ),
        ),
    ),
});

const findTurnsBefore = findRows({
  Request: Schema.Struct({
    userId: Schema.String,
    conversationId: Schema.String,
    limit: Schema.Number,
    before: Schema.optionalKey(Schema.Struct({ queuedAt: Schema.Date, id: Schema.String })),
  }),
  decode: TURN_ROW_DECODERS,
  execute: ({ userId, conversationId, limit, before }) =>
    Database.use((db) =>
      db
        .select(TURN_FIELDS)
        .from(turns)
        .innerJoin(conversations, TURN_CONVERSATION_STANDS)
        .where(
          and(
            ownedBy(turns.userId, userId),
            eq(turns.conversationId, conversationId),
            before === undefined
              ? undefined
              : or(
                  lt(turns.queuedAt, before.queuedAt),
                  and(eq(turns.queuedAt, before.queuedAt), lt(turns.id, before.id)),
                ),
          ),
        )
        .orderBy(desc(turns.queuedAt), desc(turns.id))
        .limit(limit),
    ),
});

export interface TurnPage {
  readonly turns: readonly StoredTurnRecord[];
  readonly earlier: boolean;
}

export function turnsBefore(
  userId: string,
  conversationId: string,
  limit: number,
  before: string | undefined,
): Effect.Effect<TurnPage, StoreFailure, DatabaseServices> {
  return Effect.gen(function* () {
    let place: { queuedAt: Date; id: string } | undefined;

    if (before !== undefined) {
      const named = yield* findTurnQueuedAt({ userId, conversationId, turnId: before });

      if (Option.isNone(named)) return { turns: [], earlier: false };
      place = { queuedAt: named.value.queuedAt, id: before };
    }

    const size = pageLimit({ limit });

    const newestFirst = yield* findTurnsBefore({
      userId,
      conversationId,
      limit: size + 1,
      ...(place === undefined ? undefined : { before: place }),
    });

    return { turns: newestFirst.slice(0, size).reverse(), earlier: newestFirst.length > size };
  });
}

export type GitHubPullRequestWakeRow = RowOf<typeof findGitHubPullRequestWakes>;

const findGitHubPullRequestWakes = findRows({
  Request: Schema.Struct({
    userId: Schema.String,
    conversationId: Schema.String,
    repository: Schema.String,
    pullRequest: Schema.String,
  }),
  execute: (key) =>
    Database.use((db) =>
      db
        .select({
          id: messages.id,
          clientId: messages.clientId,
          event: sql<string>`${messages.metadata} ->> 'event'`,
          by: sql<string>`${messages.metadata} ->> 'by'`,
        })
        .from(messages)
        .where(
          and(
            ownedBy(messages.userId, key.userId),
            eq(messages.conversationId, key.conversationId),
            eq(messages.sender, MESSAGE_SENDER.GITHUB),
            standingLine(messages),
            sql`${messages.metadata} ->> 'channel' = ${MESSAGE_CHANNEL.GITHUB}`,
            sql`lower(${messages.metadata} ->> 'repository') = lower(${key.repository})`,
            sql`${messages.metadata} ->> 'number' = ${key.pullRequest}`,
            sql`${messages.metadata} ->> 'event' in (${GITHUB_LINE_EVENT.REVIEW}, ${GITHUB_LINE_EVENT.COMMENT})`,
            sql`${messages.metadata} ->> 'by' is not null`,
          ),
        )
        .orderBy(asc(messages.seq)),
    ),
});

export function listGitHubPullRequestWakes(
  userId: string,
  conversationId: string,
  repository: string,
  pullRequest: number,
): Effect.Effect<readonly GitHubPullRequestWakeRow[], StoreFailure, DatabaseServices> {
  return findGitHubPullRequestWakes({
    userId,
    conversationId,
    repository,
    pullRequest: String(pullRequest),
  });
}
