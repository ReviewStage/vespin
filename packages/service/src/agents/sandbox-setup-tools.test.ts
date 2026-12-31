import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { user } from "@repo/database/schemas/auth";
import { getTestDB, openWorkspace, registerRepositories } from "@repo/database/testing";
import { Effect } from "effect";
import { connectWorkspaceGitHub } from "../testing/github-app-fake.js";
import {
  saveRepositorySetup,
  saveRunActions,
} from "../workspace-sandbox-setup/workspace-sandbox-setup.js";
import { runEditRunAction, runEditSandboxSetup } from "./sandbox-setup-tools.js";

const RELAY = "acme/relay";

const ownedWorkspace = Effect.gen(function* () {
  const userId = `user-${randomUUID()}`;
  yield* Database.use((db) =>
    db.insert(user).values({ id: userId, name: userId, email: `${userId}@app.test` }),
  );
  const workspaceId = yield* openWorkspace(userId);
  yield* registerRepositories(RELAY);

  return { userId, workspaceId, repository: RELAY };
});

it.layer(getTestDB())("an agent's edit of the cloud setup", (it) => {
  it.effect("answers the script it replaced and the run action it removed", () =>
    Effect.gen(function* () {
      const reach = yield* ownedWorkspace;
      yield* saveRepositorySetup(
        yield* memberDb(reach.userId),
        reach.workspaceId,
        RELAY,
        "pnpm install",
      );

      const saved = yield* runEditSandboxSetup(reach, {
        target: "setup",
        script: "pnpm install\npnpm build",
      });

      const listed = yield* saveRunActions(
        yield* memberDb(reach.userId),
        reach.workspaceId,
        RELAY,
        [{ label: "Dev server", command: "pnpm dev" }],
      );

      const actionId = listed.runActions?.[0]?.actions[0]?.id;
      assert.ok(actionId !== undefined);

      const removed = yield* runEditRunAction(reach, {
        edit: { operation: "remove", actionId },
      });

      assert.deepStrictEqual(
        {
          script: { replaced: saved.replaced, repository: saved.repository },
          action: removed.replaced,
        },
        {
          script: { replaced: "pnpm install", repository: RELAY },
          action: { id: actionId, label: "Dev server", command: "pnpm dev" },
        },
      );
    }),
  );

  it.effect(
    "saves for the repository named where the agent has none, and asks for one unnamed",
    () =>
      Effect.gen(function* () {
        const reach = { ...(yield* ownedWorkspace), repository: null };
        const script = { target: "setup", script: "pnpm install" };
        const action = { edit: { operation: "add", label: "Dev server", command: "pnpm dev" } };

        const unnamed = [
          yield* runEditSandboxSetup(reach, script),
          yield* runEditRunAction(reach, action),
        ];

        const saved = yield* runEditSandboxSetup(reach, { ...script, repository: RELAY });
        const added = yield* runEditRunAction(reach, { ...action, repository: RELAY });
        const install = yield* runEditSandboxSetup(reach, { target: "install", script: "true" });

        assert.deepStrictEqual(
          unnamed.map((each) => each.status),
          ["rejected", "rejected"],
        );
        assert.deepStrictEqual(
          [saved, added, install].map((each) => [each.status, each.repository]),
          [
            ["accepted", RELAY],
            ["accepted", RELAY],
            ["accepted", undefined],
          ],
        );
      }),
  );

  it.effect(
    "saves unnamed for the workspace's only connected repository, for its members alone, and asks for one where it connects two",
    () =>
      Effect.gen(function* () {
        const reach = { ...(yield* ownedWorkspace), repository: null };
        const stranger = yield* ownedWorkspace;
        const script = { target: "setup", script: "pnpm install" };
        const action = { edit: { operation: "add", label: "Dev server", command: "pnpm dev" } };
        const relay = { owner: "acme", name: "relay" };

        yield* connectWorkspaceGitHub(reach.workspaceId, {
          id: 7301,
          login: "acme",
          repositories: [relay],
        });

        const alone = [
          yield* runEditSandboxSetup(reach, script),
          yield* runEditRunAction(reach, action),
        ];

        const outside = yield* runEditSandboxSetup({ ...reach, userId: stranger.userId }, script);

        yield* connectWorkspaceGitHub(reach.workspaceId, {
          id: 7301,
          login: "acme",
          repositories: [relay, { owner: "acme", name: "ledger" }],
        });

        const among = [
          yield* runEditSandboxSetup(reach, script),
          yield* runEditRunAction(reach, action),
        ];

        assert.deepStrictEqual(
          alone.map((each) => [each.status, each.repository]),
          [
            ["accepted", RELAY],
            ["accepted", RELAY],
          ],
        );
        assert.deepStrictEqual(
          [outside, ...among].map((each) => [each.status, each.repository]),
          [
            ["rejected", undefined],
            ["rejected", undefined],
            ["rejected", undefined],
          ],
        );
      }),
  );
});
