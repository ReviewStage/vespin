import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { agentTable } from "@repo/database/schemas/agent";
import { agentSessionSandboxTable } from "@repo/database/schemas/agent-session-sandbox";
import { conversations } from "@repo/database/schemas/storage";
import { getTestDB, openAccount, openAgentOnOwnTask, openWorkspace } from "@repo/database/testing";
import {
  VERCEL_SNAPSHOT_CREATION_METHOD,
  VERCEL_SNAPSHOT_STATUS,
  type VercelListedSnapshot,
} from "@repo/sandbox";
import {
  type MemorySandbox,
  type MemoryVercelSnapshots,
  memorySandbox,
  memoryVercelSnapshots,
} from "@repo/sandbox/testing";
import { SANDBOX_PROVIDER } from "@repo/wire";
import { eq } from "drizzle-orm";
import { Clock, ConfigProvider, Effect, Layer, Redacted, Schema } from "effect";
import { HttpRouter } from "effect/http";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";
import { nameBeforeRecorded } from "../agents/agent-sandbox-open.js";
import { ownDriveOf } from "../agents/drive-era.js";
import { AUTH_DEPLOYMENT_ENVIRONMENT, DEPLOYMENT_ENVIRONMENT } from "../auth/auth-deployment.js";
import { HostedEnvironment, type HostedEnvironmentValues } from "../environment.js";
import { MAINTENANCE_VERCEL_ORPHANS_PATH, VERCEL_ORPHAN_SWEEP } from "./maintenance-bounds.js";
import { vercelOrphanSweepApp } from "./vercel-orphan-sweep-app.js";

const CRON_SECRET = "cron-secret-vercel-orphans";

const NOW = Date.UTC(2026, 11, 15, 12, 0, 0);

const HOUR_MS = 60 * 60 * 1000;

const AT = new Date(NOW);

const ENVIRONMENT: HostedEnvironmentValues = {
  posthogPersonalApiKey: undefined,
  posthogProjectId: undefined,
  posthogApiHost: undefined,
  posthogProjectApiKey: undefined,
  posthogIngestHost: undefined,
  cronSecret: Redacted.make(CRON_SECRET),
  githubWebhookSecret: undefined,
  providerKeyEncryptionKeys: undefined,
  titleAnthropicApiKey: undefined,
  previewApiKeys: {},
};

const PRODUCTION = {
  [AUTH_DEPLOYMENT_ENVIRONMENT.ENVIRONMENT]: DEPLOYMENT_ENVIRONMENT.PRODUCTION,
};

const StepSwept = Schema.Struct({ reclaimable: Schema.Number, deleted: Schema.Number });

const decodeRun = Schema.decodeUnknownSync(
  Schema.Union([
    Schema.Struct({ snapshots: StepSwept, drives: StepSwept }),
    Schema.Struct({ skipped: Schema.Literal(true) }),
  ]),
);

const BEYOND_ONE_RUN = 10;

function snap(id: string, overrides: Partial<VercelListedSnapshot> = {}): VercelListedSnapshot {
  return {
    id,
    sourceSessionId: `sess_${id}`,
    status: VERCEL_SNAPSHOT_STATUS.CREATED,
    sizeBytes: 1_000,
    createdAt: NOW - 2 * HOUR_MS,
    creationMethod: VERCEL_SNAPSHOT_CREATION_METHOD.AUTOMATIC,
    ...overrides,
  };
}

const runOver = (
  sandboxes: MemorySandbox,
  snapshots: MemoryVercelSnapshots,
  deployment: Record<string, string>,
) =>
  Effect.gen(function* () {
    const services = Layer.mergeAll(
      Layer.succeed(Clock.Clock, yield* Clock.Clock),
      Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
      Layer.succeed(Database, yield* Database),
      Layer.succeed(HostedEnvironment, ENVIRONMENT),
      ConfigProvider.layer(ConfigProvider.fromUnknown(deployment)),
      sandboxes.layer,
      snapshots.layer,
    );

    const { handler, dispose } = HttpRouter.toWebHandler(
      vercelOrphanSweepApp().pipe(HttpRouter.provideRequest(services)),
      { disableLogger: true },
    );

    yield* Effect.addFinalizer(() => Effect.promise(() => dispose()));

    return Effect.promise(async () => {
      const response = await handler(
        new Request(`https://app.test${MAINTENANCE_VERCEL_ORPHANS_PATH}`, {
          headers: { authorization: `Bearer ${CRON_SECRET}` },
        }),
      );

      expect(response.status).toBe(200);

      return decodeRun(await response.json());
    });
  });

const unrecordedActiveSession = Effect.gen(function* () {
  const userId = yield* openAccount;
  const workspaceId = yield* openWorkspace(userId);
  const agentId = yield* openAgentOnOwnTask(userId, workspaceId);
  const sessionId = `wrun_${randomUUID()}`;

  const [agent] = yield* Database.use((db) =>
    db
      .select({ conversationId: agentTable.conversationId })
      .from(agentTable)
      .where(eq(agentTable.id, agentId)),
  );

  if (agent !== undefined) {
    yield* Database.use((db) =>
      db
        .update(conversations)
        .set({ runtimeSessionId: sessionId })
        .where(eq(conversations.id, agent.conversationId)),
    );
  }

  return { agentId, sessionId };
});

it.layer(getTestDB())("the scheduled Vercel orphan sweep", (it) => {
  it.effect(
    "deletes at most one run's batch of superseded snapshots and orphaned drives per call, drains the rest on the next, and never touches a protected snapshot, a project-wide snapshot no listed sandbox owns, or a standing drive",
    () =>
      Effect.gen(function* () {
        yield* TestClock.setTime(NOW);
        const active = yield* unrecordedActiveSession;

        yield* Database.use((db) =>
          db.insert(agentSessionSandboxTable).values({
            sessionId: `wrun_${randomUUID()}`,
            agentId: active.agentId,
            provider: SANDBOX_PROVIDER.VERCEL,
            namespace: "",
            instanceId: "agent-sandbox-referenced",
            snapshotId: "snap_session_ref",
            recordedAt: AT,
          }),
        );

        const snapshots = memoryVercelSnapshots();
        snapshots.sandboxes.push({
          name: "agent-sandbox-live",
          persistent: true,
          currentSnapshotId: "snap_current",
        });

        const superseded = Array.from(
          { length: VERCEL_ORPHAN_SWEEP.SNAPSHOTS_PER_RUN + BEYOND_ONE_RUN },
          (_, index) => `snap_superseded_${index}`,
        );

        const protectedSnapshots = [
          "snap_newest",
          "snap_current",
          "snap_manual",
          "snap_session_ref",
        ];

        snapshots.sandboxSnapshots.set("agent-sandbox-live", [
          snap("snap_newest", { createdAt: NOW - 10_000 }),
          snap("snap_current", { createdAt: NOW - 20_000 }),
          snap("snap_manual", { createdAt: NOW - 30_000, creationMethod: "manual" }),
          snap("snap_session_ref", { createdAt: NOW - 40_000 }),
          ...superseded.map((id, index) => snap(id, { createdAt: NOW - HOUR_MS - index })),
        ]);

        const standingDrive = ownDriveOf(nameBeforeRecorded(active.sessionId));
        const unknownVolume = "someone-elses-volume";

        const orphanedDrives = Array.from(
          { length: VERCEL_ORPHAN_SWEEP.DRIVES_PER_RUN + BEYOND_ONE_RUN },
          (_, index) => ownDriveOf(`agent-sandbox-forgotten-${index}`),
        );

        const sandboxes = memorySandbox();

        for (const drive of [standingDrive, unknownVolume, ...orphanedDrives]) {
          sandboxes.state.volumes.add(drive);
        }

        snapshots.projectSnapshots.push(
          snap("snap_unattributed_old", { createdAt: NOW - 5 * HOUR_MS }),
        );

        const run = yield* runOver(sandboxes, snapshots, PRODUCTION);

        expect(yield* run).toEqual({
          snapshots: {
            reclaimable: superseded.length,
            deleted: VERCEL_ORPHAN_SWEEP.SNAPSHOTS_PER_RUN,
          },
          drives: {
            reclaimable: orphanedDrives.length,
            deleted: VERCEL_ORPHAN_SWEEP.DRIVES_PER_RUN,
          },
        });
        expect(snapshots.deleted).toHaveLength(VERCEL_ORPHAN_SWEEP.SNAPSHOTS_PER_RUN);
        expect(sandboxes.state.deletedVolumes).toHaveLength(VERCEL_ORPHAN_SWEEP.DRIVES_PER_RUN);

        expect(yield* run).toEqual({
          snapshots: { reclaimable: BEYOND_ONE_RUN, deleted: BEYOND_ONE_RUN },
          drives: { reclaimable: BEYOND_ONE_RUN, deleted: BEYOND_ONE_RUN },
        });

        expect(yield* run).toEqual({
          snapshots: { reclaimable: 0, deleted: 0 },
          drives: { reclaimable: 0, deleted: 0 },
        });

        expect(snapshots.deleted.toSorted()).toEqual(superseded.toSorted());
        expect(snapshots.projectSnapshots.map((each) => each.id)).toEqual([
          "snap_unattributed_old",
        ]);
        expect(
          (snapshots.sandboxSnapshots.get("agent-sandbox-live") ?? []).map((each) => each.id),
        ).toEqual(protectedSnapshots);
        expect(sandboxes.state.deletedVolumes.toSorted()).toEqual(orphanedDrives.toSorted());
        expect([...sandboxes.state.volumes].toSorted()).toEqual(
          [standingDrive, unknownVolume].toSorted(),
        );
      }).pipe(Effect.scoped),
  );

  it.effect.each([
    { name: "a deployment that names no environment", deployment: {} },
    {
      name: "a Preview whose sandboxes are not under its own namespace",
      deployment: {
        [AUTH_DEPLOYMENT_ENVIRONMENT.ENVIRONMENT]: DEPLOYMENT_ENVIRONMENT.PREVIEW,
        [AUTH_DEPLOYMENT_ENVIRONMENT.DEPLOYMENT_HOST]: "vespin-preview.vercel.app",
      },
    },
  ])("on $name skips the run and deletes no snapshot and no drive", ({ deployment }) =>
    Effect.gen(function* () {
      yield* TestClock.setTime(NOW);
      const snapshots = memoryVercelSnapshots();
      snapshots.projectSnapshots.push(snap("snap_orphan_old", { createdAt: NOW - 3 * HOUR_MS }));
      const sandboxes = memorySandbox();
      sandboxes.state.volumes.add(ownDriveOf("agent-sandbox-forgotten"));

      expect(yield* yield* runOver(sandboxes, snapshots, deployment)).toEqual({ skipped: true });
      expect(snapshots.deleted).toEqual([]);
      expect(sandboxes.state.deletedVolumes).toEqual([]);
    }).pipe(Effect.scoped),
  );
});
