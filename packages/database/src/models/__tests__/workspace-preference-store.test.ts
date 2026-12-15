import assert from "node:assert/strict";
import { expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { getTestDB, openAccount, openWorkspace } from "../../testing/index.js";
import {
  readWorkspacePersistentReasoning,
  readWorkspacePullRequestFooter,
  setWorkspacePersistentReasoning,
  setWorkspacePullRequestFooter,
} from "../workspace-preference-store.js";

it.layer(getTestDB())("workspace preferences", (it) => {
  it.effect(
    "a workspace's pull request footer stands on until an admin turns it off, and the choice is that workspace's alone",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const chosen = yield* openWorkspace(owner);
        const other = yield* openWorkspace(owner);

        assert.equal(yield* readWorkspacePullRequestFooter(chosen), true);

        const now = new Date("2026-12-09T20:00:00Z");
        yield* setWorkspacePullRequestFooter({
          organizationId: chosen,
          on: false,
          changedBy: owner,
          now,
        });

        assert.equal(yield* readWorkspacePullRequestFooter(chosen), false);
        assert.equal(yield* readWorkspacePullRequestFooter(other), true);

        yield* setWorkspacePullRequestFooter({
          organizationId: chosen,
          on: true,
          changedBy: owner,
          now,
        });

        assert.equal(yield* readWorkspacePullRequestFooter(chosen), true);
      }),
  );

  it.effect(
    "a workspace's persistent reasoning stands off until a member turns it on, and one workspace's choice never reaches another's",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const stranger = yield* openAccount;
        const chosen = yield* openWorkspace(owner);
        const other = yield* openWorkspace(stranger);

        expect(yield* readWorkspacePersistentReasoning(chosen)).toBe(false);

        yield* setWorkspacePersistentReasoning({
          organizationId: chosen,
          on: true,
          changedBy: owner,
          now: new Date("2026-12-15T20:00:00Z"),
        });

        expect(yield* readWorkspacePersistentReasoning(chosen)).toBe(true);
        expect(yield* readWorkspacePersistentReasoning(other)).toBe(false);
        expect(yield* readWorkspacePullRequestFooter(chosen)).toBe(true);
      }),
  );
});
