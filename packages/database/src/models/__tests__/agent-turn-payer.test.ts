/**
 * agent-turn-payer.test.ts -- a turn keeps the payer its launch chose.
 *
 * Over a real dialect, an agent's launch records its payer before the runner
 * says the turn started, a relaunch within the turn records another, and a
 * follow-up queued behind it starts on the payer standing then: each settled
 * turn still answers whose plan paid for it.
 */

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { AGENT_PAYER } from "@repo/features/agent-wire";
import { TURN_ORIGIN, TURN_STATUS } from "@repo/wire";
import { asc, eq } from "drizzle-orm";
import { Effect, Option } from "effect";
import { Database } from "../../core/query.js";
import { agentTable } from "../../schemas/agent.js";
import { turns } from "../../schemas/storage.js";
import { getTestDB, openAccount, openAgentOnOwnTask, openWorkspace } from "../../testing/index.js";
import { recordAgentPayer } from "../agent-store.js";
import { queueTurn, startTurn } from "../turn-state.js";

const AT = new Date("2026-12-03T10:00:00Z");

it.layer(getTestDB())("an agent's turns", (it) => {
  it.effect("each keep the payer standing as they started, past a relaunch within them", () =>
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
      const target = { userId: owner, conversationId: agent.conversationId };
      const first = randomUUID();
      const followUp = randomUUID();

      // The launch records its payer before the runner says the turn started.
      yield* recordAgentPayer(owner, agentId, AGENT_PAYER.CLAUDE_SUBSCRIPTION, null);
      yield* startTurn(
        target,
        { turnId: first, origin: TURN_ORIGIN.TYPED, attempt: 0, at: AT },
        Option.none(),
      );
      yield* queueTurn(
        target,
        {
          turnId: followUp,
          origin: TURN_ORIGIN.TYPED,
          runtimeTurnId: null,
          model: null,
          reasoningEffort: null,
          promptHash: null,
          toolSetHash: null,
        },
        new Date(AT.getTime() + 1_000),
        false,
      );
      // A relaunch within the first turn records another payer, which the follow-up starts on.
      yield* recordAgentPayer(owner, agentId, AGENT_PAYER.API_KEY, null);
      yield* db.update(turns).set({ status: TURN_STATUS.SETTLED }).where(eq(turns.id, first));
      yield* startTurn(
        target,
        { turnId: followUp, origin: TURN_ORIGIN.TYPED, attempt: 0, at: AT },
        Option.some({ status: TURN_STATUS.QUEUED }),
      );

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
