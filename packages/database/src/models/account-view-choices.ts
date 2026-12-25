import {
  VIEW_CHOICE_KEY,
  type ViewChoiceKey,
  type ViewChoiceWritten,
} from "@repo/features/view-choice-wire";
import { type WireValue, WireValueSchema } from "@repo/wire";
import { and, eq, isNull, type SQL } from "drizzle-orm";
import { DateTime, Effect, Option, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import type { MemberDatabase } from "../core/scoped-db.js";
import { TXID_RETURNING, TxidRowSchema } from "../core/txid.js";
import { accountViewChoice } from "../schemas/account-view-choice.js";
import { isWorkspaceMember } from "./workspace-store.js";

type ViewChoiceEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

export interface ViewChoiceToKeep {
  readonly id: string;
  readonly key: ViewChoiceKey;
  readonly organizationId: string | null;
  readonly value: WireValue;
}

const PlaceSchema = Schema.Struct({
  userId: Schema.String,
  key: Schema.Literals(Object.values(VIEW_CHOICE_KEY)),
  organizationId: Schema.NullOr(Schema.String),
});

function placed({ userId, key, organizationId }: typeof PlaceSchema.Type): SQL | undefined {
  return and(
    eq(accountViewChoice.userId, userId),
    eq(accountViewChoice.key, key),
    organizationId === null
      ? isNull(accountViewChoice.organizationId)
      : eq(accountViewChoice.organizationId, organizationId),
  );
}

const updateChoice = SqlSchema.findOneOption({
  Request: Schema.Struct({ ...PlaceSchema.fields, value: WireValueSchema, now: Schema.Date }),
  Result: TxidRowSchema,
  execute: ({ value, now, ...place }) =>
    Database.use((db) =>
      db
        .update(accountViewChoice)
        .set({ value, updatedAt: now })
        .where(placed(place))
        .returning(TXID_RETURNING),
    ),
});

const insertChoice = SqlSchema.findOneOption({
  Request: Schema.Struct({
    ...PlaceSchema.fields,
    id: Schema.String,
    value: WireValueSchema,
    now: Schema.Date,
  }),
  Result: TxidRowSchema,
  execute: ({ id, userId, key, organizationId, value, now }) =>
    Database.use((db) =>
      db
        .insert(accountViewChoice)
        .values({ id, userId, key, organizationId, value, updatedAt: now })
        .onConflictDoNothing()
        .returning(TXID_RETURNING),
    ),
});

const deleteChoice = SqlSchema.findOneOption({
  Request: PlaceSchema,
  Result: TxidRowSchema,
  execute: (place) =>
    Database.use((db) =>
      db.delete(accountViewChoice).where(placed(place)).returning(TXID_RETURNING),
    ),
});

export function writeViewChoice(
  db: MemberDatabase,
  choice: ViewChoiceToKeep,
): ViewChoiceEffect<Option.Option<ViewChoiceWritten>> {
  const { userId } = db;

  const { id, key, organizationId, value } = choice;
  const place = { userId, key, organizationId };

  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        if (organizationId !== null && !(yield* isWorkspaceMember(userId, organizationId))) {
          return Option.none();
        }

        if (value === null) {
          const deleted = yield* deleteChoice(place);

          return Option.some(
            Option.match(deleted, { onNone: () => ({}), onSome: ({ txid }) => ({ txid }) }),
          );
        }

        const now = yield* DateTime.nowAsDate;
        const written = { ...place, value, now };

        const kept = yield* updateChoice(written);

        if (Option.isSome(kept)) return kept;
        const made = yield* insertChoice({ ...written, id });

        if (Option.isSome(made)) return made;

        return yield* updateChoice(written);
      }),
    ),
  );
}
