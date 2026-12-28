import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { AGENT_MACHINE } from "@repo/features/agent-wire";
import { SANDBOX_PROVIDER } from "@repo/wire";
import { eq } from "drizzle-orm";
import { Effect, Option } from "effect";
import { Database } from "../../core/query.js";
import { agentTable } from "../../schemas/agent.js";
import { getTestDB, openAccount, openAgentOnOwnTask, openWorkspace } from "../../testing/index.js";
import { AGENT_PLACE } from "../agent-place.js";
import {
  agentSandboxSiteOf,
  agentSandboxSitesOf,
  placedCloudAgentSandboxProvider,
} from "../agent-sandbox-placement.js";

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

  it.effect("reads many agents' sites at once, each its own, and leaves out one with no row", () =>
    Effect.gen(function* () {
      const [placed, unplaced, removed] = yield* Effect.all([openAgent, openAgent, openAgent]);
      const missing = randomUUID();
      yield* placedCloudAgentSandboxProvider(placed, SANDBOX_PROVIDER.VERCEL);
      yield* onDevice(removed);

      const sites = yield* agentSandboxSitesOf([placed, unplaced, removed, missing, placed]);

      assert.deepEqual(
        new Map([...sites].map(([id, { place, provider }]) => [id, { place, provider }])),
        new Map([
          [placed, { place: { kind: AGENT_PLACE.CLOUD }, provider: SANDBOX_PROVIDER.VERCEL }],
          [unplaced, { place: { kind: AGENT_PLACE.CLOUD }, provider: null }],
          [removed, { place: { kind: AGENT_PLACE.DEVICE_REMOVED }, provider: null }],
        ]),
      );
      assert.equal((yield* agentSandboxSitesOf([])).size, 0);
    }),
  );
});
