import { type WireValue, WireValueSchema } from "@repo/wire";
import { and, eq, inArray, type SQL, sql } from "drizzle-orm";
import type { AnyPgColumn, PgTable } from "drizzle-orm/pg-core";
import { Effect, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { LIVE_COUNT } from "../core/live-statement.js";
import {
  Database,
  type DatabaseServices,
  inTransaction,
  queryBuilder,
  type StoreFailure,
} from "../core/query.js";
import { agentTable } from "../schemas/agent.js";
import { agentApproval } from "../schemas/agent-approval.js";
import { claudeSessionEntries } from "../schemas/claude-session-entry.js";
import { conversations, messages, turns } from "../schemas/storage.js";
import { workspaceEnvironmentVariable as variable } from "../schemas/workspace-environment-variable.js";
import { partsNow, streamLanded } from "./message-stream.js";

export const SCRUBBED_STORE = {
  MESSAGES: "messages",
  TURNS: "turns",
  CONVERSATIONS: "conversations",
  AGENT_APPROVAL: "agent_approval",
} as const;

export type ScrubbedStore = (typeof SCRUBBED_STORE)[keyof typeof SCRUBBED_STORE];

export const COUNTED_STORE = {
  CLAUDE_SESSION_ENTRIES: "claude_session_entries",
} as const;

export type CountedStore = (typeof COUNTED_STORE)[keyof typeof COUNTED_STORE];

export interface SecretNeedles {
  readonly raw: readonly string[];
  readonly json: readonly string[];
}

export interface HeldContent {
  readonly id: string;
  readonly conversationId: string;
  readonly content: WireValue;
}

type ScrubEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

interface StoreColumns {
  readonly table: PgTable;
  readonly id: AnyPgColumn;
  readonly conversation: AnyPgColumn;
  readonly content: AnyPgColumn | SQL;
  readonly json: boolean;
}

const COLUMNS_OF: Readonly<Record<ScrubbedStore | CountedStore, StoreColumns>> = {
  [SCRUBBED_STORE.MESSAGES]: {
    table: messages,
    id: messages.id,
    conversation: messages.conversationId,
    content: partsNow(messages),
    json: true,
  },
  [SCRUBBED_STORE.TURNS]: {
    table: turns,
    id: turns.id,
    conversation: turns.conversationId,
    content: turns.failureDetail,
    json: false,
  },
  [SCRUBBED_STORE.CONVERSATIONS]: {
    table: conversations,
    id: conversations.id,
    conversation: conversations.id,
    content: conversations.nativeProjection,
    json: true,
  },
  [SCRUBBED_STORE.AGENT_APPROVAL]: {
    table: agentApproval,
    id: agentApproval.id,
    conversation: agentApproval.conversationId,
    content: agentApproval.ask,
    json: true,
  },
  [COUNTED_STORE.CLAUDE_SESSION_ENTRIES]: {
    table: claudeSessionEntries,
    id: claudeSessionEntries.id,
    conversation: claudeSessionEntries.conversationId,
    content: claudeSessionEntries.entry,
    json: true,
  },
};

function textOf(columns: StoreColumns): SQL {
  return columns.json ? sql`${columns.content}::text` : sql`${columns.content}`;
}

function needlesOf(columns: StoreColumns, needles: SecretNeedles): string {
  return JSON.stringify(columns.json ? needles.json : needles.raw);
}

function holdsAny(columns: StoreColumns, needles: SecretNeedles): SQL {
  return sql`exists (
    select 1 from jsonb_array_elements_text(${needlesOf(columns, needles)}::jsonb) as needle(value)
    where strpos(${textOf(columns)}, needle.value) > 0
  )`;
}

function within(columns: StoreColumns, conversationIds: readonly string[]) {
  return and(
    inArray(columns.conversation, [...conversationIds]),
    sql`${columns.content} is not null`,
  );
}

export const listWorkspacesWithSecrets = SqlSchema.findAll({
  Request: Schema.Void,
  Result: Schema.Struct({ organizationId: Schema.String }),
  execute: () =>
    Database.use((db) =>
      db
        .selectDistinct({ organizationId: variable.organizationId })
        .from(variable)
        .where(eq(variable.secret, true))
        .orderBy(variable.organizationId),
    ),
});

const ConversationSchema = Schema.Struct({ id: Schema.String });

export interface ConversationPage {
  readonly roots: readonly string[];
  readonly conversations: readonly string[];
}

export const reachedConversationPage = Effect.fnUntraced(function* (
  organizationId: string,
  after: string | null,
  limit: number,
): Effect.fn.Return<ConversationPage, StoreFailure, DatabaseServices> {
  const roots = yield* SqlSchema.findAll({
    Request: Schema.Void,
    Result: ConversationSchema,
    execute: () =>
      Database.use((db) =>
        db
          .select({ id: sql<string>`${agentTable.conversationId}::text` })
          .from(agentTable)
          .where(
            and(
              eq(agentTable.organizationId, organizationId),
              after === null ? undefined : sql`${agentTable.conversationId} > ${after}::uuid`,
            ),
          )
          .orderBy(agentTable.conversationId)
          .limit(limit),
      ),
  })(undefined);

  const rootIds = roots.map((row) => row.id);

  if (rootIds.length === 0) return { roots: [], conversations: [] };

  const reached = yield* SqlSchema.findAll({
    Request: Schema.Void,
    Result: ConversationSchema,
    execute: () =>
      Database.use((db) =>
        db.select({ id: sql<string>`reached.id::text` }).from(
          sql`(with recursive reached(id) as (
              select ${conversations.id} from ${conversations}
              where ${inArray(conversations.id, rootIds)}
              union
              select ${conversations.id} from ${conversations}
              join reached on ${conversations.parentConversationId} = reached.id
            ) select id from reached) as reached`,
        ),
      ),
  })(undefined);

  return { roots: rootIds, conversations: reached.map((row) => row.id) };
});

const CountSchema = Schema.Struct({ count: Schema.Number });

export function countHeldIn(
  store: ScrubbedStore | CountedStore,
  conversationIds: readonly string[],
  needles: SecretNeedles,
): ScrubEffect<number> {
  const columns = COLUMNS_OF[store];

  return Effect.map(
    SqlSchema.findAll({
      Request: Schema.Void,
      Result: CountSchema,
      execute: () =>
        Database.use((db) =>
          db
            .select({ count: LIVE_COUNT })
            .from(columns.table)
            .where(and(within(columns, conversationIds), holdsAny(columns, needles))),
        ),
    })(undefined),
    (rows) => rows[0]?.count ?? 0,
  );
}

const NeedleRowsSchema = Schema.Record(Schema.String, Schema.Number);

export function countEachNeedleIn(
  store: ScrubbedStore,
  conversationIds: readonly string[],
  needles: SecretNeedles,
): ScrubEffect<readonly number[]> {
  const columns = COLUMNS_OF[store];
  const each = columns.json ? needles.json : needles.raw;

  const counted = Object.fromEntries(
    each.map((needle, index) => [
      String(index),
      sql<number>`(count(*) filter (where strpos(${textOf(columns)}, ${needle}) > 0))::int`,
    ]),
  );

  return Effect.map(
    SqlSchema.findAll({
      Request: Schema.Void,
      Result: NeedleRowsSchema,
      execute: () =>
        Database.use((db) =>
          db
            .select(counted)
            .from(columns.table)
            .where(and(within(columns, conversationIds), holdsAny(columns, needles))),
        ),
    })(undefined),
    (rows) => each.map((_, index) => rows[0]?.[String(index)] ?? 0),
  );
}

const HeldSchema = Schema.Struct({
  id: Schema.String,
  conversationId: Schema.String,
  content: WireValueSchema,
});

export function readHeldIn(
  store: ScrubbedStore,
  conversationIds: readonly string[],
  needles: SecretNeedles,
  afterRow: string | null,
  limit: number,
): ScrubEffect<readonly HeldContent[]> {
  const columns = COLUMNS_OF[store];

  return SqlSchema.findAll({
    Request: Schema.Void,
    Result: HeldSchema,
    execute: () =>
      Database.use((db) =>
        db
          .select({
            id: sql<string>`${columns.id}::text`,
            conversationId: sql<string>`${columns.conversation}::text`,
            content: columns.content,
          })
          .from(columns.table)
          .where(
            and(
              within(columns, conversationIds),
              holdsAny(columns, needles),
              afterRow === null ? undefined : sql`${columns.id} > ${afterRow}::uuid`,
            ),
          )
          .orderBy(columns.id)
          .limit(limit),
      ),
  })(undefined);
}

const ReplaceSchema = Schema.Struct({
  id: Schema.String,
  conversationId: Schema.String,
  was: Schema.String,
  now: Schema.String,
});

type Replace = typeof ReplaceSchema.Type;

const UpdatedSchema = Schema.Struct({ id: Schema.String });

const lockConversation = SqlSchema.void({
  Request: Schema.String,
  execute: (conversationId) =>
    Database.use((db) =>
      db
        .select({ id: conversations.id })
        .from(conversations)
        .where(eq(conversations.id, conversationId))
        .for("update"),
    ),
});

const swapMessageParts = SqlSchema.findAll({
  Request: ReplaceSchema,
  Result: UpdatedSchema,
  execute: (row) => {
    const bumped = queryBuilder
      .$with("bumped", { journalRevision: conversations.journalRevision })
      .as(
        sql`update ${conversations}
          set ${sql.identifier(conversations.journalRevision.name)} = ${conversations.journalRevision} + 1
          where ${eq(conversations.id, row.conversationId)}
            and exists (
              select 1 from ${messages}
              where ${eq(messages.id, row.id)} and ${partsNow(messages)} = ${row.was}::jsonb
            )
          returning ${conversations.journalRevision}`,
      );

    return Database.use((db) =>
      db
        .with(bumped, streamLanded(row.id, bumped))
        .update(messages)
        .set({
          parts: sql`${row.now}::jsonb`,
          revision: sql`(select ${bumped.journalRevision} from ${bumped})`,
        })
        .where(and(eq(messages.id, row.id), sql`${partsNow(messages)} = ${row.was}::jsonb`))
        .returning({ id: sql<string>`${messages.id}::text` }),
    );
  },
});

const replaceMessageParts = (row: Replace) =>
  inTransaction(Effect.andThen(lockConversation(row.conversationId), swapMessageParts(row)));

const replaceFailureDetail = SqlSchema.findAll({
  Request: ReplaceSchema,
  Result: UpdatedSchema,
  execute: (row) =>
    Database.use((db) =>
      db
        .update(turns)
        .set({ failureDetail: row.now })
        .where(and(eq(turns.id, row.id), eq(turns.failureDetail, row.was)))
        .returning({ id: sql<string>`${turns.id}::text` }),
    ),
});

const replaceNativeProjection = SqlSchema.findAll({
  Request: ReplaceSchema,
  Result: UpdatedSchema,
  execute: (row) =>
    Database.use((db) =>
      db
        .update(conversations)
        .set({ nativeProjection: sql`${row.now}::jsonb` })
        .where(
          and(
            eq(conversations.id, row.id),
            sql`${conversations.nativeProjection} = ${row.was}::jsonb`,
          ),
        )
        .returning({ id: sql<string>`${conversations.id}::text` }),
    ),
});

const replaceApprovalAsk = SqlSchema.findAll({
  Request: ReplaceSchema,
  Result: UpdatedSchema,
  execute: (row) =>
    Database.use((db) =>
      db
        .update(agentApproval)
        .set({ ask: sql`${row.now}::jsonb` })
        .where(and(eq(agentApproval.id, row.id), sql`${agentApproval.ask} = ${row.was}::jsonb`))
        .returning({ id: sql<string>`${agentApproval.id}::text` }),
    ),
});

const REPLACE_OF: Readonly<
  Record<ScrubbedStore, (row: Replace) => ScrubEffect<readonly { readonly id: string }[]>>
> = {
  [SCRUBBED_STORE.MESSAGES]: replaceMessageParts,
  [SCRUBBED_STORE.TURNS]: replaceFailureDetail,
  [SCRUBBED_STORE.CONVERSATIONS]: replaceNativeProjection,
  [SCRUBBED_STORE.AGENT_APPROVAL]: replaceApprovalAsk,
};

export function replaceHeld(
  store: ScrubbedStore,
  held: HeldContent,
  scrubbed: WireValue,
): ScrubEffect<boolean> {
  const json = COLUMNS_OF[store].json;
  const encode = (value: WireValue) => (json ? JSON.stringify(value) : String(value));

  return Effect.map(
    REPLACE_OF[store]({
      id: held.id,
      conversationId: held.conversationId,
      was: encode(held.content),
      now: encode(scrubbed),
    }),
    (updated) => updated.length > 0,
  );
}
