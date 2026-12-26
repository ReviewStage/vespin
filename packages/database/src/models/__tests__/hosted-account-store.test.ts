import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { AGENT_DEFAULT_CHOICE } from "@repo/features/models-wire";
import { count, eq, getColumnTable } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";
import { Duration, Effect } from "effect";
import { TestClock } from "effect/testing";
import { Database } from "../../core/query.js";
import { memberDb } from "../../core/scoped-db.js";
import { user } from "../../schemas/auth.js";
import { accountPreference } from "../../schemas/preferences.js";
import { hostedUsage } from "../../schemas/usage.js";
import { getTestDB, openWorkspace } from "../../testing/index.js";
import {
  readMemberPreferences,
  writeAccountPreferences,
  writeMemberPreferences,
} from "../account-store.js";

const SONNET_AT_MAX = { model: "anthropic/claude-sonnet-5.5", effort: "max" } as const;

const openUser = Effect.gen(function* () {
  const db = yield* Database;
  const userId = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id: userId, name: "Test User", email: `${userId}@app.test` });

  return userId;
});

const rowsOwnedBy = (column: PgColumn, userId: string) =>
  Effect.map(
    Database.use((db) =>
      db.select({ rows: count() }).from(getColumnTable(column)).where(eq(column, userId)),
    ),
    (rows) => rows[0]?.rows ?? 0,
  );

const countRows = (userId: string) =>
  Effect.gen(function* () {
    return {
      preferences: yield* rowsOwnedBy(accountPreference.userId, userId),
      usage: yield* rowsOwnedBy(hostedUsage.userId, userId),
    };
  });

it.layer(getTestDB())("the account group's seams over effect/sql", (it) => {
  it.effect("each part of the snapshot is written on its own and leaves the other standing", () =>
    Effect.gen(function* () {
      const userId = yield* openUser;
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
      assert.deepEqual(yield* countRows(userId), { preferences: 1, usage: 0 });
    }),
  );
});
