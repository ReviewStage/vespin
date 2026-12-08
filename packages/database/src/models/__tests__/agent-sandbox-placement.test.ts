import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { AGENT_MACHINE } from "@repo/features/agent-wire";
import { SANDBOX_PROVIDER } from "@repo/wire";
import { eq } from "drizzle-orm";
import { Effect, Option } from "effect";
import { SqlClient } from "effect/sql";
import { Database } from "../../core/query.js";
import { agentTable } from "../../schemas/agent.js";
import { agentSessionSandboxTable } from "../../schemas/agent-session-sandbox.js";
import {
  getTestDB,
  migrationStatements,
  openAccount,
  openAgentOnOwnTask,
  openWorkspace,
} from "../../testing/index.js";
import { agentSandboxSiteOf, placedCloudAgentSandboxProvider } from "../agent-sandbox-placement.js";

const MIGRATION = "20261212000236_agent_sandbox_provider";

const OTHER_PROVIDER = "other-provider";

const openAgent = Effect.gen(function* () {
  const userId = yield* openAccount;

  return yield* openAgentOnOwnTask(userId, yield* openWorkspace(userId));
});

const onDevice = (agentId: string) =>
  Database.use((db) =>
    db.update(agentTable).set({ machine: AGENT_MACHINE.DEVICE }).where(eq(agentTable.id, agentId)),
  );

const ranSession = (agentId: string, provider: string, recordedAt: Date) =>
  Database.use((db) =>
    db.insert(agentSessionSandboxTable).values({
      sessionId: `wrun_${randomUUID()}`,
      agentId,
      provider,
      instanceId: `agent-sandbox-${randomUUID()}`,
      recordedAt,
    }),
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
  it.effect(
    "is backfilled as vercel onto every cloud agent, whatever provider its sessions name, and never onto a device agent",
    () =>
      Effect.gen(function* () {
        const moved = yield* openAgent;
        const strayed = yield* openAgent;
        const unopened = yield* openAgent;
        const device = yield* openAgent;
        yield* onDevice(device);

        yield* ranSession(moved, SANDBOX_PROVIDER.VERCEL, new Date("2026-12-01T12:00:00Z"));
        yield* ranSession(strayed, OTHER_PROVIDER, new Date("2026-12-02T12:00:00Z"));
        yield* ranSession(device, OTHER_PROVIDER, new Date("2026-12-02T12:00:00Z"));

        const backfill =
          (yield* migrationStatements(MIGRATION)).at(-1) ?? assert.fail("no backfill");

        yield* Effect.flatMap(SqlClient.SqlClient, (client) => client.unsafe(backfill));

        assert.deepEqual(
          [
            yield* storedProvider(moved),
            yield* storedProvider(strayed),
            yield* storedProvider(unopened),
            yield* storedProvider(device),
          ],
          [SANDBOX_PROVIDER.VERCEL, SANDBOX_PROVIDER.VERCEL, SANDBOX_PROVIDER.VERCEL, null],
        );
      }),
  );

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
      assert.equal(Option.getOrUndefined(yield* agentSandboxSiteOf(agentId))?.onDevice, true);
    }),
  );
});
