import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { recordAgentSandboxBooting } from "@repo/database/models/agent-sandboxes";
import { agentSessionSandboxTable } from "@repo/database/schemas/agent-session-sandbox";
import { getTestDB, openAccount, openAgentOnOwnTask, openWorkspace } from "@repo/database/testing";
import { memorySandbox } from "@repo/sandbox/testing";
import { SANDBOX_PROVIDER } from "@repo/wire";
import { Effect, Layer, Redacted, Schema } from "effect";
import { HttpRouter } from "effect/http";
import { SqlClient } from "effect/sql";
import { ownDriveOf, workspaceDrivesOf } from "../agents/drive-era.js";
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
            instanceId: "sandbox-recorded",
            recordedAt: AT,
          }),
        );
        yield* recordAgentSandboxBooting(agentId, "sandbox-booting", AT);
        const gone = randomUUID();

        const standing = [
          ...workspaceDrivesOf("", workspaceId, []),
          ownDriveOf("sandbox-recorded"),
          ownDriveOf("sandbox-booting"),
        ];

        const orphaned = [
          ...workspaceDrivesOf("", gone, ["acme/relay"]),
          ...workspaceDrivesOf("", workspaceId, ["acme/relay"]).slice(1),
          ownDriveOf("sandbox-forgotten"),
        ];

        const unknown = "someone-elses-volume";
        const sandboxes = memorySandbox();

        for (const drive of [...standing, ...orphaned, unknown]) sandboxes.state.volumes.add(drive);

        const services = Layer.mergeAll(
          Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
          Layer.succeed(Database, yield* Database),
          Layer.succeed(HostedEnvironment, ENVIRONMENT),
          sandboxes.layer,
        );

        const { handler, dispose } = HttpRouter.toWebHandler(
          orphanedDriveSweepApp().pipe(HttpRouter.provideRequest(services)),
          { disableLogger: true },
        );

        const swept = (query: string) =>
          Effect.promise(async () => {
            const response = await handler(
              new Request(`https://app.test${MAINTENANCE_ORPHANED_DRIVES_PATH}${query}`, {
                method: "POST",
                headers: { authorization: `Bearer ${CRON_SECRET}` },
              }),
            );

            return decodeSweep(await response.json());
          });

        const dry = yield* swept("");

        assert.deepEqual(
          [dry.orphaned.toSorted(), dry.unknown, dry.deleted, sandboxes.state.deletedVolumes],
          [orphaned.toSorted(), [unknown], 0, []],
        );

        const deleting = yield* swept("?delete=true");
        yield* Effect.promise(() => dispose());

        assert.equal(deleting.deleted, orphaned.length);
        assert.deepEqual(sandboxes.state.deletedVolumes.toSorted(), orphaned.toSorted());
        assert.deepEqual(
          [...sandboxes.state.volumes].toSorted(),
          [...standing, unknown].toSorted(),
        );
      }),
  );
});
