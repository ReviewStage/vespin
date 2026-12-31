import { expect, it } from "@effect/vitest";
import { eq } from "drizzle-orm";
import { Effect, Schema } from "effect";
import { SqlClient } from "effect/sql";
import { Database } from "../../core/query.js";
import { UserPreferencesSchema } from "../../preferences-json.js";
import { user } from "../../schemas/auth.js";
import { getTestDB, migrationStatements, openAccount } from "../../testing/index.js";

const MIGRATION = "20261231180344_account_preference_to_user_preferences";

const SAMPLES = {
  boolean: true,
  text: "a",
  uuid: "6f0c1d0e-6b1a-4d43-9a49-2b7b6f1f0a11",
  jsonb: { "inbox-views": true },
} as const;

const runMigration = Effect.gen(function* () {
  const client = yield* SqlClient.SqlClient;

  yield* Effect.forEach(yield* migrationStatements(MIGRATION), (statement) =>
    client.unsafe(statement),
  );
});

const preferencesOf = (id: string) =>
  Effect.map(
    Database.use((db) =>
      db.select({ preferences: user.preferences }).from(user).where(eq(user.id, id)),
    ),
    ([row]) => row?.preferences,
  );

it.layer(getTestDB())("the account_preference backfill", (it) => {
  it.effect("copies every set column under its key, once, and keeps the keys already there", () =>
    Effect.gen(function* () {
      const client = yield* SqlClient.SqlClient;
      const ada = yield* openAccount;
      const bare = yield* openAccount;
      const viewChoices = { account: {} };

      const columns = yield* client<{ name: string; type: keyof typeof SAMPLES }>`
        select column_name as name, data_type as type from information_schema.columns
        where table_name = 'account_preference'
          and column_name not in ('user_id', 'created_at', 'updated_at')`;

      const values = columns.map(({ name, type }) => [name, SAMPLES[type]] as const);

      const row = {
        ...Object.fromEntries(values),
        user_id: ada,
        updated_at: "2026-12-31 07:00:00.123-05",
      };

      yield* client`insert into account_preference
        select * from jsonb_populate_record(null::account_preference, ${JSON.stringify({ ...row, created_at: row.updated_at })}::jsonb)`;
      yield* client`insert into account_preference (user_id) values (${bare})`;
      yield* Database.use((db) =>
        db
          .update(user)
          .set({ preferences: { viewChoices, inbox: false } })
          .where(eq(user.id, ada)),
      );

      yield* runMigration;
      const copied = yield* preferencesOf(ada);
      yield* runMigration;

      const camel = (name: string) => name.replace(/_(.)/g, (_, letter) => letter.toUpperCase());

      expect(copied).toEqual({
        ...Object.fromEntries(values.map(([name, value]) => [camel(name), value])),
        updatedAt: "2026-12-31T12:00:00.123Z",
        inbox: false,
        viewChoices,
      });
      expect(Object.keys(copied ?? {}).toSorted()).toEqual(
        Object.keys(UserPreferencesSchema.fields).toSorted(),
      );
      expect(Schema.decodeUnknownSync(UserPreferencesSchema)(copied).updatedAt).toEqual(
        new Date("2026-12-31T12:00:00.123Z"),
      );
      expect(yield* preferencesOf(ada)).toEqual(copied);
      expect(yield* preferencesOf(bare)).toEqual({});
    }),
  );
});
