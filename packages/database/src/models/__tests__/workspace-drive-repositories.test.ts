import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { TURN_ORIGIN, TURN_STATUS } from "@repo/wire";
import { Effect } from "effect";
import { Database } from "../../core/query.js";
import { user } from "../../schemas/auth.js";
import { turns } from "../../schemas/storage.js";
import { getTestDB, openAgentConversation, openWorkspace } from "../../testing/index.js";
import {
  activeWorkspacesWithRepositories,
  forgetWorkspaceDriveRepositories,
  recordWorkspaceDriveFailures,
  recordWorkspaceDriveRepositories,
  workspaceDriveFailures,
  workspaceDriveRepositories,
} from "../workspace-drive-repositories.js";

const HOME = { provider: "fixture-provider", namespace: "" };

const SECOND_HOME = { provider: "second-provider", namespace: "" };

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

        yield* recordWorkspaceDriveRepositories(workspace, HOME, ["Acme/Relay"], BUILT);
        yield* recordWorkspaceDriveFailures(
          workspace,
          HOME,
          [
            { repository: "acme/relay", failure: "the build's sandbox stopped" },
            { repository: "Acme/Monolith", failure: "fatal: early EOF" },
          ],
          BUILT,
        );

        assert.deepEqual(yield* workspaceDriveRepositories(workspace, HOME), ["acme/relay"]);
        assert.deepEqual(yield* workspaceDriveFailures(workspace, HOME, BUILT), [
          { repository: "acme/monolith", failure: "fatal: early EOF" },
        ]);
        assert.deepEqual(yield* workspaceDriveFailures(workspace, HOME, REBUILT), []);

        yield* recordWorkspaceDriveRepositories(workspace, HOME, ["acme/monolith"], REBUILT);

        assert.deepEqual(yield* workspaceDriveRepositories(workspace, HOME), [
          "acme/monolith",
          "acme/relay",
        ]);
        assert.deepEqual(yield* workspaceDriveFailures(workspace, HOME, BUILT), []);
      }),
  );

  it.effect("only a workspace with an agent turn since the given time is active", () =>
    Effect.gen(function* () {
      const db = yield* Database;

      const workspaceWithTurn = (queuedAt: Date) =>
        Effect.gen(function* () {
          const userId = yield* openAccount;
          const workspace = yield* openWorkspace(userId);
          const conversationId = yield* openAgentConversation(userId, workspace);
          yield* recordWorkspaceDriveRepositories(workspace, HOME, ["acme/relay"], BUILT);
          yield* db.insert(turns).values({
            userId,
            conversationId,
            origin: TURN_ORIGIN.TYPED,
            status: TURN_STATUS.SETTLED,
            queuedAt,
          });

          return workspace;
        });

      const dormant = yield* workspaceWithTurn(BUILT);
      const active = yield* workspaceWithTurn(REBUILT);

      const found = yield* activeWorkspacesWithRepositories(REBUILT);

      assert.deepEqual(
        found.filter((each) => each === dormant || each === active),
        [active],
      );
    }),
  );

  it.effect("each provider of a workspace keeps its own repositories and failures", () =>
    Effect.gen(function* () {
      const workspace = yield* openWorkspace(yield* openAccount);
      yield* recordWorkspaceDriveRepositories(workspace, HOME, ["acme/relay"], BUILT);
      yield* recordWorkspaceDriveRepositories(workspace, SECOND_HOME, ["acme/monolith"], BUILT);
      yield* recordWorkspaceDriveFailures(
        workspace,
        SECOND_HOME,
        [{ repository: "acme/relay", failure: "fatal: early EOF" }],
        BUILT,
      );
      yield* forgetWorkspaceDriveRepositories(workspace, SECOND_HOME, ["acme/relay"]);

      assert.deepEqual(
        [
          yield* workspaceDriveRepositories(workspace, HOME),
          yield* workspaceDriveRepositories(workspace, SECOND_HOME),
          yield* workspaceDriveFailures(workspace, HOME, BUILT),
        ],
        [["acme/relay"], ["acme/monolith"], []],
      );
    }),
  );
});
