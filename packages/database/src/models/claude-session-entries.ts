import { RUNNER_TRANSCRIPTS } from "@repo/agent-runner/protocol";
import { and, asc, desc, eq, gt, inArray, isNotNull, isNull, lte, max, sql } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import {
  claudeBrokenSessions,
  claudeSessionEntries,
  claudeSessionMarkBackfill,
  claudeSessionMarkScan,
  RESUME_ROLE,
  type ResumeRole,
} from "../schemas/claude-session-entry.js";
import { conversations } from "../schemas/storage.js";

type EntryEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

const PAGE_ENTRIES = 20_000;
const PAGE_BYTES = 2 * 1024 * 1024;

const { CODEX_PROJECT, CURSOR_PROJECT } = RUNNER_TRANSCRIPTS;

const CONVERSATION_TYPES: ReadonlySet<unknown> = new Set([
  "user",
  "assistant",
  "system",
  "attachment",
]);

const COMPACTION = { TYPE: "system", SUBTYPE: "compact_boundary" } as const;

const CompactionSchema = Schema.Struct({
  compactMetadata: Schema.optionalKey(
    Schema.Struct({
      preservedMessages: Schema.optionalKey(Schema.Struct({ uuids: Schema.Array(Schema.String) })),
      preservedSegment: Schema.optionalKey(
        Schema.Struct({ headUuid: Schema.String, tailUuid: Schema.String }),
      ),
    }),
  ),
});

const decodeCompaction = Schema.decodeUnknownOption(CompactionSchema);

const decodeUuid = Schema.decodeUnknownOption(Schema.Struct({ uuid: Schema.String }));

interface ResumeMarks {
  readonly resumeRole: ResumeRole;
  readonly entryUuid: string | null;
}

const EntrySchema = Schema.Record(Schema.String, Schema.Unknown);

export type SessionEntry = typeof EntrySchema.Type;

export interface SessionEntryKey {
  readonly projectKey: string;
  readonly sessionId: string;
  readonly subpath?: string | undefined;
}

export interface SessionEntryPage {
  readonly entries: readonly SessionEntry[];
  readonly next: number | null;
}

export interface SessionListing {
  readonly sessionId: string;
  readonly mtime: number;
}

const OwnerFields = { userId: Schema.String, conversationId: Schema.String };

const KeyFields = {
  ...OwnerFields,
  projectKey: Schema.String,
  sessionId: Schema.String,
  subpath: Schema.NullOr(Schema.String),
};

const ownConversation = (userId: string, conversationId: string) =>
  and(eq(conversations.id, conversationId), eq(conversations.userId, userId));

const sessionRows = (conversationId: string, projectKey: string, sessionId: string) =>
  and(
    eq(claudeSessionEntries.conversationId, conversationId),
    eq(claudeSessionEntries.projectKey, projectKey),
    eq(claudeSessionEntries.sessionId, sessionId),
  );

const backfillRow = (conversationId: string, projectKey: string, sessionId: string) =>
  and(
    eq(claudeSessionMarkBackfill.conversationId, conversationId),
    eq(claudeSessionMarkBackfill.projectKey, projectKey),
    eq(claudeSessionMarkBackfill.sessionId, sessionId),
  );

const findConversation = SqlSchema.findOneOption({
  Request: Schema.Struct(OwnerFields),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ userId, conversationId }) =>
    Database.use((db) =>
      db
        .select({ id: conversations.id })
        .from(conversations)
        .where(ownConversation(userId, conversationId))
        .limit(1),
    ),
});

const insertEntries = SqlSchema.findAll({
  Request: Schema.Struct({ ...KeyFields, entries: Schema.Array(EntrySchema) }),
  Result: Schema.Struct({ id: Schema.Number, entryUuid: Schema.NullOr(Schema.String) }),
  execute: ({ conversationId, projectKey, sessionId, subpath, entries }) =>
    Database.use((db) =>
      db
        .insert(claudeSessionEntries)
        .values(
          entries.map((entry) => ({
            conversationId,
            projectKey,
            sessionId,
            subpath,
            entry,
            opens: opensTranscript(projectKey, subpath, entry),
            ...resumeMarks(projectKey, entry),
          })),
        )
        .returning({ id: claudeSessionEntries.id, entryUuid: claudeSessionEntries.entryUuid }),
    ),
});

const resolveCompaction = SqlSchema.void({
  Request: Schema.Struct({ id: Schema.Number, preserved: Schema.Array(Schema.String) }),
  execute: ({ id, preserved }) =>
    Effect.flatMap(
      SqlClient.SqlClient,
      (client) => client`
        update claude_session_entries compaction set resume_from = (
          select case when count(distinct kept.entry_uuid) = ${preserved.length}
            then least(compaction.id, min(kept.id)) end
          from claude_session_entries kept
          where kept.conversation_id = compaction.conversation_id
            and kept.project_key = compaction.project_key
            and kept.session_id = compaction.session_id
            and kept.subpath is null
            and kept.id < compaction.id
            and ${preserved.length > 0 ? client`kept.entry_uuid in ${client.in([...preserved])}` : client`false`}
        )
        where compaction.id = ${id}`,
    ),
});

const findResumeStart = SqlSchema.findOneOption({
  Request: Schema.Struct({
    conversationId: Schema.String,
    projectKey: Schema.String,
    sessionId: Schema.String,
  }),
  Result: Schema.Struct({ resumeFrom: Schema.NullOr(Schema.NumberFromString) }),
  execute: ({ conversationId, projectKey, sessionId }) =>
    Effect.flatMap(
      SqlClient.SqlClient,
      (client) => client`
        select stored.resume_from::text as "resumeFrom" from claude_session_entries stored
          where stored.conversation_id = ${conversationId}
            and stored.project_key = ${projectKey} and stored.session_id = ${sessionId}
            and stored.subpath is null
            and stored.resume_role = ${RESUME_ROLE.COMPACTION}
          order by stored.subpath desc, stored.id desc limit 1`,
    ),
});

const findEntries = SqlSchema.findAll({
  Request: Schema.Struct(KeyFields),
  Result: Schema.Struct({ entry: EntrySchema }),
  execute: ({ userId, conversationId, projectKey, sessionId, subpath }) =>
    Database.use((db) =>
      db
        .select({ entry: claudeSessionEntries.entry })
        .from(claudeSessionEntries)
        .innerJoin(conversations, eq(conversations.id, claudeSessionEntries.conversationId))
        .where(
          and(
            ownConversation(userId, conversationId),
            sessionRows(conversationId, projectKey, sessionId),
            sql`${claudeSessionEntries.subpath} is not distinct from ${subpath}`,
          ),
        )
        .orderBy(asc(claudeSessionEntries.id)),
    ),
});

const findPage = SqlSchema.findAll({
  Request: Schema.Struct({
    ...KeyFields,
    after: Schema.NullOr(Schema.Number),
    startFrom: Schema.Number,
  }),
  Result: Schema.Struct({
    id: Schema.NumberFromString,
    entry: Schema.NullOr(Schema.fromJsonString(EntrySchema)),
  }),
  execute: ({ userId, conversationId, projectKey, sessionId, subpath, after, startFrom }) =>
    Effect.flatMap(SqlClient.SqlClient, (client) => {
      const ofSubpath =
        subpath === null ? client`stored.subpath is null` : client`stored.subpath = ${subpath}`;

      const inResume = client`(stored.id >= ${startFrom} or stored.resume_role is null or stored.resume_role = ${RESUME_ROLE.OTHER})`;

      return client`
        with recursive walk(id, n, running) as (
          (select stored.id, 1, octet_length(stored.entry::text)::bigint
            from claude_session_entries stored
            join conversations on conversations.id = stored.conversation_id
            where conversations.id = ${conversationId} and conversations.user_id = ${userId}
              and stored.conversation_id = ${conversationId}
              and stored.project_key = ${projectKey} and stored.session_id = ${sessionId}
              and ${ofSubpath}
              and stored.id > ${after ?? 0}
              and ${inResume}
            order by stored.subpath, stored.id limit 1)
          union all
          (select step.id, walk.n + 1, walk.running + octet_length(step.entry::text)
            from walk cross join lateral (
              select stored.id, stored.entry from claude_session_entries stored
                where stored.conversation_id = ${conversationId}
                  and stored.project_key = ${projectKey} and stored.session_id = ${sessionId}
                  and ${ofSubpath}
                  and stored.id > walk.id
                  and ${inResume}
                order by stored.subpath, stored.id limit 1
            ) step
            where walk.n <= ${PAGE_ENTRIES} and (walk.n = 1 or walk.running <= ${PAGE_BYTES}))
        )
        select walk.id::text as id,
          case when walk.n <= ${PAGE_ENTRIES} and (walk.n = 1 or walk.running <= ${PAGE_BYTES})
            then stored.entry::text end as entry
          from walk join claude_session_entries stored on stored.id = walk.id
          order by walk.id`;
    }),
});

const MARK_SCAN = "resume_marks";

const findMarkScan = SqlSchema.findOneOption({
  Request: Schema.Struct({}),
  Result: Schema.Struct({
    afterConversationId: Schema.String,
    afterProjectKey: Schema.String,
    afterSessionId: Schema.String,
    done: Schema.Boolean,
  }),
  execute: () =>
    Database.use((db) =>
      db
        .select({
          afterConversationId: claudeSessionMarkScan.afterConversationId,
          afterProjectKey: claudeSessionMarkScan.afterProjectKey,
          afterSessionId: claudeSessionMarkScan.afterSessionId,
          done: claudeSessionMarkScan.done,
        })
        .from(claudeSessionMarkScan)
        .where(eq(claudeSessionMarkScan.scan, MARK_SCAN)),
    ),
});

const MarkScanPlace = Schema.Struct({
  afterConversationId: Schema.String,
  afterProjectKey: Schema.String,
  afterSessionId: Schema.String,
});

const queueNextSessions = SqlSchema.findAll({
  Request: Schema.Struct({ after: Schema.NullOr(MarkScanPlace), sessions: Schema.Number }),
  Result: Schema.Struct({ ...MarkScanPlace.fields, read: Schema.Number }),
  execute: ({ after, sessions }) =>
    Effect.flatMap(SqlClient.SqlClient, (client) => {
      const claudeCode = client`stored.subpath is null and stored.project_key not in ${client.in([CODEX_PROJECT, CURSOR_PROJECT])}`;

      const past =
        after === null
          ? client`true`
          : client`(stored.conversation_id, stored.project_key, stored.session_id) > (${after.afterConversationId}::uuid, ${after.afterProjectKey}, ${after.afterSessionId})`;

      const ofSession = client`stored.conversation_id = scanned.conversation_id and stored.project_key = scanned.project_key and stored.session_id = scanned.session_id and stored.subpath is null`;

      return client`
        with recursive scanned(conversation_id, project_key, session_id, n) as (
          (select stored.conversation_id, stored.project_key, stored.session_id, 1
            from claude_session_entries stored
            where ${claudeCode} and ${past}
            order by stored.conversation_id, stored.project_key, stored.session_id limit 1)
          union all
          (select next.conversation_id, next.project_key, next.session_id, scanned.n + 1
            from scanned, lateral (
              select stored.conversation_id, stored.project_key, stored.session_id
                from claude_session_entries stored
                where ${claudeCode}
                  and (stored.conversation_id, stored.project_key, stored.session_id)
                    > (scanned.conversation_id, scanned.project_key, scanned.session_id)
                order by stored.conversation_id, stored.project_key, stored.session_id limit 1
            ) next
            where scanned.n < ${sessions})
        ), queued as (
          insert into claude_session_mark_backfill (conversation_id, project_key, session_id, newest)
            select scanned.conversation_id, scanned.project_key, scanned.session_id,
                (select max(stored.id) from claude_session_entries stored where ${ofSession})
              from scanned
              where (select stored.resume_role from claude_session_entries stored where ${ofSession}
                order by stored.subpath, stored.id limit 1) is null
            on conflict do nothing
        )
        select scanned.conversation_id::text as "afterConversationId",
          scanned.project_key as "afterProjectKey", scanned.session_id as "afterSessionId",
          scanned.n as read
          from scanned order by scanned.n desc limit 1`;
    }),
});

const saveMarkScan = SqlSchema.void({
  Request: Schema.Struct({ ...MarkScanPlace.fields, done: Schema.Boolean }),
  execute: (place) =>
    Database.use((db) =>
      db
        .insert(claudeSessionMarkScan)
        .values({ scan: MARK_SCAN, ...place })
        .onConflictDoUpdate({ target: claudeSessionMarkScan.scan, set: place }),
    ),
});

const finishMarkScan = SqlSchema.void({
  Request: Schema.Struct({}),
  execute: () =>
    Database.use((db) =>
      db
        .update(claudeSessionMarkScan)
        .set({ done: true })
        .where(eq(claudeSessionMarkScan.scan, MARK_SCAN)),
    ),
});

const findNextBackfill = SqlSchema.findOneOption({
  Request: Schema.Struct({}),
  Result: Schema.Struct({
    conversationId: Schema.String,
    projectKey: Schema.String,
    sessionId: Schema.String,
    markedThrough: Schema.Number,
  }),
  execute: () =>
    Database.use((db) =>
      db
        .select({
          conversationId: claudeSessionMarkBackfill.conversationId,
          projectKey: claudeSessionMarkBackfill.projectKey,
          sessionId: claudeSessionMarkBackfill.sessionId,
          markedThrough: claudeSessionMarkBackfill.markedThrough,
        })
        .from(claudeSessionMarkBackfill)
        .orderBy(desc(claudeSessionMarkBackfill.newest))
        .limit(1),
    ),
});

const BackfillKeyFields = {
  conversationId: Schema.String,
  projectKey: Schema.String,
  sessionId: Schema.String,
};

const markBackfillRows = SqlSchema.findAll({
  Request: Schema.Struct({ ...BackfillKeyFields, after: Schema.Number, rows: Schema.Number }),
  Result: Schema.Struct({ through: Schema.NullOr(Schema.NumberFromString), taken: Schema.Number }),
  execute: ({ conversationId, projectKey, sessionId, after, rows }) =>
    Effect.flatMap(SqlClient.SqlClient, (client) => {
      const conversation = client`(stored.entry->>'type' in ${client.in([...CONVERSATION_TYPES].map(String))} and jsonb_typeof(stored.entry->'uuid') = 'string')`;

      return client`
        with batch as (
          select stored.id from claude_session_entries stored
            where stored.conversation_id = ${conversationId}
              and stored.project_key = ${projectKey} and stored.session_id = ${sessionId}
              and stored.subpath is null
              and stored.id > ${after}
            order by stored.subpath, stored.id limit ${rows}
        ), marked as (
          update claude_session_entries stored set
            resume_role = case
              when not ${conversation} then ${RESUME_ROLE.OTHER}
              when stored.entry->>'type' = ${COMPACTION.TYPE} and stored.entry->>'subtype' = ${COMPACTION.SUBTYPE}
                then ${RESUME_ROLE.COMPACTION}
              else ${RESUME_ROLE.CONVERSATION} end,
            entry_uuid = case when ${conversation} then stored.entry->>'uuid' end
          from batch
          where stored.id = batch.id and stored.resume_role is null
          returning stored.id
        )
        select max(batch.id)::text as through, count(*)::int as taken from batch`;
    }),
});

const findLatestCompaction = SqlSchema.findOneOption({
  Request: Schema.Struct(BackfillKeyFields),
  Result: Schema.Struct({
    id: Schema.NumberFromString,
    compaction: Schema.fromJsonString(EntrySchema),
  }),
  execute: ({ conversationId, projectKey, sessionId }) =>
    Effect.flatMap(
      SqlClient.SqlClient,
      (client) => client`
        select stored.id::text as id,
          jsonb_build_object('compactMetadata', stored.entry->'compactMetadata')::text as compaction
          from claude_session_entries stored
          where stored.conversation_id = ${conversationId}
            and stored.project_key = ${projectKey} and stored.session_id = ${sessionId}
            and stored.subpath is null
            and stored.resume_role = ${RESUME_ROLE.COMPACTION}
          order by stored.subpath desc, stored.id desc limit 1`,
    ),
});

const advanceBackfill = SqlSchema.void({
  Request: Schema.Struct({ ...BackfillKeyFields, through: Schema.Number }),
  execute: ({ conversationId, projectKey, sessionId, through }) =>
    Database.use((db) =>
      db
        .update(claudeSessionMarkBackfill)
        .set({
          markedThrough: sql`greatest(${claudeSessionMarkBackfill.markedThrough}, ${through})`,
        })
        .where(backfillRow(conversationId, projectKey, sessionId)),
    ),
});

const dropBackfill = SqlSchema.void({
  Request: Schema.Struct(BackfillKeyFields),
  execute: ({ conversationId, projectKey, sessionId }) =>
    Database.use((db) =>
      db
        .delete(claudeSessionMarkBackfill)
        .where(backfillRow(conversationId, projectKey, sessionId)),
    ),
});

const findSessions = SqlSchema.findAll({
  Request: Schema.Struct({ ...OwnerFields, projectKey: Schema.String }),
  Result: Schema.Struct({ sessionId: Schema.String, mtime: Schema.Date }),
  execute: ({ userId, conversationId, projectKey }) =>
    Database.use((db) => {
      const mtime = max(claudeSessionEntries.createdAt);

      return db
        .select({ sessionId: claudeSessionEntries.sessionId, mtime })
        .from(claudeSessionEntries)
        .innerJoin(conversations, eq(conversations.id, claudeSessionEntries.conversationId))
        .where(
          and(
            ownConversation(userId, conversationId),
            eq(claudeSessionEntries.conversationId, conversationId),
            eq(claudeSessionEntries.projectKey, projectKey),
            isNull(claudeSessionEntries.subpath),
          ),
        )
        .groupBy(claudeSessionEntries.sessionId)
        .orderBy(desc(mtime));
    }),
});

const deleteEntries = SqlSchema.void({
  Request: Schema.Struct(KeyFields),
  execute: ({ userId, conversationId, projectKey, sessionId, subpath }) =>
    Database.use((db) =>
      db
        .delete(claudeSessionEntries)
        .where(
          and(
            sessionRows(conversationId, projectKey, sessionId),
            subpath === null ? undefined : eq(claudeSessionEntries.subpath, subpath),
            sql`exists (select 1 from ${conversations} where ${ownConversation(userId, conversationId)})`,
          ),
        ),
    ),
});

const findSubkeys = SqlSchema.findAll({
  Request: Schema.Struct({ ...OwnerFields, projectKey: Schema.String, sessionId: Schema.String }),
  Result: Schema.Struct({ subpath: Schema.String }),
  execute: ({ userId, conversationId, projectKey, sessionId }) =>
    Database.use((db) =>
      db
        .selectDistinct({ subpath: sql<string>`${claudeSessionEntries.subpath}` })
        .from(claudeSessionEntries)
        .innerJoin(conversations, eq(conversations.id, claudeSessionEntries.conversationId))
        .where(
          and(
            ownConversation(userId, conversationId),
            sessionRows(conversationId, projectKey, sessionId),
            isNotNull(claudeSessionEntries.subpath),
          ),
        ),
    ),
});

const copyEntries = SqlSchema.void({
  Request: Schema.Struct({
    sourceUserId: Schema.String,
    sourceConversationId: Schema.String,
    conversationId: Schema.String,
    projectKey: Schema.NullOr(Schema.String),
    keptProjects: Schema.Array(Schema.String),
    after: Schema.Number,
    upTo: Schema.Number,
  }),
  execute: ({
    sourceUserId,
    sourceConversationId,
    conversationId,
    projectKey,
    keptProjects,
    after,
    upTo,
  }) =>
    Database.use((db) =>
      db.insert(claudeSessionEntries).select((qb) =>
        qb
          .select({
            conversationId: sql<string>`${conversationId}::uuid`.as("conversation_id"),
            projectKey:
              projectKey === null
                ? claudeSessionEntries.projectKey
                : sql<string>`case when ${inArray(claudeSessionEntries.projectKey, [...keptProjects])} then ${claudeSessionEntries.projectKey} else ${projectKey}::text end`.as(
                    "project_key",
                  ),
            sessionId: claudeSessionEntries.sessionId,
            subpath: claudeSessionEntries.subpath,
            entry: claudeSessionEntries.entry,
            opens: claudeSessionEntries.opens,
            resumeRole: claudeSessionEntries.resumeRole,
            entryUuid: claudeSessionEntries.entryUuid,
            createdAt: claudeSessionEntries.createdAt,
          })
          .from(claudeSessionEntries)
          .innerJoin(conversations, eq(conversations.id, claudeSessionEntries.conversationId))
          .where(
            and(
              ownConversation(sourceUserId, sourceConversationId),
              gt(claudeSessionEntries.id, after),
              lte(claudeSessionEntries.id, upTo),
            ),
          )
          .orderBy(asc(claudeSessionEntries.id)),
      ),
    ),
});

const findCopyEnd = SqlSchema.findOne({
  Request: Schema.Struct({
    sourceUserId: Schema.String,
    sourceConversationId: Schema.String,
    after: Schema.Number,
    rows: Schema.Number,
  }),
  Result: Schema.Struct({ upTo: Schema.NullOr(Schema.NumberFromString) }),
  execute: ({ sourceUserId, sourceConversationId, after, rows }) =>
    Effect.flatMap(
      SqlClient.SqlClient,
      (client) => client`
        select max(batch.id)::text as "upTo"
          from (select entries.id from claude_session_entries entries
            inner join conversations on conversations.id = entries.conversation_id
            where conversations.id = ${sourceConversationId}
              and conversations.user_id = ${sourceUserId}
              and entries.id > ${after}
            order by entries.id limit ${rows}) batch`,
    ),
});

const deleteCopiedBatch = SqlSchema.findAll({
  Request: Schema.Struct({ conversationId: Schema.String, rows: Schema.Number }),
  Result: Schema.Struct({ deleted: Schema.Number }),
  execute: ({ conversationId, rows }) =>
    Effect.flatMap(
      SqlClient.SqlClient,
      (client) => client`
        delete from claude_session_entries
          where id in (select id from claude_session_entries
            where conversation_id = ${conversationId} limit ${rows})
          returning 1 as deleted`,
    ),
});

const deleteBreaks = SqlSchema.void({
  Request: Schema.Struct({ conversationId: Schema.String }),
  execute: ({ conversationId }) =>
    Database.use((db) =>
      db
        .delete(claudeBrokenSessions)
        .where(eq(claudeBrokenSessions.conversationId, conversationId)),
    ),
});

const guardCopy = SqlSchema.void({
  Request: Schema.Struct({
    sourceUserId: Schema.String,
    sourceConversationId: Schema.String,
    conversationId: Schema.String,
  }),
  execute: ({ sourceUserId, sourceConversationId, conversationId }) =>
    Database.use((db) =>
      db
        .insert(claudeBrokenSessions)
        .select((qb) =>
          qb
            .selectDistinct({
              conversationId: sql<string>`${conversationId}::uuid`.as("conversation_id"),
              sessionId: claudeSessionEntries.sessionId,
              createdAt: sql<Date>`now()`.as("created_at"),
            })
            .from(claudeSessionEntries)
            .innerJoin(conversations, eq(conversations.id, claudeSessionEntries.conversationId))
            .where(ownConversation(sourceUserId, sourceConversationId)),
        )
        .onConflictDoNothing(),
    ),
});

const copyBreaks = SqlSchema.void({
  Request: Schema.Struct({
    sourceUserId: Schema.String,
    sourceConversationId: Schema.String,
    conversationId: Schema.String,
  }),
  execute: ({ sourceUserId, sourceConversationId, conversationId }) =>
    Database.use((db) =>
      db
        .insert(claudeBrokenSessions)
        .select((qb) =>
          qb
            .select({
              conversationId: sql<string>`${conversationId}::uuid`.as("conversation_id"),
              sessionId: claudeBrokenSessions.sessionId,
              createdAt: claudeBrokenSessions.createdAt,
            })
            .from(claudeBrokenSessions)
            .innerJoin(conversations, eq(conversations.id, claudeBrokenSessions.conversationId))
            .where(ownConversation(sourceUserId, sourceConversationId)),
        )
        .onConflictDoNothing(),
    ),
});

const insertBreak = SqlSchema.void({
  Request: Schema.Struct({ conversationId: Schema.String, sessionId: Schema.String }),
  execute: ({ conversationId, sessionId }) =>
    Database.use((db) =>
      db.insert(claudeBrokenSessions).values({ conversationId, sessionId }).onConflictDoNothing(),
    ),
});

const findOpening = SqlSchema.findOneOption({
  Request: Schema.Struct({ ...OwnerFields, sessionId: Schema.String }),
  Result: Schema.Struct({ id: Schema.Number }),
  execute: ({ userId, conversationId, sessionId }) =>
    Database.use((db) =>
      db
        .select({ id: claudeSessionEntries.id })
        .from(claudeSessionEntries)
        .innerJoin(conversations, eq(conversations.id, claudeSessionEntries.conversationId))
        .where(
          and(
            ownConversation(userId, conversationId),
            eq(claudeSessionEntries.conversationId, conversationId),
            eq(claudeSessionEntries.sessionId, sessionId),
            eq(claudeSessionEntries.opens, true),
            sql`not exists (select 1 from ${claudeBrokenSessions} where ${and(
              eq(claudeBrokenSessions.conversationId, conversationId),
              eq(claudeBrokenSessions.sessionId, sessionId),
            )})`,
          ),
        )
        .limit(1),
    ),
});

function opensTranscript(projectKey: string, subpath: string | null, entry: SessionEntry): boolean {
  if (entry.type === "session_meta") return true;

  if (projectKey === CURSOR_PROJECT) return subpath === null && entry.type === "agent";

  return subpath === null && entry.type === "user" && entry.parentUuid === null;
}

function isCompaction(entry: SessionEntry): boolean {
  return entry.type === COMPACTION.TYPE && entry.subtype === COMPACTION.SUBTYPE;
}

function resumeMarks(projectKey: string, entry: SessionEntry): ResumeMarks {
  const claudeCode = projectKey !== CODEX_PROJECT && projectKey !== CURSOR_PROJECT;
  const uuid = Option.map(decodeUuid(entry), (read) => read.uuid);

  if (!claudeCode || !CONVERSATION_TYPES.has(entry.type) || Option.isNone(uuid)) {
    return { resumeRole: RESUME_ROLE.OTHER, entryUuid: null };
  }

  return {
    resumeRole: isCompaction(entry) ? RESUME_ROLE.COMPACTION : RESUME_ROLE.CONVERSATION,
    entryUuid: uuid.value,
  };
}

function preservedOf(entry: SessionEntry): Option.Option<readonly string[]> {
  return Option.map(decodeCompaction(entry), ({ compactMetadata }) => {
    const listed = compactMetadata?.preservedMessages;
    const segment = compactMetadata?.preservedSegment;

    if (listed !== undefined) return [...new Set(listed.uuids)];

    return segment === undefined ? [] : [...new Set([segment.headUuid, segment.tailUuid])];
  });
}

function resolvedCompactions(
  inserted: ReadonlyArray<{ readonly id: number; readonly entryUuid: string | null }>,
  entries: readonly SessionEntry[],
): EntryEffect<void> {
  const compactions = new Map<string, SessionEntry>();

  for (const entry of entries) {
    const uuid = decodeUuid(entry);

    if (isCompaction(entry) && Option.isSome(uuid)) compactions.set(uuid.value.uuid, entry);
  }

  return Effect.forEach(
    inserted,
    (row) => {
      const preserved = Option.flatMap(
        Option.fromNullishOr(row.entryUuid === null ? undefined : compactions.get(row.entryUuid)),
        preservedOf,
      );

      return Option.isNone(preserved)
        ? Effect.void
        : resolveCompaction({ id: row.id, preserved: preserved.value }).pipe(
            Effect.catch(() =>
              Effect.logWarning("a compaction's resume start was not stored; it resumes whole"),
            ),
          );
    },
    { discard: true },
  );
}

function resolveLatestCompaction(session: {
  readonly conversationId: string;
  readonly projectKey: string;
  readonly sessionId: string;
}): EntryEffect<void> {
  return Effect.flatMap(findLatestCompaction(session), (latest) => {
    const preserved = Option.flatMap(latest, (row) => preservedOf(row.compaction));

    return Option.isSome(latest) && Option.isSome(preserved)
      ? resolveCompaction({ id: latest.value.id, preserved: preserved.value })
      : Effect.void;
  });
}

function scanForUnmarkedSessions(sessions: number): EntryEffect<number> {
  return Effect.gen(function* () {
    const scan = yield* findMarkScan({});

    if (Option.isSome(scan) && scan.value.done) return 0;

    const after = Option.match(scan, {
      onNone: () => null,
      onSome: ({ done: _, ...place }) => place,
    });

    const [last] = yield* queueNextSessions({ after, sessions });

    if (last === undefined) {
      yield* finishMarkScan({});

      return 0;
    }

    const { read, ...place } = last;
    yield* saveMarkScan({ ...place, done: read < sessions });

    return read;
  });
}

function keyFields(userId: string, conversationId: string, key: SessionEntryKey) {
  return {
    userId,
    conversationId,
    projectKey: key.projectKey,
    sessionId: key.sessionId,
    subpath: key.subpath ?? null,
  };
}

const decodeSummaryWords = Schema.decodeUnknownOption(
  Schema.Struct({
    isCompactSummary: Schema.Literal(true),
    message: Schema.Struct({ content: Schema.String }),
  }),
);

const decodeSummaryBlocks = Schema.decodeUnknownOption(
  Schema.Struct({
    isCompactSummary: Schema.Literal(true),
    message: Schema.Struct({
      content: Schema.Array(Schema.Struct({ text: Schema.optionalKey(Schema.String) })),
    }),
  }),
);

const findLatestCompactSummary = SqlSchema.findOneOption({
  Request: Schema.Struct({ ...OwnerFields, sessionId: Schema.String }),
  Result: Schema.Struct({ entry: EntrySchema }),
  execute: ({ userId, conversationId, sessionId }) =>
    Database.use((db) =>
      db
        .select({ entry: claudeSessionEntries.entry })
        .from(claudeSessionEntries)
        .innerJoin(conversations, eq(conversations.id, claudeSessionEntries.conversationId))
        .where(
          and(
            ownConversation(userId, conversationId),
            eq(claudeSessionEntries.conversationId, conversationId),
            eq(claudeSessionEntries.sessionId, sessionId),
            isNull(claudeSessionEntries.subpath),
            sql`${claudeSessionEntries.entry}->>'isCompactSummary' = 'true'`,
          ),
        )
        .orderBy(desc(claudeSessionEntries.id))
        .limit(1),
    ),
});

export function latestCompactSummary(
  userId: string,
  conversationId: string,
  sessionId: string,
): EntryEffect<string | undefined> {
  return Effect.map(findLatestCompactSummary({ userId, conversationId, sessionId }), (row) => {
    const words = Option.flatMap(row, ({ entry }) =>
      Option.orElse(
        Option.map(decodeSummaryWords(entry), (read) => read.message.content),
        () =>
          Option.map(decodeSummaryBlocks(entry), (read) =>
            read.message.content.map((block) => block.text ?? "").join(""),
          ),
      ),
    );

    return Option.getOrUndefined(Option.filter(words, (text) => text.length > 0));
  });
}

export function appendSessionEntries(
  userId: string,
  conversationId: string,
  key: SessionEntryKey,
  entries: readonly SessionEntry[],
): EntryEffect<void> {
  if (entries.length === 0) return Effect.void;

  return Effect.gen(function* () {
    const own = yield* findConversation({ userId, conversationId });

    if (Option.isNone(own)) return;
    const inserted = yield* insertEntries({ ...keyFields(userId, conversationId, key), entries });

    if (key.subpath === undefined) yield* resolvedCompactions(inserted, entries);
  });
}

export function loadSessionEntries(
  userId: string,
  conversationId: string,
  key: SessionEntryKey,
): EntryEffect<Option.Option<readonly SessionEntry[]>> {
  return findEntries(keyFields(userId, conversationId, key)).pipe(
    Effect.map((rows) =>
      rows.length > 0 ? Option.some(rows.map((row) => row.entry)) : Option.none(),
    ),
  );
}

export function loadSessionEntryPage(
  userId: string,
  conversationId: string,
  key: SessionEntryKey,
  after: number | null,
  options: { readonly fromLatestCompaction?: boolean } = {},
): EntryEffect<SessionEntryPage> {
  const fields = keyFields(userId, conversationId, key);

  const startFrom =
    options.fromLatestCompaction === true && fields.subpath === null
      ? Effect.map(findResumeStart(fields), (found) =>
          Option.getOrElse(
            Option.flatMapNullishOr(found, (row) => row.resumeFrom),
            () => 0,
          ),
        )
      : Effect.succeed(0);

  return Effect.flatMap(startFrom, (start) =>
    findPage({ ...fields, after, startFrom: start }),
  ).pipe(
    Effect.map((rows) => {
      const kept: Array<{ readonly id: number; readonly entry: SessionEntry }> = [];

      for (const { id, entry } of rows) if (entry !== null) kept.push({ id, entry });
      const last = kept.at(-1);

      return {
        entries: kept.map((row) => row.entry),
        next: kept.length < rows.length && last !== undefined ? last.id : null,
      };
    }),
  );
}

export function listSessionEntrySessions(
  userId: string,
  conversationId: string,
  projectKey: string,
): EntryEffect<readonly SessionListing[]> {
  return findSessions({ userId, conversationId, projectKey }).pipe(
    Effect.map((rows) =>
      rows.map((row) => ({ sessionId: row.sessionId, mtime: row.mtime.getTime() })),
    ),
  );
}

export function deleteSessionEntries(
  userId: string,
  conversationId: string,
  key: SessionEntryKey,
): EntryEffect<void> {
  return deleteEntries(keyFields(userId, conversationId, key));
}

export function listSessionEntrySubkeys(
  userId: string,
  conversationId: string,
  key: Pick<SessionEntryKey, "projectKey" | "sessionId">,
): EntryEffect<readonly string[]> {
  return findSubkeys({ userId, conversationId, ...key }).pipe(
    Effect.map((rows) => rows.map((row) => row.subpath)),
  );
}

export function markSessionBroken(
  userId: string,
  conversationId: string,
  sessionId: string,
): EntryEffect<void> {
  return Effect.gen(function* () {
    const own = yield* findConversation({ userId, conversationId });

    if (Option.isNone(own)) return;
    yield* insertBreak({ conversationId, sessionId });
  });
}

export function holdsSession(
  userId: string,
  conversationId: string,
  sessionId: string,
): EntryEffect<boolean> {
  return findOpening({ userId, conversationId, sessionId }).pipe(Effect.map(Option.isSome));
}

interface SessionRekey {
  readonly projectKey: string;
  readonly keptProjects: readonly string[];
}

export interface SessionCopyBounds {
  readonly rowsPerBatch: number;
}

const SESSION_COPY_BOUNDS: SessionCopyBounds = { rowsPerBatch: 1_000 };

function clearedCopy(conversationId: string, rows: number): EntryEffect<void> {
  return Effect.gen(function* () {
    let deleted = rows;

    while (deleted >= rows) {
      deleted = (yield* deleteCopiedBatch({ conversationId, rows })).length;
    }

    yield* deleteBreaks({ conversationId });
  });
}

function copiedBreaks(request: {
  readonly sourceUserId: string;
  readonly sourceConversationId: string;
  readonly conversationId: string;
}): EntryEffect<void> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.andThen(deleteBreaks({ conversationId: request.conversationId }), copyBreaks(request)),
    ),
  );
}

export function copySessionEntries(
  source: { readonly userId: string; readonly conversationId: string },
  conversationId: string,
  rekey?: SessionRekey,
  bounds: SessionCopyBounds = SESSION_COPY_BOUNDS,
): EntryEffect<void> {
  const request = {
    sourceUserId: source.userId,
    sourceConversationId: source.conversationId,
    conversationId,
  };

  const rows = bounds.rowsPerBatch;

  return Effect.gen(function* () {
    yield* clearedCopy(conversationId, rows);
    yield* guardCopy(request);
    let after = 0;

    while (true) {
      const { upTo } = yield* findCopyEnd({ ...request, after, rows });

      if (upTo === null) break;

      yield* copyEntries({
        ...request,
        projectKey: rekey?.projectKey ?? null,
        keptProjects: rekey?.keptProjects ?? [],
        after,
        upTo,
      });
      after = upTo;
    }

    yield* copiedBreaks(request);
  }).pipe(Effect.catchTag("NoSuchElementError", (error) => Effect.die(error)));
}

export interface MarkBackfillBounds {
  readonly sessionsPerSweep: number;
  readonly rowsPerSweep: number;
  readonly rowsPerBatch: number;
}

export function markSessionsForResume(bounds: MarkBackfillBounds): EntryEffect<number> {
  return Effect.gen(function* () {
    const scanned = yield* scanForUnmarkedSessions(bounds.sessionsPerSweep);
    let read = 0;

    while (read < bounds.rowsPerSweep) {
      const next = yield* findNextBackfill({});

      if (Option.isNone(next)) break;
      const { markedThrough, ...session } = next.value;
      const rows = Math.min(bounds.rowsPerBatch, bounds.rowsPerSweep - read);
      const [batch] = yield* markBackfillRows({ ...session, after: markedThrough, rows });
      const taken = batch?.taken ?? 0;
      read += taken;

      if (taken === rows && batch?.through !== null && batch?.through !== undefined) {
        yield* advanceBackfill({ ...session, through: batch.through });
        continue;
      }

      yield* resolveLatestCompaction(session);
      yield* dropBackfill(session);
    }

    return scanned + read;
  });
}
