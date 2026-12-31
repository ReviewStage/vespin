import { RUNNER_TRANSCRIPTS } from "@repo/agent-runner/protocol";
import {
  conversationUuidOf,
  isCompaction,
  preservedOf,
} from "@repo/agent-runner/session-compaction";
import {
  and,
  asc,
  desc,
  eq,
  exists,
  gt,
  inArray,
  isNotNull,
  isNull,
  lte,
  max,
  ne,
  sql,
} from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlClient, SqlSchema, type Statement } from "effect/sql";
import { Database, type DatabaseServices, queryBuilder, type StoreFailure } from "../core/query.js";
import type { ScopedDatabase } from "../core/scoped-db.js";
import { attachmentBlobTombstone } from "../schemas/attachment-blob-tombstone.js";
import {
  claudeBrokenSessions,
  claudeSessionBlob,
  claudeSessionEntries,
  RESUME_ROLE,
  type ResumeRole,
} from "../schemas/claude-session-entry.js";
import { conversations } from "../schemas/storage.js";
import { deletingAttachments } from "./attachment-blob-tombstones.js";

type EntryEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

const PAGE_ENTRIES = 20_000;
const PAGE_BYTES = 2 * 1024 * 1024;

const { CODEX_PROJECT, CURSOR_PROJECT } = RUNNER_TRANSCRIPTS;

const CLOUD_PROJECT_KEY = {
  CANONICAL: "-workspace-repository",
  INSTABOX: "-data-workspace-repository",
} as const;

const CLOUD_PROJECT_KEYS: readonly string[] = [
  CLOUD_PROJECT_KEY.CANONICAL,
  CLOUD_PROJECT_KEY.INSTABOX,
];

function canonicalProjectKey(projectKey: string): string {
  return projectKey === CLOUD_PROJECT_KEY.INSTABOX ? CLOUD_PROJECT_KEY.CANONICAL : projectKey;
}

function projectKeysFor(projectKey: string): readonly string[] {
  return canonicalProjectKey(projectKey) === CLOUD_PROJECT_KEY.CANONICAL
    ? CLOUD_PROJECT_KEYS
    : [projectKey];
}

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

export interface SessionEntryWrite {
  readonly entry: SessionEntry;
  readonly blobKeys: readonly string[];
  readonly blobBytes: number;
}

export interface StoredSessionEntry {
  readonly entry: SessionEntry;
  readonly blobKeys: readonly string[];
}

export interface SessionEntryPage {
  readonly entries: readonly StoredSessionEntry[];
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

const matchesProjectKey = (projectKey: string) => {
  const keys = projectKeysFor(projectKey);

  return keys.length === 1
    ? eq(claudeSessionEntries.projectKey, keys[0] ?? projectKey)
    : inArray(claudeSessionEntries.projectKey, [...keys]);
};

const eachProjectKey = (
  client: SqlClient.SqlClient,
  projectKey: string,
  branch: (key: string) => Statement.Fragment,
) => client.join(" union all ", false)(projectKeysFor(projectKey).map(branch));

const sessionRows = (conversationId: string, projectKey: string, sessionId: string) =>
  and(
    eq(claudeSessionEntries.conversationId, conversationId),
    matchesProjectKey(projectKey),
    eq(claudeSessionEntries.sessionId, sessionId),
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

const EntryWriteSchema = Schema.Struct({
  entry: EntrySchema,
  blobKeys: Schema.Array(Schema.String),
  blobBytes: Schema.Number,
});

const insertEntries = SqlSchema.findAll({
  Request: Schema.Struct({ ...KeyFields, entries: Schema.Array(EntryWriteSchema) }),
  Result: Schema.Struct({ id: Schema.Number, entryUuid: Schema.NullOr(Schema.String) }),
  execute: ({ conversationId, projectKey, sessionId, subpath, entries }) => {
    const storedProjectKey = canonicalProjectKey(projectKey);

    return Database.use((db) =>
      db
        .insert(claudeSessionEntries)
        .values(
          entries.map(({ entry, blobKeys, blobBytes }) => ({
            conversationId,
            projectKey: storedProjectKey,
            sessionId,
            subpath,
            entry,
            opens: opensTranscript(storedProjectKey, subpath, entry),
            ...resumeMarks(storedProjectKey, entry),
            blobKeys: blobKeys.length === 0 ? null : [...blobKeys],
            blobBytes: blobKeys.length === 0 ? null : blobBytes,
          })),
        )
        .returning({ id: claudeSessionEntries.id, entryUuid: claudeSessionEntries.entryUuid }),
    );
  },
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
            and (kept.project_key = compaction.project_key
              or (compaction.project_key = ${CLOUD_PROJECT_KEY.CANONICAL}
                and kept.project_key = ${CLOUD_PROJECT_KEY.INSTABOX}))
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
        select latest."resumeFrom" from (${eachProjectKey(
          client,
          projectKey,
          (key) => client`(
            select stored.id, stored.resume_from::text as "resumeFrom"
              from claude_session_entries stored
              where stored.conversation_id = ${conversationId}
                and stored.project_key = ${key} and stored.session_id = ${sessionId}
                and stored.subpath is null
                and stored.resume_role = ${RESUME_ROLE.COMPACTION}
              order by stored.subpath desc, stored.id desc limit 1)`,
        )}) latest
          order by latest.id desc limit 1`,
    ),
});

const BlobKeysSchema = Schema.NullOr(Schema.Array(Schema.String));

const findEntries = SqlSchema.findAll({
  Request: Schema.Struct(KeyFields),
  Result: Schema.Struct({ entry: EntrySchema, blobKeys: BlobKeysSchema }),
  execute: ({ userId, conversationId, projectKey, sessionId, subpath }) =>
    Database.use((db) =>
      db
        .select({ entry: claudeSessionEntries.entry, blobKeys: claudeSessionEntries.blobKeys })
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

const findEntryOfUuid = SqlSchema.findOneOption({
  Request: Schema.Struct({ ...OwnerFields, uuid: Schema.String }),
  Result: Schema.Struct({ entry: EntrySchema, blobKeys: BlobKeysSchema }),
  execute: ({ userId, conversationId, uuid }) =>
    Database.use((db) =>
      db
        .select({ entry: claudeSessionEntries.entry, blobKeys: claudeSessionEntries.blobKeys })
        .from(claudeSessionEntries)
        .innerJoin(conversations, eq(conversations.id, claudeSessionEntries.conversationId))
        .where(
          and(
            ownConversation(userId, conversationId),
            eq(claudeSessionEntries.conversationId, conversationId),
            isNull(claudeSessionEntries.subpath),
            eq(claudeSessionEntries.entryUuid, uuid),
          ),
        )
        .orderBy(desc(claudeSessionEntries.id))
        .limit(1),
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
    blobKeys: BlobKeysSchema,
  }),
  execute: ({ userId, conversationId, projectKey, sessionId, subpath, after, startFrom }) =>
    Effect.flatMap(SqlClient.SqlClient, (client) => {
      const ofSubpath =
        subpath === null ? client`stored.subpath is null` : client`stored.subpath = ${subpath}`;

      const inResume = client`(stored.id >= ${startFrom} or stored.resume_role is null or stored.resume_role = ${RESUME_ROLE.OTHER})`;

      const nextAfter = (from: Statement.Fragment) => client`(
        select candidate.id, candidate.entry, candidate.blob_bytes from (${eachProjectKey(
          client,
          projectKey,
          (key) => client`(
            select stored.id, stored.entry, stored.blob_bytes from claude_session_entries stored
              where stored.conversation_id = ${conversationId}
                and stored.project_key = ${key} and stored.session_id = ${sessionId}
                and ${ofSubpath}
                and stored.id > ${from}
                and ${inResume}
              order by stored.subpath, stored.id limit 1)`,
        )}) candidate
          order by candidate.id limit 1)`;

      return client`
        with recursive walk(id, n, running) as (
          (select step.id, 1, octet_length(step.entry::text)::bigint + coalesce(step.blob_bytes, 0)
            from ${nextAfter(client`${after ?? 0}`)} step
            join conversations on conversations.id = ${conversationId}
            where conversations.user_id = ${userId})
          union all
          (select step.id, walk.n + 1,
              walk.running + octet_length(step.entry::text) + coalesce(step.blob_bytes, 0)
            from walk cross join lateral ${nextAfter(client.literal("walk.id"))} step
            where walk.n <= ${PAGE_ENTRIES} and (walk.n = 1 or walk.running <= ${PAGE_BYTES}))
        )
        select walk.id::text as id,
          case when walk.n <= ${PAGE_ENTRIES} and (walk.n = 1 or walk.running <= ${PAGE_BYTES})
            then stored.entry::text end as entry,
          stored.blob_keys as "blobKeys"
          from walk join claude_session_entries stored on stored.id = walk.id
          order by walk.id`;
    }),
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
            matchesProjectKey(projectKey),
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
            blobKeys: claudeSessionEntries.blobKeys,
            blobBytes: claudeSessionEntries.blobBytes,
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
          .orderBy(asc(claudeSessionEntries.id))
          .for("share", { of: claudeSessionEntries }),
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

function resumeMarks(projectKey: string, entry: SessionEntry): ResumeMarks {
  const claudeCode = projectKey !== CODEX_PROJECT && projectKey !== CURSOR_PROJECT;
  const uuid = conversationUuidOf(entry);

  if (!claudeCode || uuid === undefined) {
    return { resumeRole: RESUME_ROLE.OTHER, entryUuid: null };
  }

  return {
    resumeRole: isCompaction(entry) ? RESUME_ROLE.COMPACTION : RESUME_ROLE.CONVERSATION,
    entryUuid: uuid,
  };
}

function resolvedCompactions(
  inserted: ReadonlyArray<{ readonly id: number; readonly entryUuid: string | null }>,
  entries: readonly SessionEntry[],
): EntryEffect<void> {
  const compactions = new Map<string, SessionEntry>();

  for (const entry of entries) {
    const uuid = conversationUuidOf(entry);

    if (isCompaction(entry) && uuid !== undefined) compactions.set(uuid, entry);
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

function keyFields(userId: string, conversationId: string, key: SessionEntryKey) {
  return {
    userId,
    conversationId,
    projectKey: key.projectKey,
    sessionId: key.sessionId,
    subpath: key.subpath ?? null,
  };
}

export function appendSessionEntries(
  userId: string,
  conversationId: string,
  key: SessionEntryKey,
  entries: readonly SessionEntryWrite[],
): EntryEffect<void> {
  if (entries.length === 0) return Effect.void;

  return Effect.gen(function* () {
    const own = yield* findConversation({ userId, conversationId });

    if (Option.isNone(own)) return;
    const inserted = yield* insertEntries({ ...keyFields(userId, conversationId, key), entries });

    if (key.subpath === undefined) {
      yield* resolvedCompactions(
        inserted,
        entries.map((write) => write.entry),
      );
    }
  });
}

function storedEntry(row: {
  readonly entry: SessionEntry;
  readonly blobKeys: readonly string[] | null;
}): StoredSessionEntry {
  return { entry: row.entry, blobKeys: row.blobKeys ?? [] };
}

export function loadSessionEntries(
  userId: string,
  conversationId: string,
  key: SessionEntryKey,
): EntryEffect<Option.Option<readonly StoredSessionEntry[]>> {
  return findEntries(keyFields(userId, conversationId, key)).pipe(
    Effect.map((rows) => (rows.length > 0 ? Option.some(rows.map(storedEntry)) : Option.none())),
  );
}

export function readSessionEntryOfUuid(
  userId: string,
  conversationId: string,
  uuid: string,
): EntryEffect<Option.Option<StoredSessionEntry>> {
  return Effect.map(findEntryOfUuid({ userId, conversationId, uuid }), Option.map(storedEntry));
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
      const kept: Array<{ readonly id: number; readonly stored: StoredSessionEntry }> = [];

      for (const { id, entry, blobKeys } of rows) {
        if (entry !== null) kept.push({ id, stored: storedEntry({ entry, blobKeys }) });
      }

      const last = kept.at(-1);

      return {
        entries: kept.map((row) => row.stored),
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
  const fields = keyFields(userId, conversationId, key);

  return deletingAttachments(
    Effect.gen(function* () {
      yield* lockConversations([conversationId]);
      yield* deleteEntries(fields);
      yield* releaseSession(fields);
    }),
  );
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

export function breakSessions(
  sessions: ReadonlyArray<{ readonly conversationId: string; readonly sessionId: string }>,
): EntryEffect<void> {
  if (sessions.length === 0) return Effect.void;

  return Effect.asVoid(
    Database.use((db) =>
      db
        .insert(claudeBrokenSessions)
        .values(sessions.map(({ conversationId, sessionId }) => ({ conversationId, sessionId })))
        .onConflictDoNothing(),
    ),
  );
}

export function sessionBroken(
  db: ScopedDatabase,
  conversationId: string,
  sessionId: string,
): EntryEffect<boolean> {
  return Effect.map(
    db.selectConversations(
      { id: conversations.id },
      and(
        eq(conversations.id, conversationId),
        exists(
          queryBuilder
            .select({ sessionId: claudeBrokenSessions.sessionId })
            .from(claudeBrokenSessions)
            .where(
              and(
                eq(claudeBrokenSessions.conversationId, conversations.id),
                eq(claudeBrokenSessions.sessionId, sessionId),
              ),
            ),
        ),
      ),
    ),
    (rows) => rows.length > 0,
  );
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

const SESSION_COPY_ROWS = 1_000;

function clearedCopy(conversationId: string): EntryEffect<void> {
  return Effect.gen(function* () {
    const rows = SESSION_COPY_ROWS;
    let deleted = rows;
    yield* deletingAttachments(releaseConversationSessionFiles([conversationId]));

    while (deleted >= rows) {
      deleted = (yield* deletingAttachments(deleteCopiedBatch({ conversationId, rows }))).length;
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
): EntryEffect<void> {
  const request = {
    sourceUserId: source.userId,
    sourceConversationId: source.conversationId,
    conversationId,
  };

  return Effect.gen(function* () {
    yield* clearedCopy(conversationId);
    yield* guardCopy(request);
    let after = 0;

    while (true) {
      const { upTo } = yield* findCopyEnd({ ...request, after, rows: SESSION_COPY_ROWS });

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

export function holdSessionBlobKeys(keys: readonly string[], heldAt: Date): EntryEffect<void> {
  if (keys.length === 0) return Effect.void;

  return Effect.asVoid(
    Database.use((db) =>
      db
        .insert(claudeSessionBlob)
        .values(keys.map((key) => ({ key, createdAt: heldAt })))
        .onConflictDoNothing(),
    ),
  );
}

export interface SessionFileTarget {
  readonly userId: string;
  readonly conversationId: string;
  readonly key: SessionEntryKey;
}

const ofSession = (key: {
  readonly conversationId: string;
  readonly projectKey: string;
  readonly sessionId: string;
}) =>
  and(
    eq(claudeSessionBlob.conversationId, key.conversationId),
    eq(claudeSessionBlob.projectKey, canonicalProjectKey(key.projectKey)),
    eq(claudeSessionBlob.sessionId, key.sessionId),
  );

const ofSubpath = (subpath: string | null) =>
  subpath === null ? isNull(claudeSessionBlob.subpath) : eq(claudeSessionBlob.subpath, subpath);

const releaseSession = SqlSchema.void({
  Request: Schema.Struct(KeyFields),
  execute: ({ userId, subpath, ...key }) =>
    Database.use((db) =>
      db
        .update(claudeSessionBlob)
        .set({ conversationId: null })
        .where(
          and(
            ofSession(key),
            subpath === null ? undefined : eq(claudeSessionBlob.subpath, subpath),
            sql`exists (select 1 from ${conversations} where ${ownConversation(userId, key.conversationId)})`,
          ),
        ),
    ),
});

const lockConversations = SqlSchema.void({
  Request: Schema.Array(Schema.String),
  execute: (conversationIds) =>
    Database.use((db) =>
      db
        .select({ id: conversations.id })
        .from(conversations)
        .where(inArray(conversations.id, [...conversationIds]))
        .orderBy(asc(conversations.id))
        .for("no key update"),
    ),
});

const releaseFiles = SqlSchema.void({
  Request: Schema.Array(Schema.String),
  execute: (conversationIds) =>
    Database.use((db) =>
      db
        .update(claudeSessionBlob)
        .set({ conversationId: null })
        .where(inArray(claudeSessionBlob.conversationId, [...conversationIds])),
    ),
});

export function releaseConversationSessionFiles(
  conversationIds: readonly string[],
): EntryEffect<void> {
  return Effect.andThen(lockConversations(conversationIds), releaseFiles(conversationIds));
}

const nameFile = SqlSchema.findOneOption({
  Request: Schema.Struct({ ...KeyFields, blobKey: Schema.String }),
  Result: Schema.Struct({ key: Schema.String }),
  execute: ({ userId, conversationId, projectKey, sessionId, subpath, blobKey }) =>
    Database.use((db) =>
      db
        .update(claudeSessionBlob)
        .set({
          conversationId,
          projectKey: canonicalProjectKey(projectKey),
          sessionId,
          subpath,
        })
        .where(
          and(
            eq(claudeSessionBlob.key, blobKey),
            isNull(claudeSessionBlob.conversationId),
            sql`exists (select 1 from ${conversations} where ${ownConversation(userId, conversationId)})`,
          ),
        )
        .returning({ key: claudeSessionBlob.key }),
    ),
});

export function holdSessionFile(blobKey: string): EntryEffect<void> {
  return Effect.asVoid(Database.use((db) => db.insert(claudeSessionBlob).values({ key: blobKey })));
}

export function nameSessionFile(
  { userId, conversationId, key }: SessionFileTarget,
  blobKey: string,
): EntryEffect<boolean> {
  const fields = keyFields(userId, conversationId, key);

  return deletingAttachments(
    Effect.gen(function* () {
      yield* lockConversations([conversationId]);

      if (!(yield* holdsSession(userId, conversationId, key.sessionId))) return false;
      const named = yield* nameFile({ ...fields, blobKey });

      if (Option.isNone(named)) return false;

      yield* Database.use((db) =>
        db
          .update(claudeSessionBlob)
          .set({ conversationId: null })
          .where(
            and(ofSession(fields), ofSubpath(fields.subpath), ne(claudeSessionBlob.key, blobKey)),
          ),
      );

      return true;
    }),
  );
}

const findFile = SqlSchema.findOneOption({
  Request: Schema.Struct(KeyFields),
  Result: Schema.Struct({ blobKey: Schema.String }),
  execute: ({ userId, conversationId, projectKey, sessionId, subpath }) =>
    Effect.flatMap(SqlClient.SqlClient, (client) => {
      const storedProjectKey = canonicalProjectKey(projectKey);

      const at = (table: string) =>
        subpath === null
          ? client`${client.literal(table)}.subpath is null`
          : client`${client.literal(table)}.subpath = ${subpath}`;

      return client`
        select file.key as "blobKey" from claude_session_blob file
          join conversations on conversations.id = file.conversation_id
          where conversations.id = ${conversationId} and conversations.user_id = ${userId}
            and file.project_key = ${storedProjectKey} and file.session_id = ${sessionId}
            and ${at("file")}
            and file.created_at >= coalesce((
              select stored.created_at from claude_session_entries stored
                where stored.conversation_id = ${conversationId}
                  and stored.project_key = ${storedProjectKey}
                  and stored.session_id = ${sessionId} and ${at("stored")}
                order by stored.subpath desc, stored.id desc limit 1), '-infinity')
          order by file.created_at desc limit 1`;
    }),
});

export function currentSessionFile({
  userId,
  conversationId,
  key,
}: SessionFileTarget): EntryEffect<Option.Option<string>> {
  return Effect.map(
    findFile(keyFields(userId, conversationId, key)),
    Option.map((file) => file.blobKey),
  );
}

export interface SessionBlobLifetimes {
  readonly unnamedMs: number;
  readonly sessionFileMs: number;
}

const releasedAt = ({ unnamedMs, sessionFileMs }: SessionBlobLifetimes) =>
  sql`${claudeSessionBlob.createdAt} + (case when ${claudeSessionBlob.conversationId} is null then ${unnamedMs}::bigint else ${sessionFileMs}::bigint end) * interval '1 millisecond'`;

const releasedBy = (lifetimes: SessionBlobLifetimes, at: Date) =>
  and(
    eq(claudeSessionBlob.refs, 0),
    sql`${releasedAt(lifetimes)} < ${at.toISOString()}::timestamptz`,
  );

export function releaseSessionBlobs(
  lifetimes: SessionBlobLifetimes,
  now: Date,
): EntryEffect<number> {
  return Effect.map(
    Database.use((db) => {
      const released = db
        .$with("released")
        .as(
          db
            .delete(claudeSessionBlob)
            .where(releasedBy(lifetimes, now))
            .returning({ key: claudeSessionBlob.key }),
        );

      return db
        .with(released)
        .insert(attachmentBlobTombstone)
        .select((qb) =>
          qb
            .select({ key: released.key, createdAt: sql<Date>`now()`.as("created_at") })
            .from(released),
        )
        .onConflictDoNothing()
        .returning({ key: attachmentBlobTombstone.key });
    }),
    (rows) => rows.length,
  );
}

export function oldestReleasableSessionBlobAt(
  lifetimes: SessionBlobLifetimes,
  before: Date,
): EntryEffect<Option.Option<Date>> {
  return Effect.map(
    Database.use((db) =>
      db
        .select({
          createdAt: claudeSessionBlob.createdAt,
          conversationId: claudeSessionBlob.conversationId,
        })
        .from(claudeSessionBlob)
        .where(releasedBy(lifetimes, before))
        .orderBy(releasedAt(lifetimes))
        .limit(1),
    ),
    (rows) =>
      Option.map(Option.fromNullishOr(rows[0]), ({ createdAt, conversationId }) => {
        const lifetimeMs = conversationId === null ? lifetimes.unnamedMs : lifetimes.sessionFileMs;

        return new Date(createdAt.getTime() + lifetimeMs);
      }),
  );
}
