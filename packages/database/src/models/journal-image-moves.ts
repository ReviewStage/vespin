import type { InboxImageType } from "@repo/features/inbox-wire";
import { LEGACY_APP_WORD } from "@repo/wire";
import type { FileUIPart } from "ai";
import { and, asc, eq, inArray, isNull, lt, or, type SQL, sql } from "drizzle-orm";
import { DateTime, Effect, Option, Schema } from "effect";
import { SqlClient } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { attachment } from "../schemas/attachment.js";
import {
  type JournalImageMoveFailure,
  type JournalImageUpload,
  journalImageMove,
  journalImageRewrite,
} from "../schemas/journal-image-move.js";
import { conversations, messages } from "../schemas/storage.js";
import { keptImageMetadata } from "./attached-file-parts.js";
import { tombstoneUnwrittenUploads } from "./attachment-blob-tombstones.js";
import { bumpedRevision, landedRevision } from "./writer.js";

type MoveEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

const JOURNAL_IMAGE_SETTLED = {
  REWRITTEN: "rewritten",
  CHANGED: "changed",
  GONE: "gone",
} as const;

export type JournalImageSettled =
  (typeof JOURNAL_IMAGE_SETTLED)[keyof typeof JOURNAL_IMAGE_SETTLED];

export interface JournalImagePart {
  readonly index: number;
  readonly part: FileUIPart;
  readonly digest: string;
}

export interface JournalImageRow {
  readonly messageId: string;
  readonly conversationId: string;
  readonly userId: string;
  readonly images: readonly JournalImagePart[];
}

export interface HeldJournalPicture {
  readonly id: string;
}

export interface StoredJournalPicture {
  readonly id: string;
  readonly blobKey: string;
  readonly sha256: string;
  readonly contentType: InboxImageType;
  readonly width: number;
  readonly height: number;
  readonly byteCount: number;
}

export interface JournalImageRewrite {
  readonly index: number;
  readonly digest: string;
  readonly part: FileUIPart;
  readonly picture: HeldJournalPicture | StoredJournalPicture;
}

export interface JournalImageSettlement {
  readonly settled: JournalImageSettled;
  readonly rewritten: number;
}

const imagePartsOf = (parts: SQL | typeof messages.parts) => sql`coalesce((
  select jsonb_agg(jsonb_build_object('index', image.place - 1, 'part', image.part, 'digest', md5(image.part::text)) order by image.place)
  from jsonb_array_elements(${parts}) with ordinality as image(part, place)
  where image.part ->> 'type' = 'file' and starts_with(image.part ->> 'url', 'data:image/')
), '[]'::jsonb)`;

const partDigestsOf = (parts: typeof messages.parts) => sql`array(
  select md5(part.value::text)
  from jsonb_array_elements(${parts}) with ordinality as part(value, place)
  order by part.place
)`;

const ImagePartSchema = Schema.Struct({
  index: Schema.Int,
  part: Schema.Unknown,
  digest: Schema.String,
});

const QueuedRowSchema = Schema.Struct({
  conversationId: Schema.String,
  userId: Schema.String,
  images: Schema.Array(ImagePartSchema),
});

const decodeQueuedRow = Schema.decodeUnknownEffect(QueuedRowSchema);

const decodeDigests = Schema.decodeUnknownEffect(Schema.Array(Schema.String));

const decodeUploads = Schema.decodeUnknownEffect(
  Schema.Array(Schema.Struct({ id: Schema.String, keys: Schema.Array(Schema.String) })),
);

function keptPart(part: FileUIPart, attachmentId: string): FileUIPart {
  const { [LEGACY_APP_WORD]: _legacy, ...metadata } = part.providerMetadata ?? {};

  return {
    ...part,
    url: "",
    providerMetadata: { ...metadata, ...keptImageMetadata({ id: attachmentId }) },
  };
}

function rewrittenParts(rewrites: readonly { index: number; part: FileUIPart }[]): SQL {
  return rewrites.reduce<SQL>(
    (parts, { index, part }) =>
      sql`jsonb_set(${parts}, array[${String(index)}]::text[], ${JSON.stringify(part)}::jsonb)`,
    sql`${messages.parts}`,
  );
}

function isStored(
  picture: HeldJournalPicture | StoredJournalPicture,
): picture is StoredJournalPicture {
  return "blobKey" in picture;
}

const writePictures = (
  row: Pick<JournalImageRow, "conversationId" | "userId">,
  pictures: readonly StoredJournalPicture[],
) =>
  Effect.gen(function* () {
    if (pictures.length === 0) return new Map<string, string>();
    const db = yield* Database;
    const now = yield* DateTime.nowAsDate;

    yield* db
      .insert(attachment)
      .values(
        pictures.map((picture) => ({
          userId: row.userId,
          conversationId: row.conversationId,
          id: picture.id,
          contentType: picture.contentType,
          sha256: picture.sha256,
          width: picture.width,
          height: picture.height,
          byteCount: picture.byteCount,
          blobKey: picture.blobKey,
          createdAt: now,
        })),
      )
      .onConflictDoNothing({ target: [attachment.conversationId, attachment.sha256] });

    return yield* readKeptJournalPictures(
      row.conversationId,
      pictures.map((picture) => picture.sha256),
    );
  });

export function readKeptJournalPictures(
  conversationId: string,
  sha256s: readonly string[],
): MoveEffect<ReadonlyMap<string, string>> {
  if (sha256s.length === 0) return Effect.succeed(new Map());

  return Effect.map(
    Database.use((db) =>
      db
        .select({ id: attachment.id, sha256: attachment.sha256 })
        .from(attachment)
        .where(
          and(
            eq(attachment.conversationId, conversationId),
            inArray(attachment.sha256, [...sha256s]),
          ),
        ),
    ),
    (kept) => new Map(kept.flatMap((one) => (one.sha256 === null ? [] : [[one.sha256, one.id]]))),
  );
}

export function claimJournalImageMoves(
  limit: number,
  leaseMillis: number,
): MoveEffect<readonly string[]> {
  return Effect.gen(function* () {
    const db = yield* Database;
    const now = yield* DateTime.nowAsDate;

    const waiting = db
      .select({ messageId: journalImageMove.messageId })
      .from(journalImageMove)
      .where(
        and(
          isNull(journalImageMove.failure),
          or(isNull(journalImageMove.claimedUntil), lt(journalImageMove.claimedUntil, now)),
        ),
      )
      .orderBy(asc(journalImageMove.messageId))
      .limit(limit)
      .for("update", { skipLocked: true });

    const claimed = yield* db
      .update(journalImageMove)
      .set({ claimedUntil: new Date(now.getTime() + leaseMillis) })
      .where(inArray(journalImageMove.messageId, waiting))
      .returning({ messageId: journalImageMove.messageId });

    return claimed.map((row) => row.messageId).sort();
  });
}

export function recordJournalImageUpload(
  messageId: string,
  upload: JournalImageUpload,
): MoveEffect<void> {
  return Effect.asVoid(
    Database.use((db) =>
      db
        .update(journalImageMove)
        .set({
          uploads: sql`${journalImageMove.uploads} || jsonb_build_array(${JSON.stringify(upload)}::jsonb)`,
        })
        .where(eq(journalImageMove.messageId, messageId)),
    ),
  );
}

export function tombstoneJournalImageUploads(messageId: string): MoveEffect<void> {
  return Effect.gen(function* () {
    const db = yield* Database;

    const [row] = yield* db
      .select({ uploads: journalImageMove.uploads })
      .from(journalImageMove)
      .where(eq(journalImageMove.messageId, messageId));

    if (row === undefined) return;
    const uploads = yield* decodeUploads(row.uploads);

    if (uploads.length === 0) return;
    yield* tombstoneUnwrittenUploads(uploads, 0);

    yield* db
      .update(journalImageMove)
      .set({ uploads: [] })
      .where(eq(journalImageMove.messageId, messageId));
  });
}

export function releaseJournalImageMove(messageId: string): MoveEffect<void> {
  return Effect.gen(function* () {
    yield* tombstoneJournalImageUploads(messageId);

    yield* Database.use((db) =>
      db
        .update(journalImageMove)
        .set({ claimedUntil: null })
        .where(eq(journalImageMove.messageId, messageId)),
    );
  });
}

export function readJournalImageRow(messageId: string): MoveEffect<Option.Option<JournalImageRow>> {
  return Effect.gen(function* () {
    const db = yield* Database;

    const [found] = yield* db
      .select({
        conversationId: messages.conversationId,
        userId: conversations.userId,
        images: imagePartsOf(messages.parts),
      })
      .from(messages)
      .innerJoin(conversations, eq(conversations.id, messages.conversationId))
      .where(eq(messages.id, messageId));

    if (found === undefined) return Option.none();
    const row = yield* decodeQueuedRow(found);

    // SAFETY: the read takes only parts whose type is `file` and whose URL is a string, the AI SDK's file part as the journal writes it.
    const images = row.images.map(({ index, part, digest }) => ({
      index,
      part: part as FileUIPart,
      digest,
    }));

    return Option.some({ ...row, messageId, images });
  });
}

export function settleJournalImageRow(
  row: Pick<JournalImageRow, "messageId" | "conversationId" | "userId">,
  rewrites: readonly JournalImageRewrite[],
): MoveEffect<JournalImageSettlement> {
  const settle = Effect.gen(function* () {
    const db = yield* Database;

    const [locked] = yield* db
      .select({ digests: partDigestsOf(messages.parts) })
      .from(messages)
      .where(eq(messages.id, row.messageId))
      .for("update");

    if (locked === undefined) {
      yield* dropJournalImageMove(row.messageId);

      return { settled: JOURNAL_IMAGE_SETTLED.GONE, rewritten: 0 };
    }

    const digests = yield* decodeDigests(locked.digests);

    if (rewrites.some((rewrite) => digests[rewrite.index] !== rewrite.digest)) {
      return { settled: JOURNAL_IMAGE_SETTLED.CHANGED, rewritten: 0 };
    }

    const stored = rewrites.flatMap(({ picture }) => (isStored(picture) ? [picture] : []));
    const keptByHash = yield* writePictures(row, stored);

    const named = rewrites.map((rewrite) => {
      const { picture } = rewrite;
      const id = isStored(picture) ? keptByHash.get(picture.sha256) : picture.id;

      if (id === undefined)
        throw new Error("settleJournalImageRow: a stored picture was not kept.");

      return { index: rewrite.index, part: keptPart(rewrite.part, id), attachmentId: id };
    });

    if (named.length > 0) {
      const bumped = bumpedRevision(row.conversationId);

      yield* db
        .with(bumped)
        .update(messages)
        .set({ parts: rewrittenParts(named), revision: landedRevision(bumped) })
        .where(eq(messages.id, row.messageId));

      const now = yield* DateTime.nowAsDate;

      yield* db.insert(journalImageRewrite).values(
        named.map(({ index, attachmentId }) => ({
          messageId: row.messageId,
          partIndex: index,
          attachmentId,
          rewrittenAt: now,
        })),
      );
    }

    yield* dropJournalImageMove(row.messageId);

    return { settled: JOURNAL_IMAGE_SETTLED.REWRITTEN, rewritten: named.length };
  });

  return Effect.flatMap(SqlClient.SqlClient, (client) => client.withTransaction(settle));
}

export function dropJournalImageMove(messageId: string): MoveEffect<void> {
  return Effect.gen(function* () {
    yield* tombstoneJournalImageUploads(messageId);

    yield* Database.use((db) =>
      db.delete(journalImageMove).where(eq(journalImageMove.messageId, messageId)),
    );
  });
}

export function failJournalImageMove(
  messageId: string,
  failure: JournalImageMoveFailure,
): MoveEffect<void> {
  return Effect.asVoid(
    Database.use((db) =>
      db.update(journalImageMove).set({ failure }).where(eq(journalImageMove.messageId, messageId)),
    ),
  );
}
