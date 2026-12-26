import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { AGENT_DEFAULT_CHOICE } from "@repo/features/models-wire";
import { Duration, Effect } from "effect";
import { TestClock } from "effect/testing";
import { memberDb } from "../../core/scoped-db.js";
import { getTestDB, openAccount, openWorkspace } from "../../testing/index.js";
import {
  readMemberPreferences,
  writeAccountPreferences,
  writeMemberPreferences,
} from "../account-store.js";

const SONNET_AT_MAX = { model: "anthropic/claude-sonnet-5.5", effort: "max" } as const;

it.layer(getTestDB())("the account group's seams over effect/sql", (it) => {
  it.effect("each part of the snapshot is written on its own and leaves the other standing", () =>
    Effect.gen(function* () {
      const userId = yield* openAccount;
      const workspaceId = yield* openWorkspace(userId);

      const chosen = yield* writeMemberPreferences(yield* memberDb(userId), workspaceId, {
        agent: SONNET_AT_MAX,
      });

      assert.deepEqual(chosen.agent, SONNET_AT_MAX);
      assert.deepEqual(chosen.preferences, {});
      assert.equal(chosen.updatedAt, undefined);
      assert.equal(
        (yield* readMemberPreferences(yield* memberDb(userId), workspaceId))?.updatedAt,
        undefined,
      );

      yield* writeAccountPreferences(yield* memberDb(userId), { preferences: {} });
      const afterPreferences = yield* readMemberPreferences(yield* memberDb(userId), workspaceId);
      assert.deepEqual(afterPreferences?.agent, SONNET_AT_MAX);
      assert.ok(afterPreferences?.updatedAt instanceof Date);

      yield* TestClock.adjust(Duration.minutes(1));
      yield* writeMemberPreferences(yield* memberDb(userId), workspaceId, {
        agent: AGENT_DEFAULT_CHOICE,
      });
      const afterChoice = yield* readMemberPreferences(yield* memberDb(userId), workspaceId);
      assert.deepEqual(afterChoice?.agent, AGENT_DEFAULT_CHOICE);
      assert.equal(afterChoice?.updatedAt?.getTime(), afterPreferences?.updatedAt?.getTime());
    }),
  );
});
