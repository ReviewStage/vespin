import { Effect, Schema } from "effect";
import { SqlClient, SqlSchema, type Statement } from "effect/sql";
import type { DatabaseServices, StoreFailure } from "../core/query.js";
import { RESUME_ROLE } from "../schemas/claude-session-entry.js";
import { deletingAttachments } from "./attachment-blob-tombstones.js";
import { CLOUD_PROJECT_KEY } from "./claude-session-entries.js";

type RetentionEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

type DeletesBatch = (limit: number) => RetentionEffect<number>;

const RowsSchema = Schema.Struct({ rows: Schema.Number });

const ConversationSchema = Schema.Struct({ conversationId: Schema.String });

const BeforeSchema = Schema.Struct({ before: Schema.Date });

const CountSchema = Schema.Struct({ before: Schema.Date, limit: Schema.Number });

const BatchSchema = Schema.Struct({
  conversationId: Schema.String,
  before: Schema.Date,
  limit: Schema.Number,
});

type Batch = typeof BatchSchema.Type;

const compactedLive = (client: SqlClient.SqlClient, before: Date) =>
  client`agent.compacted_at < ${before}
    and (agent.archived_at is null or agent.archived_at >= ${before})`;

const precedesCompaction = (client: SqlClient.SqlClient) =>
  client`stored.conversation_id = newest.conversation_id
    and stored.session_id = newest.session_id
    and (stored.project_key = newest.project_key
      or (newest.project_key = ${CLOUD_PROJECT_KEY.CANONICAL}
        and stored.project_key = ${CLOUD_PROJECT_KEY.INSTABOX}))
    and stored.subpath is null
    and stored.id < newest.resume_from
    and stored.resume_role in (${RESUME_ROLE.CONVERSATION}, ${RESUME_ROLE.COMPACTION})
    and not stored.opens`;

const newestCompactions = (
  client: SqlClient.SqlClient,
  before: Date,
  ofConversation: Statement.Fragment,
) => client`
  select conversation_id, project_key, session_id, resume_from from (
    select distinct on (marker.conversation_id, marker.project_key, marker.session_id) marker.*
      from (
        select stored.id, stored.conversation_id, stored.session_id, stored.resume_from,
            stored.created_at,
            case when stored.project_key = ${CLOUD_PROJECT_KEY.INSTABOX}
              then ${CLOUD_PROJECT_KEY.CANONICAL} else stored.project_key end as project_key
          from agent
          join claude_session_entries stored on stored.conversation_id = agent.conversation_id
          where ${compactedLive(client, before)} and ${ofConversation}
            and stored.subpath is null and stored.resume_role = ${RESUME_ROLE.COMPACTION}
      ) marker
      order by marker.conversation_id, marker.project_key, marker.session_id, marker.id desc
  ) latest
  where latest.resume_from is not null and latest.created_at < ${before}`;

const findArchivedConversations = SqlSchema.findAll({
  Request: BeforeSchema,
  Result: ConversationSchema,
  execute: ({ before }) =>
    Effect.flatMap(
      SqlClient.SqlClient,
      (client) => client`
        select agent.conversation_id as "conversationId" from agent
          where agent.archived_at < ${before}
            and exists (select 1 from claude_session_entries stored
              where stored.conversation_id = agent.conversation_id)
          order by agent.archived_at`,
    ),
});

const findCompactedConversations = SqlSchema.findAll({
  Request: BeforeSchema,
  Result: ConversationSchema,
  execute: ({ before }) =>
    Effect.flatMap(
      SqlClient.SqlClient,
      (client) => client`
        select agent.conversation_id as "conversationId" from agent
          where ${compactedLive(client, before)}
          order by agent.compacted_at`,
    ),
});

const deleteOpenings = SqlSchema.findOne({
  Request: BatchSchema,
  Result: RowsSchema,
  execute: ({ conversationId, before, limit }) =>
    Effect.flatMap(
      SqlClient.SqlClient,
      (client) => client`
        with archived as materialized (
          select 1 from agent
            where conversation_id = ${conversationId} and archived_at < ${before}
            for share
        ), gone as (
          delete from claude_session_entries where id = any (array(
            select stored.id from claude_session_entries stored
              where stored.conversation_id = ${conversationId} and stored.opens
                and exists (select 1 from archived)
              limit ${limit}))
            returning 1
        )
        select count(*)::int as rows from gone`,
    ),
});

const deleteArchivedBatch = SqlSchema.findOne({
  Request: BatchSchema,
  Result: RowsSchema,
  execute: ({ conversationId, before, limit }) =>
    Effect.flatMap(
      SqlClient.SqlClient,
      (client) => client`
        with archived as materialized (
          select conversation_id from agent
            where conversation_id = ${conversationId} and archived_at < ${before}
        ), unbroken as (
          delete from claude_broken_sessions
            where conversation_id in (select conversation_id from archived)
        ), gone as (
          delete from claude_session_entries where id = any (array(
            select stored.id from claude_session_entries stored
              where stored.conversation_id = ${conversationId}
                and exists (select 1 from archived)
              order by stored.project_key, stored.session_id, stored.subpath, stored.id
              limit ${limit}))
            returning 1
        )
        select count(*)::int as rows from gone`,
    ),
});

const deleteCompactedBatch = SqlSchema.findOne({
  Request: BatchSchema,
  Result: RowsSchema,
  execute: ({ conversationId, before, limit }) =>
    Effect.flatMap(
      SqlClient.SqlClient,
      (client) => client`
        with newest as materialized (${newestCompactions(
          client,
          before,
          client`agent.conversation_id = ${conversationId}`,
        )}), gone as (
          delete from claude_session_entries where id = any (array(
            select stored.id from newest
              join claude_session_entries stored on ${precedesCompaction(client)}
              where stored.conversation_id = ${conversationId}
              limit ${limit}))
            returning 1
        )
        select count(*)::int as rows from gone`,
    ),
});

const countArchived = SqlSchema.findOne({
  Request: CountSchema,
  Result: RowsSchema,
  execute: ({ before, limit }) =>
    Effect.flatMap(
      SqlClient.SqlClient,
      (client) => client`
        select count(*)::int as rows from (
          select 1 from (
            select conversation_id from agent where archived_at < ${before} order by archived_at
          ) archived
            cross join lateral (
              select 1 from claude_session_entries stored
                where stored.conversation_id = archived.conversation_id
                limit ${limit}
            ) entry
            limit ${limit}
        ) eligible`,
    ),
});

const countCompacted = SqlSchema.findOne({
  Request: CountSchema,
  Result: RowsSchema,
  execute: ({ before, limit }) =>
    Effect.flatMap(
      SqlClient.SqlClient,
      (client) => client`
        with newest as materialized (${newestCompactions(client, before, client`true`)})
        select count(*)::int as rows from (
          select 1 from newest join claude_session_entries stored on ${precedesCompaction(client)}
            limit ${limit}
        ) eligible`,
    ),
});

const rowsOf = <E, R>(
  counted: Effect.Effect<typeof RowsSchema.Type, E, R>,
): Effect.Effect<number, E, R> => Effect.map(counted, ({ rows }) => rows);

const archivedBatch = (batch: Batch) =>
  Effect.gen(function* () {
    const opened = yield* rowsOf(deleteOpenings(batch));

    if (opened === batch.limit) return opened;

    return opened + (yield* rowsOf(deleteArchivedBatch({ ...batch, limit: batch.limit - opened })));
  });

export function countSessionEntriesPastRetention(
  before: Date,
  limit: number,
): RetentionEffect<number> {
  return Effect.gen(function* () {
    const archived = yield* rowsOf(countArchived({ before, limit }));

    if (archived >= limit) return archived;

    return archived + (yield* rowsOf(countCompacted({ before, limit: limit - archived })));
  }).pipe(Effect.catchTag("NoSuchElementError", (error) => Effect.die(error)));
}

export const sessionEntryRetentionBatches = Effect.fnUntraced(function* (
  before: Date,
): Effect.fn.Return<DeletesBatch, StoreFailure, DatabaseServices> {
  const archived = yield* findArchivedConversations({ before });
  const compacted = yield* findCompactedConversations({ before });

  const targets = [
    ...archived.map((row) => ({ ...row, deleted: archivedBatch })),
    ...compacted.map((row) => ({
      ...row,
      deleted: (batch: Batch) => rowsOf(deleteCompactedBatch(batch)),
    })),
  ];

  let at = 0;

  return (limit) =>
    Effect.gen(function* () {
      while (true) {
        const target = targets[at];

        if (target === undefined) return 0;

        const rows = yield* deletingAttachments(
          target.deleted({ conversationId: target.conversationId, before, limit }),
        );

        if (rows < limit) at += 1;

        if (rows > 0) return rows;
      }
    }).pipe(Effect.catchTag("NoSuchElementError", (error) => Effect.die(error)));
});
