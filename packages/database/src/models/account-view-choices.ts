import {
  VIEW_CHOICE_KEY,
  type ViewChoiceKey,
  type ViewChoiceWritten,
} from "@repo/features/view-choice-wire";
import type { WireValue } from "@repo/wire";
import { and, eq, type SQL, sql } from "drizzle-orm";
import { DateTime, Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import {
  Database,
  type DatabaseServices,
  inTransaction,
  type StoreFailure,
} from "../core/query.js";
import type { MemberDatabase } from "../core/scoped-db.js";
import { TXID_RETURNING, TxidRowSchema } from "../core/txid.js";
import { jsonMerged, StoredViewChoiceSchema } from "../preferences-json.js";
import { user } from "../schemas/auth.js";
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

function choicesPath(organizationId: string | null): readonly string[] {
  return organizationId === null
    ? ["viewChoices", "account"]
    : ["viewChoices", "workspaces", organizationId];
}

function pathArray(path: readonly string[]): SQL {
  return sql`array[${sql.join(
    path.map((step) => sql`${step}`),
    sql`, `,
  )}]::text[]`;
}

function preferencesWithout(path: readonly string[]): SQL {
  return sql`${user.preferences} #- ${pathArray(path)}`;
}

function preferencesHold(path: readonly string[]): SQL {
  return sql`${user.preferences} #> ${pathArray(path)} is not null`;
}

const mergeChoice = SqlSchema.findOneOption({
  Request: Schema.Struct({ ...PlaceSchema.fields, choice: StoredViewChoiceSchema }),
  Result: TxidRowSchema,
  execute: ({ userId, key, organizationId, choice }) =>
    Database.use((db) =>
      db
        .update(user)
        .set({
          preferences: jsonMerged(user.preferences, choicesPath(organizationId), { [key]: choice }),
        })
        .where(eq(user.id, userId))
        .returning(TXID_RETURNING),
    ),
});

const deleteChoice = SqlSchema.findOneOption({
  Request: PlaceSchema,
  Result: TxidRowSchema,
  execute: ({ userId, key, organizationId }) => {
    const path = [...choicesPath(organizationId), key];

    return Database.use((db) =>
      db
        .update(user)
        .set({ preferences: preferencesWithout(path) })
        .where(and(eq(user.id, userId), preferencesHold(path)))
        .returning(TXID_RETURNING),
    );
  },
});

export const deleteWorkspaceViewChoices = SqlSchema.void({
  Request: Schema.String,
  execute: (organizationId) => {
    const path = choicesPath(organizationId);

    return Database.use((db) =>
      db
        .update(user)
        .set({ preferences: preferencesWithout(path) })
        .where(preferencesHold(path)),
    );
  },
});

export function writeViewChoice(
  db: MemberDatabase,
  choice: ViewChoiceToKeep,
): ViewChoiceEffect<Option.Option<ViewChoiceWritten>> {
  const { userId } = db;

  const { id, key, organizationId, value } = choice;
  const place = { userId, key, organizationId };

  return inTransaction(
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

      const updatedAt = yield* DateTime.nowAsDate;

      return yield* mergeChoice({ ...place, choice: { id, value, updatedAt } });
    }),
  );
}
