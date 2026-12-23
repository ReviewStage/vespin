import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { SANDBOX_PROVIDER } from "@repo/wire";
import { Effect } from "effect";
import { SqlClient } from "effect/sql";
import { getTestDB, openAccount, openWorkspace } from "../../testing/index.js";
import {
  readWorkspaceSandboxProvider,
  setWorkspaceSandboxProvider,
} from "../workspace-sandbox-provider-store.js";

const SET_AT = new Date("2026-12-08T12:00:00Z");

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
            client`insert into work.workspace_sandbox_provider (organization_id, provider) values (${workspace}, ${SANDBOX_PROVIDER.HOST})`,
        ),
      );

      assert.equal(refused._tag, "WorkspaceSandboxProviderRefused");
      assert.equal(written._tag, "SqlError");
      assert.equal(yield* readWorkspaceSandboxProvider(workspace), undefined);
    }),
  );
});
