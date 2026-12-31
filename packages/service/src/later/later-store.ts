import {
  Database,
  type DatabaseServices,
  queryBuilder,
  type StoreFailure,
} from "@repo/database/core/query";
import { agentScope, itemScope } from "@repo/database/core/scope";
import type { MemberDatabase } from "@repo/database/core/scoped-db";
import { LATER_SUBJECT, type LaterSubjectKind } from "@repo/database/later-vocabulary";
import type { LaterSubject as StoredSubject } from "@repo/database/models/later-items";
import { agentTable } from "@repo/database/schemas/agent";
import { user } from "@repo/database/schemas/auth";
import { inboxItem } from "@repo/database/schemas/inbox";
import {
  inboxMessage,
  SHOWN_AUTHOR_USER_ID,
  SLACK_AUTHOR_NAME,
} from "@repo/database/schemas/inbox-message";
import { inboxMessageAlias } from "@repo/database/schemas/inbox-message-alias";
import { laterItem } from "@repo/database/schemas/later-item";
import { LATER_BOUNDS, type LaterRow, laterSubjectRowSchema } from "@repo/features/later-wire";
import { Viewer } from "@repo/wire";
import { and, eq, exists, inArray, isNotNull, or, type SQL, sql } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";

type LaterStoreEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

interface LaterKindRead {
  readonly reachedBy: (userId: string) => SQL;
  readonly workspace: SQL;
  readonly subject: SQL<unknown>;
}

const ITEM_OF_MESSAGE = (column: SQL) =>
  sql`(select ${column} from ${inboxItem} where ${inboxItem.id} = ${inboxMessage.itemId})`;

const AGENT_OF_MESSAGE = sql`coalesce(${inboxMessage.agentId}, ${ITEM_OF_MESSAGE(sql`${inboxItem.agentId}`)})`;

const WORKSPACE_OF_MESSAGE = sql`coalesce((select ${agentTable.organizationId} from ${agentTable} where ${agentTable.id} = ${inboxMessage.agentId}), ${ITEM_OF_MESSAGE(sql`${inboxItem.organizationId}`)})`;

const AGENT_TITLE = sql`(select ${agentTable.title} from ${agentTable} where ${agentTable.id} = ${AGENT_OF_MESSAGE})`;

function messageReachedBy(userId: string): SQL {
  const viewer = Viewer.cases.Member.make({ userId });

  const chatReached = exists(
    queryBuilder
      .select({ one: sql`1` })
      .from(agentTable)
      .where(and(eq(agentTable.id, inboxMessage.agentId), agentScope(viewer))),
  );

  const itemReached = exists(
    queryBuilder
      .select({ one: sql`1` })
      .from(inboxItem)
      .where(and(eq(inboxItem.id, inboxMessage.itemId), itemScope(viewer))),
  );

  return sql`((${isNotNull(inboxMessage.chatId)} and ${chatReached}) or (${isNotNull(inboxMessage.itemId)} and ${itemReached}))`;
}

const MESSAGE_SUBJECT = sql<unknown>`jsonb_build_object(
  'kind', ${LATER_SUBJECT.MESSAGE}::text,
  'messageId', ${inboxMessage.id},
  'agentId', ${AGENT_OF_MESSAGE},
  'chatId', ${inboxMessage.chatId},
  'threadRoot', ${inboxMessage.threadRoot},
  'itemId', ${inboxMessage.itemId},
  'taskId', ${ITEM_OF_MESSAGE(sql`${inboxItem.taskId}`)},
  'title', coalesce(${ITEM_OF_MESSAGE(sql`${inboxItem.title}`)}, ${AGENT_TITLE}),
  'authorUserId', ${SHOWN_AUTHOR_USER_ID},
  'authorName', coalesce(${SLACK_AUTHOR_NAME}, ${inboxMessage.authorName}, (select ${user.name} from ${user} where ${user.id} = ${inboxMessage.userId}), ${AGENT_TITLE}),
  'preview', left(${inboxMessage.text}, ${LATER_BOUNDS.PREVIEW_CHARS}::int),
  'sentAt', floor(extract(epoch from ${inboxMessage.createdAt}) * 1000)::float8
)`;

const LATER_KIND_READ: Record<LaterSubjectKind, LaterKindRead> = {
  [LATER_SUBJECT.MESSAGE]: {
    reachedBy: messageReachedBy,
    workspace: WORKSPACE_OF_MESSAGE,
    subject: MESSAGE_SUBJECT,
  },
};

const KIND_READS = Object.entries(LATER_KIND_READ);

function byKind(read: (kind: LaterKindRead) => SQL): SQL {
  const cases = KIND_READS.map(([kind, each]) => sql`when ${kind}::text then ${read(each)}`);

  return sql`(case ${laterItem.subjectKind} ${sql.join(cases, sql` `)} end)`;
}

export const LATER_SUBJECT_COLUMN = byKind((kind) => kind.subject);

export const LATER_WORKSPACE_COLUMN = byKind((kind) => kind.workspace);

export const LATER_AGENT = sql<string | null>`${AGENT_OF_MESSAGE}::text`;

export const LATER_TASK = sql<string | null>`(${ITEM_OF_MESSAGE(sql`${inboxItem.taskId}`)})::text`;

export function laterReachedBy(userId: string): SQL {
  return (
    and(
      eq(laterItem.userId, userId),
      sql`coalesce(${byKind((kind) => kind.reachedBy(userId))}, false)`,
    ) ?? sql`false`
  );
}

export const LATER_SUBJECT_JOINED = eq(inboxMessage.id, laterItem.messageId);

function millis(column: SQL | typeof laterItem.savedAt | typeof laterItem.remindAt) {
  return sql<number | null>`floor(extract(epoch from ${column}) * 1000)::float8`;
}

const LaterRowSchema = Schema.Struct({
  id: Schema.String,
  workspaceId: Schema.String,
  subject: laterSubjectRowSchema,
  savedAt: Schema.Number,
  remindAt: Schema.NullOr(Schema.Number),
  completedAt: Schema.NullOr(Schema.Number),
});

function selectLaterRows(where: SQL | undefined) {
  return Database.use((db) =>
    db
      .select({
        id: laterItem.id,
        workspaceId: LATER_WORKSPACE_COLUMN,
        subject: LATER_SUBJECT_COLUMN,
        savedAt: millis(laterItem.savedAt),
        remindAt: millis(laterItem.remindAt),
        completedAt: millis(laterItem.completedAt),
      })
      .from(laterItem)
      .leftJoin(inboxMessage, LATER_SUBJECT_JOINED)
      .where(where),
  );
}

const findLaterPlaces = SqlSchema.findAll({
  Request: Schema.Struct({ userId: Schema.String }),
  Result: Schema.Struct({
    agentId: Schema.NullOr(Schema.String),
    taskId: Schema.NullOr(Schema.String),
  }),
  execute: ({ userId }) =>
    Database.use((db) =>
      db
        .selectDistinct({ agentId: LATER_AGENT, taskId: LATER_TASK })
        .from(laterItem)
        .innerJoin(inboxMessage, LATER_SUBJECT_JOINED)
        .where(eq(laterItem.userId, userId)),
    ),
});

export function laterPlaces(userId: string) {
  return findLaterPlaces({ userId });
}

const findLaterRow = SqlSchema.findOneOption({
  Request: Schema.Struct({ userId: Schema.String, id: Schema.String }),
  Result: LaterRowSchema,
  execute: ({ userId, id }) => selectLaterRows(and(eq(laterItem.id, id), laterReachedBy(userId))),
});

const findLaterRowOfMessage = SqlSchema.findOneOption({
  Request: Schema.Struct({ userId: Schema.String, messageId: Schema.String }),
  Result: LaterRowSchema,
  execute: ({ userId, messageId }) =>
    selectLaterRows(and(eq(laterItem.messageId, messageId), laterReachedBy(userId))),
});

export function readLaterRow(
  db: MemberDatabase,
  id: string,
): LaterStoreEffect<Option.Option<LaterRow>> {
  return findLaterRow({ userId: db.userId, id });
}

type LaterRowOfSubject = {
  readonly [Kind in LaterSubjectKind]: (
    db: MemberDatabase,
    subject: Extract<StoredSubject, { readonly kind: Kind }>,
  ) => LaterStoreEffect<Option.Option<LaterRow>>;
};

const LATER_ROW_OF_SUBJECT: LaterRowOfSubject = {
  [LATER_SUBJECT.MESSAGE]: (db, { messageId }) =>
    findLaterRowOfMessage({ userId: db.userId, messageId }),
};

export function readLaterRowOf(
  db: MemberDatabase,
  subject: StoredSubject,
): LaterStoreEffect<Option.Option<LaterRow>> {
  return LATER_ROW_OF_SUBJECT[subject.kind](db, subject);
}

const findReachedMessage = SqlSchema.findOneOption({
  Request: Schema.Struct({
    userId: Schema.String,
    agentId: Schema.NullOr(Schema.String),
    chatId: Schema.NullOr(Schema.String),
    itemId: Schema.NullOr(Schema.String),
    messageId: Schema.NullOr(Schema.String),
  }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ userId, agentId, chatId, itemId, messageId }) =>
    Database.use((db) =>
      db
        .select({ id: inboxMessage.id })
        .from(inboxMessage)
        .where(
          and(
            agentId === null || chatId === null
              ? undefined
              : and(eq(inboxMessage.agentId, agentId), eq(inboxMessage.chatId, chatId)),
            itemId === null || messageId === null
              ? undefined
              : and(
                  or(
                    eq(inboxMessage.id, messageId),
                    inArray(
                      inboxMessage.id,
                      db
                        .select({ id: inboxMessageAlias.messageId })
                        .from(inboxMessageAlias)
                        .where(eq(inboxMessageAlias.twinId, messageId)),
                    ),
                  ),
                  eq(inboxMessage.itemId, itemId),
                ),
            messageReachedBy(userId),
          ),
        )
        .limit(1),
    ),
});

export interface MessagePlace {
  readonly agentId?: string;
  readonly chatId?: string;
  readonly itemId?: string;
  readonly messageId?: string;
}

export function reachedMessageId(
  db: MemberDatabase,
  place: MessagePlace,
): LaterStoreEffect<Option.Option<string>> {
  const chat = place.agentId !== undefined && place.chatId !== undefined;
  const item = place.itemId !== undefined && place.messageId !== undefined;

  if (chat === item) return Effect.succeed(Option.none());

  return Effect.map(
    findReachedMessage({
      userId: db.userId,
      agentId: place.agentId ?? null,
      chatId: place.chatId ?? null,
      itemId: place.itemId ?? null,
      messageId: place.messageId ?? null,
    }),
    Option.map((row) => row.id),
  );
}
