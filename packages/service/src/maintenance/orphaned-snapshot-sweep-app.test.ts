import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { baseSnapshotBuilt, claimBaseSnapshotBuild } from "@repo/database/models/base-snapshots";
import { deferSnapshotRelease } from "@repo/database/models/sandbox-release-tombstones";
import { recordWorkspaceSeed } from "@repo/database/models/workspace-seeds";
import { agentTable } from "@repo/database/schemas/agent";
import { agentSessionSandboxTable } from "@repo/database/schemas/agent-session-sandbox";
import { getTestDB, openAccount, openAgentOnOwnTask, openWorkspace } from "@repo/database/testing";
import {
  guardedSandboxRegistry,
  SandboxRegistry,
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
import { expect } from "vitest";
import { deploymentSandboxNamespace } from "../agents/deployment-sandboxes.js";
import { AUTH_DEPLOYMENT_ENVIRONMENT, DEPLOYMENT_ENVIRONMENT } from "../auth/auth-deployment.js";
import { HostedEnvironment, type HostedEnvironmentValues } from "../environment.js";
import { MAINTENANCE_ORPHANED_SNAPSHOTS_PATH } from "./maintenance-bounds.js";
import { orphanedSnapshotSweepApp } from "./orphaned-snapshot-sweep-app.js";

const CRON_SECRET = "cron-secret-snapshots";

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
  voiceOpenAiApiKey: undefined,
  suggestionsOpenAiApiKey: undefined,
  previewApiKeys: {},
  onPreview: false,
};

const PRODUCTION = {
  [AUTH_DEPLOYMENT_ENVIRONMENT.ENVIRONMENT]: DEPLOYMENT_ENVIRONMENT.PRODUCTION,
};

const PREVIEW = {
  [AUTH_DEPLOYMENT_ENVIRONMENT.ENVIRONMENT]: DEPLOYMENT_ENVIRONMENT.PREVIEW,
  [AUTH_DEPLOYMENT_ENVIRONMENT.DEPLOYMENT_HOST]: "vespin-preview.vercel.app",
};

const PREVIEW_NAMESPACE = deploymentSandboxNamespace(PREVIEW) ?? "";

const decodeSweep = Schema.decodeUnknownSync(
  Schema.Struct({
    deleting: Schema.Boolean,
    sandboxes: Schema.Number,
    listed: Schema.Number,
    kept: Schema.Number,
    foreign: Schema.Number,
    superseded: Schema.Array(Schema.String),
    orphaned: Schema.Array(Schema.String),
    reclaimableBytes: Schema.Number,
    deleted: Schema.Number,
    deletedBytes: Schema.Number,
  }),
);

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

const sweepOver = (
  sandboxes: MemorySandbox,
  snapshots: MemoryVercelSnapshots,
  deployment: Record<string, string>,
  registryNamespace?: string,
) =>
  Effect.gen(function* () {
    const registryLayer =
      registryNamespace === undefined
        ? sandboxes.layer
        : Layer.succeed(
            SandboxRegistry,
            guardedSandboxRegistry(sandboxes.registry, registryNamespace, (sandbox) => sandbox),
          );

    const services = Layer.mergeAll(
      Layer.succeed(Clock.Clock, yield* Clock.Clock),
      Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
      Layer.succeed(Database, yield* Database),
      Layer.succeed(HostedEnvironment, ENVIRONMENT),
      ConfigProvider.layer(ConfigProvider.fromUnknown(deployment)),
      registryLayer,
      snapshots.layer,
    );

    const { handler, dispose } = HttpRouter.toWebHandler(
      orphanedSnapshotSweepApp().pipe(HttpRouter.provideRequest(services)),
      { disableLogger: true },
    );

    yield* Effect.addFinalizer(() => Effect.promise(() => dispose()));

    return (query: string, init?: { readonly method?: string; readonly token?: string }) =>
      Effect.promise(() =>
        handler(
          new Request(`https://app.test${MAINTENANCE_ORPHANED_SNAPSHOTS_PATH}${query}`, {
            method: init?.method ?? "POST",
            headers: { authorization: `Bearer ${init?.token ?? CRON_SECRET}` },
          }),
        ),
      );
  });

it.layer(getTestDB())("the orphaned and superseded Vercel snapshot sweep", (it) => {
  it.effect(
    "preserves every DB-referenced snapshot, newest automatic snapshot, currentSnapshotId, manual snapshots, recent orphans, and foreign preview snapshots; deletes only superseded and old orphaned automatic snapshots when asked",
    () =>
      Effect.gen(function* () {
        yield* TestClock.setTime(NOW);
        const userId = yield* openAccount;
        const workspaceId = yield* openWorkspace(userId);
        const agentId = yield* openAgentOnOwnTask(userId, workspaceId);
        const forkAgentId = yield* openAgentOnOwnTask(userId, workspaceId);

        const baseKey = {
          provider: SANDBOX_PROVIDER.VERCEL,
          namespace: "",
          provisionHash: "hash-base",
          vcpus: 2,
        };

        yield* claimBaseSnapshotBuild(baseKey, AT, AT);
        yield* baseSnapshotBuilt(baseKey, AT, AT, "snap_base_ref");

        yield* recordWorkspaceSeed(workspaceId, {
          provider: SANDBOX_PROVIDER.VERCEL,
          namespace: "",
          baseSnapshotId: "snap_seed_base_ref",
          snapshotId: "snap_seed_ref",
          builtAt: AT,
        });

        yield* Database.use((db) =>
          db.insert(agentSessionSandboxTable).values({
            sessionId: `wrun_${randomUUID()}`,
            agentId,
            provider: SANDBOX_PROVIDER.VERCEL,
            namespace: "",
            instanceId: "agent-sandbox-live",
            snapshotId: "snap_session_ref",
            takingSnapshotId: "snap_taking_ref",
            takingSource: "sess_taking_unresolved",
            recordedAt: AT,
          }),
        );

        yield* deferSnapshotRelease({
          provider: SANDBOX_PROVIDER.VERCEL,
          namespace: "",
          snapshotId: "snap_tombstone_ref",
          dueAt: new Date(NOW + HOUR_MS),
        });

        yield* Database.use((db) =>
          db
            .update(agentTable)
            .set({
              startedFrom: {
                agentId,
                steps: 1,
                totalSteps: 1,
                snapshot: "snap_fork_ref",
                snapshotProvider: SANDBOX_PROVIDER.VERCEL,
              },
            })
            .where(eq(agentTable.id, forkAgentId)),
        );

        const snapshots = memoryVercelSnapshots();
        snapshots.sandboxes.push(
          {
            name: "agent-sandbox-live",
            persistent: true,
            currentSnapshotId: "snap_live_current",
          },
          {
            name: "agent-sandbox-missing-list",
            persistent: true,
            currentSnapshotId: "snap_current_only_in_project",
          },
          {
            name: `${PREVIEW_NAMESPACE}agent-sandbox-preview`,
            persistent: true,
            currentSnapshotId: "snap_preview_current",
          },
        );

        snapshots.sandboxSnapshots.set("agent-sandbox-live", [
          snap("snap_live_newest", { createdAt: NOW - 10_000, sizeBytes: 500 }),
          snap("snap_live_current", { createdAt: NOW - 20_000, sizeBytes: 500 }),
          snap("snap_live_manual", {
            createdAt: NOW - 30_000,
            creationMethod: "manual",
            sizeBytes: 500,
          }),
          snap("snap_live_superseded_1", { createdAt: NOW - 40_000, sizeBytes: 2_000 }),
          snap("snap_live_superseded_2", { createdAt: NOW - 50_000, sizeBytes: 3_000 }),
          snap("snap_live_failed", {
            createdAt: NOW - 60_000,
            status: VERCEL_SNAPSHOT_STATUS.FAILED,
            sizeBytes: 9_999,
          }),
          snap("snap_live_deleted", {
            createdAt: NOW - 70_000,
            status: VERCEL_SNAPSHOT_STATUS.DELETED,
            sizeBytes: 9_999,
          }),
          snap("snap_session_ref", { createdAt: NOW - 80_000, sizeBytes: 500 }),
          snap("snap_taking_ref", { createdAt: NOW - 90_000, sizeBytes: 500 }),
          snap("snap_taking_source_ref", {
            createdAt: NOW - 95_000,
            sourceSessionId: "sess_taking_unresolved",
            sizeBytes: 500,
          }),
          snap("snap_fork_ref", { createdAt: NOW - 100_000, sizeBytes: 500 }),
        ]);

        snapshots.sandboxSnapshots.set(`${PREVIEW_NAMESPACE}agent-sandbox-preview`, [
          snap("snap_preview_current", { createdAt: NOW - 10_000, sizeBytes: 500 }),
          snap("snap_preview_older_auto", { createdAt: NOW - 3 * HOUR_MS, sizeBytes: 4_000 }),
        ]);

        snapshots.projectSnapshots.push(
          snap("snap_base_ref", { createdAt: NOW - 5 * HOUR_MS, sizeBytes: 500 }),
          snap("snap_seed_ref", { createdAt: NOW - 5 * HOUR_MS, sizeBytes: 500 }),
          snap("snap_seed_base_ref", { createdAt: NOW - 5 * HOUR_MS, sizeBytes: 500 }),
          snap("snap_tombstone_ref", { createdAt: NOW - 5 * HOUR_MS, sizeBytes: 500 }),
          snap("snap_current_only_in_project", { createdAt: NOW - 5 * HOUR_MS, sizeBytes: 500 }),
          snap("snap_orphan_manual", {
            createdAt: NOW - 5 * HOUR_MS,
            creationMethod: undefined,
            sizeBytes: 500,
          }),
          snap("snap_orphan_recent_auto", {
            createdAt: NOW - 10 * 60 * 1000,
            sizeBytes: 500,
          }),
          snap("snap_orphan_old_auto", {
            createdAt: NOW - 3 * HOUR_MS,
            sizeBytes: 7_000,
          }),
        );

        const sandboxes = memorySandbox();
        const sweep = yield* sweepOver(sandboxes, snapshots, PRODUCTION);

        const swept = (query: string) =>
          Effect.flatMap(sweep(query), (response) =>
            Effect.promise(async () => decodeSweep(await response.json())),
          );

        const dry = yield* swept("");

        expect(dry).toEqual({
          deleting: false,
          sandboxes: 2,
          listed: 19,
          kept: 14,
          foreign: 2,
          superseded: ["snap_live_superseded_1", "snap_live_superseded_2"],
          orphaned: ["snap_orphan_old_auto"],
          reclaimableBytes: 12_000,
          deleted: 0,
          deletedBytes: 0,
        });
        expect(snapshots.deleted).toEqual([]);

        const partial = yield* swept("?delete=true&limit=2");

        expect(partial.deleting).toBe(true);
        expect(partial.deleted).toBe(2);
        expect(partial.deletedBytes).toBe(5_000);
        expect(snapshots.deleted.toSorted()).toEqual([
          "snap_live_superseded_1",
          "snap_live_superseded_2",
        ]);

        const rest = yield* swept("?delete=true");

        expect(rest.deleted).toBe(1);
        expect(rest.deletedBytes).toBe(7_000);
        expect(snapshots.deleted.toSorted()).toEqual([
          "snap_live_superseded_1",
          "snap_live_superseded_2",
          "snap_orphan_old_auto",
        ]);
      }).pipe(Effect.scoped),
  );

  it.effect(
    "on a Preview deployment sweeps only its own namespace's live sandboxes and ignores production and project-wide unattributed snapshots",
    () =>
      Effect.gen(function* () {
        yield* TestClock.setTime(NOW);
        const sandboxes = memorySandbox();
        const snapshots = memoryVercelSnapshots();

        snapshots.sandboxes.push(
          {
            name: "agent-sandbox-prod",
            persistent: true,
            currentSnapshotId: "snap_prod_new",
          },
          {
            name: `${PREVIEW_NAMESPACE}agent-sandbox-mine`,
            persistent: true,
            currentSnapshotId: "snap_prev_new",
          },
        );

        snapshots.sandboxSnapshots.set("agent-sandbox-prod", [
          snap("snap_prod_new", { createdAt: NOW - 10_000 }),
          snap("snap_prod_old", { createdAt: NOW - 3 * HOUR_MS }),
        ]);

        snapshots.sandboxSnapshots.set(`${PREVIEW_NAMESPACE}agent-sandbox-mine`, [
          snap("snap_prev_new", { createdAt: NOW - 10_000, sizeBytes: 1_000 }),
          snap("snap_prev_old", { createdAt: NOW - 3 * HOUR_MS, sizeBytes: 2_500 }),
        ]);

        snapshots.projectSnapshots.push(
          snap("snap_unattributed_old", { createdAt: NOW - 5 * HOUR_MS, sizeBytes: 9_000 }),
        );

        const sweep = yield* sweepOver(sandboxes, snapshots, PREVIEW, PREVIEW_NAMESPACE);
        const response = yield* sweep("?delete=true");
        const body = yield* Effect.promise(async () => decodeSweep(await response.json()));

        expect(response.status).toBe(200);
        expect(body.sandboxes).toBe(1);
        expect(body.superseded).toEqual(["snap_prev_old"]);
        expect(body.orphaned).toEqual([]);
        expect(body.deleted).toBe(1);
        expect(body.deletedBytes).toBe(2_500);
        expect(snapshots.deleted).toEqual(["snap_prev_old"]);
      }).pipe(Effect.scoped),
  );

  it.effect.each([
    { name: "a deployment that names no environment", deployment: {} },
    {
      name: "a Preview whose sandboxes are not under its own namespace",
      deployment: PREVIEW,
    },
  ])("on $name refuses to sweep and deletes nothing", ({ deployment }) =>
    Effect.gen(function* () {
      const sandboxes = memorySandbox();
      const snapshots = memoryVercelSnapshots();
      snapshots.projectSnapshots.push(snap("snap_orphan_old", { createdAt: NOW - 3 * HOUR_MS }));

      const refused = yield* (yield* sweepOver(sandboxes, snapshots, deployment))("?delete=true");

      expect(refused.status).toBe(503);
      expect(snapshots.deleted).toEqual([]);
    }).pipe(Effect.scoped),
  );

  it.effect("rejects non-POST requests, invalid bearer tokens, and malformed limits", () =>
    Effect.gen(function* () {
      const sandboxes = memorySandbox();
      const snapshots = memoryVercelSnapshots();
      snapshots.projectSnapshots.push(snap("snap_orphan_old", { createdAt: NOW - 3 * HOUR_MS }));
      const sweep = yield* sweepOver(sandboxes, snapshots, PRODUCTION);

      const wrongMethod = yield* sweep("", { method: "GET" });
      const wrongToken = yield* sweep("", { token: "wrong-secret" });
      const badLimitText = yield* sweep("?delete=true&limit=25x");
      const badLimitZero = yield* sweep("?delete=true&limit=0");
      const badLimitEmpty = yield* sweep("?delete=true&limit=");

      expect(wrongMethod.status).toBe(405);
      expect(wrongToken.status).toBe(401);
      expect(badLimitText.status).toBe(400);
      expect(badLimitZero.status).toBe(400);
      expect(badLimitEmpty.status).toBe(400);
      expect(snapshots.deleted).toEqual([]);
    }).pipe(Effect.scoped),
  );
});
