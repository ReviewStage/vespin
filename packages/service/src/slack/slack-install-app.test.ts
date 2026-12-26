import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import {
  linkSlackInstallation,
  slackMemberLookup,
  slackMemberOf,
  slackMemberTokenSaved,
  workspaceSlackInstallation,
} from "@repo/database/models/slack-installation-store";
import { user } from "@repo/database/schemas/auth";
import {
  getTestDB,
  joinWorkspace,
  leaveWorkspace,
  openWorkspace,
  WORKSPACE_ROLE,
} from "@repo/database/testing";
import { HOSTED_API_ERROR, HOSTED_SERVICE_PATH } from "@repo/features";
import {
  INTEGRATION_LANDING_STATUS,
  INTEGRATION_PROVIDER,
  type IntegrationLandingStatus,
  integrationLandingPath,
} from "@repo/features/integration-wire";
import type { WireBoundaryInput } from "@repo/wire";
import { fakeHttpClientLayer } from "@repo/wire/testing";
import { Clock, type Context, Effect, Layer, Option, Redacted } from "effect";
import { HttpRouter } from "effect/http";
import { SqlClient } from "effect/sql";
import { HostedEnvironment, type HostedEnvironmentValues } from "../environment.js";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import type { WebServices } from "../runtime.js";
import { sessionOfBearer, signedInHeaders } from "../testing/bearer-session.js";
import { hostedFetchAsClient } from "../testing/hosted-client.js";
import { noHostedEnvironment } from "../testing/hosted-environment.js";
import { SlackApp, type SlackAppSettings, slackAppService } from "./slack-app.js";
import { slackBotProcedures } from "./slack-bot-procedures.js";
import { slackInstallApp } from "./slack-install-app.js";
import { slackMemberTokenProcedures } from "./slack-member-token-procedures.js";

const ORIGIN = "https://app.test";
const CALLBACK = `${ORIGIN}${HOSTED_SERVICE_PATH.SLACK_OAUTH_CALLBACK}`;

const SETTINGS: SlackAppSettings = {
  clientId: "client-id",
  clientSecret: Redacted.make("client-secret"),
  signingSecret: Redacted.make("signing-secret"),
};

const KEYS = Redacted.make(`1:${Buffer.alloc(32, 7).toString("base64")}`);

const ENVIRONMENT: HostedEnvironmentValues = {
  ...noHostedEnvironment,
  providerKeyEncryptionKeys: KEYS,
};

const TEAM = { id: "T0TEAM", name: "Acme" };
const CODE = "1234.5678.abcd";
const BOT_TOKEN = "xoxb-test-token";
const MEMBER_CODE = "9876.5432.dcba";
const OTHER_TEAM_CODE = "1111.2222.eeee";
const MEMBER_TOKEN = "xoxp-test-token";

const CLIENT_BASIC = `Basic ${btoa(`${SETTINGS.clientId}:${Redacted.value(SETTINGS.clientSecret)}`)}`;

const openAccount = Effect.gen(function* () {
  const db = yield* Database;
  const userId = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id: userId, name: "Test User", email: emailOf(userId) });

  return userId;
});

function emailOf(userId: string): string {
  return `${userId}@app.test`;
}

const team = Effect.gen(function* () {
  const owner = yield* openAccount;
  const admin = yield* openAccount;
  const member = yield* openAccount;
  const stranger = yield* openAccount;
  const workspaceId = yield* openWorkspace(owner);
  yield* joinWorkspace(workspaceId, admin, WORKSPACE_ROLE.ADMIN);
  yield* joinWorkspace(workspaceId, member, WORKSPACE_ROLE.MEMBER);

  return { owner, admin, member, stranger, workspaceId };
});

interface SlackCall {
  readonly method: string;
  readonly form: Readonly<Record<string, string>>;
}

function slackApi() {
  const heard: SlackCall[] = [];

  const layer = fakeHttpClientLayer(async (url, init) => {
    const method = new URL(url).pathname.replace("/api/", "");
    const form = Object.fromEntries(new URLSearchParams(await new Response(init.body).text()));
    heard.push({ method, form });
    const bearer = new Headers(init.headers).get("authorization");

    if (
      method === "oauth.v2.access" &&
      (form.code === MEMBER_CODE || form.code === OTHER_TEAM_CODE)
    ) {
      return Response.json({
        ok: true,
        app_id: "A0APP",
        authed_user: {
          id: "U0MEMBER",
          scope: "chat:write,reactions:write,files:write,files:read",
          access_token: MEMBER_TOKEN,
          token_type: "user",
        },
        team: form.code === MEMBER_CODE ? TEAM : { id: "T0ELSE", name: "Elsewhere" },
        enterprise: null,
        is_enterprise_install: false,
      });
    }

    if (method === "auth.revoke") {
      return bearer === `Bearer ${MEMBER_TOKEN}`
        ? Response.json({ ok: true, revoked: true })
        : Response.json({ ok: false, error: "not_authed" });
    }

    if (method === "oauth.v2.access") {
      const granted =
        bearer === CLIENT_BASIC && form.code === CODE && form.redirect_uri === CALLBACK;

      return granted
        ? Response.json({
            ok: true,
            access_token: BOT_TOKEN,
            token_type: "bot",
            scope: "chat:write,users:read.email",
            bot_user_id: "U0BOT",
            app_id: "A0APP",
            team: TEAM,
            enterprise: null,
            is_enterprise_install: false,
            authed_user: { id: "U0ADMIN" },
          })
        : Response.json({ ok: false, error: "invalid_code" });
    }

    if (bearer !== `Bearer ${BOT_TOKEN}`) return Response.json({ ok: false, error: "not_authed" });

    if (method === "auth.test") {
      return Response.json({ ok: true, team_id: TEAM.id, user_id: "U0BOT", bot_id: "B0BOT" });
    }

    return Response.json({ ok: false, error: "unknown_method" });
  });

  return { layer, heard };
}

const standing = (settings: SlackAppSettings | undefined) =>
  Effect.gen(function* () {
    const slack = slackApi();

    const services = Layer.mergeAll(
      Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
      Layer.succeed(Database, yield* Database),
      Layer.succeed(Clock.Clock, yield* Clock.Clock),
      Layer.succeed(SlackApp, slackAppService(settings, ["SLACK_APP_CLIENT_ID"])),
      Layer.succeed(HostedEnvironment, ENVIRONMENT),
      slack.layer,
    );

    const app = HttpRouter.toWebHandler(
      slackInstallApp({ resolveSessionUserId: sessionOfBearer }).pipe(
        HttpRouter.provideRequest(services),
      ),
      {
        disableLogger: true,
      },
    );

    yield* Effect.addFinalizer(() => Effect.promise(() => app.dispose()));
    const context = yield* Effect.context<never>().pipe(Effect.provide(services));

    const resolveUserId = (incoming: Request) =>
      Effect.succeed(
        Option.fromNullishOr(incoming.headers.get("authorization")?.replace("Bearer ", "")),
      );

    const procedures = hostedFetchAsClient({
      workspaceSlackBot: slackBotProcedures({ resolveUserId }),
      slackMemberToken: slackMemberTokenProcedures({ resolveUserId }),
    });

    // SAFETY: the install yields the database, the Slack app, and the HTTP client alone, which is all a test provides of the web runtime's services.
    const webServices = context as Context.Context<WebServices>;

    const begin = (path: string, userId: string, workspaceId: string) =>
      Effect.gen(function* () {
        const response = yield* Effect.promise(() =>
          procedures(
            new Request(new URL(path, ORIGIN), {
              method: "POST",
              headers: { authorization: `Bearer ${userId}`, "content-type": "application/json" },
              body: JSON.stringify({ workspaceId }),
            }),
            webServices,
          ),
        );

        // SAFETY: the router answers JSON; an install answers `{ url }`, or a refusal that carries none.
        const body = (yield* Effect.promise(() => response.json())) as WireBoundaryInput & {
          url?: string;
        };

        const url = body.url === undefined ? undefined : new URL(body.url);

        return { status: response.status, body, url, state: url?.searchParams.get("state") };
      });

    const install = (userId: string, workspaceId: string) =>
      begin(HOSTED_SERVICE_PATH.WORKSPACE_SLACK_BOT_INSTALL, userId, workspaceId);

    const connect = (userId: string, workspaceId: string) =>
      begin(HOSTED_SERVICE_PATH.SLACK_MEMBER_TOKEN_CONNECT, userId, workspaceId);

    const disconnect = (userId: string, workspaceId: string) =>
      begin(HOSTED_SERVICE_PATH.SLACK_MEMBER_TOKEN_DISCONNECT, userId, workspaceId);

    const returned = (query: Record<string, string>, signedIn?: string) =>
      Effect.gen(function* () {
        const response = yield* Effect.promise(() =>
          app.handler(
            new Request(`${CALLBACK}?${new URLSearchParams(query)}`, {
              headers: signedInHeaders(signedIn),
            }),
          ),
        );

        return response.headers.get("location");
      });

    return {
      slack,
      install,
      connect,
      disconnect,
      returned,
    };
  });

const landed = (status: IntegrationLandingStatus) =>
  integrationLandingPath(INTEGRATION_PROVIDER.SLACK, status);

it.layer(getTestDB())("Add to Slack", (it) => {
  it.effect(
    "a member may not begin an install, a stranger finds no workspace, and a deployment without the app is unavailable",
    () =>
      Effect.gen(function* () {
        const group = yield* standing(SETTINGS);
        const unconfigured = yield* standing(undefined);
        const { admin, member, stranger, workspaceId } = yield* team;

        const refused = yield* group.install(member, workspaceId);
        const unknown = yield* group.install(stranger, workspaceId);
        const unavailable = yield* unconfigured.install(admin, workspaceId);

        assert.deepEqual(
          { status: refused.status, body: refused.body },
          { status: HOSTED_HTTP_STATUS.FORBIDDEN, body: { error: HOSTED_API_ERROR.NOT_PERMITTED } },
        );
        assert.deepEqual(unknown.body, { error: HOSTED_API_ERROR.NOT_FOUND });
        assert.equal(unavailable.status, HOSTED_HTTP_STATUS.SERVICE_UNAVAILABLE);
      }),
  );

  it.effect("a state spends once, so one replayed, made up, or canceled installs nothing", () =>
    Effect.gen(function* () {
      const group = yield* standing(SETTINGS);
      const { admin, workspaceId } = yield* team;

      const canceled = (yield* group.install(admin, workspaceId)).state ?? assert.fail("no state");
      const cancel = yield* group.returned({ error: "access_denied", state: canceled }, admin);
      const afterCancel = yield* group.returned({ code: CODE, state: canceled }, admin);
      const madeUp = yield* group.returned({ code: CODE, state: "not-a-state" }, admin);
      const missing = yield* group.returned({ code: CODE }, admin);

      assert.equal(cancel, landed(INTEGRATION_LANDING_STATUS.NOT_COMPLETED));
      assert.equal(afterCancel, landed(INTEGRATION_LANDING_STATUS.EXPIRED));
      assert.equal(madeUp, landed(INTEGRATION_LANDING_STATUS.EXPIRED));
      assert.equal(missing, landed(INTEGRATION_LANDING_STATUS.EXPIRED));
      assert.deepEqual(group.slack.heard, []);
      assert.equal(Option.isNone(yield* workspaceSlackInstallation(workspaceId)), true);
    }),
  );

  it.effect("a browser not signed in as the admin who began the install installs nothing", () =>
    Effect.gen(function* () {
      const group = yield* standing(SETTINGS);
      const { member, admin, workspaceId } = yield* team;

      const state = (yield* group.install(admin, workspaceId)).state ?? assert.fail("no state");
      const landing = yield* group.returned({ code: CODE, state }, member);

      assert.equal(landing, landed(INTEGRATION_LANDING_STATUS.EXPIRED));
      assert.deepEqual(group.slack.heard, []);
      assert.equal(Option.isNone(yield* workspaceSlackInstallation(workspaceId)), true);
    }),
  );

  it.effect("an admin who lost the role while Slack was open installs nothing", () =>
    Effect.gen(function* () {
      const group = yield* standing(SETTINGS);
      const { admin, workspaceId } = yield* team;

      const state = (yield* group.install(admin, workspaceId)).state ?? assert.fail("no state");
      yield* leaveWorkspace(workspaceId, admin);
      yield* joinWorkspace(workspaceId, admin, WORKSPACE_ROLE.MEMBER);
      const landing = yield* group.returned({ code: CODE, state }, admin);

      assert.equal(landing, landed(INTEGRATION_LANDING_STATUS.NOT_PERMITTED));
      assert.deepEqual(group.slack.heard, []);
      assert.equal(Option.isNone(yield* workspaceSlackInstallation(workspaceId)), true);
    }),
  );

  it.effect("installing links the admin who installed to their own Slack account", () =>
    Effect.gen(function* () {
      const group = yield* standing(SETTINGS);
      const { admin, member, workspaceId } = yield* team;

      const state = (yield* group.install(admin, workspaceId)).state ?? assert.fail("no state");
      const landing = yield* group.returned({ code: CODE, state }, admin);

      assert.equal(landing, landed(INTEGRATION_LANDING_STATUS.CONNECTED));
      assert.deepEqual(yield* slackMemberOf(workspaceId, TEAM.id, "U0ADMIN"), Option.some(admin));
      assert.equal(Option.isNone(yield* slackMemberLookup(workspaceId, member)), true);
    }),
  );

  it.effect(
    "any member connects their own Slack account for the workspace's team, and disconnecting revokes it, while a grant for another team or from another browser keeps nothing",
    () =>
      Effect.gen(function* () {
        const group = yield* standing(SETTINGS);
        const { owner, member, stranger, workspaceId } = yield* team;

        assert.deepEqual(
          (yield* group.connect(member, workspaceId)).body,
          { error: HOSTED_API_ERROR.NOT_FOUND },
          "a workspace without Slack has nothing to connect to",
        );

        yield* linkSlackInstallation({
          organizationId: workspaceId,
          teamId: TEAM.id,
          teamName: TEAM.name,
          userId: owner,
        });

        assert.deepEqual((yield* group.connect(stranger, workspaceId)).body, {
          error: HOSTED_API_ERROR.NOT_FOUND,
        });

        const begun = yield* group.connect(member, workspaceId);

        assert.deepEqual(
          [
            begun.url?.searchParams.get("user_scope"),
            begun.url?.searchParams.get("scope"),
            begun.url?.searchParams.get("team"),
            begun.url?.searchParams.get("redirect_uri"),
          ],
          ["chat:write,reactions:write,files:write,files:read", null, TEAM.id, CALLBACK],
          "only the member's own scopes are asked, on the workspace's team, through the one callback",
        );

        const elsewhere =
          (yield* group.connect(member, workspaceId)).state ?? assert.fail("no state");

        const otherBrowser =
          (yield* group.connect(member, workspaceId)).state ?? assert.fail("no state");

        assert.equal(
          yield* group.returned({ code: OTHER_TEAM_CODE, state: elsewhere }, member),
          landed(INTEGRATION_LANDING_STATUS.NOT_COMPLETED),
        );
        assert.equal(
          yield* group.returned({ code: MEMBER_CODE, state: otherBrowser }, owner),
          landed(INTEGRATION_LANDING_STATUS.EXPIRED),
        );
        assert.equal(yield* slackMemberTokenSaved(yield* memberDb(member), workspaceId), false);

        assert.equal(
          yield* group.returned({ code: MEMBER_CODE, state: begun.state ?? "" }, member),
          landed(INTEGRATION_LANDING_STATUS.CONNECTED),
        );
        assert.equal(yield* slackMemberTokenSaved(yield* memberDb(member), workspaceId), true);
        assert.equal(yield* slackMemberTokenSaved(yield* memberDb(owner), workspaceId), false);
        assert.deepEqual(
          Option.map(yield* slackMemberLookup(workspaceId, member), (found) => found.slackUserId),
          Option.some("U0MEMBER"),
        );
        assert.equal(Option.isSome(yield* workspaceSlackInstallation(workspaceId)), true);

        assert.deepEqual((yield* group.disconnect(member, workspaceId)).body, { connected: false });
        assert.equal(yield* slackMemberTokenSaved(yield* memberDb(member), workspaceId), false);
        assert.ok(
          group.slack.heard.some(({ method }) => method === "auth.revoke"),
          "the member's token is revoked in Slack too",
        );
      }),
  );
});
