import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { AGENT_MACHINE } from "@repo/features/agent-wire";
import { AGENT_DEFAULT_CHOICE } from "@repo/features/models-wire";
import { EXPERIMENT } from "@repo/settings";
import { eq, inArray } from "drizzle-orm";
import { Duration, Effect } from "effect";
import { TestClock } from "effect/testing";
import { Database } from "../../core/query.js";
import { memberDb } from "../../core/scoped-db.js";
import { jsonMerged } from "../../preferences-json.js";
import { user } from "../../schemas/auth.js";
import { getTestDB, openAccount, openWorkspace } from "../../testing/index.js";
import {
  readAccountPreferences,
  readMemberPreferences,
  writeAccountPreferences,
  writeMemberPreferences,
} from "../account-store.js";
import { keepRunsOnPick } from "../runs-on-pick.js";
import { writeSlackNotifications } from "../slack-installation-store.js";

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

  it.effect(
    "a write merges into the account's own preferences alone, and keeps every other key",
    () =>
      Effect.gen(function* () {
        const userId = yield* openAccount;
        const other = yield* openAccount;
        const at = "2026-12-31T12:00:00.000Z";
        const viewChoices = { account: { "find-details": { value: false, updatedAt: at } } };

        const allowedCommands = [
          { id: randomUUID(), prefix: ["git", "status"], agentId: null, createdAt: at },
        ];

        const others = { viewChoices, allowedCommands };
        const deviceId = randomUUID();

        const stored = (id: string) =>
          Effect.map(
            Database.use((db) =>
              db.select({ preferences: user.preferences }).from(user).where(eq(user.id, id)),
            ),
            ([row]) => row?.preferences,
          );

        yield* Database.use((db) =>
          db
            .update(user)
            .set({ preferences: jsonMerged(user.preferences, [], others) })
            .where(inArray(user.id, [userId, other])),
        );
        const mine = yield* memberDb(userId);
        assert.equal(yield* readAccountPreferences(mine), undefined);

        yield* writeAccountPreferences(mine, {
          inbox: false,
          introsSeen: '["a"]',
          experiments: { [EXPERIMENT.INBOX_VIEWS]: true },
        });
        yield* keepRunsOnPick(userId, { machine: AGENT_MACHINE.DEVICE, deviceId });
        yield* writeAccountPreferences(mine, {
          introsSeen: '["b"]',
          tipsSeen: '["c"]',
          experiments: { [EXPERIMENT.QUIET_TASK_NUDGES]: false },
        });
        yield* writeSlackNotifications(mine, true);

        const kept = {
          ...others,
          inbox: false,
          introsSeen: '["a", "b"]',
          tipsSeen: '["c"]',
          experiments: { [EXPERIMENT.INBOX_VIEWS]: true, [EXPERIMENT.QUIET_TASK_NUDGES]: false },
          slackNotifications: true,
          runsOnMachine: AGENT_MACHINE.DEVICE,
          runsOnDeviceId: deviceId,
        };

        assert.deepEqual(yield* stored(userId), kept);
        assert.deepEqual(yield* stored(other), others);
      }),
  );
});
