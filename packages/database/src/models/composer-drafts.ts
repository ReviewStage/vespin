import {
  AGENT_ATTACHMENT_TYPE,
  AGENT_BOUNDS,
  type AgentAttachmentType,
} from "@repo/features/agent-wire";
import {
  type ComposerDraftFile,
  type ComposerDraftPlace,
  composerDraftFileSchema,
  composerDraftPlaceRowSchema,
  composerDraftPlaceSchema,
} from "@repo/features/composer-draft-wire";
import {
  INBOX_REPLY,
  type InboxFormValue,
  type InboxReplyKind,
  inboxFormValueSchema,
} from "@repo/features/inbox-wire";
import { literalsReadingUnknown } from "@repo/wire";
import { and, asc, desc, eq, lt, lte, notInArray, sql } from "drizzle-orm";
import { Data, Effect, Option, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { CURRENT_TXID, TXID_RETURNING, TxidRowSchema } from "../core/txid.js";
import { attachment } from "../schemas/attachment.js";
import { composerDraft, composerDraftClear } from "../schemas/composer-draft.js";
import { deletingAttachments } from "./attachment-blob-tombstones.js";
import {
  type AttachmentBody,
  attachmentBodyFields,
  attachmentBodyOf,
  type StoredAttachment,
  StoredAttachmentSchema,
  storedAttachmentColumns,
} from "./attachment-body.js";
import { InstantColumnSchema } from "./columns.js";
import { isWorkspaceMember, workspaceReachableBy } from "./workspace-store.js";

type ComposerDraftEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

class ComposerDraftFileGone extends Data.TaggedError("ComposerDraftFileGone") {}

class ComposerDraftFilesTooLarge extends Data.TaggedError("ComposerDraftFilesTooLarge") {}

class ComposerDraftCleared extends Data.TaggedError("ComposerDraftCleared") {}

type ComposerDraftFilesRefused = ComposerDraftFileGone | ComposerDraftFilesTooLarge;

type ComposerDraftPutRefused = ComposerDraftFilesRefused | ComposerDraftCleared;

const CLEAR_KEPT_FOR = sql`interval '30 days'`;

const CLEAR_AHEAD_ALLOWED = sql`interval '5 minutes'`;

const PLACE_LOCK_SEED = 61;

const ComposerDraftRowSchema = Schema.Struct({
  id: Schema.String,
  organizationId: Schema.String,
  placeKey: Schema.String,
  place: composerDraftPlaceRowSchema,
  text: Schema.String,
  choices: Schema.NullOr(Schema.Array(Schema.String)),
  values: Schema.NullOr(Schema.Array(inboxFormValueSchema)),
  steps: Schema.NullOr(Schema.Array(Schema.Number)),
  press: Schema.NullOr(literalsReadingUnknown(Object.values(INBOX_REPLY), INBOX_REPLY.ANSWERED)),
  revision: Schema.NullOr(Schema.Number),
  files: Schema.NullOr(Schema.Array(composerDraftFileSchema)),
  updatedAt: InstantColumnSchema,
});

export type StoredComposerDraft = typeof ComposerDraftRowSchema.Type;

export interface ComposerDraftToKeep {
  readonly organizationId: string;
  readonly placeKey: string;
  readonly place: ComposerDraftPlace;
  readonly text: string;
  readonly choices?: readonly string[] | null | undefined;
  readonly values?: readonly InboxFormValue[] | null | undefined;
  readonly steps?: readonly number[] | null | undefined;
  readonly press?: InboxReplyKind | null | undefined;
  readonly revision?: number | null | undefined;
  readonly files?: readonly ComposerDraftFileToKeep[] | undefined;
  readonly updatedAt: Date;
}

export type ComposerDraftFileToKeep =
  | { readonly id: string }
  | {
      readonly stored: StoredAttachment;
      readonly name: string;
      readonly contentType: AgentAttachmentType;
    };

export interface ComposerDraftUpserted {
  readonly draft: StoredComposerDraft;
  readonly txid?: string | undefined;
}

export interface ComposerDraftDeleted {
  readonly txid?: string | undefined;
}

const COMPOSER_DRAFT_COLUMNS = {
  id: composerDraft.id,
  organizationId: composerDraft.organizationId,
  placeKey: composerDraft.placeKey,
  place: composerDraft.place,
  text: composerDraft.text,
  choices: composerDraft.choices,
  values: composerDraft.values,
  steps: composerDraft.steps,
  press: composerDraft.press,
  revision: composerDraft.revision,
  files: composerDraft.files,
  updatedAt: composerDraft.updatedAt,
};

const findDrafts = SqlSchema.findAll({
  Request: Schema.Struct({
    userId: Schema.String,
    organizationId: Schema.NullOr(Schema.String),
  }),
  Result: ComposerDraftRowSchema,
  execute: ({ userId, organizationId }) =>
    Database.use((db) =>
      db
        .select(COMPOSER_DRAFT_COLUMNS)
        .from(composerDraft)
        .where(
          and(
            eq(composerDraft.userId, userId),
            workspaceReachableBy(userId, composerDraft.organizationId),
            organizationId === null ? undefined : eq(composerDraft.organizationId, organizationId),
          ),
        )
        .orderBy(desc(composerDraft.updatedAt), asc(composerDraft.id)),
    ),
});

const findOneDraft = SqlSchema.findOneOption({
  Request: Schema.Struct({
    userId: Schema.String,
    organizationId: Schema.String,
    placeKey: Schema.String,
  }),
  Result: ComposerDraftRowSchema,
  execute: ({ userId, organizationId, placeKey }) =>
    Database.use((db) =>
      db
        .select(COMPOSER_DRAFT_COLUMNS)
        .from(composerDraft)
        .where(
          and(
            eq(composerDraft.userId, userId),
            eq(composerDraft.organizationId, organizationId),
            eq(composerDraft.placeKey, placeKey),
          ),
        ),
    ),
});

const upsertDraftQuery = SqlSchema.findOneOption({
  Request: Schema.Struct({
    userId: Schema.String,
    organizationId: Schema.String,
    placeKey: Schema.String,
    place: composerDraftPlaceSchema,
    text: Schema.String,
    choices: Schema.NullOr(Schema.Array(Schema.String)),
    values: Schema.NullOr(Schema.Array(inboxFormValueSchema)),
    steps: Schema.NullOr(Schema.Array(Schema.Number)),
    press: Schema.NullOr(Schema.Literals(Object.values(INBOX_REPLY))),
    revision: Schema.NullOr(Schema.Number),
    updatedAt: Schema.Date,
  }),
  Result: Schema.Struct({ ...ComposerDraftRowSchema.fields, txid: Schema.String }),
  execute: ({
    userId,
    organizationId,
    placeKey,
    place,
    text,
    choices,
    values,
    steps,
    press,
    revision,
    updatedAt,
  }) =>
    Database.use((db) =>
      db
        .insert(composerDraft)
        .values({
          userId,
          organizationId,
          placeKey,
          place,
          text,
          choices,
          values,
          steps,
          press,
          revision,
          updatedAt,
        })
        .onConflictDoUpdate({
          target: [composerDraft.userId, composerDraft.organizationId, composerDraft.placeKey],
          set: {
            place: sql`excluded.place`,
            text: sql`excluded.text`,
            choices: sql`excluded.choices`,
            values: sql`excluded.values`,
            steps: sql`excluded.steps`,
            press: sql`excluded.press`,
            revision: sql`excluded.revision`,
            updatedAt: sql`excluded.updated_at`,
          },
          setWhere: lte(composerDraft.updatedAt, sql`excluded.updated_at`),
        })
        .returning({ ...COMPOSER_DRAFT_COLUMNS, txid: CURRENT_TXID }),
    ),
});

const deleteDraftQuery = SqlSchema.findOneOption({
  Request: Schema.Struct({
    userId: Schema.String,
    organizationId: Schema.String,
    placeKey: Schema.String,
    updatedAt: Schema.NullOr(Schema.Date),
  }),
  Result: TxidRowSchema,
  execute: ({ userId, organizationId, placeKey, updatedAt }) =>
    Database.use((db) =>
      db
        .delete(composerDraft)
        .where(
          and(
            eq(composerDraft.userId, userId),
            eq(composerDraft.organizationId, organizationId),
            eq(composerDraft.placeKey, placeKey),
            updatedAt === null ? undefined : lte(composerDraft.updatedAt, updatedAt),
          ),
        )
        .returning(TXID_RETURNING),
    ),
});

const PlaceRequestSchema = Schema.Struct({
  userId: Schema.String,
  organizationId: Schema.String,
  placeKey: Schema.String,
});

const findClearedAt = SqlSchema.findOneOption({
  Request: PlaceRequestSchema,
  Result: Schema.Struct({ clearedAt: InstantColumnSchema }),
  execute: ({ userId, organizationId, placeKey }) =>
    Database.use((db) =>
      db
        .select({ clearedAt: composerDraftClear.clearedAt })
        .from(composerDraftClear)
        .where(
          and(
            eq(composerDraftClear.userId, userId),
            eq(composerDraftClear.organizationId, organizationId),
            eq(composerDraftClear.placeKey, placeKey),
          ),
        ),
    ),
});

const keepClear = SqlSchema.void({
  Request: Schema.Struct({ ...PlaceRequestSchema.fields, clearedAt: Schema.Date }),
  execute: ({ userId, organizationId, placeKey, clearedAt }) =>
    Database.use((db) =>
      db
        .insert(composerDraftClear)
        .values({
          userId,
          organizationId,
          placeKey,
          clearedAt: sql`least(${clearedAt}, now() + ${CLEAR_AHEAD_ALLOWED})`,
        })
        .onConflictDoUpdate({
          target: [
            composerDraftClear.userId,
            composerDraftClear.organizationId,
            composerDraftClear.placeKey,
          ],
          set: {
            clearedAt: sql`greatest(${composerDraftClear.clearedAt}, excluded.cleared_at)`,
          },
        }),
    ),
});

const dropClear = SqlSchema.void({
  Request: PlaceRequestSchema,
  execute: ({ userId, organizationId, placeKey }) =>
    Database.use((db) =>
      db
        .delete(composerDraftClear)
        .where(
          and(
            eq(composerDraftClear.userId, userId),
            eq(composerDraftClear.organizationId, organizationId),
            eq(composerDraftClear.placeKey, placeKey),
          ),
        ),
    ),
});

const dropExpiredClears = SqlSchema.void({
  Request: Schema.Struct({ userId: Schema.String }),
  execute: ({ userId }) =>
    Database.use((db) => {
      const expired = db
        .select({
          userId: composerDraftClear.userId,
          organizationId: composerDraftClear.organizationId,
          placeKey: composerDraftClear.placeKey,
        })
        .from(composerDraftClear)
        .where(
          and(
            eq(composerDraftClear.userId, userId),
            lt(composerDraftClear.clearedAt, sql`now() - ${CLEAR_KEPT_FOR}`),
          ),
        )
        .for("update", { skipLocked: true });

      return db
        .delete(composerDraftClear)
        .where(
          sql`(${composerDraftClear.userId}, ${composerDraftClear.organizationId}, ${composerDraftClear.placeKey}) in (${expired})`,
        );
    }),
});

function lockingPlace(userId: string, organizationId: string, placeKey: string) {
  return Effect.flatMap(
    SqlClient.SqlClient,
    (client) =>
      client`select pg_advisory_xact_lock(hashtextextended(${placeKey}, hashtextextended(${organizationId}, hashtextextended(${userId}, ${PLACE_LOCK_SEED}))))`,
  );
}

const FileRowSchema = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  contentType: Schema.String,
  byteCount: Schema.Number,
});

const findDraftFiles = SqlSchema.findAll({
  Request: Schema.Struct({ draftId: Schema.String }),
  Result: FileRowSchema,
  execute: ({ draftId }) =>
    Database.use((db) =>
      db
        .select({
          id: attachment.id,
          name: sql<string>`${attachment.name}`,
          contentType: attachment.contentType,
          byteCount: attachment.byteCount,
        })
        .from(attachment)
        .where(eq(attachment.composerDraftId, draftId)),
    ),
});

const dropDraftFiles = SqlSchema.void({
  Request: Schema.Struct({ draftId: Schema.String, kept: Schema.Array(Schema.String) }),
  execute: ({ draftId, kept }) =>
    Database.use((db) =>
      db
        .delete(attachment)
        .where(
          and(
            eq(attachment.composerDraftId, draftId),
            kept.length === 0 ? undefined : notInArray(attachment.id, [...kept]),
          ),
        ),
    ),
});

const placeDraftFile = SqlSchema.void({
  Request: Schema.Struct({ draftId: Schema.String, id: Schema.String, position: Schema.Number }),
  execute: ({ draftId, id, position }) =>
    Database.use((db) =>
      db
        .update(attachment)
        .set({ position })
        .where(and(eq(attachment.composerDraftId, draftId), eq(attachment.id, id))),
    ),
});

const insertDraftFile = SqlSchema.void({
  Request: Schema.Struct({
    draftId: Schema.String,
    organizationId: Schema.String,
    userId: Schema.String,
    stored: StoredAttachmentSchema,
    name: Schema.String,
    contentType: Schema.Literals(Object.values(AGENT_ATTACHMENT_TYPE)),
    position: Schema.Number,
    createdAt: Schema.Date,
  }),
  execute: ({ draftId, stored, contentType, ...row }) =>
    Database.use((db) =>
      db.insert(attachment).values({
        ...row,
        composerDraftId: draftId,
        contentType,
        ...storedAttachmentColumns(stored),
      }),
    ),
});

const writeDraftFiles = SqlSchema.findOneOption({
  Request: Schema.Struct({
    draftId: Schema.String,
    files: Schema.NullOr(Schema.Array(composerDraftFileSchema)),
  }),
  Result: ComposerDraftRowSchema,
  execute: ({ draftId, files }) =>
    Database.use((db) =>
      db
        .update(composerDraft)
        .set({ files })
        .where(eq(composerDraft.id, draftId))
        .returning(COMPOSER_DRAFT_COLUMNS),
    ),
});

function keptFileIds(files: readonly ComposerDraftFileToKeep[]): readonly string[] {
  return files.flatMap((file) => ("id" in file ? [file.id] : []));
}

function replaceDraftFiles(
  userId: string,
  draft: StoredComposerDraft,
  files: readonly ComposerDraftFileToKeep[],
  createdAt: Date,
) {
  return Effect.gen(function* () {
    const standing = new Map(
      (yield* findDraftFiles({ draftId: draft.id })).map((file) => [file.id, file.byteCount]),
    );

    let byteCount = 0;

    for (const file of files) {
      const bytes = "id" in file ? standing.get(file.id) : file.stored.byteCount;

      if (bytes === undefined) return yield* Effect.fail(new ComposerDraftFileGone());
      byteCount += bytes;
    }

    if (byteCount > AGENT_BOUNDS.MAX_ATTACHMENTS_BYTES) {
      return yield* Effect.fail(new ComposerDraftFilesTooLarge());
    }

    yield* dropDraftFiles({ draftId: draft.id, kept: keptFileIds(files) });

    for (const [position, file] of files.entries()) {
      if ("id" in file) {
        yield* placeDraftFile({ draftId: draft.id, id: file.id, position });

        continue;
      }

      yield* insertDraftFile({
        draftId: draft.id,
        organizationId: draft.organizationId,
        userId,
        stored: file.stored,
        name: file.name,
        contentType: file.contentType,
        position,
        createdAt,
      });
    }

    const listed = new Map(
      (yield* findDraftFiles({ draftId: draft.id })).map((file) => [file.id, file]),
    );

    const summary: readonly ComposerDraftFile[] = files.flatMap((file) => {
      const id = "id" in file ? file.id : file.stored.id;
      const row = listed.get(id);

      return row === undefined
        ? []
        : [{ id, name: row.name, mediaType: row.contentType, byteCount: row.byteCount }];
    });

    const written = summary.length === 0 ? null : summary;

    return Option.getOrElse(yield* writeDraftFiles({ draftId: draft.id, files: written }), () => ({
      ...draft,
      files: written,
    }));
  });
}

const findDraftFileBody = SqlSchema.findOneOption({
  Request: Schema.Struct({
    userId: Schema.String,
    organizationId: Schema.String,
    fileId: Schema.String,
  }),
  Result: Schema.Struct({
    name: Schema.String,
    contentType: Schema.String,
    ...attachmentBodyFields,
  }),
  execute: ({ userId, organizationId, fileId }) =>
    Database.use((db) =>
      db
        .select({
          name: sql<string>`${attachment.name}`,
          contentType: attachment.contentType,
          blobKey: attachment.blobKey,
        })
        .from(attachment)
        .innerJoin(composerDraft, eq(composerDraft.id, attachment.composerDraftId))
        .where(
          and(
            eq(attachment.id, fileId),
            eq(composerDraft.userId, userId),
            eq(composerDraft.organizationId, organizationId),
            workspaceReachableBy(userId, composerDraft.organizationId),
          ),
        ),
    ),
});

export interface ComposerDraftFileBody {
  readonly name: string;
  readonly contentType: string;
  readonly body: AttachmentBody;
}

export function readComposerDraftFile(
  userId: string,
  organizationId: string,
  fileId: string,
): ComposerDraftEffect<Option.Option<ComposerDraftFileBody>> {
  return Effect.map(
    findDraftFileBody({ userId, organizationId, fileId }),
    Option.map((row) => ({
      name: row.name,
      contentType: row.contentType,
      body: attachmentBodyOf(row),
    })),
  );
}

export function listComposerDrafts(
  userId: string,
  organizationId?: string,
): ComposerDraftEffect<readonly StoredComposerDraft[]> {
  return findDrafts({ userId, organizationId: organizationId ?? null });
}

export function upsertComposerDraft(
  userId: string,
  draft: ComposerDraftToKeep,
): Effect.Effect<
  Option.Option<ComposerDraftUpserted>,
  StoreFailure | ComposerDraftPutRefused,
  DatabaseServices
> {
  return deletingAttachments(
    Effect.gen(function* () {
      if (!(yield* isWorkspaceMember(userId, draft.organizationId))) {
        return Option.none();
      }

      const place = {
        userId,
        organizationId: draft.organizationId,
        placeKey: draft.placeKey,
      };

      yield* lockingPlace(userId, draft.organizationId, draft.placeKey);
      const cleared = yield* findClearedAt(place);

      if (
        Option.isSome(cleared) &&
        cleared.value.clearedAt.getTime() >= draft.updatedAt.getTime()
      ) {
        return yield* Effect.fail(new ComposerDraftCleared());
      }

      const written = yield* upsertDraftQuery({
        userId,
        organizationId: draft.organizationId,
        placeKey: draft.placeKey,
        place: draft.place,
        text: draft.text,
        choices: draft.choices ?? null,
        values: draft.values ?? null,
        steps: draft.steps ?? null,
        press: draft.press ?? null,
        revision: draft.revision ?? null,
        updatedAt: draft.updatedAt,
      });

      if (Option.isSome(written)) {
        const { txid, ...kept } = written.value;

        if (Option.isSome(cleared)) yield* dropClear(place);

        if (draft.files === undefined) return Option.some({ draft: kept, txid });
        const withFiles = yield* replaceDraftFiles(userId, kept, draft.files, draft.updatedAt);

        return Option.some({ draft: withFiles, txid });
      }

      const standing = yield* findOneDraft({
        userId,
        organizationId: draft.organizationId,
        placeKey: draft.placeKey,
      });

      return Option.map(standing, (kept) => ({ draft: kept }));
    }),
  );
}

export function deleteComposerDraft(
  userId: string,
  organizationId: string,
  placeKey: string,
  updatedAt?: Date,
): ComposerDraftEffect<Option.Option<ComposerDraftDeleted>> {
  return deletingAttachments(
    Effect.gen(function* () {
      if (!(yield* isWorkspaceMember(userId, organizationId))) {
        return Option.none();
      }

      yield* lockingPlace(userId, organizationId, placeKey);

      if (updatedAt !== undefined) {
        yield* keepClear({ userId, organizationId, placeKey, clearedAt: updatedAt });
        yield* dropExpiredClears({ userId });
      }

      const deleted = yield* deleteDraftQuery({
        userId,
        organizationId,
        placeKey,
        updatedAt: updatedAt ?? null,
      });

      return Option.some(
        Option.match(deleted, { onNone: () => ({}), onSome: ({ txid }) => ({ txid }) }),
      );
    }),
  );
}
