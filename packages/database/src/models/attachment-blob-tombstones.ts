import { and, asc, eq, inArray, isNull, lte, notExists, or, sql } from "drizzle-orm";
import { Effect } from "effect";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { attachment } from "../schemas/attachment.js";
import { attachmentBlobTombstone } from "../schemas/attachment-blob-tombstone.js";

type TombstoneEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

const attachmentIdOfKey = sql`substring(${attachmentBlobTombstone.key} from '^attachments/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:/phone)?$')::uuid`;

export interface AttachmentBlobTombstone {
  readonly key: string;
  readonly version: string;
}

const tombstoneVersion = sql<string>`((extract(epoch from ${attachmentBlobTombstone.createdAt}) * 1000000)::bigint)::text`;

export function readAttachmentBlobTombstones(
  limit: number,
): TombstoneEffect<readonly AttachmentBlobTombstone[]> {
  return Effect.map(
    Database.use((db) =>
      db
        .select({ key: attachmentBlobTombstone.key, version: tombstoneVersion })
        .from(attachmentBlobTombstone)
        .where(
          and(
            lte(attachmentBlobTombstone.createdAt, sql`clock_timestamp()`),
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
          ),
        )
        .orderBy(asc(attachmentBlobTombstone.createdAt), asc(attachmentBlobTombstone.key))
        .limit(limit),
    ),
    (rows) => rows.map((row) => ({ key: row.key, version: String(row.version) })),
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

    const named = new Set(
      written.flatMap((row) => [row.blobKey, row.phoneBlobKey].filter((key) => key !== null)),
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
  });
}
