import { and, asc, eq, inArray, isNull, lte, min, notExists, or, type SQL, sql } from "drizzle-orm";
import { Clock, Effect, Option } from "effect";
import type { SqlError } from "effect/sql/SqlError";
import {
  Database,
  type DatabaseClient,
  type DatabaseServices,
  type StoreFailure,
} from "../core/query.js";
import { attachment } from "../schemas/attachment.js";
import { attachmentBlobTombstone } from "../schemas/attachment-blob-tombstone.js";
import { claudeSessionBlob } from "../schemas/claude-session-entry.js";
import { installedSkillFile } from "../schemas/installed-skill.js";
import { armDueCheck, DUE_CHECK_KIND, transactionArmingDueChecks } from "./due-checks.js";

export const ATTACHMENT_BLOB_PURGE_NUDGE = {
  ID: "attachments",
  BUCKET_MS: 10_000,
} as const;

type TombstoneEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

const attachmentIdOfKey = sql`substring(${attachmentBlobTombstone.key} from '^attachments/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:/phone)?$')::uuid`;

export interface AttachmentBlobTombstone {
  readonly key: string;
  readonly version: string;
}

const tombstoneVersion = sql<string>`((extract(epoch from ${attachmentBlobTombstone.createdAt}) * 1000000)::bigint)::text`;

function purgeableBefore(db: DatabaseClient, before: SQL | Date): SQL | undefined {
  return and(
    lte(attachmentBlobTombstone.createdAt, before),
    notExists(
      db
        .select({ id: attachment.id })
        .from(attachment)
        .where(
          and(
            eq(attachment.id, attachmentIdOfKey),
            or(
              isNull(attachment.blobKey),
              eq(attachment.blobKey, attachmentBlobTombstone.key),
              eq(attachment.phoneBlobKey, attachmentBlobTombstone.key),
            ),
          ),
        ),
    ),
    notExists(
      db
        .select({ key: claudeSessionBlob.key })
        .from(claudeSessionBlob)
        .where(eq(claudeSessionBlob.key, attachmentBlobTombstone.key)),
    ),
    notExists(
      db
        .select({ id: installedSkillFile.id })
        .from(installedSkillFile)
        .where(eq(installedSkillFile.blobKey, attachmentBlobTombstone.key)),
    ),
  );
}

const purgeNudgedAt = (at: number) =>
  armDueCheck({
    kind: DUE_CHECK_KIND.ATTACHMENT_BLOB_PURGE,
    id: ATTACHMENT_BLOB_PURGE_NUDGE.ID,
    dueAt:
      Math.ceil(at / ATTACHMENT_BLOB_PURGE_NUDGE.BUCKET_MS) * ATTACHMENT_BLOB_PURGE_NUDGE.BUCKET_MS,
  });

export const attachmentBlobPurgeNudged: Effect.Effect<void, never, DatabaseServices> =
  Effect.flatMap(Clock.currentTimeMillis, purgeNudgedAt);

export const deletingAttachments = <A, E, R>(
  write: Effect.Effect<A, E, R>,
): Effect.Effect<A, E | SqlError, R | DatabaseServices> =>
  transactionArmingDueChecks(Effect.tap(write, () => attachmentBlobPurgeNudged));

export function readAttachmentBlobTombstones(
  limit: number,
): TombstoneEffect<readonly AttachmentBlobTombstone[]> {
  return Effect.map(
    Database.use((db) =>
      db
        .select({ key: attachmentBlobTombstone.key, version: tombstoneVersion })
        .from(attachmentBlobTombstone)
        .where(purgeableBefore(db, sql`clock_timestamp()`))
        .orderBy(asc(attachmentBlobTombstone.createdAt), asc(attachmentBlobTombstone.key))
        .limit(limit),
    ),
    (rows) => rows.map((row) => ({ key: row.key, version: String(row.version) })),
  );
}

export function oldestPurgeableTombstoneAt(before: Date): TombstoneEffect<Option.Option<Date>> {
  return Effect.map(
    Database.use((db) =>
      db
        .select({ oldest: min(attachmentBlobTombstone.createdAt) })
        .from(attachmentBlobTombstone)
        .where(purgeableBefore(db, before)),
    ),
    (rows) => Option.fromNullishOr(rows[0]?.oldest),
  );
}

export function dropAttachmentBlobTombstones(
  tombstones: readonly AttachmentBlobTombstone[],
): TombstoneEffect<void> {
  if (tombstones.length === 0) return Effect.void;

  return Effect.asVoid(
    Database.use((db) =>
      db
        .delete(attachmentBlobTombstone)
        .where(
          or(
            ...tombstones.map((tombstone) =>
              and(
                eq(attachmentBlobTombstone.key, tombstone.key),
                sql`${tombstoneVersion} = ${tombstone.version}`,
              ),
            ),
          ),
        ),
    ),
  );
}

export interface AttachmentUpload {
  readonly id: string;
  readonly keys: readonly string[];
}

export function tombstoneUnwrittenUploads(
  uploads: readonly AttachmentUpload[],
  landingSeconds: number,
): TombstoneEffect<void> {
  if (uploads.length === 0) return Effect.void;

  return Effect.gen(function* () {
    const ids = uploads.map((upload) => upload.id);

    const written = yield* Database.use((db) =>
      db
        .select({ blobKey: attachment.blobKey, phoneBlobKey: attachment.phoneBlobKey })
        .from(attachment)
        .where(inArray(attachment.id, ids)),
    );

    const skillFiles = yield* Database.use((db) =>
      db
        .select({ blobKey: installedSkillFile.blobKey })
        .from(installedSkillFile)
        .where(
          inArray(
            installedSkillFile.blobKey,
            uploads.flatMap((upload) => upload.keys),
          ),
        ),
    );

    const named = new Set(
      [
        ...written.flatMap((row) => [row.blobKey, row.phoneBlobKey]),
        ...skillFiles.map((row) => row.blobKey),
      ].filter((key) => key !== null),
    );

    const keys = uploads.flatMap((upload) => upload.keys.filter((key) => !named.has(key)));

    if (keys.length === 0) return;
    const due = sql`clock_timestamp() + make_interval(secs => ${landingSeconds})`;

    yield* Database.use((db) =>
      db
        .insert(attachmentBlobTombstone)
        .values(keys.map((key) => ({ key, createdAt: due })))
        .onConflictDoUpdate({
          target: attachmentBlobTombstone.key,
          set: {
            createdAt: sql`greatest(${attachmentBlobTombstone.createdAt}, excluded.created_at)`,
          },
        }),
    );

    yield* purgeNudgedAt(
      (yield* Clock.currentTimeMillis) +
        landingSeconds * 1000 +
        ATTACHMENT_BLOB_PURGE_NUDGE.BUCKET_MS,
    );
  });
}
