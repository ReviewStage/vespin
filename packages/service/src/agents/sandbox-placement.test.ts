import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { setWorkspaceExperiment } from "@repo/database/models/workspace-experiment-store";
import { setWorkspaceSandboxProvider } from "@repo/database/models/workspace-sandbox-provider-store";
import { agentTable } from "@repo/database/schemas/agent";
import { agentSessionSandboxTable } from "@repo/database/schemas/agent-session-sandbox";
import { conversations } from "@repo/database/schemas/storage";
import { workspaceSandboxProvider } from "@repo/database/schemas/workspace-sandbox-provider";
import {
  getTestDB,
  openAccount,
  openAgentOnOwnTask,
  openWorkspace,
  WORKSPACE_ROLE,
  workspaceDb,
} from "@repo/database/testing";
import { AGENT_MACHINE } from "@repo/features/agent-wire";
import { SANDBOX_PLACEMENT, SandboxRegistry, sandboxRegistry } from "@repo/sandbox";
import { memorySandbox, memorySandboxEntry } from "@repo/sandbox/testing";
import { EXPERIMENT } from "@repo/settings";
import { SANDBOX_PROVIDER, type SandboxProviderKey } from "@repo/wire";
import { eq } from "drizzle-orm";
import { Duration, Effect } from "effect";
import {
  agentSandboxPlaced,
  agentSandboxPlacement,
  sessionPlacedSandbox,
} from "./sandbox-placement.js";

const SET_AT = new Date("2026-12-08T12:00:00Z");

const PROVIDER = memorySandbox();

const registryOf = (deploymentDefault: SandboxProviderKey, hostInCloud: boolean) =>
  sandboxRegistry(
    [
      memorySandboxEntry(SANDBOX_PROVIDER.VERCEL, PROVIDER, true),
      memorySandboxEntry(SANDBOX_PROVIDER.HOST, PROVIDER, hostInCloud),
    ],
    { deploymentDefault, unextendedCap: Duration.hours(5) },
  );

const DEFAULT_VERCEL = registryOf(SANDBOX_PROVIDER.VERCEL, false);

const WITH_INSTABOX = sandboxRegistry(
  [
    memorySandboxEntry(SANDBOX_PROVIDER.VERCEL, PROVIDER, true),
    memorySandboxEntry(SANDBOX_PROVIDER.INSTABOX, PROVIDER, true),
  ],
  { deploymentDefault: SANDBOX_PROVIDER.VERCEL, unextendedCap: Duration.hours(5) },
);

const DEFAULT_ELSEWHERE = registryOf(SANDBOX_PROVIDER.HOST, true);

const placedUnder = (registry: typeof DEFAULT_VERCEL, agentId: string) =>
  Effect.provideServiceEffect(agentSandboxPlaced(agentId), SandboxRegistry, registry);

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

const instaboxTurned = (userId: string, workspace: string, on: boolean) =>
  Effect.flatMap(workspaceDb(userId, workspace, WORKSPACE_ROLE.OWNER), (db) =>
    setWorkspaceExperiment(db, { experiment: EXPERIMENT.SANDBOX_INSTABOX, on }),
  );

it.layer(getTestDB())("an agent's sandbox placement", (it) => {
  it.effect(
    "places a workspace's new cloud agents on Instabox while its experiment is on, keeps placed agents where they are, and leaves other workspaces on the deployment's default",
    () =>
      Effect.gen(function* () {
        const trying = yield* openPlacedWorkspace;
        const other = yield* openPlacedWorkspace;
        const before = yield* trying.agent();
        const placedBefore = yield* placedUnder(WITH_INSTABOX, before);

        yield* instaboxTurned(other.userId, other.workspace, false);
        yield* instaboxTurned(trying.userId, trying.workspace, true);

        const fresh = yield* placedUnder(WITH_INSTABOX, yield* trying.agent());
        const elsewhere = yield* placedUnder(WITH_INSTABOX, yield* other.agent());
        const placedAfter = yield* placedUnder(WITH_INSTABOX, before);

        yield* instaboxTurned(trying.userId, trying.workspace, false);
        const afterOff = yield* placedUnder(WITH_INSTABOX, yield* trying.agent());

        expect(
          [placedBefore, fresh, elsewhere, placedAfter, afterOff].map((each) => each.provider),
        ).toEqual([
          SANDBOX_PROVIDER.VERCEL,
          SANDBOX_PROVIDER.INSTABOX,
          SANDBOX_PROVIDER.VERCEL,
          SANDBOX_PROVIDER.VERCEL,
          SANDBOX_PROVIDER.VERCEL,
        ]);
      }),
  );

  it.effect(
    "places a workspace trying Instabox on the deployment's default where the deployment runs no Instabox",
    () =>
      Effect.gen(function* () {
        const { userId, workspace, agent } = yield* openPlacedWorkspace;
        yield* instaboxTurned(userId, workspace, true);

        const placed = yield* placedUnder(DEFAULT_VERCEL, yield* agent());

        expect(placed.provider).toBe(SANDBOX_PROVIDER.VERCEL);
      }),
  );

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

  it.effect(
    "places a fork on the provider its source's snapshot was taken on, over its workspace's",
    () =>
      Effect.gen(function* () {
        const { workspace, agent } = yield* openPlacedWorkspace;
        yield* setWorkspaceSandboxProvider(workspace, SANDBOX_PROVIDER.VERCEL, SET_AT);
        const fork = yield* agent();

        yield* Database.use((db) =>
          db
            .update(agentTable)
            .set({
              startedFrom: {
                agentId: randomUUID(),
                steps: 1,
                totalSteps: 1,
                snapshot: "snap_source",
                snapshotProvider: SANDBOX_PROVIDER.HOST,
              },
            })
            .where(eq(agentTable.id, fork)),
        );

        const placed = yield* placedUnder(DEFAULT_ELSEWHERE, fork);

        assert.deepEqual(
          [placed.provider, yield* storedProvider(fork)],
          [SANDBOX_PROVIDER.HOST, SANDBOX_PROVIDER.HOST],
        );
      }),
  );

  it.effect("reads an unplaced agent's would-be provider without placing it", () =>
    Effect.gen(function* () {
      const { workspace, agent } = yield* openPlacedWorkspace;
      yield* setWorkspaceSandboxProvider(workspace, SANDBOX_PROVIDER.VERCEL, SET_AT);
      const unplaced = yield* agent();

      const read = yield* Effect.provideServiceEffect(
        agentSandboxPlacement(unplaced),
        SandboxRegistry,
        DEFAULT_ELSEWHERE,
      );

      assert.deepEqual(
        [read.provider, yield* storedProvider(unplaced)],
        [SANDBOX_PROVIDER.VERCEL, null],
      );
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
    "reaches a recorded session's sandbox, and an unrecorded session's, on its agent's provider rather than the deployment's default, and refuses a session of no agent",
    () =>
      Effect.gen(function* () {
        const { agent } = yield* openPlacedWorkspace;
        const placed = yield* agent();
        const recorded = `wrun_${randomUUID()}`;
        const unrecorded = `wrun_${randomUUID()}`;
        const registry = yield* registryOf(SANDBOX_PROVIDER.VERCEL, true);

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

        const unowned = yield* Effect.flip(sessionPlacedSandbox(`wrun_${randomUUID()}`)).pipe(
          Effect.provideService(SandboxRegistry, registry),
        );

        assert.deepEqual(
          reached.map((api) => api === host),
          [true, true],
        );
        assert.deepEqual([unowned._tag, unowned.retryable], ["SandboxUnavailable", false]);
      }),
  );
});
