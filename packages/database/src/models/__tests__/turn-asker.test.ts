/**
 * turn-asker.test.ts -- who asked for one turn of an agent, by its id.
 *
 * Over a real dialect, a turn read after it settled names the member whose
 * line opened it, though a teammate's line has since opened a newer turn.
 */

import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { eq } from "drizzle-orm";
import { Effect } from "effect";
import { Database } from "../../core/query.js";
import { agentTable } from "../../schemas/agent.js";
import {
  getTestDB,
  joinWorkspace,
  openAccount,
  openAgentOnOwnTask,
  openRunningTurn,
  openWorkspace,
} from "../../testing/index.js";
import { askerOfTurn, turnAsker } from "../turn-asker.js";

it.layer(getTestDB())("a turn's asker", (it) => {
  it.effect("is the member whose line opened that turn, not the newest one's", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const first = yield* openAccount;
      const second = yield* openAccount;
      const workspace = yield* openWorkspace(owner);
      yield* joinWorkspace(workspace, first);
      yield* joinWorkspace(workspace, second);
      const agentId = yield* openAgentOnOwnTask(owner, workspace);
      const db = yield* Database;

      const [agent] = yield* db
        .select({ conversationId: agentTable.conversationId })
        .from(agentTable)
        .where(eq(agentTable.id, agentId));

      assert.ok(agent !== undefined);
      const target = { userId: owner, conversationId: agent.conversationId };
      const earlier = yield* openRunningTurn(target, [{ member: first }]);
      yield* openRunningTurn(target, [{ member: second }]);

      assert.deepEqual(
        [yield* askerOfTurn(target, earlier), yield* turnAsker(target)],
        [first, second],
      );
    }),
  );
});
