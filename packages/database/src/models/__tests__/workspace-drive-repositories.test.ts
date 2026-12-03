/**
 * workspace-drive-repositories.test.ts -- what a workspace's drive holds and what its builds could not copy, over a real dialect: a failure never takes a landed repository off the drive, and one that lands afterwards is held. Synthetic accounts and repository names throughout.
 */

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Effect } from "effect";
import { Database } from "../../core/query.js";
import { user } from "../../schemas/auth.js";
import { getTestDB, openWorkspace } from "../../testing/index.js";
import {
  recordWorkspaceDriveFailures,
  recordWorkspaceDriveRepositories,
  workspaceDriveFailures,
  workspaceDriveRepositories,
  workspacesWithRepositories,
} from "../workspace-drive-repositories.js";

const BUILT = new Date("2026-12-03T12:00:00Z");
const REBUILT = new Date("2026-12-03T13:00:00Z");

const openAccount = Effect.gen(function* () {
  const db = yield* Database;
  const id = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });

  return id;
});

it.layer(getTestDB())("a workspace drive's repositories", (it) => {
  it.effect(
    "a failure is kept apart from what the drive holds and never takes a landed repository off it, and a failed one that lands is held",
    () =>
      Effect.gen(function* () {
        const workspace = yield* openWorkspace(yield* openAccount);

        yield* recordWorkspaceDriveRepositories(workspace, ["Acme/Relay"], BUILT);
        yield* recordWorkspaceDriveFailures(
          workspace,
          [
            { repository: "acme/relay", failure: "the build's sandbox stopped" },
            { repository: "Acme/Monolith", failure: "fatal: early EOF" },
          ],
          BUILT,
        );

        assert.deepEqual(yield* workspaceDriveRepositories(workspace), ["acme/relay"]);
        assert.deepEqual(yield* workspaceDriveFailures(workspace, BUILT), [
          { repository: "acme/monolith", failure: "fatal: early EOF" },
        ]);
        assert.deepEqual(yield* workspaceDriveFailures(workspace, REBUILT), []);

        yield* recordWorkspaceDriveRepositories(workspace, ["acme/monolith"], REBUILT);

        assert.deepEqual(yield* workspaceDriveRepositories(workspace), [
          "acme/monolith",
          "acme/relay",
        ]);
        assert.deepEqual(yield* workspaceDriveFailures(workspace, BUILT), []);
        assert.ok((yield* workspacesWithRepositories()).includes(workspace));
      }),
  );
});
