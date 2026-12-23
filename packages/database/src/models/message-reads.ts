import {
  GITHUB_LINE_EVENT,
  MESSAGE_CHANNEL,
  MESSAGE_ROLE,
  type MessageRole,
  type SchemaPath,
  type SchemaRead,
  type SchemaRefusal,
  TURN_ORIGIN,
  TURN_STATUS,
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
  not,
  notExists,
  or,
  type SQL,
  type SQLWrapper,
  sql,
} from "drizzle-orm";
import { type AnyPgColumn, alias } from "drizzle-orm/pg-core";
import { DateTime, Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, queryBuilder, type StoreFailure } from "../core/query.js";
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
import { HANDED_SWITCH_KEY } from "./handed-switch.js";
import { partsNow, revisionNow, streamedPast } from "./message-stream.js";

const TurnOriginSchema = Schema.Literals(Object.values(TURN_ORIGIN));
const TurnStatusSchema = Schema.Literals(Object.values(TURN_STATUS));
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
  parts: partsNow(messages),
  metadata: messages.metadata,
  createdAt: messages.createdAt,
  placedAt: messages.placedAt,
  finishedAt: messages.finishedAt,
  revision: revisionNow(messages),
};

const SELECTED_MESSAGE_FIELDS = {
  id: Schema.String,
  conversationId: Schema.String,
  seq: EpochMillisColumnSchema,
  turnId: Schema.NullOr(Schema.String),
  clientId: Schema.String,
  role: MessageRoleSchema,
  parts: WireValueSchema,
  metadata: Schema.NullOr(WireValueSchema),
  createdAt: InstantColumnSchema,
  placedAt: InstantColumnSchema,
  finishedAt: Schema.NullOr(InstantColumnSchema),
  revision: Schema.NullOr(EpochMillisColumnSchema),
} as const;

const SelectedMessageRowSchema = Schema.Struct(SELECTED_MESSAGE_FIELDS);

type SelectedMessage = typeof SelectedMessageRowSchema.Type;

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

const findRecentMessages = SqlSchema.findAll({
  Request: Schema.Struct({
    conversationId: Schema.String,
    userId: Schema.String,
    limit: Schema.Number,
  }),
  Result: SelectedMessageRowSchema,
  execute: (options) =>
    Database.use((db) =>
      db
        .select(MESSAGE_FIELDS)
        .from(messages)
        .innerJoin(conversations, MESSAGE_CONVERSATION_STANDS)
        .where(
          and(
            eq(messages.conversationId, options.conversationId),
            eq(messages.userId, options.userId),
            isNotNull(messages.finishedAt),
            inArray(messages.role, [MESSAGE_ROLE.USER, MESSAGE_ROLE.ASSISTANT]),
          ),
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

const findTurnOpeners = SqlSchema.findAll({
  Request: Schema.Struct({
    conversationId: Schema.String,
    userId: Schema.String,
    turnIds: Schema.Array(Schema.String),
  }),
  Result: SelectedMessageRowSchema,
  execute: (options) =>
    Database.use((db) =>
      db
        .selectDistinctOn([messages.turnId], MESSAGE_FIELDS)
        .from(messages)
        .innerJoin(conversations, MESSAGE_CONVERSATION_STANDS)
        .where(
          and(
            eq(messages.conversationId, options.conversationId),
            eq(messages.userId, options.userId),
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

const findMessagesBefore = SqlSchema.findAll({
  Request: Schema.Struct({
    conversationId: Schema.String,
    userId: Schema.String,
    before: Schema.Number,
    limit: Schema.Number,
  }),
  Result: SelectedMessageRowSchema,
  execute: (options) =>
    Database.use((db) =>
      db
        .select(MESSAGE_FIELDS)
        .from(messages)
        .innerJoin(conversations, MESSAGE_CONVERSATION_STANDS)
        .where(
          and(
            eq(messages.conversationId, options.conversationId),
            eq(messages.userId, options.userId),
            lt(messages.seq, options.before),
          ),
        )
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

const findMessagesFrom = SqlSchema.findAll({
  Request: Schema.Struct({
    conversationId: Schema.String,
    userId: Schema.String,
    from: Schema.Number,
    limit: Schema.Number,
  }),
  Result: SelectedMessageRowSchema,
  execute: (options) =>
    Database.use((db) =>
      db
        .select(MESSAGE_FIELDS)
        .from(messages)
        .innerJoin(conversations, MESSAGE_CONVERSATION_STANDS)
        .where(
          and(
            eq(messages.conversationId, options.conversationId),
            eq(messages.userId, options.userId),
            gte(messages.seq, options.from),
          ),
        )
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
            eq(messages.userId, options.userId),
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

const findMessagesPast = SqlSchema.findAll({
  Request: Schema.Struct({
    conversationId: Schema.String,
    userId: Schema.String,
    seq: Schema.Number,
    revision: Schema.Number,
    limit: Schema.Number,
  }),
  Result: Schema.Struct({
    ...SELECTED_MESSAGE_FIELDS,
    changed: Schema.Boolean,
    place: EpochMillisColumnSchema,
  }),
  execute: (options) =>
    Database.use((db) => {
      const ranked = db.$with(RANKED_PAST).as(
        db
          .select({
            id: messages.id,
            revision: revisionNow(messages).as("revision"),
            changed: sql<boolean>`${messages.seq} <= ${options.seq}`.as("changed"),
            place:
              sql<number>`row_number() over (order by ${messages.seq} > ${options.seq}, case when ${messages.seq} <= ${options.seq} then ${revisionNow(messages)} end, ${messages.seq})`.as(
                "place",
              ),
          })
          .from(messages)
          .innerJoin(conversations, MESSAGE_CONVERSATION_STANDS)
          .where(
            and(
              eq(messages.conversationId, options.conversationId),
              eq(messages.userId, options.userId),
              or(
                gt(messages.seq, options.seq),
                and(
                  lte(messages.seq, options.seq),
                  or(
                    gt(messages.revision, options.revision),
                    eq(
                      messages.id,
                      sql`any(${streamedPast(options.conversationId, options.revision)})`,
                    ),
                  ),
                ),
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
            eq(conversations.userId, options.userId),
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

const findCallLines = SqlSchema.findAll({
  Request: Schema.Struct({
    conversationId: Schema.String,
    userId: Schema.String,
    callId: Schema.String,
    limit: Schema.Number,
  }),
  Result: SelectedMessageRowSchema,
  execute: (options) =>
    Database.use((db) =>
      db
        .select(MESSAGE_FIELDS)
        .from(messages)
        .innerJoin(conversations, MESSAGE_CONVERSATION_STANDS)
        .where(
          and(
            eq(messages.conversationId, options.conversationId),
            eq(messages.userId, options.userId),
            sql`${messages.metadata} ->> 'voice_session_id' = ${options.callId}`,
          ),
        )
        .orderBy(desc(messages.seq))
        .limit(options.limit),
    ),
});

export function listCallLines(
  userId: string,
  conversationId: string,
  callId: string,
  tools: ToolSet,
): Effect.Effect<MessageListRead, StoreFailure, DatabaseServices> {
  return Effect.flatMap(
    findCallLines({ conversationId, userId, callId, limit: MAXIMUM_READ_PAGE }),
    (selected) => readSelected(selected.toReversed(), tools),
  );
}

const findHighestSeq = SqlSchema.findAll({
  Request: Schema.Struct({ conversationId: Schema.String, userId: Schema.String }),
  Result: Schema.Struct({ seq: Schema.Number }),
  execute: (options) =>
    Database.use((db) =>
      db
        .select({ seq: sql<number>`coalesce(max(${messages.seq}), 0)`.mapWith(Number) })
        .from(messages)
        .where(
          and(
            eq(messages.conversationId, options.conversationId),
            eq(messages.userId, options.userId),
          ),
        ),
    ),
});

export function messageCursorNow(
  userId: string,
  conversationId: string,
): Effect.Effect<MessageCursor, StoreFailure, DatabaseServices> {
  return Effect.gen(function* () {
    const standing = yield* findJournalRevision({ conversationId, userId });

    if (Option.isNone(standing)) return { seq: 0, revision: 0 };
    const [highest] = yield* findHighestSeq({ conversationId, userId });

    return { seq: highest?.seq ?? 0, revision: standing.value.journalRevision };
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
            where ${and(eq(messages.conversationId, conversations.id), eq(messages.userId, options.userId))}
          )`,
          revision: conversations.journalRevision,
          rewound: conversations.rewoundRevision,
        })
        .from(conversations)
        .where(
          and(
            eq(conversations.id, options.conversationId),
            eq(conversations.userId, options.userId),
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

function partsTail(tail: number) {
  return sql`(select coalesce(jsonb_agg(tail.part order by tail.place), '[]'::jsonb) from jsonb_array_elements(${partsNow(messages)}) with ordinality as tail(part, place) where tail.place > jsonb_array_length(${partsNow(messages)}) - ${tail})`.mapWith(
    messages.parts,
  );
}

const findNewestJournalOf = SqlSchema.findAll({
  Request: Schema.Struct({
    conversationIds: Schema.Array(Schema.String),
    tailParts: Schema.optional(Schema.Int),
  }),
  Result: SelectedMessageRowSchema,
  execute: ({ conversationIds, tailParts }) =>
    Database.use((db) =>
      db
        .selectDistinctOn(
          [messages.conversationId],
          tailParts === undefined
            ? MESSAGE_FIELDS
            : { ...MESSAGE_FIELDS, parts: partsTail(tailParts) },
        )
        .from(messages)
        .innerJoin(conversations, MESSAGE_CONVERSATION_STANDS)
        .where(
          and(
            inArray(messages.conversationId, [...conversationIds]),
            eq(messages.role, MESSAGE_ROLE.ASSISTANT),
          ),
        )
        .orderBy(messages.conversationId, desc(messages.seq)),
    ),
});

export function newestJournalsOfReached(
  conversationIds: readonly string[],
  tools: ToolSet,
  tailParts?: number,
): Effect.Effect<ReadonlyMap<string, StoredMessageRecord>, StoreFailure, DatabaseServices> {
  if (conversationIds.length === 0) return Effect.succeed(new Map());

  return Effect.flatMap(
    findNewestJournalOf({ conversationIds, ...optionalField("tailParts", tailParts) }),
    (selected) =>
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

const findMessageByClientIdRow = SqlSchema.findAll({
  Request: Schema.Struct({
    conversationId: Schema.String,
    userId: Schema.String,
    clientId: Schema.String,
  }),
  Result: SelectedMessageRowSchema,
  execute: (options) =>
    Database.use((db) =>
      db
        .select(MESSAGE_FIELDS)
        .from(messages)
        .innerJoin(conversations, MESSAGE_CONVERSATION_STANDS)
        .where(
          and(
            eq(messages.conversationId, options.conversationId),
            eq(messages.userId, options.userId),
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

const findMessageByIdRow = SqlSchema.findAll({
  Request: Schema.Struct({
    conversationId: Schema.String,
    userId: Schema.String,
    messageId: Schema.String,
  }),
  Result: SelectedMessageRowSchema,
  execute: (options) =>
    Database.use((db) =>
      db
        .select(MESSAGE_FIELDS)
        .from(messages)
        .innerJoin(conversations, MESSAGE_CONVERSATION_STANDS)
        .where(
          and(
            eq(messages.conversationId, options.conversationId),
            eq(messages.userId, options.userId),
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

const LatestTurnRowSchema = Schema.Struct({
  conversationId: Schema.String,
  id: Schema.String,
  status: Schema.String,
  runtimeTurnId: Schema.NullOr(Schema.String),
  failure: Schema.NullOr(Schema.String),
  failureDetail: Schema.NullOr(Schema.String),
  cancelRequestedAt: Schema.NullOr(InstantColumnSchema),
  queuedAt: InstantColumnSchema,
  startedAt: Schema.NullOr(InstantColumnSchema),
  settledAt: Schema.NullOr(InstantColumnSchema),
  leaseUntil: Schema.NullOr(InstantColumnSchema),
  waitsUntil: Schema.NullOr(InstantColumnSchema),
  waitsOnCap: Schema.Boolean,
  waitsOnDevice: Schema.Boolean,
  model: Schema.NullOr(Schema.String),
  usage: Schema.NullOr(TurnUsageColumnSchema),
  fastRefused: Schema.Boolean,
});

const ConversationsReadSchema = Schema.Struct({
  userId: Schema.NullOr(Schema.String),
  conversationIds: Schema.Array(Schema.String),
});

const findLatestTurns = SqlSchema.findAll({
  Request: ConversationsReadSchema,
  Result: LatestTurnRowSchema,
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
            userId === null ? undefined : eq(turns.userId, userId),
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
  Result: Schema.Struct({ sender: Schema.String }),
  execute: ({ conversationId, userId, turnId }) =>
    Database.use((db) =>
      db
        .selectDistinct({ sender: sql<string>`${messages.sender}` })
        .from(messages)
        .where(
          and(
            eq(messages.conversationId, conversationId),
            eq(messages.userId, userId),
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
            eq(messages.userId, userId),
            eq(messages.conversationId, conversationId),
            sql`${messages.parts} @> ${JSON.stringify([{ type: SESSION_CLEARED_PART }])}::jsonb`,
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
            eq(conversations.userId, userId),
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
            eq(messages.userId, userId),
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

const LastSettledTurnRowSchema = Schema.Struct({
  conversationId: Schema.String,
  settledAt: InstantColumnSchema,
});

const findLastSettledTurns = SqlSchema.findAll({
  Request: Schema.Struct({ conversationIds: Schema.Array(Schema.String) }),
  Result: LastSettledTurnRowSchema,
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

export const COALESCED_LINE_SEPARATOR = "\n\n";

const receipt = alias(messages, "receipt");

const fencedWords = (parts: AnyPgColumn) =>
  sql`${COALESCED_LINE_SEPARATOR} || (${parts} -> 0 ->> 'text') || ${COALESCED_LINE_SEPARATOR}`;

export function noReceiptOfLine() {
  return notExists(
    queryBuilder
      .select({ id: receipt.id })
      .from(receipt)
      .where(
        and(
          eq(receipt.conversationId, messages.conversationId),
          eq(receipt.role, MESSAGE_ROLE.USER),
          isNotNull(receipt.turnId),
          gt(receipt.seq, messages.seq),
          sql`strpos(${fencedWords(receipt.parts)}, ${fencedWords(messages.parts)}) > 0`,
        ),
      ),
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
            eq(messages.userId, key.userId),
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

const TurnRowSchema = Schema.Struct({
  id: Schema.String,
  userId: Schema.String,
  conversationId: Schema.String,
  origin: TurnOriginSchema,
  status: TurnStatusSchema,
  runtimeTurnId: Schema.NullOr(Schema.String),
  model: Schema.NullOr(Schema.String),
  reasoningEffort: Schema.NullOr(Schema.String),
  promptHash: Schema.NullOr(Schema.String),
  toolSetHash: Schema.NullOr(Schema.String),
  responseIds: Schema.NullOr(Schema.Array(Schema.String)),
  usage: Schema.NullOr(WireValueSchema),
  queuedAt: InstantColumnSchema,
  startedAt: Schema.NullOr(InstantColumnSchema),
  settledAt: Schema.NullOr(InstantColumnSchema),
  failure: Schema.NullOr(Schema.String),
  cancelRequestedAt: Schema.NullOr(InstantColumnSchema),
  fastRefused: Schema.Boolean,
  files: Schema.NullOr(WireValueSchema),
});

export type StoredTurnRecord = typeof TurnRowSchema.Type;

const TurnRowsSchema = Schema.Array(TurnRowSchema);

export function turnsNamed(
  userId: string,
  turnIds: readonly string[],
): Effect.Effect<readonly StoredTurnRecord[], StoreFailure, DatabaseServices> {
  if (turnIds.length === 0) return Effect.succeed([]);

  return Effect.flatMap(
    Database.use((db) =>
      db
        .select(TURN_FIELDS)
        .from(turns)
        .innerJoin(conversations, TURN_CONVERSATION_STANDS)
        .where(and(eq(turns.userId, userId), inArray(turns.id, [...turnIds])))
        .orderBy(asc(TURN_CHANGED_AT), asc(turns.id)),
    ),
    (rows) => Schema.decodeUnknownEffect(TurnRowsSchema)(rows),
  );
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
            eq(turns.userId, userId),
            eq(turns.conversationId, conversationId),
            eq(turns.id, turnId),
          ),
        ),
    ),
});

const findTurnsBefore = SqlSchema.findAll({
  Request: Schema.Struct({
    userId: Schema.String,
    conversationId: Schema.String,
    limit: Schema.Number,
    before: Schema.optionalKey(Schema.Struct({ queuedAt: Schema.Date, id: Schema.String })),
  }),
  Result: TurnRowSchema,
  execute: ({ userId, conversationId, limit, before }) =>
    Database.use((db) =>
      db
        .select(TURN_FIELDS)
        .from(turns)
        .innerJoin(conversations, TURN_CONVERSATION_STANDS)
        .where(
          and(
            eq(turns.userId, userId),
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

const GitHubPullRequestWakeRowSchema = Schema.Struct({
  id: Schema.String,
  clientId: Schema.String,
  event: Schema.String,
  by: Schema.String,
});

export type GitHubPullRequestWakeRow = typeof GitHubPullRequestWakeRowSchema.Type;

const findGitHubPullRequestWakes = SqlSchema.findAll({
  Request: Schema.Struct({
    userId: Schema.String,
    conversationId: Schema.String,
    repository: Schema.String,
    pullRequest: Schema.String,
  }),
  Result: GitHubPullRequestWakeRowSchema,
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
            eq(messages.userId, key.userId),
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
