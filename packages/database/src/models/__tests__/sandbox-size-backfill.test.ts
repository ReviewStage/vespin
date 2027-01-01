import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { eq, inArray, sql } from "drizzle-orm";
import { Effect } from "effect";
import { SqlClient } from "effect/sql";
import { Database } from "../../core/query.js";
import { organization } from "../../schemas/auth.js";
import { getTestDB, migrationStatements, openAccount, openWorkspace } from "../../testing/index.js";
import { readWorkspaceSandboxVcpus } from "../workspace-sandbox-size-store.js";

const MIGRATION = "20261231180146_sandbox_size_to_settings";

const CHOSEN_AT = "2026-12-01T12:00:00.123Z";

const LATER = "2026-12-02T12:00:00.000Z";

it.layer(getTestDB())("the sandbox size backfill", (it) => {
  it.effect("moves each size once, beside other settings, and never over a newer one", () =>
    Effect.gen(function* () {
      const db = yield* Database;
      const client = yield* SqlClient.SqlClient;
      const owner = yield* openAccount;
      const moved = yield* openWorkspace(owner);
      const newer = yield* openWorkspace(owner);
      const unchosen = yield* openWorkspace(owner);

      const newerSettings = { sandboxSize: { vcpus: 2, updatedAt: LATER } } as const;

      yield* db
        .update(organization)
        .set({ settings: sql`'{"fromANewerBuild":1}'::jsonb` })
        .where(eq(organization.id, moved));
      yield* db
        .update(organization)
        .set({ settings: newerSettings })
        .where(eq(organization.id, newer));
      yield* client`alter table workspace_sandbox_size disable trigger workspace_sandbox_size_copy`;
      yield* client`insert into workspace_sandbox_size (organization_id, vcpus, updated_at)
        values (${moved}, 8, ${CHOSEN_AT}), (${newer}, 4, ${CHOSEN_AT})`;
      yield* client`alter table workspace_sandbox_size enable trigger workspace_sandbox_size_copy`;

      const backfilled = Effect.gen(function* () {
        yield* client.withTransaction(
          Effect.gen(function* () {
            for (const statement of yield* migrationStatements(MIGRATION)) {
              yield* client.unsafe(statement);
            }
          }),
        );

        const rows = yield* db
          .select({ id: organization.id, settings: organization.settings })
          .from(organization)
          .where(inArray(organization.id, [moved, newer, unchosen]));

        return new Map<string, unknown>(rows.map((row) => [row.id, row.settings]));
      });

      const once = yield* backfilled;
      assert.deepEqual(
        once,
        new Map<string, unknown>([
          [moved, { fromANewerBuild: 1, sandboxSize: { vcpus: 8, updatedAt: CHOSEN_AT } }],
          [newer, newerSettings],
          [unchosen, {}],
        ]),
      );
      assert.deepEqual(yield* backfilled, once);
      assert.equal(yield* readWorkspaceSandboxVcpus(moved, 4), 8);
    }),
  );

  it.effect(
    "copies each size the release before it writes, beside that workspace's other settings",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;
        const client = yield* SqlClient.SqlClient;
        const owner = yield* openAccount;
        const resized = yield* openWorkspace(owner);
        const other = yield* openWorkspace(owner);

        yield* db
          .update(organization)
          .set({ settings: sql`'{"fromANewerBuild":1}'::jsonb` })
          .where(eq(organization.id, resized));

        const writtenBefore = Effect.fn(function* (vcpus: number, at: string) {
          yield* client`insert into workspace_sandbox_size (organization_id, vcpus, updated_at)
          values (${resized}, ${vcpus}, ${at})
          on conflict (organization_id) do update set vcpus = excluded.vcpus, updated_at = excluded.updated_at`;

          const rows = yield* db
            .select({ id: organization.id, settings: organization.settings })
            .from(organization)
            .where(inArray(organization.id, [resized, other]));

          return new Map<string, unknown>(rows.map((row) => [row.id, row.settings]));
        });

        const copied = (vcpus: number, updatedAt: string) =>
          new Map<string, unknown>([
            [resized, { fromANewerBuild: 1, sandboxSize: { vcpus, updatedAt } }],
            [other, {}],
          ]);

        assert.deepEqual(yield* writtenBefore(8, CHOSEN_AT), copied(8, CHOSEN_AT));
        assert.deepEqual(yield* writtenBefore(2, LATER), copied(2, LATER));
        assert.equal(yield* readWorkspaceSandboxVcpus(resized, 4), 2);
      }),
  );
});
