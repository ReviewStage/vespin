import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { AGENT_MACHINE } from "@repo/features/agent-wire";
import { SANDBOX_PROVIDER } from "@repo/wire";
import { eq } from "drizzle-orm";
import { Effect, Option } from "effect";
import { Database } from "../../core/query.js";
import { agentTable } from "../../schemas/agent.js";
import { getTestDB, openAccount, openAgentOnOwnTask, openWorkspace } from "../../testing/index.js";
import { AGENT_PLACE } from "../agent-place.js";
import { agentSandboxSiteOf, placedCloudAgentSandboxProvider } from "../agent-sandbox-placement.js";

const openAgent = Effect.gen(function* () {
  const userId = yield* openAccount;

  return yield* openAgentOnOwnTask(userId, yield* openWorkspace(userId));
});

const onDevice = (agentId: string) =>
  Database.use((db) =>
    db.update(agentTable).set({ machine: AGENT_MACHINE.DEVICE }).where(eq(agentTable.id, agentId)),
  );

const storedProvider = (agentId: string) =>
  Effect.map(
    Database.use((db) =>
      db
        .select({ provider: agentTable.sandboxProvider })
        .from(agentTable)
        .where(eq(agentTable.id, agentId)),
    ),
    (rows) => rows[0]?.provider,
  );

it.layer(getTestDB())("an agent's sandbox provider", (it) => {
  it.effect("keeps the provider it was first placed on when a later placement asks another", () =>
    Effect.gen(function* () {
      const agentId = yield* openAgent;

      const first = yield* placedCloudAgentSandboxProvider(agentId, SANDBOX_PROVIDER.VERCEL);
      const again = yield* placedCloudAgentSandboxProvider(agentId, SANDBOX_PROVIDER.HOST);

      assert.deepEqual(
        [first, again],
        [Option.some(SANDBOX_PROVIDER.VERCEL), Option.some(SANDBOX_PROVIDER.VERCEL)],
      );
    }),
  );

  it.effect("is never written onto a device agent", () =>
    Effect.gen(function* () {
      const agentId = yield* openAgent;
      yield* onDevice(agentId);

      const placed = yield* placedCloudAgentSandboxProvider(agentId, SANDBOX_PROVIDER.VERCEL);

      assert.deepEqual(placed, Option.none());
      assert.equal(yield* storedProvider(agentId), null);
      assert.deepEqual(Option.getOrUndefined(yield* agentSandboxSiteOf(agentId))?.place, {
        kind: AGENT_PLACE.DEVICE_REMOVED,
      });
    }),
  );
});
