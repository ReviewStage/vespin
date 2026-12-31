import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { SANDBOX_PROVIDER } from "@repo/wire";
import { eq } from "drizzle-orm";
import { Effect } from "effect";
import { SqlClient } from "effect/sql";
import { Database } from "../../core/query.js";
import { workspaceSandboxSetting } from "../../schemas/workspace-sandbox-setting.js";
import {
  getTestDB,
  migrationStatements,
  openAccount,
  openWorkspace,
  WORKSPACE_ROLE,
  workspaceDb,
} from "../../testing/index.js";
import {
  readWorkspaceSandboxProvider,
  setWorkspaceSandboxProvider,
} from "../workspace-sandbox-provider-store.js";
import { setWorkspaceSandboxVcpus } from "../workspace-sandbox-size-store.js";

const MIGRATION = "20261231033306_workspace_sandbox_setting";

const SET_AT = new Date("2026-12-08T12:00:00Z");

const RESIZED_AT = new Date("2026-12-09T12:00:00Z");

const settingOf = (organizationId: string) =>
  Database.use((db) =>
    db
      .select({
        provider: workspaceSandboxSetting.provider,
        vcpus: workspaceSandboxSetting.vcpus,
        updatedAt: workspaceSandboxSetting.updatedAt,
      })
      .from(workspaceSandboxSetting)
      .where(eq(workspaceSandboxSetting.organizationId, organizationId)),
  );

it.layer(getTestDB())("a workspace's default sandbox provider", (it) => {
  it.effect("is read only by its own workspace", () =>
    Effect.gen(function* () {
      const chosen = yield* openWorkspace(yield* openAccount);
      const other = yield* openWorkspace(yield* openAccount);

      yield* setWorkspaceSandboxProvider(chosen, SANDBOX_PROVIDER.VERCEL, SET_AT);

      assert.deepEqual(
        [yield* readWorkspaceSandboxProvider(chosen), yield* readWorkspaceSandboxProvider(other)],
        [SANDBOX_PROVIDER.VERCEL, undefined],
      );
    }),
  );

  it.effect("refuses the host, whether written through the store or straight into the table", () =>
    Effect.gen(function* () {
      const workspace = yield* openWorkspace(yield* openAccount);

      const refused = yield* Effect.flip(
        setWorkspaceSandboxProvider(workspace, SANDBOX_PROVIDER.HOST, SET_AT),
      );

      const written = yield* Effect.flip(
        Effect.flatMap(
          SqlClient.SqlClient,
          (client) =>
            client`insert into workspace_sandbox_provider (organization_id, provider) values (${workspace}, ${SANDBOX_PROVIDER.HOST})`,
        ),
      );

      assert.equal(refused._tag, "WorkspaceSandboxProviderRefused");
      assert.equal(written._tag, "SqlError");
      assert.equal(yield* readWorkspaceSandboxProvider(workspace), undefined);
    }),
  );

  it.effect("is kept with the sandbox size in one row, as written and as backfilled", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const both = yield* openWorkspace(owner);
      const sized = yield* openWorkspace(owner);
      const sizedDb = yield* workspaceDb(owner, sized, WORKSPACE_ROLE.OWNER);
      const bothDb = yield* workspaceDb(owner, both, WORKSPACE_ROLE.OWNER);

      yield* setWorkspaceSandboxProvider(both, SANDBOX_PROVIDER.VERCEL, SET_AT);
      yield* setWorkspaceSandboxVcpus(bothDb, 8, RESIZED_AT);
      yield* setWorkspaceSandboxVcpus(sizedDb, 4, SET_AT);

      const settings = Effect.all([settingOf(both), settingOf(sized)]);

      const expected = [
        [{ provider: SANDBOX_PROVIDER.VERCEL, vcpus: 8, updatedAt: RESIZED_AT }],
        [{ provider: null, vcpus: 4, updatedAt: SET_AT }],
      ];

      assert.deepEqual(yield* settings, expected);

      const client = yield* SqlClient.SqlClient;
      const statements = yield* migrationStatements(MIGRATION);

      const backfill = statements.filter((statement) =>
        statement.includes('INSERT INTO "workspace_sandbox_setting"'),
      );

      assert.equal(backfill.length, 1);
      yield* client`delete from workspace_sandbox_setting where organization_id = ${both}`;
      yield* client`update workspace_sandbox_setting set vcpus = 2 where organization_id = ${sized}`;
      yield* Effect.forEach(backfill, (statement) => client.unsafe(statement));

      assert.deepEqual(yield* settings, expected);
    }),
  );
});
