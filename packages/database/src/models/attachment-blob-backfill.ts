import { and, asc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { Effect, Option } from "effect";
import * as SqlClient from "effect/sql/SqlClient";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { attachment, phoneCopyContentType } from "../schemas/attachment.js";
import { attachmentBlobTombstone } from "../schemas/attachment-blob-tombstone.js";

type BackfillEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

export const ATTACHMENT_CLAIM = {
  MOVED: "moved",
  GONE: "gone",
} as const;

export type AttachmentClaim = (typeof ATTACHMENT_CLAIM)[keyof typeof ATTACHMENT_CLAIM];

export interface InlineAttachment {
  readonly id: string;
  readonly byteCount: number;
}

export interface InlineBody {
  readonly bytes: Uint8Array;
  readonly contentType: string;
}

export interface InlineAttachmentBytes {
  readonly original: InlineBody;
  readonly phone: InlineBody | null;
}

export interface AttachmentBlobKeys {
  readonly blobKey: string;
  readonly phoneBlobKey: string | null;
}

const keepsBytesInline = and(isNull(attachment.blobKey), isNotNull(attachment.bytes));

export function readInlineAttachments(limit: number): BackfillEffect<readonly InlineAttachment[]> {
  return Effect.map(
    Database.use((db) =>
      db
        .select({
          id: attachment.id,
          byteCount: sql<number>`(${attachment.byteCount} + coalesce(octet_length(${attachment.mp4Bytes}), 0))::int`,
        })
        .from(attachment)
        .where(keepsBytesInline)
        .orderBy(asc(attachment.id))
        .limit(limit),
    ),
    (rows) => rows.map((row) => ({ id: row.id, byteCount: Number(row.byteCount) })),
  );
}

export function readInlineAttachmentBytes(
  id: string,
): BackfillEffect<Option.Option<InlineAttachmentBytes>> {
  return Effect.map(
    Database.use((db) =>
      db
        .select({
          contentType: attachment.contentType,
          bytes: attachment.bytes,
          phoneContentType: phoneCopyContentType(),
          phoneBytes: attachment.mp4Bytes,
        })
        .from(attachment)
        .where(and(eq(attachment.id, id), keepsBytesInline)),
    ),
    ([row]) => {
      if (row === undefined || row.bytes === null) return Option.none();

      const phone =
        row.phoneBytes === null
          ? null
          : { bytes: row.phoneBytes, contentType: row.phoneContentType };

      return Option.some({ original: { bytes: row.bytes, contentType: row.contentType }, phone });
    },
  );
}

export function tombstoneAttachmentBlobs(keys: AttachmentBlobKeys): BackfillEffect<void> {
  const written = [keys.blobKey, keys.phoneBlobKey].filter((key) => key !== null);

  return Effect.asVoid(
    Database.use((db) =>
      db
        .insert(attachmentBlobTombstone)
        .values(written.map((key) => ({ key, createdAt: sql`clock_timestamp()` })))
        .onConflictDoUpdate({
          target: attachmentBlobTombstone.key,
          set: { createdAt: sql`clock_timestamp()` },
        }),
    ),
  );
}

export function tombstoneAttachmentBlobsOfGoneRow(
  id: string,
  keys: AttachmentBlobKeys,
): BackfillEffect<void> {
  return Effect.gen(function* () {
    const db = yield* Database;

    const standing = yield* db
      .select({ id: attachment.id })
      .from(attachment)
      .where(eq(attachment.id, id));

    if (standing.length > 0) return;
    yield* tombstoneAttachmentBlobs(keys);
  });
}

export function claimAttachmentBlobs(
  id: string,
  keys: AttachmentBlobKeys,
): BackfillEffect<AttachmentClaim> {
  const written = [keys.blobKey, keys.phoneBlobKey].filter((key) => key !== null);

  const claim = Effect.gen(function* () {
    const db = yield* Database;

    const phoneMatches =
      keys.phoneBlobKey === null ? isNull(attachment.mp4Bytes) : isNotNull(attachment.mp4Bytes);

    const claimed = yield* db
      .update(attachment)
      .set({
        blobKey: keys.blobKey,
        phoneBlobKey: keys.phoneBlobKey,
        phoneByteCount: sql`coalesce(${attachment.phoneByteCount}, octet_length(${attachment.mp4Bytes}))`,
        bytes: null,
        mp4Bytes: null,
      })
      .where(and(eq(attachment.id, id), keepsBytesInline, phoneMatches))
      .returning({ id: attachment.id });

    if (claimed.length === 0) {
      yield* tombstoneAttachmentBlobsOfGoneRow(id, keys);

      return ATTACHMENT_CLAIM.GONE;
    }

    yield* db.delete(attachmentBlobTombstone).where(inArray(attachmentBlobTombstone.key, written));

    return ATTACHMENT_CLAIM.MOVED;
  });

  return Effect.flatMap(SqlClient.SqlClient, (client) => client.withTransaction(claim));
}

export function countInlineAttachments(): BackfillEffect<number> {
  return Effect.map(
    Database.use((db) =>
      db.select({ count: sql<number>`count(*)::int` }).from(attachment).where(keepsBytesInline),
    ),
    ([row]) => row?.count ?? 0,
  );
}
