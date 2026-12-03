import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Effect } from "effect";
import { Database } from "../../core/query.js";
import { user } from "../../schemas/auth.js";
import { getTestDB, joinWorkspace, openWorkspace } from "../../testing/index.js";
import {
  listWorkspaceUncheckedAppRepositories,
  setWorkspaceAppRepositoryChecked,
  uncheckedAppRepositoryNames,
} from "../workspace-unchecked-app-repository-store.js";

/**
 * The App repositories a workspace's members uncheck, over a real dialect:
 * every member of the workspace reads them, an account outside it reads,
 * unchecks, and checks none, unchecking twice however the name is cased
 * keeps the first row, and checking one again deletes it whatever its case.
 *
 * Synthetic accounts, workspaces, and repositories throughout.
 */

const openAccount = Effect.gen(function* () {
  const db = yield* Database;
  const id = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });

  return id;
});

it.layer(getTestDB())("a workspace's unchecked App repositories", (it) => {
  it.effect(
    "members share them, the first uncheck stands whatever the case, a check deletes it, and an outsider touches none",
    () =>
      Effect.gen(function* () {
        const [dean, charles, outsider] = [
          yield* openAccount,
          yield* openAccount,
          yield* openAccount,
        ];

        const workspace = yield* openWorkspace(dean);
        const elsewhere = yield* openWorkspace(outsider);
        yield* joinWorkspace(workspace, charles);

        yield* setWorkspaceAppRepositoryChecked(
          charles,
          workspace,
          "acme/relay",
          false,
          new Date(1),
        );
        yield* setWorkspaceAppRepositoryChecked(dean, workspace, "Acme/Relay", false, new Date(2));
        yield* setWorkspaceAppRepositoryChecked(dean, workspace, "acme/site", false, new Date(3));
        yield* setWorkspaceAppRepositoryChecked(
          outsider,
          workspace,
          "acme/site",
          true,
          new Date(4),
        );
        yield* setWorkspaceAppRepositoryChecked(
          outsider,
          workspace,
          "acme/docs",
          false,
          new Date(5),
        );
        yield* setWorkspaceAppRepositoryChecked(
          outsider,
          elsewhere,
          "acme/relay",
          false,
          new Date(6),
        );

        assert.deepEqual(yield* listWorkspaceUncheckedAppRepositories(charles, workspace), [
          { repository: "acme/site", uncheckedByUserId: dean, uncheckedAt: 3 },
          { repository: "acme/relay", uncheckedByUserId: charles, uncheckedAt: 1 },
        ]);
        assert.deepEqual(yield* listWorkspaceUncheckedAppRepositories(outsider, workspace), []);

        yield* setWorkspaceAppRepositoryChecked(dean, workspace, "ACME/relay", true, new Date(7));
        assert.deepEqual(yield* uncheckedAppRepositoryNames(workspace), ["acme/site"]);
        assert.deepEqual(yield* uncheckedAppRepositoryNames(elsewhere), ["acme/relay"]);
      }),
  );
});
