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
      yield* client`insert into workspace_sandbox_size (organization_id, vcpus, updated_at)
        values (${moved}, 8, ${CHOSEN_AT}), (${newer}, 4, ${CHOSEN_AT})`;

      const backfilled = Effect.gen(function* () {
        for (const statement of yield* migrationStatements(MIGRATION)) {
          yield* client.unsafe(statement);
        }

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
});
