import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { BOOT_FAILURE } from "@repo/features/agent-boot";
import { eq, sql } from "drizzle-orm";
import { DateTime, Effect } from "effect";
import { Database } from "../../core/query.js";
import { agentBootTable } from "../../schemas/agent-boot.js";
import { getTestDB, openAccount, openAgentOnOwnTask, openWorkspace } from "../../testing/index.js";
import { agentBootsOf, beginAgentBoot } from "../agent-boot-store.js";

it.layer(getTestDB())("an agent's boot as stored", (it) => {
  it.effect(
    "with a failure a later build wrote is read as the machine unavailable, never failing the read of the boots beside it",
    () =>
      Effect.gen(function* () {
        const userId = yield* openAccount;
        const workspaceId = yield* openWorkspace(userId);
        const later = yield* openAgentOnOwnTask(userId, workspaceId);
        const beside = yield* openAgentOnOwnTask(userId, workspaceId);
        const now = yield* DateTime.nowAsDate;
        yield* beginAgentBoot(later, now, undefined);
        yield* beginAgentBoot(beside, now, undefined);

        yield* Database.use((db) =>
          db
            .update(agentBootTable)
            .set({ failure: sql`'a-failure-from-a-later-build'` })
            .where(eq(agentBootTable.agentId, later)),
        );

        const boots = yield* agentBootsOf([later, beside]);

        assert.equal(boots.get(later)?.failure, BOOT_FAILURE.MACHINE_UNAVAILABLE);
        assert.equal(boots.get(beside)?.failure, undefined);
      }),
  );
});
