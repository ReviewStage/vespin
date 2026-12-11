import {
  type ComposerDraftPlace,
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
import { and, asc, desc, eq, lte, sql } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { CURRENT_TXID, TXID_RETURNING, TxidRowSchema } from "../core/txid.js";
import { composerDraft } from "../schemas/composer-draft.js";
import { InstantColumnSchema } from "./columns.js";
import { isWorkspaceMember, workspaceReachableBy } from "./workspace-store.js";

type ComposerDraftEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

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
  readonly updatedAt: Date;
}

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

export function listComposerDrafts(
  userId: string,
  organizationId?: string,
): ComposerDraftEffect<readonly StoredComposerDraft[]> {
  return findDrafts({ userId, organizationId: organizationId ?? null });
}

export function upsertComposerDraft(
  userId: string,
  draft: ComposerDraftToKeep,
): ComposerDraftEffect<Option.Option<ComposerDraftUpserted>> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        if (!(yield* isWorkspaceMember(userId, draft.organizationId))) {
          return Option.none();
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

          return Option.some({ draft: kept, txid });
        }

        const standing = yield* findOneDraft({
          userId,
          organizationId: draft.organizationId,
          placeKey: draft.placeKey,
        });

        return Option.map(standing, (kept) => ({ draft: kept }));
      }),
    ),
  );
}

export function deleteComposerDraft(
  userId: string,
  organizationId: string,
  placeKey: string,
  updatedAt?: Date,
): ComposerDraftEffect<Option.Option<ComposerDraftDeleted>> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        if (!(yield* isWorkspaceMember(userId, organizationId))) {
          return Option.none();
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
    ),
  );
}
