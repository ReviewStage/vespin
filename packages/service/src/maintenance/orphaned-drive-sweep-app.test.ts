import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { recordAgentSandboxBooting } from "@repo/database/models/agent-sandboxes";
import { agentTable } from "@repo/database/schemas/agent";
import { agentSessionSandboxTable } from "@repo/database/schemas/agent-session-sandbox";
import { conversations } from "@repo/database/schemas/storage";
import { getTestDB, openAccount, openAgentOnOwnTask, openWorkspace } from "@repo/database/testing";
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
  previewApiKeys: {},
};

const decodeSweep = Schema.decodeUnknownSync(
  Schema.Struct({
    orphaned: Schema.Array(Schema.String),
    unknown: Schema.Array(Schema.String),
    deleted: Schema.Number,
  }),
);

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
    "lists only drive-era drives no standing workspace or recorded sandbox owns, deletes them only when asked to, and leaves the rest",
    () =>
      Effect.gen(function* () {
        const userId = yield* openAccount;
        const workspaceId = yield* openWorkspace(userId);
        const agentId = yield* openAgentOnOwnTask(userId, workspaceId);
        yield* Database.use((db) =>
          db.insert(agentSessionSandboxTable).values({
            sessionId: `wrun_${randomUUID()}`,
            agentId,
            provider: SANDBOX_PROVIDER.VERCEL,
            namespace: "",
            instanceId: "agent-sandbox-recorded",
            recordedAt: AT,
          }),
        );
        yield* recordAgentSandboxBooting(agentId, "agent-sandbox-booting", AT);
        const unrecorded = `wrun_${randomUUID()}`;

        const [agent] = yield* Database.use((db) =>
          db
            .select({ conversationId: agentTable.conversationId })
            .from(agentTable)
            .where(eq(agentTable.id, agentId)),
        );

        assert.ok(agent !== undefined);
        yield* Database.use((db) =>
          db
            .update(conversations)
            .set({ runtimeSessionId: unrecorded })
            .where(eq(conversations.id, agent.conversationId)),
        );
        const gone = randomUUID();

        const standing = [
          ...workspaceDrivesOf("", workspaceId, []),
          ownDriveOf("agent-sandbox-recorded"),
          ownDriveOf("agent-sandbox-booting"),
          ownDriveOf(nameBeforeRecorded(unrecorded)),
        ];

        const orphaned = [
          ...workspaceDrivesOf("", gone, ["acme/relay"]),
          ...workspaceDrivesOf("", workspaceId, ["acme/relay"]).slice(1),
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

        assert.deepEqual(
          [dry.orphaned.toSorted(), dry.unknown, dry.deleted, sandboxes.state.deletedVolumes],
          [orphaned.toSorted(), unknown, 0, []],
        );

        const deleting = yield* swept("?delete=true");

        assert.equal(deleting.deleted, orphaned.length);
        assert.deepEqual(sandboxes.state.deletedVolumes.toSorted(), orphaned.toSorted());
        assert.deepEqual(
          [...sandboxes.state.volumes].toSorted(),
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

      assert.deepEqual(
        [refused.status, [...sandboxes.state.volumes], sandboxes.state.deletedVolumes],
        [503, [drive], []],
      );
    }).pipe(Effect.scoped),
  );
});
