import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { registerDevice } from "@repo/database/models/device-store";
import { setWorkspaceSandboxProvider } from "@repo/database/models/workspace-sandbox-provider-store";
import { agentTable } from "@repo/database/schemas/agent";
import { agentSessionSandboxTable } from "@repo/database/schemas/agent-session-sandbox";
import { conversations } from "@repo/database/schemas/storage";
import { workspaceSandboxProvider } from "@repo/database/schemas/workspace-sandbox-provider";
import {
  DEVICE_LAYOUT,
  getTestDB,
  openAccount,
  openAgentOnOwnTask,
  openWorkspace,
} from "@repo/database/testing";
import { AGENT_MACHINE } from "@repo/features/agent-wire";
import { SANDBOX_PLACEMENT, SandboxRegistry, sandboxRegistry } from "@repo/sandbox";
import { memorySandbox, memorySandboxEntry } from "@repo/sandbox/testing";
import { SANDBOX_PROVIDER, type SandboxProviderKey } from "@repo/wire";
import { eq } from "drizzle-orm";
import { Duration, Effect } from "effect";
import { agentSandboxPlacement, sessionPlacedSandbox } from "./sandbox-placement.js";

const SET_AT = new Date("2026-12-08T12:00:00Z");

const PROVIDER = memorySandbox().provider;

const registryOf = (deploymentDefault: SandboxProviderKey, hostInCloud: boolean) =>
  sandboxRegistry(
    [
      memorySandboxEntry(SANDBOX_PROVIDER.VERCEL, PROVIDER, true),
      memorySandboxEntry(SANDBOX_PROVIDER.HOST, PROVIDER, hostInCloud),
    ],
    { deploymentDefault, unextendedCap: Duration.hours(5) },
  );

const DEFAULT_VERCEL = registryOf(SANDBOX_PROVIDER.VERCEL, false);

const DEFAULT_ELSEWHERE = registryOf(SANDBOX_PROVIDER.HOST, true);

const placedUnder = (registry: typeof DEFAULT_VERCEL, agentId: string) =>
  Effect.provideService(agentSandboxPlacement(agentId), SandboxRegistry, registry);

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

const openPlacedWorkspace = Effect.gen(function* () {
  const userId = yield* openAccount;
  const workspace = yield* openWorkspace(userId);

  return { userId, workspace, agent: () => openAgentOnOwnTask(userId, workspace) };
});

const openDevice = (userId: string) =>
  Effect.gen(function* () {
    const deviceId = randomUUID();
    yield* registerDevice(userId, { id: deviceId, name: "Studio", ...DEVICE_LAYOUT });

    return deviceId;
  });

const onDevice = (agentId: string, deviceId: string, provider: SandboxProviderKey | null) =>
  Database.use((db) =>
    db
      .update(agentTable)
      .set({ machine: AGENT_MACHINE.DEVICE, deviceId, sandboxProvider: provider })
      .where(eq(agentTable.id, agentId)),
  );

it.layer(getTestDB())("an agent's sandbox placement", (it) => {
  it.effect("keeps the provider it was placed on when its workspace's default changes", () =>
    Effect.gen(function* () {
      const { workspace, agent } = yield* openPlacedWorkspace;
      yield* setWorkspaceSandboxProvider(workspace, SANDBOX_PROVIDER.VERCEL, SET_AT);
      const placed = yield* agent();

      const first = yield* placedUnder(DEFAULT_ELSEWHERE, placed);

      yield* Database.use((db) =>
        db
          .delete(workspaceSandboxProvider)
          .where(eq(workspaceSandboxProvider.organizationId, workspace)),
      );

      const after = yield* placedUnder(DEFAULT_ELSEWHERE, placed);
      const fresh = yield* placedUnder(DEFAULT_ELSEWHERE, yield* agent());

      assert.deepEqual(
        [first.provider, after.provider, fresh.provider],
        [SANDBOX_PROVIDER.VERCEL, SANDBOX_PROVIDER.VERCEL, SANDBOX_PROVIDER.HOST],
      );
      assert.equal(after.kind, SANDBOX_PLACEMENT.CLOUD);
    }),
  );

  it.effect(
    "refuses a workspace default of the host and places its cloud agents on the deployment's",
    () =>
      Effect.gen(function* () {
        const { workspace, agent } = yield* openPlacedWorkspace;

        const refused = yield* Effect.flip(
          setWorkspaceSandboxProvider(workspace, SANDBOX_PROVIDER.HOST, SET_AT),
        );

        const placed = yield* placedUnder(DEFAULT_VERCEL, yield* agent());

        assert.equal(refused._tag, "WorkspaceSandboxProviderRefused");
        assert.equal(placed.provider, SANDBOX_PROVIDER.VERCEL);
      }),
  );

  it.effect("places no device agent and leaves its row unplaced, whatever the defaults", () =>
    Effect.gen(function* () {
      const { workspace, agent } = yield* openPlacedWorkspace;
      yield* setWorkspaceSandboxProvider(workspace, SANDBOX_PROVIDER.VERCEL, SET_AT);
      const device = yield* agent();

      yield* Database.use((db) =>
        db
          .update(agentTable)
          .set({ machine: AGENT_MACHINE.DEVICE })
          .where(eq(agentTable.id, device)),
      );

      const refused = yield* Effect.flip(placedUnder(DEFAULT_VERCEL, device));

      assert.equal(refused._tag, "SandboxUnavailable");
      assert.equal(yield* storedProvider(device), null);
    }),
  );

  it.effect(
    "reaches a recorded session's sandbox, and an unrecorded session's, on its agent's provider rather than the deployment's default",
    () =>
      Effect.gen(function* () {
        const { agent } = yield* openPlacedWorkspace;
        const placed = yield* agent();
        const recorded = `wrun_${randomUUID()}`;
        const unrecorded = `wrun_${randomUUID()}`;
        const registry = registryOf(SANDBOX_PROVIDER.VERCEL, true);

        const [row] = yield* Database.use((db) =>
          db
            .update(agentTable)
            .set({ sandboxProvider: SANDBOX_PROVIDER.HOST })
            .where(eq(agentTable.id, placed))
            .returning({ conversationId: agentTable.conversationId }),
        );

        assert.ok(row !== undefined);

        yield* Database.use((db) =>
          db
            .update(conversations)
            .set({ runtimeSessionId: unrecorded })
            .where(eq(conversations.id, row.conversationId)),
        );
        yield* Database.use((db) =>
          db.insert(agentSessionSandboxTable).values({
            sessionId: recorded,
            agentId: placed,
            provider: SANDBOX_PROVIDER.HOST,
            instanceId: "sb-recorded",
            recordedAt: SET_AT,
          }),
        );

        const host = yield* registry.cloud(SANDBOX_PROVIDER.HOST);

        const reached = yield* Effect.forEach([recorded, unrecorded], sessionPlacedSandbox).pipe(
          Effect.provideService(SandboxRegistry, registry),
        );

        assert.deepEqual(
          reached.map((api) => api === host),
          [true, true],
        );
      }),
  );

  it.effect("reaches a recorded host session's sandbox on its agent's own device", () =>
    Effect.gen(function* () {
      const { userId, agent } = yield* openPlacedWorkspace;
      const deviceId = yield* openDevice(userId);
      const placed = yield* agent();
      const sessionId = `wrun_${randomUUID()}`;
      yield* onDevice(placed, deviceId, SANDBOX_PROVIDER.HOST);
      yield* Database.use((db) =>
        db.insert(agentSessionSandboxTable).values({
          sessionId,
          agentId: placed,
          provider: SANDBOX_PROVIDER.HOST,
          instanceId: "vm-recorded",
          recordedAt: SET_AT,
        }),
      );

      const device = yield* DEFAULT_VERCEL.open({
        kind: SANDBOX_PLACEMENT.DEVICE,
        provider: SANDBOX_PROVIDER.HOST,
        userId,
        deviceId,
        arch: DEVICE_LAYOUT.arch,
      });

      const reached = yield* sessionPlacedSandbox(sessionId).pipe(
        Effect.provideService(SandboxRegistry, DEFAULT_VERCEL),
      );

      assert.equal(reached, device);
    }),
  );

  it.effect("places a host agent on its own device's VMs, never on another account's", () =>
    Effect.gen(function* () {
      const { userId, agent } = yield* openPlacedWorkspace;
      const stranger = yield* openPlacedWorkspace;
      const own = yield* openDevice(userId);
      const theirs = yield* openDevice(stranger.userId);
      const placed = yield* agent();
      const strayed = yield* agent();
      yield* onDevice(placed, own, SANDBOX_PROVIDER.HOST);
      yield* onDevice(strayed, theirs, SANDBOX_PROVIDER.HOST);

      assert.deepEqual(yield* placedUnder(DEFAULT_VERCEL, placed), {
        kind: SANDBOX_PLACEMENT.DEVICE,
        provider: SANDBOX_PROVIDER.HOST,
        userId,
        deviceId: own,
        arch: DEVICE_LAYOUT.arch,
      });
      assert.equal(
        (yield* Effect.flip(placedUnder(DEFAULT_VERCEL, strayed)))._tag,
        "SandboxUnavailable",
      );
    }),
  );
});
