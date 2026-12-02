import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { REPOSITORY_SCRIPT_KIND } from "@repo/features/workspace-sandbox-setup-wire";
import { Effect, Option } from "effect";
import { Database } from "../../core/query.js";
import { user } from "../../schemas/auth.js";
import { getTestDB, openWorkspace } from "../../testing/index.js";
import {
  listRepositorySetups,
  listRunActions,
  readInstallScript,
  readRepositorySetup,
  readRunActions,
  removeInstallScript,
  removeRepositorySetup,
  setInstallScript,
  setRepositorySetup,
  setRunActions,
} from "../workspace-sandbox-script-store.js";

/**
 * A workspace's sandbox scripts, over a real dialect: a save replaces the
 * script that stood, a repository's script of each kind is one row however
 * its name is cased, a removal deletes it and leaves the other kind be, a
 * repository's run actions are replaced as one list in its order, and one
 * workspace never reads or removes another's.
 * Synthetic accounts, workspaces, and scripts throughout.
 */

const AT = new Date("2026-11-08T12:00:00Z");

const { SETUP } = REPOSITORY_SCRIPT_KIND;

const openOwnedWorkspace = Effect.gen(function* () {
  const db = yield* Database;
  const userId = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id: userId, name: "Test User", email: `${userId}@app.test` });

  return yield* openWorkspace(userId);
});

it.layer(getTestDB())("the workspace sandbox script store", (it) => {
  it.effect("one workspace neither reads nor removes another's scripts", () =>
    Effect.gen(function* () {
      const mine = yield* openOwnedWorkspace;
      const theirs = yield* openOwnedWorkspace;
      yield* setInstallScript(theirs, "theirs", AT);
      yield* setRepositorySetup(theirs, "acme/relay", SETUP, "theirs", AT);
      yield* setRunActions(theirs, "acme/relay", [{ label: "Dev", command: "theirs" }], AT);

      assert.equal(Option.isNone(yield* readInstallScript(mine)), true);
      assert.deepEqual(yield* listRepositorySetups(mine), []);
      assert.equal(Option.isNone(yield* readRepositorySetup(mine, "acme/relay", SETUP)), true);
      assert.equal(yield* removeInstallScript(mine), false);
      assert.equal(yield* removeRepositorySetup(mine, "acme/relay", SETUP), false);
      assert.deepEqual(yield* listRunActions(mine), []);
      assert.deepEqual(yield* readRunActions(mine, "acme/relay"), []);
      yield* setRunActions(mine, "acme/relay", [], AT);
      assert.equal(Option.isSome(yield* readInstallScript(theirs)), true);
      assert.equal((yield* listRepositorySetups(theirs)).length, 1);
      assert.equal((yield* readRunActions(theirs, "acme/relay")).length, 1);
    }),
  );
});
