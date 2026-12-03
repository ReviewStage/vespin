/**
 * agent-repository-copies.test.ts -- an agent's latest background repository copy, over a real dialect: a copy begun replaces the last, and a write naming an earlier sandbox session moves nothing of a later one's. Synthetic accounts and sessions throughout.
 */

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { eq } from "drizzle-orm";
import { Effect } from "effect";
import { Database } from "../../core/query.js";
import { agentRepositoryCopy } from "../../schemas/agent-repository-copy.js";
import { user } from "../../schemas/auth.js";
import { getTestDB, openAgentOnOwnTask, openWorkspace } from "../../testing/index.js";
import { beginAgentRepositoryCopy, recordAgentRepositoryCopy } from "../agent-repository-copies.js";

const FIRST = new Date("2026-12-03T12:00:00Z");
const LATER = new Date("2026-12-03T12:05:00Z");

const openAgent = Effect.gen(function* () {
  const db = yield* Database;
  const owner = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id: owner, name: "Test User", email: `${owner}@app.test` });

  return yield* openAgentOnOwnTask(owner, yield* openWorkspace(owner));
});

const rowOf = (agentId: string) =>
  Effect.map(
    Database.use((db) =>
      db.select().from(agentRepositoryCopy).where(eq(agentRepositoryCopy.agentId, agentId)),
    ),
    ([row]) => row,
  );

it.layer(getTestDB())("an agent's repository copy", (it) => {
  it.effect(
    "a copy begun replaces the last, and a write naming the earlier session moves nothing of it",
    () =>
      Effect.gen(function* () {
        const agentId = yield* openAgent;

        yield* beginAgentRepositoryCopy(agentId, "sbs_first", 12, FIRST);
        yield* recordAgentRepositoryCopy(agentId, "sbs_first", {
          landed: 5,
          failed: 1,
          endedAt: null,
        });
        yield* beginAgentRepositoryCopy(agentId, "sbs_later", 6, LATER);
        yield* recordAgentRepositoryCopy(agentId, "sbs_first", {
          landed: 11,
          failed: 1,
          endedAt: LATER,
        });

        const row = yield* rowOf(agentId);
        assert.ok(row !== undefined);
        assert.deepEqual(
          [row.sandboxSessionId, row.total, row.landed, row.failed, row.endedAt],
          ["sbs_later", 6, 0, 0, null],
        );
      }),
  );
});
