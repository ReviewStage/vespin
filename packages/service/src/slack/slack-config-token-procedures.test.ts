import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { linkSlackInstallation } from "@repo/database/models/slack-installation-store";
import { setWorkspaceExperiment } from "@repo/database/models/workspace-experiment-store";
import { getTestDB, openAccount, openWorkspace } from "@repo/database/testing";
import { EXPERIMENT } from "@repo/settings";
import type { WireBoundaryInput } from "@repo/wire";
import { Clock, Effect, Layer, Option, Redacted } from "effect";
import { SqlClient } from "effect/sql";
import { HostedEnvironment, type HostedEnvironmentValues } from "../environment.js";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import { hostedAnswer } from "../testing/hosted-route.js";
import { slackConfigTokenProcedures } from "./slack-config-token-procedures.js";

const ORIGIN = "https://app.test";
const RING = `1:${Buffer.alloc(32, 2).toString("base64")}`;
const ACCESS_TOKEN = "config-access-placeholder-0000000000";
const REFRESH_TOKEN = "config-refresh-placeholder-000000000";

const ENVIRONMENT: HostedEnvironmentValues = {
  posthogPersonalApiKey: undefined,
  posthogProjectId: undefined,
  posthogApiHost: undefined,
  posthogProjectApiKey: undefined,
  posthogIngestHost: undefined,
  cronSecret: undefined,
  githubWebhookSecret: undefined,
  providerKeyEncryptionKeys: Redacted.make(RING),
  titleAnthropicApiKey: undefined,
  previewApiKeys: {},
};

const procedures = slackConfigTokenProcedures({
  resolveUserId: (incoming) =>
    Effect.succeed(
      Option.fromNullishOr(
        incoming.headers.get("authorization")?.replace(/^Bearer /u, "") || undefined,
      ),
    ),
});

function tokenRequest(userId: string, method: string, path: string, body?: WireBoundaryInput) {
  return new Request(new URL(path, ORIGIN), {
    method,
    headers: {
      authorization: `Bearer ${userId}`,
      ...(body === undefined ? undefined : { "content-type": "application/json" }),
    },
    ...(body === undefined ? undefined : { body: JSON.stringify(body) }),
  });
}

const openSlackMember = Effect.gen(function* () {
  const db = yield* Database;
  const userId = yield* openAccount;
  const workspaceId = yield* openWorkspace(userId);
  yield* linkSlackInstallation({
    organizationId: workspaceId,
    teamId: "T0001",
    teamName: "Team",
    userId,
  });

  const services = Layer.mergeAll(
    Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
    Layer.succeed(Database, db),
    Layer.succeed(Clock.Clock, yield* Clock.Clock),
    Layer.succeed(HostedEnvironment, ENVIRONMENT),
  );

  const send = (method: string, path: string, body?: WireBoundaryInput) =>
    Effect.gen(function* () {
      const response = yield* hostedAnswer(
        { slackConfigToken: procedures },
        services,
        tokenRequest(userId, method, path, body),
      );

      return { status: response.status, text: yield* Effect.promise(() => response.text()) };
    });

  return {
    userId,
    workspaceId,
    read: () => send("GET", `/api/workspaces/slack-config-token?workspaceId=${workspaceId}`),
    save: () =>
      send("PUT", "/api/workspaces/slack-config-token", {
        workspaceId,
        accessToken: ACCESS_TOKEN,
        refreshToken: REFRESH_TOKEN,
      }),
    remove: () => send("POST", "/api/workspaces/slack-config-token/remove", { workspaceId }),
  };
});

it.layer(getTestDB())("the Slack config token procedures", (it) => {
  it.effect(
    "refuse while the workspace's experiment is off, then save, read, and remove without answering the tokens",
    () =>
      Effect.gen(function* () {
        const member = yield* openSlackMember;
        const refused = yield* member.save();

        yield* setWorkspaceExperiment({
          organizationId: member.workspaceId,
          experiment: EXPERIMENT.MANAGER_SLACK_APPS,
          on: true,
          by: member.userId,
        });

        const before = yield* member.read();
        const saved = yield* member.save();
        const read = yield* member.read();
        const removed = yield* member.remove();
        const after = yield* member.read();

        assert.equal(refused.status, HOSTED_HTTP_STATUS.NOT_FOUND);
        assert.deepEqual(
          [before, saved, read, removed, after].map(({ status, text }) => [
            status,
            JSON.parse(text),
          ]),
          [
            [HOSTED_HTTP_STATUS.OK, { saved: false }],
            [HOSTED_HTTP_STATUS.OK, { saved: true }],
            [HOSTED_HTTP_STATUS.OK, { saved: true }],
            [HOSTED_HTTP_STATUS.OK, { saved: false }],
            [HOSTED_HTTP_STATUS.OK, { saved: false }],
          ],
        );
        assert.ok(
          ![saved, read].some(
            ({ text }) => text.includes(ACCESS_TOKEN) || text.includes(REFRESH_TOKEN),
          ),
        );
      }),
  );
});
