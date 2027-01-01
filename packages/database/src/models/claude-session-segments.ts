import { RUNNER_TRANSCRIPTS } from "@repo/agent-runner/protocol";
import {
  and,
  arrayContains,
  arrayOverlaps,
  asc,
  desc,
  eq,
  exists,
  gte,
  isNotNull,
  isNull,
  lt,
  max,
  min,
  not,
  type SQL,
  sql,
} from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlClient } from "effect/sql";
import {
  Database,
  type DatabaseServices,
  inTransaction,
  queryBuilder,
  type StoreFailure,
} from "../core/query.js";
import type { ScopedDatabase } from "../core/scoped-db.js";
import { claudeSessionBlob, claudeSessionSegment } from "../schemas/claude-session-segment.js";
import { conversations } from "../schemas/storage.js";
import { deletingAttachments } from "./attachment-blob-tombstones.js";
import type { ConversationTarget } from "./writer.js";

type SegmentEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

const PAGE = {
  SEGMENTS: 256,
  ANSWERED_BYTES: 2 * 1024 * 1024,
  READ_BYTES: 32 * 1024 * 1024,
} as const;

const { CODEX_PROJECT, CURSOR_PROJECT } = RUNNER_TRANSCRIPTS;

const CLOUD_PROJECT_KEY = {
  CANONICAL: "-workspace-repository",
  INSTABOX: "-data-workspace-repository",
} as const;

function canonicalProjectKey(projectKey: string): string {
  return projectKey === CLOUD_PROJECT_KEY.INSTABOX ? CLOUD_PROJECT_KEY.CANONICAL : projectKey;
}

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

export const SessionEntrySchema = Schema.Record(Schema.String, Schema.Unknown);

export type SessionEntry = typeof SessionEntrySchema.Type;

export interface SessionEntryKey {
  readonly projectKey: string;
  readonly sessionId: string;
  readonly subpath?: string | undefined;
}

export interface SessionSegmentWrite {
  readonly blobKey: string;
  readonly byteCount: number;
  readonly asideByteCount: number;
  readonly mcpPrefixes: readonly string[];
  readonly entries: readonly SessionEntry[];
}

export interface SessionSegment {
  readonly id: number;
  readonly blobKey: string;
  readonly whole: boolean;
  readonly startsAt: string | null;
}

export interface SessionSegmentPage {
  readonly segments: readonly SessionSegment[];
  readonly next: number | null;
}

export interface SessionListing {
  readonly sessionId: string;
  readonly mtime: number;
}

function ownConversation({ userId, conversationId }: ConversationTarget): SQL | undefined {
  return and(eq(conversations.id, conversationId), eq(conversations.userId, userId));
}

function ownSegments(target: ConversationTarget, ...where: ReadonlyArray<SQL | undefined>) {
  return and(
    eq(claudeSessionSegment.conversationId, target.conversationId),
    exists(
      queryBuilder
        .select({ id: conversations.id })
        .from(conversations)
        .where(ownConversation(target)),
    ),
    ...where,
  );
}

function ofSession(key: Pick<SessionEntryKey, "projectKey" | "sessionId">): SQL | undefined {
  return and(
    eq(claudeSessionSegment.projectKey, canonicalProjectKey(key.projectKey)),
    eq(claudeSessionSegment.sessionId, key.sessionId),
  );
}

function ofTranscript(key: SessionEntryKey): SQL | undefined {
  return and(
    ofSession(key),
    key.subpath === undefined
      ? isNull(claudeSessionSegment.subpath)
      : eq(claudeSessionSegment.subpath, key.subpath),
  );
}

function uuidOf(entry: SessionEntry): string | undefined {
  return Option.getOrUndefined(decodeUuid(entry))?.uuid;
}

export function isAsideEntry({ projectKey }: SessionEntryKey, entry: SessionEntry): boolean {
  const claudeCode = projectKey !== CODEX_PROJECT && projectKey !== CURSOR_PROJECT;

  return !claudeCode || !CONVERSATION_TYPES.has(entry.type) || uuidOf(entry) === undefined;
}

function opensTranscript({ projectKey, subpath }: SessionEntryKey, entry: SessionEntry): boolean {
  if (entry.type === "session_meta") return true;

  if (projectKey === CURSOR_PROJECT) return subpath === undefined && entry.type === "agent";

  return subpath === undefined && entry.type === "user" && entry.parentUuid === null;
}

function preservedOf(entry: SessionEntry): Option.Option<readonly string[]> {
  return Option.map(decodeCompaction(entry), ({ compactMetadata }) => {
    const listed = compactMetadata?.preservedMessages;
    const segment = compactMetadata?.preservedSegment;

    if (listed !== undefined) return [...new Set(listed.uuids)];

    return segment === undefined ? [] : [...new Set([segment.headUuid, segment.tailUuid])];
  });
}

function latestCompaction(
  key: SessionEntryKey,
  entries: readonly SessionEntry[],
): SessionEntry | undefined {
  if (key.subpath !== undefined) return undefined;

  return entries.findLast(
    (entry) =>
      entry.type === COMPACTION.TYPE &&
      entry.subtype === COMPACTION.SUBTYPE &&
      !isAsideEntry(key, entry),
  );
}

const resumeUuidOf = (
  target: ConversationTarget,
  key: SessionEntryKey,
  compaction: SessionEntry,
  ownUuids: readonly string[],
): SegmentEffect<string | null> =>
  Effect.gen(function* () {
    const uuid = uuidOf(compaction);
    const preserved = Option.getOrUndefined(preservedOf(compaction));

    if (uuid === undefined || preserved === undefined) return null;

    const earlier =
      preserved.length === 0
        ? []
        : yield* Database.use((db) =>
            db
              .select({ entryUuids: claudeSessionSegment.entryUuids })
              .from(claudeSessionSegment)
              .where(
                ownSegments(
                  target,
                  ofTranscript(key),
                  arrayOverlaps(claudeSessionSegment.entryUuids, [...preserved]),
                ),
              )
              .orderBy(asc(claudeSessionSegment.id)),
          );

    const held = [...earlier.flatMap((row) => row.entryUuids), ...ownUuids];

    if (!preserved.every((each) => held.includes(each))) return null;

    return held.find((each) => each === uuid || preserved.includes(each)) ?? null;
  });

const ownsConversation = (target: ConversationTarget) =>
  Effect.map(
    Database.use((db) =>
      db.select({ id: conversations.id }).from(conversations).where(ownConversation(target)),
    ),
    (rows) => rows.length > 0,
  );

export function appendSessionSegment(
  target: ConversationTarget,
  key: SessionEntryKey,
  segment: SessionSegmentWrite,
): SegmentEffect<void> {
  const { blobKey, byteCount, asideByteCount, mcpPrefixes, entries } = segment;

  return inTransaction(
    Effect.gen(function* () {
      if (!(yield* ownsConversation(target))) return;

      const entryUuids = entries.flatMap((entry) =>
        isAsideEntry(key, entry) ? [] : (uuidOf(entry) ?? []),
      );

      const compaction = latestCompaction(key, entries);

      const resumeUuid =
        compaction === undefined ? null : yield* resumeUuidOf(target, key, compaction, entryUuids);

      yield* Database.use((db) =>
        db.insert(claudeSessionSegment).values({
          conversationId: target.conversationId,
          projectKey: canonicalProjectKey(key.projectKey),
          sessionId: key.sessionId,
          subpath: key.subpath,
          blobKey,
          byteCount,
          asideByteCount,
          opens: entries.some((entry) => opensTranscript(key, entry)),
          compacts: compaction !== undefined,
          resumeUuid,
          entryUuids,
          mcpPrefixes: [...mcpPrefixes],
        }),
      );
    }),
  );
}

export function listSessionSegments(
  target: ConversationTarget,
  key: SessionEntryKey,
): SegmentEffect<readonly SessionSegment[]> {
  return Database.use((db) =>
    db
      .select({
        id: claudeSessionSegment.id,
        blobKey: claudeSessionSegment.blobKey,
        whole: sql<boolean>`true`,
        startsAt: sql<null>`null`,
      })
      .from(claudeSessionSegment)
      .where(ownSegments(target, ofTranscript(key)))
      .orderBy(asc(claudeSessionSegment.id)),
  );
}

interface ResumeStart {
  readonly id: number;
  readonly uuid: string | null;
}

const WHOLE_SESSION: ResumeStart = { id: 0, uuid: null };

const resumeStart = (
  target: ConversationTarget,
  key: SessionEntryKey,
): SegmentEffect<ResumeStart> =>
  Effect.gen(function* () {
    const [latest] = yield* Database.use((db) =>
      db
        .select({ uuid: claudeSessionSegment.resumeUuid })
        .from(claudeSessionSegment)
        .where(ownSegments(target, ofTranscript(key), eq(claudeSessionSegment.compacts, true)))
        .orderBy(desc(claudeSessionSegment.id))
        .limit(1),
    );

    const uuid = latest?.uuid ?? null;

    if (uuid === null) return WHOLE_SESSION;

    const [first] = yield* Database.use((db) =>
      db
        .select({ id: claudeSessionSegment.id })
        .from(claudeSessionSegment)
        .where(
          ownSegments(
            target,
            ofTranscript(key),
            arrayContains(claudeSessionSegment.entryUuids, [uuid]),
          ),
        )
        .orderBy(asc(claudeSessionSegment.id))
        .limit(1),
    );

    return first === undefined ? WHOLE_SESSION : { id: first.id, uuid };
  });

interface SizedSegment extends Omit<SessionSegment, "startsAt"> {
  readonly byteCount: number;
  readonly asideByteCount: number;
}

function pageOf(sized: readonly SizedSegment[], start: ResumeStart): SessionSegmentPage {
  const segments: SessionSegment[] = [];
  let answered = 0;
  let read = 0;

  for (const { id, blobKey, whole, byteCount, asideByteCount } of sized) {
    answered += whole ? byteCount : asideByteCount;
    read += byteCount;

    const full =
      segments.length === PAGE.SEGMENTS || answered > PAGE.ANSWERED_BYTES || read > PAGE.READ_BYTES;

    if (full && segments.length > 0) return { segments, next: segments.at(-1)?.id ?? null };
    segments.push({ id, blobKey, whole, startsAt: id === start.id ? start.uuid : null });
  }

  return { segments, next: null };
}

export function readSessionSegmentPage(
  target: ConversationTarget,
  key: SessionEntryKey,
  after: number | null,
  options: { readonly fromLatestCompaction?: boolean } = {},
): SegmentEffect<SessionSegmentPage> {
  return Effect.gen(function* () {
    const start =
      options.fromLatestCompaction === true ? yield* resumeStart(target, key) : WHOLE_SESSION;

    const whole = gte(claudeSessionSegment.id, start.id);

    const sized = yield* Database.use((db) =>
      db
        .select({
          id: claudeSessionSegment.id,
          blobKey: claudeSessionSegment.blobKey,
          whole: sql<boolean>`${whole}`,
          byteCount: claudeSessionSegment.byteCount,
          asideByteCount: claudeSessionSegment.asideByteCount,
        })
        .from(claudeSessionSegment)
        .where(
          ownSegments(
            target,
            ofTranscript(key),
            sql`${claudeSessionSegment.id} > ${after ?? 0}`,
            sql`(${whole} or ${claudeSessionSegment.asideByteCount} > 0)`,
          ),
        )
        .orderBy(asc(claudeSessionSegment.id))
        .limit(PAGE.SEGMENTS + 1),
    );

    return pageOf(sized, start);
  });
}

export function sessionSegmentOfUuid(
  target: ConversationTarget,
  uuid: string,
): SegmentEffect<Option.Option<SessionSegment>> {
  return Effect.map(
    Database.use((db) =>
      db
        .select({
          id: claudeSessionSegment.id,
          blobKey: claudeSessionSegment.blobKey,
          whole: sql<boolean>`true`,
          startsAt: sql<null>`null`,
        })
        .from(claudeSessionSegment)
        .where(
          ownSegments(
            target,
            isNull(claudeSessionSegment.subpath),
            arrayContains(claudeSessionSegment.entryUuids, [uuid]),
          ),
        )
        .orderBy(desc(claudeSessionSegment.id))
        .limit(1),
    ),
    ([row]) => Option.fromNullishOr(row),
  );
}

export function listSessions(
  target: ConversationTarget,
  projectKey: string,
): SegmentEffect<readonly SessionListing[]> {
  const mtime = max(claudeSessionSegment.createdAt);

  return Effect.map(
    Database.use((db) =>
      db
        .select({ sessionId: claudeSessionSegment.sessionId, mtime })
        .from(claudeSessionSegment)
        .where(
          ownSegments(
            target,
            eq(claudeSessionSegment.projectKey, canonicalProjectKey(projectKey)),
            isNull(claudeSessionSegment.subpath),
          ),
        )
        .groupBy(claudeSessionSegment.sessionId)
        .orderBy(desc(mtime)),
    ),
    (rows) =>
      rows.flatMap((row) =>
        row.mtime === null ? [] : [{ sessionId: row.sessionId, mtime: row.mtime.getTime() }],
      ),
  );
}

export function listSessionSubkeys(
  target: ConversationTarget,
  key: Pick<SessionEntryKey, "projectKey" | "sessionId">,
): SegmentEffect<readonly string[]> {
  return Effect.map(
    Database.use((db) =>
      db
        .selectDistinct({ subpath: claudeSessionSegment.subpath })
        .from(claudeSessionSegment)
        .where(ownSegments(target, ofSession(key), isNotNull(claudeSessionSegment.subpath))),
    ),
    (rows) => rows.flatMap((row) => row.subpath ?? []),
  );
}

export function deleteSession(
  target: ConversationTarget,
  key: SessionEntryKey,
): SegmentEffect<void> {
  return deletingAttachments(
    Effect.asVoid(
      Database.use((db) =>
        db
          .delete(claudeSessionSegment)
          .where(
            ownSegments(target, key.subpath === undefined ? ofSession(key) : ofTranscript(key)),
          ),
      ),
    ),
  );
}

const brokenIn = (sessionId: string) => arrayContains(conversations.brokenSessions, [sessionId]);

export function markSessionBroken(
  target: ConversationTarget,
  sessionId: string,
): SegmentEffect<void> {
  return Effect.asVoid(
    Database.use((db) =>
      db
        .update(conversations)
        .set({ brokenSessions: sql`array_append(${conversations.brokenSessions}, ${sessionId})` })
        .where(and(ownConversation(target), not(brokenIn(sessionId)))),
    ),
  );
}

export function sessionBroken(
  db: ScopedDatabase,
  conversationId: string,
  sessionId: string,
): SegmentEffect<boolean> {
  return Effect.map(
    db.selectConversations(
      { id: conversations.id },
      and(eq(conversations.id, conversationId), brokenIn(sessionId)),
    ),
    (rows) => rows.length > 0,
  );
}

export function holdsSession(
  target: ConversationTarget,
  sessionId: string,
): SegmentEffect<boolean> {
  return Effect.map(
    Database.use((db) =>
      db
        .select({ id: claudeSessionSegment.id })
        .from(claudeSessionSegment)
        .innerJoin(conversations, eq(conversations.id, claudeSessionSegment.conversationId))
        .where(
          and(
            ownConversation(target),
            eq(claudeSessionSegment.sessionId, sessionId),
            claudeSessionSegment.opens,
            not(brokenIn(sessionId)),
          ),
        )
        .limit(1),
    ),
    (rows) => rows.length > 0,
  );
}

interface SessionRekey {
  readonly projectKey: string;
  readonly keptProjects: readonly string[];
}

export function copySessions(
  source: ConversationTarget,
  target: ConversationTarget,
  rekey?: SessionRekey,
): SegmentEffect<void> {
  const kept = rekey?.keptProjects ?? [];

  const projectKey =
    rekey === undefined
      ? claudeSessionSegment.projectKey
      : sql<string>`case when ${claudeSessionSegment.projectKey} = any(${sql.param([...kept])}::text[]) then ${claudeSessionSegment.projectKey} else ${canonicalProjectKey(rekey.projectKey)}::text end`.as(
          "project_key",
        );

  const { conversationId } = target;

  const copied = Effect.gen(function* () {
    if (!(yield* ownsConversation(target))) return;
    const db = yield* Database;

    yield* db
      .delete(claudeSessionSegment)
      .where(eq(claudeSessionSegment.conversationId, conversationId));

    yield* db.insert(claudeSessionSegment).select((qb) =>
      qb
        .select({
          conversationId: sql<string>`${conversationId}::uuid`.as("conversation_id"),
          projectKey,
          sessionId: claudeSessionSegment.sessionId,
          subpath: claudeSessionSegment.subpath,
          blobKey: claudeSessionSegment.blobKey,
          byteCount: claudeSessionSegment.byteCount,
          asideByteCount: claudeSessionSegment.asideByteCount,
          opens: claudeSessionSegment.opens,
          compacts: claudeSessionSegment.compacts,
          resumeUuid: claudeSessionSegment.resumeUuid,
          entryUuids: claudeSessionSegment.entryUuids,
          mcpPrefixes: claudeSessionSegment.mcpPrefixes,
          createdAt: claudeSessionSegment.createdAt,
        })
        .from(claudeSessionSegment)
        .where(ownSegments(source))
        .orderBy(asc(claudeSessionSegment.id))
        .for("share", { of: claudeSessionSegment }),
    );

    yield* db
      .update(conversations)
      .set({
        brokenSessions: sql`coalesce(${queryBuilder
          .select({ brokenSessions: conversations.brokenSessions })
          .from(conversations)
          .where(ownConversation(source))}, '{}')`,
      })
      .where(eq(conversations.id, conversationId));
  });

  return deletingAttachments(copied);
}

export function holdSessionBlob(key: string, heldAt: Date): SegmentEffect<void> {
  return Effect.asVoid(
    Database.use((db) => db.insert(claudeSessionBlob).values({ key, createdAt: heldAt })),
  );
}

export function releaseUnnamedSessionBlobs(before: Date): SegmentEffect<number> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    Effect.map(
      client`
        with released as (
          delete from claude_session_blob
            where refs = 0 and created_at < ${before}
            returning key
        )
        insert into attachment_blob_tombstone (key)
          select key from released
          on conflict (key) do nothing
          returning key`,
      (rows) => rows.length,
    ),
  );
}

export function oldestUnnamedSessionBlobAt(before: Date): SegmentEffect<Option.Option<Date>> {
  return Effect.map(
    Database.use((db) =>
      db
        .select({ oldest: min(claudeSessionBlob.createdAt) })
        .from(claudeSessionBlob)
        .where(and(eq(claudeSessionBlob.refs, 0), lt(claudeSessionBlob.createdAt, before))),
    ),
    (rows) => Option.fromNullishOr(rows[0]?.oldest),
  );
}
