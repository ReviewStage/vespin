import { expect, it } from "@effect/vitest";
import { eq } from "drizzle-orm";
import { Effect, Schema } from "effect";
import { SqlClient } from "effect/sql";
import { Database } from "../../core/query.js";
import { UserPreferencesSchema } from "../../preferences-json.js";
import { user } from "../../schemas/auth.js";
import { TOPIC } from "../../sync/notification.js";
import {
  expectTopicsFire,
  getTestDB,
  migrationStatements,
  openAccount,
} from "../../testing/index.js";

const MIGRATION = "20261231180344_account_preference_to_user_preferences";

const SAMPLES = {
  boolean: true,
  text: "a",
  uuid: "6f0c1d0e-6b1a-4d43-9a49-2b7b6f1f0a11",
  jsonb: { "inbox-views": true },
} as const;

const runMigration = Effect.gen(function* () {
  const client = yield* SqlClient.SqlClient;

  yield* client.withTransaction(
    Effect.forEach(yield* migrationStatements(MIGRATION), (statement) => client.unsafe(statement), {
      discard: true,
    }),
  );
});

const dropCarryOver = Effect.flatMap(
  SqlClient.SqlClient,
  (client) => client`drop trigger account_preference_carry_over on account_preference`,
);

const logged = Effect.map(
  Effect.flatMap(
    SqlClient.SqlClient,
    (client) => client<{ rows: number }>`select count(*)::int as rows from sync_log`,
  ),
  ([row]) => row?.rows,
);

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
      yield* dropCarryOver;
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

      const before = yield* logged;
      yield* runMigration;
      expect(yield* logged).toBe(before);
      const copied = yield* preferencesOf(ada);
      yield* runMigration;

      const camel = (name: string) => name.replace(/_(.)/g, (_, letter) => letter.toUpperCase());

      expect(copied).toEqual({
        ...Object.fromEntries(values.map(([name, value]) => [camel(name), value])),
        updatedAt: "2026-12-31T12:00:00.123Z",
        inbox: false,
        viewChoices,
      });
      expect(Object.keys(UserPreferencesSchema.fields)).toEqual(
        expect.arrayContaining(Object.keys(copied ?? {})),
      );
      expect(Schema.decodeUnknownSync(UserPreferencesSchema)(copied).updatedAt).toEqual(
        new Date("2026-12-31T12:00:00.123Z"),
      );
      expect(yield* preferencesOf(ada)).toEqual(copied);
      expect(yield* preferencesOf(bare)).toEqual({});
    }),
  );

  it.effect("runs once its dead columns are gone", () =>
    Effect.gen(function* () {
      const client = yield* SqlClient.SqlClient;
      const ada = yield* openAccount;
      yield* dropCarryOver;
      yield* client`insert into account_preference (user_id, voice) values (${ada}, 'marin')`;

      yield* client.withTransaction(
        Effect.gen(function* () {
          yield* client`alter table account_preference drop column if exists show_tips,
            drop column if exists slack_notifications, drop column if exists inbox,
            drop column if exists new_agent_servers_off`;
          yield* runMigration;
          yield* client`update account_preference set link_open = 'a' where user_id = ${ada}`;

          expect(yield* preferencesOf(ada)).toEqual({ voice: "marin", linkOpen: "a" });
        }),
      );
    }),
  );
});

it.layer(getTestDB())("account preferences while the last release still serves", (it) => {
  it.effect("carries over what that release changes, keeps the rest, and wakes the account", () =>
    Effect.gen(function* () {
      const client = yield* SqlClient.SqlClient;
      const ada = yield* openAccount;
      const other = yield* openAccount;
      const viewChoices = { account: {} };

      const current = {
        viewChoices,
        agentEnter: "queue",
        experiments: { a: true },
        introsSeen: '["a"]',
        runsOnMachine: "vercel",
      };

      yield* client`update "user" set preferences = ${JSON.stringify(current)}::jsonb where id in (${ada}, ${other})`;

      const wakes = [[TOPIC.ACCOUNT, ada]] as const;

      yield* expectTopicsFire(
        client`insert into account_preference
          (user_id, link_open, experiments, intros_seen, runs_on_machine, runs_on_device_id)
          values (${ada}, 'x', '{"b":false}', '["b"]', 'device', ${SAMPLES.uuid})`,
        wakes,
      );

      const carried = {
        ...current,
        linkOpen: "x",
        experiments: { a: true, b: false },
        introsSeen: '["a", "b"]',
        runsOnMachine: "device",
        runsOnDeviceId: SAMPLES.uuid,
      };

      expect(yield* preferencesOf(ada)).toEqual(carried);

      yield* client`update "user" set preferences = preferences || '{"linkOpen":"newer"}' where id = ${ada}`;
      yield* expectTopicsFire(
        client`update account_preference
          set runs_on_machine = 'vercel', runs_on_device_id = null, updated_at = '2026-12-31T12:00:00Z'
          where user_id = ${ada}`,
        wakes,
      );

      const { runsOnDeviceId: _cleared, ...kept } = carried;

      expect(yield* preferencesOf(ada)).toEqual({
        ...kept,
        linkOpen: "newer",
        runsOnMachine: "vercel",
        updatedAt: "2026-12-31T12:00:00.000Z",
      });
      expect(yield* preferencesOf(other)).toEqual(current);
    }),
  );
});
