/**
 * agent-turn-payer.test.ts -- a turn keeps the payer its launch chose.
 *
 * Over a real dialect, an agent's payer moves on from one turn to the next, and
 * the settled turn still answers whose plan paid for it.
 */

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { AGENT_PAYER } from "@repo/features/agent-wire";
import { TURN_ORIGIN, TURN_STATUS } from "@repo/wire";
import { asc, eq } from "drizzle-orm";
import { Effect } from "effect";
import { Database } from "../../core/query.js";
import { agentTable } from "../../schemas/agent.js";
import { turns } from "../../schemas/storage.js";
import { getTestDB, openAccount, openAgentOnOwnTask, openWorkspace } from "../../testing/index.js";
import { recordAgentPayer } from "../agent-store.js";

it.layer(getTestDB())("an agent's turns", (it) => {
  it.effect("each keep the payer chosen while they were open", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const workspace = yield* openWorkspace(owner);
      const agentId = yield* openAgentOnOwnTask(owner, workspace);
      const db = yield* Database;

      const [agent] = yield* db
        .select({ conversationId: agentTable.conversationId })
        .from(agentTable)
        .where(eq(agentTable.id, agentId));

      assert.ok(agent !== undefined);

      const runningTurn = (at: string) =>
        db.insert(turns).values({
          id: randomUUID(),
          userId: owner,
          conversationId: agent.conversationId,
          origin: TURN_ORIGIN.TYPED,
          status: TURN_STATUS.RUNNING,
          queuedAt: new Date(at),
        });

      yield* runningTurn("2026-12-03T10:00:00Z");
      yield* recordAgentPayer(owner, agentId, AGENT_PAYER.CLAUDE_SUBSCRIPTION, null);
      yield* db
        .update(turns)
        .set({ status: TURN_STATUS.SETTLED })
        .where(eq(turns.conversationId, agent.conversationId));
      yield* runningTurn("2026-12-03T11:00:00Z");
      yield* recordAgentPayer(owner, agentId, AGENT_PAYER.API_KEY, null);

      const kept = yield* db
        .select({ payer: turns.payer })
        .from(turns)
        .where(eq(turns.conversationId, agent.conversationId))
        .orderBy(asc(turns.queuedAt));

      assert.deepEqual(
        kept.map((turn) => turn.payer),
        [AGENT_PAYER.CLAUDE_SUBSCRIPTION, AGENT_PAYER.API_KEY],
      );
    }),
  );
});
