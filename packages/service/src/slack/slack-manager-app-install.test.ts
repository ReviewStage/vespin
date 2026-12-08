import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { parseKeyRing } from "@repo/database/models/provider-key-seal";
import { saveSlackConfigToken } from "@repo/database/models/slack-config-token-store";
import { linkSlackInstallation } from "@repo/database/models/slack-installation-store";
import {
  createSlackManagerApp,
  slackManagerAppOfAgent,
} from "@repo/database/models/slack-manager-app-store";
import { setWorkspaceExperiment } from "@repo/database/models/workspace-experiment-store";
import { getTestDB, openAccount, openManagerAgent, openWorkspace } from "@repo/database/testing";
import {
  INTEGRATION_LANDING_STATUS,
  INTEGRATION_PROVIDER,
  type IntegrationLandingStatus,
  integrationLandingPath,
} from "@repo/features/integration-wire";
import { EXPERIMENT } from "@repo/settings";
import { fakeHttpClientLayer } from "@repo/wire/testing";
import { Clock, Effect, Layer, Option, Redacted, Result } from "effect";
import { HttpRouter } from "effect/http";
import { SqlClient } from "effect/sql";
import { HostedEnvironment, type HostedEnvironmentValues } from "../environment.js";
import { sessionOfBearer, signedInHeaders } from "../testing/bearer-session.js";
import { hostedAnswer } from "../testing/hosted-route.js";
import { slackManagerInstallApp } from "./slack-manager-app-install.js";
import { slackManagerAppProcedures } from "./slack-manager-app-procedures.js";

const ORIGIN = "https://app.test";
const RING = `1:${Buffer.alloc(32, 5).toString("base64")}`;
const TEAM_ID = "T0001";
const CLIENT_ID = "1.2";
const CLIENT_SECRET = "manager-client-secret-fixture";
const CODE = "1234.5678.abcd";
const BOT_TOKEN = "xoxb-manager-bot-fixture";
const CONFIG_TOKEN = "xoxe.xoxp-config-access-fixture-0000";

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

const CLIENT_BASIC = `Basic ${btoa(`${CLIENT_ID}:${CLIENT_SECRET}`)}`;

const procedures = slackManagerAppProcedures({
  resolveUserId: (incoming) =>
    Effect.succeed(
      Option.fromNullishOr(
        incoming.headers.get("authorization")?.replace(/^Bearer /u, "") || undefined,
      ),
    ),
});

interface ManifestUpdate {
  readonly appId: string | undefined;
  readonly authorization: string | null;
  readonly manifest: { readonly features: { readonly app_home?: object } };
}

function slackApi(installedTeam: string, appId: string, redirectUri: string) {
  const updates: ManifestUpdate[] = [];

  const layer = fakeHttpClientLayer(async (url, init) => {
    const method = new URL(url).pathname.replace("/api/", "");
    const form = Object.fromEntries(new URLSearchParams(await new Response(init.body).text()));
    const authorization = new Headers(init.headers).get("authorization");

    if (method === "apps.manifest.update") {
      updates.push({
        appId: form.app_id,
        authorization,
        manifest: JSON.parse(form.manifest ?? "null"),
      });

      return Response.json({ ok: true, app_id: form.app_id, permissions_updated: false });
    }

    if (method === "oauth.v2.access") {
      const granted =
        authorization === CLIENT_BASIC && form.code === CODE && form.redirect_uri === redirectUri;

      return granted
        ? Response.json({
            ok: true,
            access_token: BOT_TOKEN,
            token_type: "bot",
            scope: "app_mentions:read,chat:write",
            bot_user_id: "U0MANAGER",
            app_id: appId,
            team: { id: installedTeam, name: "Team" },
            enterprise: null,
            is_enterprise_install: false,
          })
        : Response.json({ ok: false, error: "invalid_code" });
    }

    if (method === "auth.test" && authorization === `Bearer ${BOT_TOKEN}`) {
      return Response.json({ ok: true, team_id: installedTeam, bot_id: "B0MANAGER" });
    }

    return Response.json({ ok: false, error: "not_authed" });
  });

  return { layer, updates };
}

const landed = (status: IntegrationLandingStatus) =>
  integrationLandingPath(INTEGRATION_PROVIDER.SLACK, status);

const managerInstall = (installedTeam: string) =>
  Effect.gen(function* () {
    const userId = yield* openAccount;
    const workspaceId = yield* openWorkspace(userId);
    const agent = yield* openManagerAgent(userId, workspaceId);
    const redirectUri = `${ORIGIN}/api/slack/managers/${agent.id}/oauth`;
    const appId = `A0${agent.id}`;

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
      accessToken: Redacted.make(CONFIG_TOKEN),
      refreshToken: Redacted.make("xoxe-config-refresh-fixture-0000"),
      accessTokenExpiresAt: new Date(Date.UTC(2100, 0, 1)),
    });

    yield* createSlackManagerApp(ring, {
      organizationId: workspaceId,
      agentId: agent.id,
      appId,
      teamId: TEAM_ID,
      clientId: CLIENT_ID,
      clientSecret: Redacted.make(CLIENT_SECRET),
      signingSecret: Redacted.make("manager-signing-secret-fixture"),
      createdByUserId: userId,
    });

    const slack = slackApi(installedTeam, appId, redirectUri);

    const services = Layer.mergeAll(
      Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
      Layer.succeed(Database, yield* Database),
      Layer.succeed(Clock.Clock, yield* Clock.Clock),
      Layer.succeed(HostedEnvironment, ENVIRONMENT),
      slack.layer,
    );

    const callback = HttpRouter.toWebHandler(
      slackManagerInstallApp({ resolveSessionUserId: sessionOfBearer }).pipe(
        HttpRouter.provideRequest(services),
      ),
      { disableLogger: true },
    );

    yield* Effect.addFinalizer(() => Effect.promise(() => callback.dispose()));

    const response = yield* hostedAnswer(
      { slackManagerApp: procedures },
      services,
      new Request(new URL("/api/workspaces/slack-manager-app/install-url", ORIGIN), {
        method: "POST",
        headers: { authorization: `Bearer ${userId}`, "content-type": "application/json" },
        body: JSON.stringify({ workspaceId, agentId: agent.id }),
      }),
    );

    // SAFETY: the procedure answers `{ url }` on success, which the test reads alone.
    const { url } = (yield* Effect.promise(() => response.json())) as { url: string };
    const authorize = new URL(url);

    const query = new URLSearchParams({
      id: agent.id,
      code: CODE,
      state: authorize.searchParams.get("state") ?? "",
    });

    const returned = yield* Effect.promise(() =>
      callback.handler(
        new Request(`${ORIGIN}/api/slack/managers/oauth?${query}`, {
          headers: signedInHeaders(userId),
        }),
      ),
    );

    const stored = Option.getOrThrow(yield* slackManagerAppOfAgent(ring, workspaceId, agent.id));

    return {
      appId,
      authorize,
      redirectUri,
      location: returned.headers.get("location"),
      stored,
      updates: slack.updates,
    };
  });

it.layer(getTestDB())("installing a Manager's Slack app", (it) => {
  it.effect(
    "authorizes on the app's own client and redirect, and keeps the bot it grants on the workspace's team",
    () =>
      Effect.gen(function* () {
        const install = yield* managerInstall(TEAM_ID);

        assert.deepEqual(
          [
            install.authorize.origin + install.authorize.pathname,
            install.authorize.searchParams.get("client_id"),
            install.authorize.searchParams.get("redirect_uri"),
            install.authorize.searchParams.get("scope")?.split(",").includes("app_mentions:read"),
          ],
          ["https://slack.com/oauth/v2/authorize", CLIENT_ID, install.redirectUri, true],
        );
        assert.equal(install.location, landed(INTEGRATION_LANDING_STATUS.CONNECTED));
        assert.equal(install.stored.state, "installed");
        assert.deepEqual(
          Option.map(install.stored.bot, (bot) => [Redacted.value(bot.token), bot.botId]),
          Option.some([BOT_TOKEN, "B0MANAGER"]),
        );
      }),
  );

  it.effect(
    "syncs the app's manifest, App Home included, on the member's config token before authorizing",
    () =>
      Effect.gen(function* () {
        const install = yield* managerInstall(TEAM_ID);

        assert.deepEqual(
          install.updates.map(({ appId, authorization, manifest }) => [
            appId,
            authorization,
            manifest.features.app_home !== undefined,
          ]),
          [[install.appId, `Bearer ${CONFIG_TOKEN}`, true]],
        );
      }),
  );

  it.effect("keeps nothing from an install on another Slack team", () =>
    Effect.gen(function* () {
      const install = yield* managerInstall("T0OTHER");

      assert.equal(install.location, landed(INTEGRATION_LANDING_STATUS.NOT_COMPLETED));
      assert.equal(install.stored.state, "created");
      assert.ok(Option.isNone(install.stored.bot));
    }),
  );
});
