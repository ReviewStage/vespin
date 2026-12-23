import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { recordAgentSandboxBooting } from "@repo/database/models/agent-sandboxes";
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
import { type MemorySandbox, memorySandbox } from "@repo/sandbox/testing";
import { SANDBOX_PROVIDER } from "@repo/wire";
import { eq } from "drizzle-orm";
import { ConfigProvider, Effect, Layer, Redacted, Schema } from "effect";
import { HttpRouter } from "effect/http";
import { SqlClient } from "effect/sql";
import { nameBeforeRecorded } from "../agents/agent-sandbox-open.js";
import { ownDriveOf, workspaceDrivesOf } from "../agents/drive-era.js";
import { AUTH_DEPLOYMENT_ENVIRONMENT, DEPLOYMENT_ENVIRONMENT } from "../auth/auth-deployment.js";
import { HostedEnvironment, type HostedEnvironmentValues } from "../environment.js";
import { MAINTENANCE_ORPHANED_DRIVES_PATH } from "./maintenance-bounds.js";
import { orphanedDriveSweepApp } from "./orphaned-drive-sweep-app.js";

const CRON_SECRET = "cron-secret-1";

const AT = new Date("2026-12-09T12:00:00Z");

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

const decodeSweep = Schema.decodeUnknownSync(
  Schema.Struct({
    kept: Schema.Number,
    orphaned: Schema.Array(Schema.String),
    unknown: Schema.Array(Schema.String),
    deleted: Schema.Number,
  }),
);

const setAgentSession = (agentId: string, sessionId: string) =>
  Effect.gen(function* () {
    const [agent] = yield* Database.use((db) =>
      db
        .select({ conversationId: agentTable.conversationId })
        .from(agentTable)
        .where(eq(agentTable.id, agentId)),
    );

    expect(agent).toBeDefined();

    if (agent === undefined) return;
    yield* Database.use((db) =>
      db
        .update(conversations)
        .set({ runtimeSessionId: sessionId })
        .where(eq(conversations.id, agent.conversationId)),
    );
  });

const archiveAgentRow = (agentId: string) =>
  Database.use((db) => db.update(agentTable).set(archivedOn(AT)).where(eq(agentTable.id, agentId)));

const sweepOver = (sandboxes: MemorySandbox, deployment: Record<string, string>) =>
  Effect.gen(function* () {
    const services = Layer.mergeAll(
      Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
      Layer.succeed(Database, yield* Database),
      Layer.succeed(HostedEnvironment, ENVIRONMENT),
      ConfigProvider.layer(ConfigProvider.fromUnknown(deployment)),
      sandboxes.layer,
    );

    const { handler, dispose } = HttpRouter.toWebHandler(
      orphanedDriveSweepApp().pipe(HttpRouter.provideRequest(services)),
      { disableLogger: true },
    );

    yield* Effect.addFinalizer(() => Effect.promise(() => dispose()));

    return (query: string) =>
      Effect.promise(() =>
        handler(
          new Request(`https://app.test${MAINTENANCE_ORPHANED_DRIVES_PATH}${query}`, {
            method: "POST",
            headers: { authorization: `Bearer ${CRON_SECRET}` },
          }),
        ),
      );
  });

const PRODUCTION = {
  [AUTH_DEPLOYMENT_ENVIRONMENT.ENVIRONMENT]: DEPLOYMENT_ENVIRONMENT.PRODUCTION,
};

it.layer(getTestDB())("the one-off sweep of orphaned drives", (it) => {
  it.effect(
    "keeps only drives of active unmigrated Vercel sandboxes, deletes orphaned drive-era drives only when asked to, and leaves unknown volumes untouched",
    () =>
      Effect.gen(function* () {
        const userId = yield* openAccount;
        const workspaceId = yield* openWorkspace(userId);

        const activeUnmigratedAgent = yield* openAgentOnOwnTask(userId, workspaceId);
        const activeUnmigratedSession = `wrun_${randomUUID()}`;
        yield* setAgentSession(activeUnmigratedAgent, activeUnmigratedSession);
        yield* Database.use((db) =>
          db.insert(agentSessionSandboxTable).values({
            sessionId: activeUnmigratedSession,
            agentId: activeUnmigratedAgent,
            provider: SANDBOX_PROVIDER.VERCEL,
            namespace: "",
            instanceId: "agent-sandbox-active-unmigrated",
            recordedAt: AT,
          }),
        );

        const activeStoppedAgent = yield* openAgentOnOwnTask(userId, workspaceId);
        const activeStoppedSession = `wrun_${randomUUID()}`;
        yield* setAgentSession(activeStoppedAgent, activeStoppedSession);
        yield* Database.use((db) =>
          db.insert(agentSessionSandboxTable).values({
            sessionId: activeStoppedSession,
            agentId: activeStoppedAgent,
            provider: SANDBOX_PROVIDER.VERCEL,
            namespace: "",
            instanceId: "agent-sandbox-active-stopped",
            recordedAt: AT,
          }),
        );
        yield* Database.use((db) =>
          db.insert(agentSandboxTable).values({
            sandboxName: "agent-sandbox-active-stopped",
            agentId: activeStoppedAgent,
            usedAt: AT,
            state: AGENT_SANDBOX_STATE.RELEASED,
          }),
        );

        yield* recordAgentSandboxBooting(activeUnmigratedAgent, "agent-sandbox-booting", AT);

        const unrecordedActiveAgent = yield* openAgentOnOwnTask(userId, workspaceId);
        const unrecordedActiveSession = `wrun_${randomUUID()}`;
        yield* setAgentSession(unrecordedActiveAgent, unrecordedActiveSession);

        const migratedAgent = yield* openAgentOnOwnTask(userId, workspaceId);
        const migratedSession = `wrun_${randomUUID()}`;
        yield* setAgentSession(migratedAgent, migratedSession);
        yield* Database.use((db) =>
          db.insert(agentSessionSandboxTable).values({
            sessionId: migratedSession,
            agentId: migratedAgent,
            provider: SANDBOX_PROVIDER.VERCEL,
            namespace: "",
            instanceId: "agent-sandbox-migrated",
            snapshotId: "snap_migrated_1",
            snapshotAt: AT,
            recordedAt: AT,
          }),
        );

        yield* Database.use((db) =>
          db.insert(agentSessionSandboxTable).values({
            sessionId: `wrun_${randomUUID()}`,
            agentId: activeUnmigratedAgent,
            provider: SANDBOX_PROVIDER.VERCEL,
            namespace: "",
            instanceId: "agent-sandbox-stale-session",
            recordedAt: AT,
          }),
        );

        yield* Database.use((db) =>
          db.insert(agentSandboxTable).values({
            sandboxName: "agent-sandbox-replaced",
            agentId: activeUnmigratedAgent,
            usedAt: AT,
          }),
        );

        const deletePendingAgent = yield* openAgentOnOwnTask(userId, workspaceId);
        const deletePendingSession = `wrun_${randomUUID()}`;
        yield* setAgentSession(deletePendingAgent, deletePendingSession);
        yield* Database.use((db) =>
          db.insert(agentSessionSandboxTable).values({
            sessionId: deletePendingSession,
            agentId: deletePendingAgent,
            provider: SANDBOX_PROVIDER.VERCEL,
            namespace: "",
            instanceId: "agent-sandbox-delete-pending",
            recordedAt: AT,
          }),
        );
        yield* Database.use((db) =>
          db.insert(agentSandboxTable).values({
            sandboxName: "agent-sandbox-delete-pending",
            agentId: deletePendingAgent,
            usedAt: AT,
            deletePendingSince: AT,
          }),
        );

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
            instanceId: "agent-sandbox-archived",
            recordedAt: AT,
          }),
        );

        const archivedUnrecordedAgent = yield* openAgentOnOwnTask(userId, workspaceId);
        const archivedUnrecordedSession = `wrun_${randomUUID()}`;
        yield* setAgentSession(archivedUnrecordedAgent, archivedUnrecordedSession);
        yield* archiveAgentRow(archivedUnrecordedAgent);

        const otherProviderAgent = yield* openAgentOnOwnTask(userId, workspaceId);
        const otherProviderSession = `wrun_${randomUUID()}`;
        yield* setAgentSession(otherProviderAgent, otherProviderSession);
        yield* Database.use((db) =>
          db.insert(agentSessionSandboxTable).values({
            sessionId: otherProviderSession,
            agentId: otherProviderAgent,
            provider: SANDBOX_PROVIDER.HOST,
            namespace: "",
            instanceId: "agent-sandbox-other-provider",
            recordedAt: AT,
          }),
        );

        const goneWorkspaceId = randomUUID();

        const standing = [
          ownDriveOf("agent-sandbox-active-unmigrated"),
          ownDriveOf("agent-sandbox-active-stopped"),
          ownDriveOf("agent-sandbox-booting"),
          ownDriveOf(nameBeforeRecorded(unrecordedActiveSession)),
        ];

        const orphaned = [
          ...workspaceDrivesOf("", workspaceId, ["acme/relay"]),
          ...workspaceDrivesOf("", goneWorkspaceId, ["acme/relay"]),
          ownDriveOf("agent-sandbox-migrated"),
          ownDriveOf(nameBeforeRecorded(migratedSession)),
          ownDriveOf("agent-sandbox-stale-session"),
          ownDriveOf("agent-sandbox-replaced"),
          ownDriveOf("agent-sandbox-delete-pending"),
          ownDriveOf("agent-sandbox-archived"),
          ownDriveOf(nameBeforeRecorded(archivedUnrecordedSession)),
          ownDriveOf("agent-sandbox-other-provider"),
          ownDriveOf("agent-sandbox-forgotten"),
        ];

        const unknown = ["someone-elses-volume", "backup-drive"];
        const sandboxes = memorySandbox();

        for (const drive of [...standing, ...orphaned, ...unknown])
          sandboxes.state.volumes.add(drive);

        const sweep = yield* sweepOver(sandboxes, PRODUCTION);

        const swept = (query: string) =>
          Effect.flatMap(sweep(query), (response) =>
            Effect.promise(async () => decodeSweep(await response.json())),
          );

        const dry = yield* swept("");

        expect(dry.kept).toBe(standing.length);
        expect(dry.orphaned.toSorted()).toEqual(orphaned.toSorted());
        expect(dry.unknown).toEqual(unknown);
        expect(dry.deleted).toBe(0);
        expect(sandboxes.state.deletedVolumes).toEqual([]);

        const deleting = yield* swept("?delete=true");

        expect(deleting.deleted).toBe(orphaned.length);
        expect(sandboxes.state.deletedVolumes.toSorted()).toEqual(orphaned.toSorted());
        expect([...sandboxes.state.volumes].toSorted()).toEqual(
          [...standing, ...unknown].toSorted(),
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
  ])("on $name refuses to sweep, and lists and deletes nothing", ({ deployment }) =>
    Effect.gen(function* () {
      const sandboxes = memorySandbox();
      const drive = ownDriveOf("agent-sandbox-forgotten");
      sandboxes.state.volumes.add(drive);

      const refused = yield* (yield* sweepOver(sandboxes, deployment))("?delete=true");

      expect(refused.status).toBe(503);
      expect([...sandboxes.state.volumes]).toEqual([drive]);
      expect(sandboxes.state.deletedVolumes).toEqual([]);
    }).pipe(Effect.scoped),
  );
});
