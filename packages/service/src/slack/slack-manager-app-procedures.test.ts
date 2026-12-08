import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { parseKeyRing } from "@repo/database/models/provider-key-seal";
import { saveSlackConfigToken } from "@repo/database/models/slack-config-token-store";
import { linkSlackInstallation } from "@repo/database/models/slack-installation-store";
import { slackManagerAppOfAgent } from "@repo/database/models/slack-manager-app-store";
import { setWorkspaceExperiment } from "@repo/database/models/workspace-experiment-store";
import { getTestDB, openAccount, openManagerAgent, openWorkspace } from "@repo/database/testing";
import { EXPERIMENT } from "@repo/settings";
import { fakeHttpClientLayer } from "@repo/wire/testing";
import { Clock, Effect, Layer, Option, Redacted, Result } from "effect";
import type { HttpClient } from "effect/http";
import { SqlClient } from "effect/sql";
import { HostedEnvironment, type HostedEnvironmentValues } from "../environment.js";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import { hostedAnswer } from "../testing/hosted-route.js";
import { slackManagerAppProcedures } from "./slack-manager-app-procedures.js";

const ORIGIN = "https://app.test";
const RING = `1:${Buffer.alloc(32, 3).toString("base64")}`;
const ACCESS_TOKEN = "xoxe.xoxp-config-access-fixture-0000";
const CLIENT_SECRET = "client-secret-fixture";
const SIGNING_SECRET = "signing-secret-fixture";
const TEAM_ID = "T0001";
const APP_ID = "A0MANAGER1";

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

const ring = Result.getOrThrow(parseKeyRing(Redacted.make(RING)));

const procedures = slackManagerAppProcedures({
  resolveUserId: (incoming) =>
    Effect.succeed(
      Option.fromNullishOr(
        incoming.headers.get("authorization")?.replace(/^Bearer /u, "") || undefined,
      ),
    ),
});

interface Heard {
  readonly authorization: string | null;
  readonly manifest: { readonly oauth_config: { readonly redirect_urls: readonly string[] } };
}

function slackApi(refusal?: string) {
  const heard: Heard[] = [];

  const layer = fakeHttpClientLayer(async (url, init) => {
    assert.equal(url, "https://slack.com/api/apps.manifest.create");
    const form = new URLSearchParams(await new Response(init.body).text());

    heard.push({
      authorization: new Headers(init.headers).get("authorization"),
      manifest: JSON.parse(form.get("manifest") ?? "null"),
    });

    if (refusal !== undefined) return Response.json({ ok: false, error: refusal });

    return Response.json({
      ok: true,
      app_id: APP_ID,
      credentials: {
        client_id: "1.2",
        client_secret: CLIENT_SECRET,
        verification_token: "verification-fixture",
        signing_secret: SIGNING_SECRET,
      },
      oauth_authorize_url: "https://slack.com/oauth/v2/authorize?client_id=1.2",
    });
  });

  return { layer, heard };
}

const openManagerWithToken = (slack: Layer.Layer<HttpClient.HttpClient>) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const userId = yield* openAccount;
    const workspaceId = yield* openWorkspace(userId);
    const agent = yield* openManagerAgent(userId, workspaceId);

    yield* linkSlackInstallation({
      organizationId: workspaceId,
      teamId: TEAM_ID,
      teamName: "Team",
      userId,
    });

    yield* setWorkspaceExperiment({
      organizationId: workspaceId,
      experiment: EXPERIMENT.MANAGER_SLACK_APPS,
      on: true,
      by: userId,
    });

    yield* saveSlackConfigToken(ring, {
      organizationId: workspaceId,
      userId,
      accessToken: Redacted.make(ACCESS_TOKEN),
      refreshToken: Redacted.make("xoxe-config-refresh-fixture-0000"),
      accessTokenExpiresAt: new Date(Date.UTC(2100, 0, 1)),
    });

    const services = Layer.mergeAll(
      Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
      Layer.succeed(Database, db),
      Layer.succeed(Clock.Clock, yield* Clock.Clock),
      Layer.succeed(HostedEnvironment, ENVIRONMENT),
      slack,
    );

    const create = () =>
      Effect.gen(function* () {
        const response = yield* hostedAnswer(
          { slackManagerApp: procedures },
          services,
          new Request(new URL("/api/workspaces/slack-manager-app/create", ORIGIN), {
            method: "POST",
            headers: { authorization: `Bearer ${userId}`, "content-type": "application/json" },
            body: JSON.stringify({ workspaceId, agentId: agent.id }),
          }),
        );

        return { status: response.status, text: yield* Effect.promise(() => response.text()) };
      });

    return { workspaceId, agentId: agent.id, create };
  });

it.layer(getTestDB())("creating a Manager's Slack app", (it) => {
  it.effect(
    "creates it from its manifest on the member's config token once, keeping its secrets sealed and out of the answer",
    () =>
      Effect.gen(function* () {
        const slack = slackApi();
        const manager = yield* openManagerWithToken(slack.layer);

        const first = yield* manager.create();
        const second = yield* manager.create();

        assert.deepEqual(
          [first, second].map(({ status, text }) => [status, JSON.parse(text)]),
          [
            [HOSTED_HTTP_STATUS.OK, { app: { appId: APP_ID, state: "created" } }],
            [HOSTED_HTTP_STATUS.OK, { app: { appId: APP_ID, state: "created" } }],
          ],
        );
        assert.deepEqual(
          slack.heard.map(({ authorization, manifest }) => [
            authorization,
            manifest.oauth_config.redirect_urls,
          ]),
          [[`Bearer ${ACCESS_TOKEN}`, [`${ORIGIN}/api/slack/managers/${manager.agentId}/oauth`]]],
        );
        assert.ok(!first.text.includes(CLIENT_SECRET) && !first.text.includes(SIGNING_SECRET));

        const stored = Option.getOrThrow(
          yield* slackManagerAppOfAgent(ring, manager.workspaceId, manager.agentId),
        );

        assert.deepEqual(
          [
            stored.teamId,
            Redacted.value(stored.clientSecret),
            Redacted.value(stored.signingSecret),
          ],
          [TEAM_ID, CLIENT_SECRET, SIGNING_SECRET],
        );
      }),
  );

  it.effect("answers Slack's refusal as a failure the panel can show, storing nothing", () =>
    Effect.gen(function* () {
      const manager = yield* openManagerWithToken(slackApi("invalid_manifest").layer);
      const refused = yield* manager.create();

      assert.deepEqual(
        [refused.status, JSON.parse(refused.text)],
        [HOSTED_HTTP_STATUS.OK, { app: null, failure: "slack_refused" }],
      );
      assert.ok(
        Option.isNone(yield* slackManagerAppOfAgent(ring, manager.workspaceId, manager.agentId)),
      );
    }),
  );
});
