import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { BASE_SNAPSHOT_STATE } from "@repo/database/base-snapshot-vocabulary";
import { Database } from "@repo/database/core/query";
import {
  agentSandboxRelease,
  recordAgentSandboxBooting,
  recordAgentSandboxOpen,
} from "@repo/database/models/agent-sandboxes";
import { sessionSandboxOf } from "@repo/database/models/agent-session-sandboxes";
import { readAgent } from "@repo/database/models/agent-store";
import {
  baseSnapshotBuildOf,
  baseSnapshotBuilt,
  claimBaseSnapshotBuild,
  readyBaseSnapshotsIn,
} from "@repo/database/models/base-snapshots";
import {
  recordWorkspaceDriveRepositories,
  workspaceDriveRepositories,
} from "@repo/database/models/workspace-drive-repositories";
import { setWorkspaceSandboxProvider } from "@repo/database/models/workspace-sandbox-provider-store";
import { recordWorkspaceSeed, workspaceSeedOf } from "@repo/database/models/workspace-seeds";
import { agentTable } from "@repo/database/schemas/agent";
import { AGENT_SANDBOX_STATE, agentSandboxTable } from "@repo/database/schemas/agent-sandbox";
import { agentSessionSandboxTable } from "@repo/database/schemas/agent-session-sandbox";
import { conversations } from "@repo/database/schemas/storage";
import {
  archivedOn,
  getTestDB,
  openAccount,
  openAgentOnOwnTask,
  openWorkspace,
} from "@repo/database/testing";
import { AGENT_KIND } from "@repo/features/agent-wire";
import {
  SandboxRegistry,
  sandboxRegistry,
  VERCEL_SNAPSHOT_CREATION_METHOD,
  VERCEL_SNAPSHOT_STATUS,
} from "@repo/sandbox";
import { memorySandbox, memorySandboxEntry, memoryVercelSnapshots } from "@repo/sandbox/testing";
import { SANDBOX_PROVIDER } from "@repo/wire";
import { noNetwork } from "@repo/wire/testing";
import { eq } from "drizzle-orm";
import { ConfigProvider, Duration, Effect, Layer, Option } from "effect";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";
import { nameBeforeRecorded } from "../agents/agent-sandbox-open.js";
import { AgentImage } from "../agents/coder-host/agent-image.js";
import { ownDriveOf, workspaceDrivesOf } from "../agents/drive-era.js";
import { agentSandboxPlacement } from "../agents/sandbox-placement.js";
import { releaseUnusedSandboxes } from "../agents/session-sandboxes.js";
import { startedTurnDriveBuilt, WorkspaceDriveBuilds } from "../agents/workspace-drive.js";
import { AUTH_DEPLOYMENT_ENVIRONMENT, DEPLOYMENT_ENVIRONMENT } from "../auth/auth-deployment.js";
import { fixtureAgentImage } from "../testing/agent-image-fake.js";
import { fixtureGitHubApp, overNoGitHub } from "../testing/github-app-fake.js";
import { MAINTENANCE_RECONCILE, VERCEL_RETENTION } from "./maintenance-bounds.js";
import {
  pruneSupersededVercelBaseSnapshots,
  pruneSupersededVercelSessionSnapshots,
  pruneUnusedVercelWorkspaceSeeds,
  reapOrphanedVercelDrives,
  reapVercelRetention,
} from "./vercel-retention.js";

const NOW = Date.UTC(2026, 11, 18, 12, 0, 0);

const HOUR_MS = Duration.toMillis(Duration.hours(1));

const DAY_MS = Duration.toMillis(Duration.days(1));

const PRODUCTION_CONFIG = {
  [AUTH_DEPLOYMENT_ENVIRONMENT.ENVIRONMENT]: DEPLOYMENT_ENVIRONMENT.PRODUCTION,
};

const PREVIEW_CONFIG = {
  [AUTH_DEPLOYMENT_ENVIRONMENT.ENVIRONMENT]: DEPLOYMENT_ENVIRONMENT.PREVIEW,
  [AUTH_DEPLOYMENT_ENVIRONMENT.DEPLOYMENT_HOST]: "vespin-preview.vercel.app",
};

const setAgentSession = (agentId: string, sessionId: string) =>
  Effect.gen(function* () {
    const [agent] = yield* Database.use((db) =>
      db
        .select({ conversationId: agentTable.conversationId })
        .from(agentTable)
        .where(eq(agentTable.id, agentId)),
    );

    if (agent === undefined) return;
    yield* Database.use((db) =>
      db
        .update(conversations)
        .set({ runtimeSessionId: sessionId })
        .where(eq(conversations.id, agent.conversationId)),
    );
  });

const archiveAgentRow = (agentId: string) =>
  Database.use((db) =>
    db
      .update(agentTable)
      .set(archivedOn(new Date(NOW)))
      .where(eq(agentTable.id, agentId)),
  );

const retentionServices = (
  deployment: Readonly<Record<string, string>>,
  deploymentDefault:
    | typeof SANDBOX_PROVIDER.INSTABOX
    | typeof SANDBOX_PROVIDER.VERCEL = SANDBOX_PROVIDER.INSTABOX,
) =>
  Effect.gen(function* () {
    const vercel = memorySandbox();
    const instabox = memorySandbox();
    const snapshots = memoryVercelSnapshots();

    const registry = yield* sandboxRegistry(
      [
        memorySandboxEntry(SANDBOX_PROVIDER.VERCEL, vercel, true),
        memorySandboxEntry(SANDBOX_PROVIDER.INSTABOX, instabox, true),
      ],
      { deploymentDefault, unextendedCap: Duration.hours(5) },
    );

    const layer = Layer.mergeAll(
      Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
      Layer.succeed(Database, yield* Database),
      Layer.succeed(SandboxRegistry, registry),
      snapshots.layer,
      ConfigProvider.layer(ConfigProvider.fromUnknown(deployment)),
    );

    return { vercel, snapshots, layer };
  });

const automaticSnapshot = (id: string, createdAt: number) => ({
  id,
  sourceSessionId: `sess_${id}`,
  status: VERCEL_SNAPSHOT_STATUS.CREATED,
  sizeBytes: 1,
  createdAt,
  creationMethod: VERCEL_SNAPSHOT_CREATION_METHOD.AUTOMATIC,
});

const idleDrive = (sandboxName: string) => ({
  name: ownDriveOf(sandboxName),
  currentSessionId: undefined,
  currentSandboxName: undefined,
  createdAt: NOW - 25 * HOUR_MS,
  updatedAt: NOW - 25 * HOUR_MS,
});

const seedBaseSnapshot = (
  provider: string,
  provisionHash: string,
  vcpus: number,
  snapshotId: string,
  readyAt: Date,
) =>
  Effect.gen(function* () {
    const key = { provider, namespace: "", provisionHash, vcpus };
    const claimedAt = new Date(readyAt.getTime() - 60_000);
    yield* claimBaseSnapshotBuild(key, claimedAt, new Date(claimedAt.getTime() - 60_000));
    yield* baseSnapshotBuilt(key, claimedAt, readyAt, snapshotId);
  });

it.layer(getTestDB())("Vercel drive and snapshot retention", (it) => {
  it.effect(
    "reaps orphaned preview drives past 48h and unreferenced prod drives past 24h, including released and Instabox-placed agents' old drives, while protecting attached, active, young, and unknown drives",
    () =>
      Effect.gen(function* () {
        const { snapshots, layer } = yield* retentionServices(PRODUCTION_CONFIG);
        const userId = yield* openAccount;
        const workspaceId = yield* openWorkspace(userId);

        const activeSessionAgent = yield* openAgentOnOwnTask(userId, workspaceId);
        const activeSession = `wrun_${randomUUID()}`;
        yield* setAgentSession(activeSessionAgent, activeSession);
        yield* Database.use((db) =>
          db.insert(agentSessionSandboxTable).values({
            sessionId: activeSession,
            agentId: activeSessionAgent,
            provider: SANDBOX_PROVIDER.VERCEL,
            namespace: "",
            instanceId: "agent-sandbox-active-session",
            recordedAt: new Date(NOW - 14 * DAY_MS),
          }),
        );

        const liveSandboxAgent = yield* openAgentOnOwnTask(userId, workspaceId);
        yield* recordAgentSandboxBooting(
          liveSandboxAgent,
          "agent-sandbox-live-row",
          new Date(NOW - 14 * DAY_MS),
        );

        const unrecordedAgent = yield* openAgentOnOwnTask(userId, workspaceId);
        const unrecordedSession = `wrun_${randomUUID()}`;
        yield* setAgentSession(unrecordedAgent, unrecordedSession);

        const archivedAgent = yield* openAgentOnOwnTask(userId, workspaceId);
        const archivedSession = `wrun_${randomUUID()}`;
        yield* setAgentSession(archivedAgent, archivedSession);
        yield* archiveAgentRow(archivedAgent);
        yield* Database.use((db) =>
          db.insert(agentSessionSandboxTable).values({
            sessionId: archivedSession,
            agentId: archivedAgent,
            provider: SANDBOX_PROVIDER.VERCEL,
            namespace: "",
            instanceId: "agent-sandbox-archived-old",
            recordedAt: new Date(NOW - 14 * DAY_MS),
          }),
        );

        const deletePendingAgent = yield* openAgentOnOwnTask(userId, workspaceId);
        yield* Database.use((db) =>
          db.insert(agentSandboxTable).values({
            sandboxName: "agent-sandbox-delete-pending-old",
            agentId: deletePendingAgent,
            usedAt: new Date(NOW - 14 * DAY_MS),
            deletePendingSince: new Date(NOW - 10 * DAY_MS),
          }),
        );

        const movedAgent = yield* openAgentOnOwnTask(userId, workspaceId);
        yield* Database.use((db) =>
          db
            .update(agentTable)
            .set({ sandboxProvider: SANDBOX_PROVIDER.INSTABOX })
            .where(eq(agentTable.id, movedAgent)),
        );
        yield* Database.use((db) =>
          db.insert(agentSandboxTable).values({
            sandboxName: "agent-sandbox-moved-to-instabox",
            agentId: movedAgent,
            usedAt: new Date(NOW - 3 * DAY_MS),
          }),
        );

        const releasedAgent = yield* openAgentOnOwnTask(userId, workspaceId);
        yield* Database.use((db) =>
          db.insert(agentSandboxTable).values({
            sandboxName: "agent-sandbox-released-old",
            agentId: releasedAgent,
            usedAt: new Date(NOW - 3 * DAY_MS),
            state: AGENT_SANDBOX_STATE.RELEASED,
          }),
        );

        const longPreviewSandbox = `pv1a2b3c-agent-sandbox-${"a".repeat(50)}`;
        const truncatedPreviewDrive = ownDriveOf(longPreviewSandbox);

        const keptDrives = [
          {
            name: ownDriveOf("agent-sandbox-attached-old"),
            currentSessionId: "sess_live",
            currentSandboxName: "agent-sandbox-attached-old",
            createdAt: NOW - 15 * DAY_MS,
            updatedAt: NOW - 15 * DAY_MS,
          },
          {
            name: "pvabcdef-agent-sandbox-attached-preview-drive",
            currentSessionId: undefined,
            currentSandboxName: "pvabcdef-agent-sandbox-attached-preview",
            createdAt: NOW - 5 * DAY_MS,
            updatedAt: NOW - 5 * DAY_MS,
          },
          {
            name: ownDriveOf("agent-sandbox-active-session"),
            currentSessionId: undefined,
            currentSandboxName: undefined,
            createdAt: NOW - 15 * DAY_MS,
            updatedAt: NOW - 15 * DAY_MS,
          },
          {
            name: ownDriveOf("agent-sandbox-live-row"),
            currentSessionId: undefined,
            currentSandboxName: undefined,
            createdAt: NOW - 15 * DAY_MS,
            updatedAt: NOW - 15 * DAY_MS,
          },
          {
            name: ownDriveOf(nameBeforeRecorded(unrecordedSession)),
            currentSessionId: undefined,
            currentSandboxName: undefined,
            createdAt: NOW - 15 * DAY_MS,
            updatedAt: NOW - 15 * DAY_MS,
          },
          {
            name: ownDriveOf("agent-sandbox-prod-young"),
            currentSessionId: undefined,
            currentSandboxName: undefined,
            createdAt: NOW - 23 * HOUR_MS,
            updatedAt: NOW - 23 * HOUR_MS,
          },
          {
            name: "pv123456-agent-sandbox-preview-young-drive",
            currentSessionId: undefined,
            currentSandboxName: undefined,
            createdAt: NOW - 47 * HOUR_MS,
            updatedAt: NOW - 47 * HOUR_MS,
          },
          {
            name: "unrelated-customer-volume",
            currentSessionId: undefined,
            currentSandboxName: undefined,
            createdAt: NOW - 30 * DAY_MS,
            updatedAt: NOW - 30 * DAY_MS,
          },
          {
            name: "pv123456-not-a-vespin-drive",
            currentSessionId: undefined,
            currentSandboxName: undefined,
            createdAt: NOW - 30 * DAY_MS,
            updatedAt: NOW - 30 * DAY_MS,
          },
        ];

        const [previewWorkspaceDrive] = workspaceDrivesOf("pv123456-", workspaceId, ["acme/relay"]);
        const [prodWorkspaceDrive] = workspaceDrivesOf("", workspaceId, ["acme/relay"]);

        expect(previewWorkspaceDrive).toBeDefined();
        expect(prodWorkspaceDrive).toBeDefined();

        if (previewWorkspaceDrive === undefined || prodWorkspaceDrive === undefined) return;

        const reapedDrives = [
          {
            name: "pv123456-agent-sandbox-stale-preview-drive",
            currentSessionId: undefined,
            currentSandboxName: undefined,
            createdAt: NOW - 49 * HOUR_MS,
            updatedAt: NOW - 49 * HOUR_MS,
          },
          {
            name: truncatedPreviewDrive,
            currentSessionId: undefined,
            currentSandboxName: undefined,
            createdAt: NOW - 72 * HOUR_MS,
            updatedAt: NOW - 72 * HOUR_MS,
          },
          {
            name: previewWorkspaceDrive,
            currentSessionId: undefined,
            currentSandboxName: undefined,
            createdAt: NOW - 72 * HOUR_MS,
            updatedAt: NOW - 72 * HOUR_MS,
          },
          {
            name: ownDriveOf("agent-sandbox-archived-old"),
            currentSessionId: undefined,
            currentSandboxName: undefined,
            createdAt: NOW - 8 * DAY_MS,
            updatedAt: NOW - 8 * DAY_MS,
          },
          {
            name: ownDriveOf("agent-sandbox-delete-pending-old"),
            currentSessionId: undefined,
            currentSandboxName: undefined,
            createdAt: NOW - 8 * DAY_MS,
            updatedAt: NOW - 8 * DAY_MS,
          },
          {
            name: ownDriveOf("agent-sandbox-forgotten-old"),
            currentSessionId: undefined,
            currentSandboxName: undefined,
            createdAt: NOW - 12 * DAY_MS,
            updatedAt: NOW - 12 * DAY_MS,
          },
          {
            name: ownDriveOf("agent-sandbox-moved-to-instabox"),
            currentSessionId: undefined,
            currentSandboxName: undefined,
            createdAt: NOW - 3 * DAY_MS,
            updatedAt: NOW - 3 * DAY_MS,
          },
          {
            name: ownDriveOf("agent-sandbox-released-old"),
            currentSessionId: undefined,
            currentSandboxName: undefined,
            createdAt: NOW - 3 * DAY_MS,
            updatedAt: NOW - 3 * DAY_MS,
          },
          {
            name: prodWorkspaceDrive,
            currentSessionId: undefined,
            currentSandboxName: undefined,
            createdAt: NOW - 12 * DAY_MS,
            updatedAt: NOW - 12 * DAY_MS,
          },
        ];

        snapshots.drives.push(...keptDrives, ...reapedDrives);

        const deleted = yield* reapOrphanedVercelDrives(NOW).pipe(Effect.provide(layer));

        expect(deleted).toBe(reapedDrives.length);
        expect(snapshots.deletedDrives.toSorted()).toEqual(
          reapedDrives.map((drive) => drive.name).toSorted(),
        );
        expect(snapshots.drives.map((drive) => drive.name).toSorted()).toEqual(
          keptDrives.map((drive) => drive.name).toSorted(),
        );
      }),
  );

  it.effect("refuses to reap Vercel drives outside production and bounds deletes per run", () =>
    Effect.gen(function* () {
      for (const deployment of [{}, PREVIEW_CONFIG]) {
        const { snapshots, layer } = yield* retentionServices(deployment);
        snapshots.drives.push({
          name: "pv123456-agent-sandbox-stale-drive",
          currentSessionId: undefined,
          currentSandboxName: undefined,
          createdAt: NOW - 10 * DAY_MS,
          updatedAt: NOW - 10 * DAY_MS,
        });

        const deleted = yield* reapOrphanedVercelDrives(NOW).pipe(Effect.provide(layer));

        expect(deleted).toBe(0);
        expect(snapshots.deletedDrives).toEqual([]);
      }

      const { snapshots, layer } = yield* retentionServices(PRODUCTION_CONFIG);
      const total = VERCEL_RETENTION.DRIVES_PER_RUN + 5;

      for (let index = 0; index < total; index += 1) {
        snapshots.drives.push({
          name: `pv123456-agent-sandbox-batch-${index}-drive`,
          currentSessionId: undefined,
          currentSandboxName: undefined,
          createdAt: NOW - (100 + index) * HOUR_MS,
          updatedAt: NOW - (100 + index) * HOUR_MS,
        });
      }

      const deleted = yield* reapOrphanedVercelDrives(NOW).pipe(Effect.provide(layer));

      expect(deleted).toBe(VERCEL_RETENTION.DRIVES_PER_RUN);
      expect(snapshots.drives).toHaveLength(5);
    }),
  );

  it.effect(
    "prunes unused Vercel workspace seeds for Instabox workspaces and expired Vercel seeds while protecting active Vercel seeds and Instabox seeds",
    () =>
      Effect.gen(function* () {
        const { snapshots, layer } = yield* retentionServices(
          PRODUCTION_CONFIG,
          SANDBOX_PROVIDER.INSTABOX,
        );

        const userId = yield* openAccount;
        const instaboxWorkspace = yield* openWorkspace(userId);
        const recentSwitchWorkspace = yield* openWorkspace(userId);
        const vercelWorkspace = yield* openWorkspace(userId);
        const expiredVercelWorkspace = yield* openWorkspace(userId);
        const referencedWorkspace = yield* openWorkspace(userId);

        yield* setWorkspaceSandboxProvider(vercelWorkspace, SANDBOX_PROVIDER.VERCEL, new Date(NOW));
        yield* setWorkspaceSandboxProvider(
          expiredVercelWorkspace,
          SANDBOX_PROVIDER.VERCEL,
          new Date(NOW),
        );

        const vercelHome = { provider: SANDBOX_PROVIDER.VERCEL, namespace: "" };
        const instaboxHome = { provider: SANDBOX_PROVIDER.INSTABOX, namespace: "" };

        yield* recordWorkspaceSeed(instaboxWorkspace, {
          ...vercelHome,
          baseSnapshotId: "snap_base_old",
          snapshotId: "snap_seed_instabox_ws_vercel",
          builtAt: new Date(NOW - 3 * DAY_MS),
        });
        yield* recordWorkspaceDriveRepositories(
          instaboxWorkspace,
          vercelHome,
          ["acme/relay"],
          new Date(NOW - 3 * DAY_MS),
        );
        yield* recordWorkspaceSeed(instaboxWorkspace, {
          ...instaboxHome,
          baseSnapshotId: "snap_instabox_base",
          snapshotId: "snap_seed_instabox_ws_instabox",
          builtAt: new Date(NOW - 3 * DAY_MS),
        });

        yield* recordWorkspaceSeed(recentSwitchWorkspace, {
          ...vercelHome,
          baseSnapshotId: "snap_base_old",
          snapshotId: "snap_seed_recent_switch",
          builtAt: new Date(NOW - 30 * 60_000),
        });

        yield* recordWorkspaceSeed(vercelWorkspace, {
          ...vercelHome,
          baseSnapshotId: "snap_base_current",
          snapshotId: "snap_seed_active_vercel",
          builtAt: new Date(NOW - 5 * DAY_MS),
        });

        yield* recordWorkspaceSeed(expiredVercelWorkspace, {
          ...vercelHome,
          baseSnapshotId: "snap_base_old",
          snapshotId: "snap_seed_expired_vercel",
          builtAt: new Date(NOW - 30 * DAY_MS),
        });

        yield* recordWorkspaceSeed(referencedWorkspace, {
          ...vercelHome,
          baseSnapshotId: "snap_base_old",
          snapshotId: "snap_seed_referenced",
          builtAt: new Date(NOW - 5 * DAY_MS),
        });
        const refAgent = yield* openAgentOnOwnTask(userId, referencedWorkspace);
        yield* Database.use((db) =>
          db
            .update(agentTable)
            .set({
              startedFrom: {
                agentId: refAgent,
                steps: 0,
                totalSteps: 0,
                snapshot: "snap_seed_referenced",
                snapshotProvider: SANDBOX_PROVIDER.VERCEL,
              },
            })
            .where(eq(agentTable.id, refAgent)),
        );

        const pruned = yield* pruneUnusedVercelWorkspaceSeeds(NOW).pipe(Effect.provide(layer));

        expect(pruned).toBe(2);
        expect(snapshots.deleted.toSorted()).toEqual([
          "snap_seed_expired_vercel",
          "snap_seed_instabox_ws_vercel",
        ]);
        expect(Option.isNone(yield* workspaceSeedOf(instaboxWorkspace, vercelHome))).toBe(true);
        expect(yield* workspaceDriveRepositories(instaboxWorkspace, vercelHome)).toEqual([
          "acme/relay",
        ]);
        expect(Option.isSome(yield* workspaceSeedOf(instaboxWorkspace, instaboxHome))).toBe(true);
        expect(Option.isSome(yield* workspaceSeedOf(recentSwitchWorkspace, vercelHome))).toBe(true);
        expect(Option.isSome(yield* workspaceSeedOf(vercelWorkspace, vercelHome))).toBe(true);
        expect(Option.isNone(yield* workspaceSeedOf(expiredVercelWorkspace, vercelHome))).toBe(
          true,
        );
        expect(Option.isSome(yield* workspaceSeedOf(referencedWorkspace, vercelHome))).toBe(true);
      }),
  );

  it.effect(
    "prunes superseded Vercel base snapshots while keeping the newest ready per vCPU tier, snapshots under 24h, and seed-referenced snapshots",
    () =>
      Effect.gen(function* () {
        const { snapshots, layer } = yield* retentionServices(PRODUCTION_CONFIG);
        const userId = yield* openAccount;
        const workspaceId = yield* openWorkspace(userId);
        yield* setWorkspaceSandboxProvider(workspaceId, SANDBOX_PROVIDER.VERCEL, new Date(NOW));

        const vercelHome = { provider: SANDBOX_PROVIDER.VERCEL, namespace: "" };

        yield* seedBaseSnapshot(
          SANDBOX_PROVIDER.VERCEL,
          "hash_2_oldest",
          2,
          "snap_base_2_oldest",
          new Date(NOW - 10 * DAY_MS),
        );
        yield* seedBaseSnapshot(
          SANDBOX_PROVIDER.VERCEL,
          "hash_2_seed_ref",
          2,
          "snap_base_2_seed_ref",
          new Date(NOW - 8 * DAY_MS),
        );
        yield* seedBaseSnapshot(
          SANDBOX_PROVIDER.VERCEL,
          "hash_2_young_superseded",
          2,
          "snap_base_2_young_superseded",
          new Date(NOW - 12 * HOUR_MS),
        );
        yield* seedBaseSnapshot(
          SANDBOX_PROVIDER.VERCEL,
          "hash_2_latest",
          2,
          "snap_base_2_latest",
          new Date(NOW - 2 * HOUR_MS),
        );

        yield* seedBaseSnapshot(
          SANDBOX_PROVIDER.VERCEL,
          "hash_4_oldest",
          4,
          "snap_base_4_oldest",
          new Date(NOW - 9 * DAY_MS),
        );
        yield* seedBaseSnapshot(
          SANDBOX_PROVIDER.VERCEL,
          "hash_4_latest",
          4,
          "snap_base_4_latest",
          new Date(NOW - 3 * DAY_MS),
        );

        yield* seedBaseSnapshot(
          SANDBOX_PROVIDER.INSTABOX,
          "hash_instabox_old",
          4,
          "snap_instabox_old",
          new Date(NOW - 10 * DAY_MS),
        );
        yield* seedBaseSnapshot(
          SANDBOX_PROVIDER.INSTABOX,
          "hash_instabox_new",
          4,
          "snap_instabox_new",
          new Date(NOW - 2 * DAY_MS),
        );

        yield* recordWorkspaceSeed(workspaceId, {
          ...vercelHome,
          baseSnapshotId: "snap_base_2_seed_ref",
          snapshotId: "snap_seed_using_base",
          builtAt: new Date(NOW - 2 * DAY_MS),
        });

        const pruned = yield* pruneSupersededVercelBaseSnapshots(NOW).pipe(Effect.provide(layer));

        expect(pruned).toBe(2);
        expect(snapshots.deleted.toSorted()).toEqual(["snap_base_2_oldest", "snap_base_4_oldest"]);

        const remainingVercel = yield* readyBaseSnapshotsIn(vercelHome);

        expect(remainingVercel.map((row) => row.snapshotId).toSorted()).toEqual([
          "snap_base_2_latest",
          "snap_base_2_seed_ref",
          "snap_base_2_young_superseded",
          "snap_base_4_latest",
        ]);

        const expiredBuild = yield* baseSnapshotBuildOf({
          provider: SANDBOX_PROVIDER.VERCEL,
          namespace: "",
          provisionHash: "hash_2_oldest",
          vcpus: 2,
        });

        expect(Option.map(expiredBuild, (build) => build.state)).toEqual(
          Option.some(BASE_SNAPSHOT_STATE.EXPIRED),
        );

        const remainingInstabox = yield* readyBaseSnapshotsIn({
          provider: SANDBOX_PROVIDER.INSTABOX,
          namespace: "",
        });

        expect(remainingInstabox).toHaveLength(2);
      }),
  );

  it.effect(
    "does not trigger a Vercel workspace seed build when a Vercel-placed agent starts a turn in an Instabox-default workspace",
    () =>
      Effect.gen(function* () {
        const { layer } = yield* retentionServices(PRODUCTION_CONFIG, SANDBOX_PROVIDER.INSTABOX);
        const userId = yield* openAccount;
        const workspaceId = yield* openWorkspace(userId);
        const agentId = yield* openAgentOnOwnTask(userId, workspaceId);

        yield* Database.use((db) =>
          db
            .update(agentTable)
            .set({ sandboxProvider: SANDBOX_PROVIDER.VERCEL, kind: AGENT_KIND.MANAGER })
            .where(eq(agentTable.id, agentId)),
        );

        const agent = yield* readAgent(userId, agentId);

        expect(Option.isSome(agent)).toBe(true);

        if (Option.isNone(agent)) return;

        const asked: string[] = [];

        const builds = Layer.succeed(WorkspaceDriveBuilds, {
          started: (id, provider) => Effect.sync(() => void asked.push(`${id}:${provider}`)),
        });

        yield* startedTurnDriveBuilt(agent.value).pipe(
          Effect.provide(
            Layer.mergeAll(
              layer,
              builds,
              Layer.succeed(AgentImage, fixtureAgentImage()),
              overNoGitHub(fixtureGitHubApp(undefined)),
              noNetwork,
            ),
          ),
        );

        expect(asked).toEqual([]);
      }),
  );

  it.effect(
    "prunes all but the newest automatic snapshot of a window of Vercel sandboxes per run, keeping manual, current, and recorded snapshots",
    () =>
      Effect.gen(function* () {
        const { snapshots, layer } = yield* retentionServices(PRODUCTION_CONFIG);
        const userId = yield* openAccount;
        const workspaceId = yield* openWorkspace(userId);
        const agentId = yield* openAgentOnOwnTask(userId, workspaceId);
        const legacy = `agent-sandbox-legacy-${randomUUID()}`;
        const recorded = `snap_recorded_${randomUUID()}`;

        yield* Database.use((db) =>
          db.insert(agentSessionSandboxTable).values({
            sessionId: `wrun_${randomUUID()}`,
            agentId,
            provider: SANDBOX_PROVIDER.VERCEL,
            namespace: "",
            instanceId: legacy,
            snapshotId: recorded,
            recordedAt: new Date(NOW - DAY_MS),
          }),
        );

        snapshots.sandboxes.push(
          { name: legacy, persistent: true, currentSnapshotId: "snap_current" },
          {
            name: "pv123456-agent-sandbox-preview",
            persistent: true,
            currentSnapshotId: undefined,
          },
        );
        snapshots.sandboxSnapshots.set(legacy, [
          automaticSnapshot("snap_old_1", NOW - 5 * DAY_MS),
          automaticSnapshot("snap_old_2", NOW - 4 * DAY_MS),
          automaticSnapshot("snap_current", NOW - 3 * DAY_MS),
          automaticSnapshot(recorded, NOW - 2 * DAY_MS),
          { ...automaticSnapshot("snap_manual", NOW - 6 * DAY_MS), creationMethod: "manual" },
          automaticSnapshot("snap_newest", NOW - DAY_MS),
        ]);
        snapshots.sandboxSnapshots.set("pv123456-agent-sandbox-preview", [
          automaticSnapshot("snap_preview_old", NOW - 5 * DAY_MS),
          automaticSnapshot("snap_preview_new", NOW - DAY_MS),
        ]);

        const pruned = yield* pruneSupersededVercelSessionSnapshots(NOW).pipe(
          Effect.provide(layer),
        );

        expect(pruned).toBe(2);
        expect(snapshots.deleted.toSorted()).toEqual(["snap_old_1", "snap_old_2"]);
      }),
  );

  it.effect("visits every Vercel sandbox across runs while listing a bounded window per run", () =>
    Effect.gen(function* () {
      const { snapshots, layer } = yield* retentionServices(PRODUCTION_CONFIG);
      const total = VERCEL_RETENTION.SESSION_SNAPSHOT_SANDBOXES_PER_RUN + 5;

      for (let index = 0; index < total; index += 1) {
        const name = `agent-sandbox-window-${String(index).padStart(2, "0")}`;
        snapshots.sandboxes.push({ name, persistent: true, currentSnapshotId: undefined });
        snapshots.sandboxSnapshots.set(name, [
          automaticSnapshot(`snap_${name}_old`, NOW - 2 * DAY_MS),
          automaticSnapshot(`snap_${name}_new`, NOW - DAY_MS),
        ]);
      }

      const first = yield* pruneSupersededVercelSessionSnapshots(NOW).pipe(Effect.provide(layer));

      const second = yield* pruneSupersededVercelSessionSnapshots(
        NOW + Duration.toMillis(MAINTENANCE_RECONCILE.PERIOD),
      ).pipe(Effect.provide(layer));

      expect(first).toBe(VERCEL_RETENTION.SESSION_SNAPSHOT_SANDBOXES_PER_RUN);
      expect(second).toBe(5);
      expect(snapshots.deleted.filter((id) => id.endsWith("_new"))).toEqual([]);
    }),
  );

  it.effect(
    "releases an unarchived agent's Vercel sandbox and drive idle past 24h so its next wake places it on the workspace's Instabox, and keeps one used within 24h",
    () =>
      Effect.gen(function* () {
        const { vercel, snapshots, layer } = yield* retentionServices(PRODUCTION_CONFIG);
        const userId = yield* openAccount;
        const workspaceId = yield* openWorkspace(userId);
        yield* setWorkspaceSandboxProvider(workspaceId, SANDBOX_PROVIDER.INSTABOX, new Date(NOW));

        const vercelAgent = (usedAt: number) =>
          Effect.gen(function* () {
            const agentId = yield* openAgentOnOwnTask(userId, workspaceId);
            const sessionId = `wrun_${randomUUID()}`;
            const sandboxName = `agent-sandbox-${randomUUID()}`;
            yield* setAgentSession(agentId, sessionId);
            yield* Database.use((db) =>
              db
                .update(agentTable)
                .set({ sandboxProvider: SANDBOX_PROVIDER.VERCEL })
                .where(eq(agentTable.id, agentId)),
            );
            yield* Database.use((db) =>
              db.insert(agentSessionSandboxTable).values({
                sessionId,
                agentId,
                provider: SANDBOX_PROVIDER.VERCEL,
                namespace: "",
                instanceId: sandboxName,
                recordedAt: new Date(NOW - 3 * DAY_MS),
              }),
            );
            yield* recordAgentSandboxOpen(agentId, {
              at: new Date(usedAt),
              writtenBefore: new Date(usedAt),
              sandboxName,
            });
            vercel.stand({ name: sandboxName });
            snapshots.drives.push(idleDrive(sandboxName));

            return { agentId, sessionId, sandboxName };
          });

        const idle = yield* vercelAgent(NOW - 25 * HOUR_MS);
        const active = yield* vercelAgent(NOW - 23 * HOUR_MS);

        yield* TestClock.setTime(NOW);
        yield* reapVercelRetention(NOW).pipe(Effect.provide(layer));
        yield* releaseUnusedSandboxes(NOW).pipe(Effect.provide(layer));
        yield* reapVercelRetention(NOW).pipe(Effect.provide(layer));

        const placementOf = (agentId: string) =>
          Effect.map(
            agentSandboxPlacement(agentId).pipe(Effect.provide(layer)),
            (placement) => placement.provider,
          );

        expect({
          idleStanding: vercel.state.sandboxes.has(idle.sandboxName),
          idleRecorded: Option.isSome(yield* sessionSandboxOf(idle.sessionId)),
          idleRelease: Option.map(yield* agentSandboxRelease(idle.sandboxName), (row) => row.state),
          idlePlacedOn: yield* placementOf(idle.agentId),
          activeStanding: vercel.state.sandboxes.has(active.sandboxName),
          activeRecorded: Option.isSome(yield* sessionSandboxOf(active.sessionId)),
          activePlacedOn: yield* placementOf(active.agentId),
          deletedDrives: snapshots.deletedDrives,
        }).toEqual({
          idleStanding: false,
          idleRecorded: false,
          idleRelease: Option.some(AGENT_SANDBOX_STATE.RELEASED),
          idlePlacedOn: SANDBOX_PROVIDER.INSTABOX,
          activeStanding: true,
          activeRecorded: true,
          activePlacedOn: SANDBOX_PROVIDER.VERCEL,
          deletedDrives: [ownDriveOf(idle.sandboxName)],
        });
      }),
  );
});
