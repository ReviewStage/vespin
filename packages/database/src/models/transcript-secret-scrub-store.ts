import { type WireValue, WireValueSchema } from "@repo/wire";
import { and, eq, gt, type SQL, type SQLWrapper, sql } from "drizzle-orm";
import type { AnyPgColumn, PgTable } from "drizzle-orm/pg-core";
import { Effect, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { LIVE_COUNT } from "../core/live-statement.js";
import { Database, type DatabaseServices, queryBuilder, type StoreFailure } from "../core/query.js";
import { agentTable } from "../schemas/agent.js";
import { agentApproval } from "../schemas/agent-approval.js";
import { claudeSessionEntries } from "../schemas/claude-session-entry.js";
import { conversations, messages, turns } from "../schemas/storage.js";
import { workspaceEnvironmentVariable as variable } from "../schemas/workspace-environment-variable.js";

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
  readonly content: AnyPgColumn;
  readonly json: boolean;
}

const COLUMNS_OF: Readonly<Record<ScrubbedStore | CountedStore, StoreColumns>> = {
  [SCRUBBED_STORE.MESSAGES]: {
    table: messages,
    id: messages.id,
    conversation: messages.conversationId,
    content: messages.parts,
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

function reachedConversations(organizationId: string): SQL {
  return sql`(with recursive reached(id) as (
      select ${agentTable.conversationId} from ${agentTable}
      where ${agentTable.organizationId} = ${organizationId}
      union
      select ${conversations.id} from ${conversations}
      join reached on ${conversations.parentConversationId} = reached.id
    ) select id from reached)`;
}

function holdsAny(content: SQLWrapper, needles: readonly string[], json: boolean): SQL {
  const text = json ? sql`${content}::text` : sql`${content}`;

  return sql`exists (
    select 1 from jsonb_array_elements_text(${JSON.stringify(needles)}::jsonb) as needle(value)
    where strpos(${text}, needle.value) > 0
  )`;
}

function matching(
  store: ScrubbedStore | CountedStore,
  organizationId: string,
  needles: SecretNeedles,
) {
  const columns = COLUMNS_OF[store];

  return and(
    sql`${columns.conversation} in ${reachedConversations(organizationId)}`,
    sql`${columns.content} is not null`,
    holdsAny(columns.content, columns.json ? needles.json : needles.raw, columns.json),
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

const CountSchema = Schema.Struct({ count: Schema.Number });

export function countHolding(
  store: ScrubbedStore | CountedStore,
  organizationId: string,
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
            .where(matching(store, organizationId, needles)),
        ),
    })(undefined),
    (rows) => rows[0]?.count ?? 0,
  );
}

const HeldSchema = Schema.Struct({
  id: Schema.String,
  conversationId: Schema.String,
  content: WireValueSchema,
});

export function readHolding(
  store: ScrubbedStore,
  organizationId: string,
  needles: SecretNeedles,
  limit: number,
  after: string | undefined,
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
              matching(store, organizationId, needles),
              after === undefined ? undefined : gt(columns.id, after),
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

const replaceMessageParts = SqlSchema.findAll({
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
              where ${eq(messages.id, row.id)} and ${messages.parts} = ${row.was}::jsonb
            )
          returning ${conversations.journalRevision}`,
      );

    return Database.use((db) =>
      db
        .with(bumped)
        .update(messages)
        .set({
          parts: sql`${row.now}::jsonb`,
          revision: sql`(select ${bumped.journalRevision} from ${bumped})`,
        })
        .where(and(eq(messages.id, row.id), sql`${messages.parts} = ${row.was}::jsonb`))
        .returning({ id: sql<string>`${messages.id}::text` }),
    );
  },
});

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
