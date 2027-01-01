import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { readAgent } from "@repo/database/models/agent-store";
import { closeToEveryone } from "@repo/database/models/manager-everyone-store";
import { parseKeyRing } from "@repo/database/models/provider-key-seal";
import { saveSlackConfigToken } from "@repo/database/models/slack-config-token-store";
import { linkSlackInstallation } from "@repo/database/models/slack-installation-store";
import {
  createSlackManagerApp,
  installSlackManagerApp,
  slackManagerAppOfAgent,
} from "@repo/database/models/slack-manager-app-store";
import { storeWriter } from "@repo/database/models/writer";
import { agentTable } from "@repo/database/schemas/agent";
import { user } from "@repo/database/schemas/auth";
import { MANAGER_MEMBER_ROLE } from "@repo/database/storage-vocabulary";
import {
  getTestDB,
  joinManager,
  joinWorkspace,
  leaveWorkspace,
  openAccount,
  openManagerAgent,
  openWorkspace,
} from "@repo/database/testing";
import {
  MANAGER_FACE_CHARACTER,
  MANAGER_FACE_COLOR,
  type ManagerFace,
} from "@repo/features/manager-face";
import {
  SLACK_MANAGER_APP_ROW_STATE,
  type SlackManagerAppRow,
} from "@repo/features/slack-manager-app-wire";
import { memorySandbox } from "@repo/sandbox/testing";
import { fakeHttpClientLayer } from "@repo/wire/testing";
import { eq } from "drizzle-orm";
import { Clock, Effect, Layer, Option, Redacted, Result } from "effect";
import type { HttpClient } from "effect/http";
import { SqlClient } from "effect/sql";
import { AGENT_CALLER, runUpdateAgent } from "../agents/agent-tools.js";
import { HostedEnvironment, type HostedEnvironmentValues } from "../environment.js";
import { HOSTED_API_ERROR, HOSTED_HTTP_STATUS } from "../http/http.js";
import { modelCatalogLayer } from "../providers/model-catalog.js";
import { fakeAgentSessions } from "../testing/agents-app-support.js";
import { sessionOfBearer } from "../testing/bearer-session.js";
import { NO_GITHUB } from "../testing/github-app-fake.js";
import { noHostedEnvironment } from "../testing/hosted-environment.js";
import { hostedAnswer } from "../testing/hosted-route.js";
import { managerFacePictureUrl } from "./manager-face-picture-app.js";
import { SlackBot, type SlackWebApi, slackBotOver } from "./slack-bot.js";
import {
  pushedManagerSlackApp,
  slackManagerAppProcedures,
} from "./slack-manager-app-procedures.js";

const ORIGIN = "https://app.test";
const RING = `1:${Buffer.alloc(32, 3).toString("base64")}`;
const ACCESS_TOKEN = "config-access-fixture-token";
const TEAMMATE_ACCESS_TOKEN = "teammate-config-access-fixture-token";
const CLIENT_SECRET = "client-secret-fixture";
const SIGNING_SECRET = "signing-secret-fixture";
const TEAM_ID = "T0001";

const ENVIRONMENT: HostedEnvironmentValues = {
  ...noHostedEnvironment,
  deploymentOrigin: ORIGIN,
  providerKeyEncryptionKeys: Redacted.make(RING),
};

const ring = Result.getOrThrow(parseKeyRing(Redacted.make(RING)));

const procedures = slackManagerAppProcedures({
  resolveUserId: sessionOfBearer,
});

interface Heard {
  readonly authorization: string | null;
  readonly manifest: {
    readonly display_information: { readonly name: string };
    readonly oauth_config: { readonly redirect_urls: readonly string[] };
    readonly features: {
      readonly bot_user: { readonly display_name: string };
      readonly agent_view: { readonly agent_description: string };
    };
  };
}

interface SlackAnswers {
  readonly refusal?: string;
  readonly refusalMessages?: readonly string[];
  readonly iconRefusal?: string;
  readonly updateRefusal?: string;
  readonly updateRefusedAt?: string;
}

function slackApi({
  refusal,
  refusalMessages,
  iconRefusal,
  updateRefusal,
  updateRefusedAt,
}: SlackAnswers = {}) {
  const appId = `A${randomUUID().slice(0, 8).toUpperCase()}`;
  const heard: Heard[] = [];
  const updated: Heard["manifest"][] = [];
  const updatedBy: (string | null)[] = [];
  const icons: (readonly [string | null, string | null])[] = [];

  const layer = fakeHttpClientLayer(async (url, init) => {
    const form = new URLSearchParams(await new Response(init.body).text());

    if (url === "https://slack.com/api/apps.icon.set") {
      icons.push([form.get("app_id"), form.get("url")]);

      return Response.json(
        iconRefusal === undefined ? { ok: true } : { ok: false, error: iconRefusal },
      );
    }

    if (url === "https://slack.com/api/apps.manifest.update") {
      const authorization = new Headers(init.headers).get("authorization");

      if (authorization !== `Bearer ${ACCESS_TOKEN}`) {
        return Response.json({ ok: false, error: "no_permission" });
      }

      const manifest: Heard["manifest"] = JSON.parse(form.get("manifest") ?? "null");

      if (manifest.display_information.name.includes("&")) {
        return Response.json({
          ok: false,
          error: "invalid_manifest",
          errors: [{ message: "is invalid", pointer: "/display_information/name" }],
        });
      }

      if (updateRefusal !== undefined) {
        return Response.json({
          ok: false,
          error: updateRefusal,
          errors:
            updateRefusedAt === undefined
              ? []
              : [{ message: "is invalid", pointer: updateRefusedAt }],
        });
      }

      updated.push(manifest);
      updatedBy.push(authorization);

      return Response.json({ ok: true, app_id: form.get("app_id") });
    }

    assert.equal(url, "https://slack.com/api/apps.manifest.create");

    heard.push({
      authorization: new Headers(init.headers).get("authorization"),
      manifest: JSON.parse(form.get("manifest") ?? "null"),
    });

    if (refusal !== undefined) {
      return Response.json({
        ok: false,
        error: refusal,
        response_metadata: { messages: refusalMessages ?? [] },
      });
    }

    return Response.json({
      ok: true,
      app_id: appId,
      credentials: {
        client_id: "1.2",
        client_secret: CLIENT_SECRET,
        verification_token: "verification-fixture",
        signing_secret: SIGNING_SECRET,
      },
      oauth_authorize_url: "https://slack.com/oauth/v2/authorize?client_id=1.2",
    });
  });

  return { layer, heard, updated, updatedBy, icons, appId };
}

const teamChannels: SlackWebApi = (method) =>
  Effect.succeed(
    method === "conversations.list"
      ? {
          ok: true,
          channels: [
            { id: "C0001", name: "releases" },
            { id: "C0002", name: "layoffs", is_private: true },
          ],
        }
      : { ok: false, error: "unknown_method" },
  );

const openManagerWithToken = (
  slack: Layer.Layer<HttpClient.HttpClient>,
  title: string | null = "Test",
) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const userId = yield* openAccount;
    const workspaceId = yield* openWorkspace(userId);
    const agent = yield* openManagerAgent(userId, workspaceId);

    yield* db.update(agentTable).set({ title }).where(eq(agentTable.id, agent.id));

    yield* linkSlackInstallation({
      organizationId: workspaceId,
      teamId: TEAM_ID,
      teamName: "Team",
      teamUrl: "https://team.slack.com/",
      userId,
    });

    yield* saveSlackConfigToken(ring, yield* memberDb(userId), {
      workspaceId,
      accessToken: Redacted.make(ACCESS_TOKEN),
      refreshToken: Redacted.make("config-refresh-fixture-token"),
      accessTokenExpiresAt: new Date(Date.UTC(2100, 0, 1)),
    });

    const services = Layer.mergeAll(
      Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
      Layer.succeed(Database, db),
      Layer.succeed(Clock.Clock, yield* Clock.Clock),
      Layer.succeed(HostedEnvironment, ENVIRONMENT),
      Layer.succeed(SlackBot, slackBotOver(teamChannels)),
      slack,
    );

    const post = (path: string, handle: string | undefined, byUserId: string) =>
      Effect.gen(function* () {
        const response = yield* hostedAnswer(
          { slackManagerApp: procedures },
          services,
          new Request(new URL(`/api/workspaces/slack-manager-app/${path}`, ORIGIN), {
            method: "POST",
            headers: { authorization: `Bearer ${byUserId}`, "content-type": "application/json" },
            body: JSON.stringify({ workspaceId, agentId: agent.id, handle }),
          }),
        );

        return { status: response.status, text: yield* Effect.promise(() => response.text()) };
      });

    const create = (handle?: string, byUserId = userId) => post("create", handle, byUserId);

    const install = (handle: string) =>
      Effect.map(post("install-url", handle, userId), ({ text }) => JSON.parse(text));

    const rename = (handle: string, byUserId = userId) =>
      Effect.map(post("rename", handle, byUserId), ({ text }) => JSON.parse(text));

    const installed = (appId: string) =>
      installSlackManagerApp(ring, {
        organizationId: workspaceId,
        agentId: agent.id,
        appId,
        botToken: Redacted.make("bot-fixture-token"),
        botUserId: "U0001",
        botId: "B0001",
        scopes: ["chat:write"],
      });

    const list = (byUserId = userId) =>
      Effect.gen(function* () {
        const url = new URL("/api/workspaces/slack-manager-app", ORIGIN);
        url.searchParams.set("workspaceId", workspaceId);

        const response = yield* hostedAnswer(
          { slackManagerApp: procedures },
          services,
          new Request(url, { headers: { authorization: `Bearer ${byUserId}` } }),
        );

        return JSON.parse(yield* Effect.promise(() => response.text()));
      });

    const renamed = (title: string, byUserId = userId) =>
      Effect.gen(function* () {
        const before = Option.getOrThrow(yield* readAgent(byUserId, agent.id));
        yield* db.update(agentTable).set({ title }).where(eq(agentTable.id, agent.id));
        const stored = Option.getOrThrow(yield* readAgent(byUserId, agent.id));

        yield* pushedManagerSlackApp(byUserId, stored, before.title, ORIGIN).pipe(
          Effect.provide(services),
        );
      });

    const facedByTool = (face: ManagerFace) => {
      const agentSessions = fakeAgentSessions().agentSessions(userId);

      return runUpdateAgent(
        {
          caller: { kind: AGENT_CALLER.MEMBER, userId, workspaceId, clientId: "client-fixture" },
          agentSessions,
          agentSessionsAs: () => agentSessions,
          writer: storeWriter({ tools: {} }),
          clientKey: randomUUID(),
        },
        { agentId: agent.id, face: { ...face } },
      ).pipe(
        Effect.provide(
          Layer.mergeAll(NO_GITHUB, memorySandbox().layer, modelCatalogLayer, services),
        ),
      );
    };

    const teammate = Effect.gen(function* () {
      const teammateId = yield* openAccount;

      yield* joinWorkspace(workspaceId, teammateId);
      yield* saveSlackConfigToken(ring, yield* memberDb(teammateId), {
        workspaceId,
        accessToken: Redacted.make(TEAMMATE_ACCESS_TOKEN),
        refreshToken: Redacted.make("teammate-config-refresh-fixture-token"),
        accessTokenExpiresAt: new Date(Date.UTC(2100, 0, 1)),
      });

      return teammateId;
    });

    const madePrivate = Effect.gen(function* () {
      yield* joinManager(agent.id, userId, MANAGER_MEMBER_ROLE.OWNER);
      yield* closeToEveryone(agent.id);
    });

    const creatorLeaves = leaveWorkspace(workspaceId, userId);

    return {
      userId,
      workspaceId,
      agentId: agent.id,
      create,
      install,
      rename,
      installed,
      list,
      renamed,
      facedByTool,
      teammate,
      madePrivate,
      creatorLeaves,
    };
  });

it.layer(getTestDB())("creating a Manager's Slack app", (it) => {
  it.effect(
    "creates it from its manifest under the picked handle on the member's config token once, listing its state, its default handle, and the team's public channels while it is unmade, keeping its secrets sealed and out of the answer",
    () =>
      Effect.gen(function* () {
        const slack = slackApi();
        const manager = yield* openManagerWithToken(slack.layer);
        const before = yield* manager.list();
        const first = yield* manager.create(" release-bot ");
        const second = yield* manager.create();
        const after = yield* manager.list();

        assert.deepEqual(
          [before.channelNames, after.channelNames, before.managers[0].defaultHandle],
          [["releases"], undefined, "Test Manager"],
        );

        assert.deepEqual(
          [before, after].map(({ managers }) =>
            managers.map(({ agentId, state }: SlackManagerAppRow) => [agentId, state]),
          ),
          [
            [[manager.agentId, SLACK_MANAGER_APP_ROW_STATE.NONE]],
            [[manager.agentId, SLACK_MANAGER_APP_ROW_STATE.CREATED]],
          ],
        );

        assert.deepEqual(
          [first, second].map(({ status, text }) => [status, JSON.parse(text)]),
          [
            [HOSTED_HTTP_STATUS.OK, { app: { appId: slack.appId, state: "created" } }],
            [HOSTED_HTTP_STATUS.OK, { app: { appId: slack.appId, state: "created" } }],
          ],
        );
        assert.deepEqual(
          slack.heard.map(({ authorization, manifest }) => [
            authorization,
            manifest.oauth_config.redirect_urls,
            manifest.features.bot_user.display_name,
          ]),
          [
            [
              `Bearer ${ACCESS_TOKEN}`,
              [`${ORIGIN}/api/slack/managers/${manager.agentId}/oauth`],
              "release-bot",
            ],
          ],
        );
        assert.ok(!first.text.includes(CLIENT_SECRET) && !first.text.includes(SIGNING_SECRET));
        assert.deepEqual(
          slack.icons.map(([appId, url]) => [
            appId,
            url?.startsWith(`${ORIGIN}/api/slack/manager-face?`),
          ]),
          [[slack.appId, true]],
        );

        const stored = Option.getOrThrow(
          yield* slackManagerAppOfAgent(ring, yield* memberDb(manager.userId), {
            organizationId: manager.workspaceId,
            agentId: manager.agentId,
          }),
        );

        assert.deepEqual(
          [
            stored.teamId,
            Redacted.value(stored.clientSecret),
            Redacted.value(stored.signingSecret),
            stored.handle,
          ],
          [TEAM_ID, CLIENT_SECRET, SIGNING_SECRET, "release-bot"],
        );
      }),
  );

  it.effect(
    "a private Manager's member lists it and creates its app; a workspace member outside it can neither, nor rename it",
    () =>
      Effect.gen(function* () {
        const slack = slackApi();
        const manager = yield* openManagerWithToken(slack.layer);
        yield* manager.madePrivate;
        const outsider = yield* manager.teammate;

        expect((yield* manager.create(undefined, outsider)).status).toBe(
          HOSTED_HTTP_STATUS.NOT_FOUND,
        );
        expect((yield* manager.list(outsider)).managers).toEqual([]);
        expect(slack.heard).toEqual([]);

        const created = yield* manager.create();

        expect(JSON.parse(created.text)).toEqual({
          app: { appId: slack.appId, state: SLACK_MANAGER_APP_ROW_STATE.CREATED },
        });
        expect(yield* manager.rename("taken", outsider)).toEqual({
          error: HOSTED_API_ERROR.NOT_FOUND,
        });
        expect(slack.updated).toEqual([]);
        expect((yield* manager.list()).managers).toMatchObject([
          { agentId: manager.agentId, state: SLACK_MANAGER_APP_ROW_STATE.CREATED },
        ]);
      }),
  );

  it.effect(
    "answers Slack's refusal of a typed handle without Slack's own words, never retrying under another name and storing nothing",
    () =>
      Effect.gen(function* () {
        const manager = yield* openManagerWithToken(
          slackApi({
            refusal: "invalid_manifest",
            refusalMessages: [
              "[ERROR] must be a valid URL [json-pointer:/settings/event_subscriptions/request_url]",
            ],
          }).layer,
        );

        const refused = yield* manager.create("release-bot");

        assert.deepEqual(
          [refused.status, JSON.parse(refused.text)],
          [
            HOSTED_HTTP_STATUS.OK,
            {
              app: null,
              failure: "slack_refused",
            },
          ],
        );
        assert.ok(
          Option.isNone(
            yield* slackManagerAppOfAgent(ring, yield* memberDb(manager.userId), {
              organizationId: manager.workspaceId,
              agentId: manager.agentId,
            }),
          ),
        );
      }),
  );

  it.effect("answers that Slack refused the suggested name, trying no other", () =>
    Effect.gen(function* () {
      const slack = slackApi({
        refusal: "invalid_manifest",
        refusalMessages: ["is invalid [json-pointer:/display_information/name]"],
      });

      const manager = yield* openManagerWithToken(slack.layer, "Growth & Customers");
      const created = yield* manager.create();

      const stored = yield* slackManagerAppOfAgent(ring, yield* memberDb(manager.userId), {
        organizationId: manager.workspaceId,
        agentId: manager.agentId,
      });

      assert.deepEqual(
        [
          JSON.parse(created.text),
          slack.heard.map(({ manifest }) => manifest.features.bot_user.display_name),
          Option.isNone(stored),
        ],
        [{ app: null, failure: "name_refused" }, ["Growth & Customers"], true],
      );
    }),
  );

  it.effect("creates the app and answers Slack's install page in one install press", () =>
    Effect.gen(function* () {
      const slack = slackApi();
      const manager = yield* openManagerWithToken(slack.layer);
      const opened = yield* manager.install("release-bot");
      const authorize = new URL(opened.url);

      assert.deepEqual(
        [
          authorize.origin + authorize.pathname,
          authorize.searchParams.get("client_id"),
          slack.heard.map(({ manifest }) => manifest.features.bot_user.display_name),
          slack.updated.length,
        ],
        ["https://slack.com/oauth/v2/authorize", "1.2", ["release-bot"], 0],
      );
    }),
  );

  it.effect("still answers the created app when Slack refuses its icon", () =>
    Effect.gen(function* () {
      const slack = slackApi({ iconRefusal: "not_allowed_token_type" });
      const manager = yield* openManagerWithToken(slack.layer);
      const created = yield* manager.create();

      assert.deepEqual(
        [created.status, JSON.parse(created.text), slack.icons.length],
        [HOSTED_HTTP_STATUS.OK, { app: { appId: slack.appId, state: "created" } }, 1],
      );
    }),
  );

  it.effect("describes the app by the Manager's owner and page, whoever's save pushes it", () =>
    Effect.gen(function* () {
      const slack = slackApi();
      const manager = yield* openManagerWithToken(slack.layer);
      const teammateId = yield* manager.teammate;
      const db = yield* Database;

      yield* db.update(user).set({ name: "Grace Hopper" }).where(eq(user.id, teammateId));
      yield* manager.create();
      yield* manager.renamed("Releases", teammateId);

      const description = `Vespin Manager created by Test User. https://vespin.dev/workspace-${manager.workspaceId}/agent/${manager.agentId}`;

      assert.deepEqual(
        [...slack.heard.map(({ manifest }) => manifest), ...slack.updated].map(
          ({ features }) => features.agent_view.agent_description,
        ),
        [description, description],
      );
    }),
  );

  it.effect("pushes a rename to the app on save, keeping the handle the member picked", () =>
    Effect.gen(function* () {
      const slack = slackApi();
      const manager = yield* openManagerWithToken(slack.layer);

      yield* manager.create("release-bot");
      yield* manager.renamed("Releases");

      assert.deepEqual(
        slack.updated.map((manifest) => [
          manifest.display_information.name,
          manifest.features.bot_user.display_name,
        ]),
        [["release-bot", "release-bot"]],
      );
    }),
  );

  it.effect("sets the app's icon when update_agent changes only the Manager's face", () =>
    Effect.gen(function* () {
      const slack = slackApi();
      const manager = yield* openManagerWithToken(slack.layer);
      const face = { character: MANAGER_FACE_CHARACTER.CAT, color: MANAGER_FACE_COLOR.TEAL };

      yield* manager.create();
      const answer = yield* manager.facedByTool(face);

      assert.equal(answer.status, "accepted", JSON.stringify(answer));
      assert.deepEqual(slack.icons.slice(1), [[slack.appId, managerFacePictureUrl(ORIGIN, face)]]);
    }),
  );

  it.effect(
    "moves a name nobody picked along with every retitle, even after one Slack refused, and keeps its suffix where the title is taken",
    () =>
      Effect.gen(function* () {
        const slack = slackApi();
        const manager = yield* openManagerWithToken(slack.layer);

        yield* manager.create();
        yield* manager.renamed("Growth");
        yield* manager.renamed("Quarterly release coordination and triage");
        yield* manager.renamed("Releases");
        yield* manager.renamed("Growth & Customers");

        const stored = yield* slackManagerAppOfAgent(ring, yield* memberDb(manager.userId), {
          organizationId: manager.workspaceId,
          agentId: manager.agentId,
        });

        assert.deepEqual(
          [
            slack.heard.map(({ manifest }) => manifest.features.bot_user.display_name),
            slack.updated.map((manifest) => manifest.features.bot_user.display_name),
            Option.map(stored, ({ handle }) => handle),
          ],
          [
            ["Test Manager"],
            ["Growth", "Quarterly release coordination and", "Releases Manager"],
            Option.some("Releases Manager"),
          ],
        );

        yield* manager.renamed("Growth and Customers");

        assert.equal(slack.updated.at(-1)?.features.bot_user.display_name, "Growth and Customers");
      }),
  );

  it.effect("keeps a name the member typed, even one that matches the title", () =>
    Effect.gen(function* () {
      const slack = slackApi();
      const manager = yield* openManagerWithToken(slack.layer, "Product");

      yield* manager.create();
      yield* manager.rename("Growth");
      yield* manager.renamed("Growth");
      yield* manager.renamed("Support");

      assert.equal(slack.updated.at(-1)?.features.bot_user.display_name, "Growth");
    }),
  );

  it.effect("names an app that stored no handle after its Manager", () =>
    Effect.gen(function* () {
      const slack = slackApi();
      const manager = yield* openManagerWithToken(slack.layer, null);

      yield* createSlackManagerApp(ring, yield* memberDb(manager.userId), {
        organizationId: manager.workspaceId,
        agentId: manager.agentId,
        appId: slack.appId,
        teamId: TEAM_ID,
        clientId: "1.2",
        clientSecret: Redacted.make(CLIENT_SECRET),
        signingSecret: Redacted.make(SIGNING_SECRET),
      });
      yield* manager.renamed("Growth");

      const stored = yield* slackManagerAppOfAgent(ring, yield* memberDb(manager.userId), {
        organizationId: manager.workspaceId,
        agentId: manager.agentId,
      });

      assert.deepEqual(
        [
          slack.updated.map((manifest) => manifest.features.bot_user.display_name),
          Option.map(stored, ({ handle }) => handle),
        ],
        [["Growth"], Option.some("Growth")],
      );
    }),
  );

  it.effect("keeps the rename and the old handle when Slack refuses the push", () =>
    Effect.gen(function* () {
      const slack = slackApi({ updateRefusal: "invalid_manifest" });
      const manager = yield* openManagerWithToken(slack.layer, "Product");

      yield* manager.create();
      yield* manager.renamed("Releases");

      const stored = yield* slackManagerAppOfAgent(ring, yield* memberDb(manager.userId), {
        organizationId: manager.workspaceId,
        agentId: manager.agentId,
      });

      assert.deepEqual(
        Option.map(stored, ({ handle }) => handle),
        Option.some("Product"),
      );
    }),
  );

  it.effect(
    "pushes a teammate's save with the creator's config token, which Slack lets change the app",
    () =>
      Effect.gen(function* () {
        const slack = slackApi();
        const manager = yield* openManagerWithToken(slack.layer);

        yield* manager.create();
        yield* manager.renamed("Releases", yield* manager.teammate);

        assert.deepEqual(
          slack.updated.map((manifest, index) => [
            manifest.display_information.name,
            slack.updatedBy[index],
          ]),
          [["Releases Manager", `Bearer ${ACCESS_TOKEN}`]],
        );
      }),
  );

  it.effect("never pushes with the config token of a creator who left the workspace", () =>
    Effect.gen(function* () {
      const slack = slackApi();
      const manager = yield* openManagerWithToken(slack.layer);

      yield* manager.create();
      const teammateId = yield* manager.teammate;
      yield* manager.creatorLeaves;
      yield* manager.renamed("Releases", teammateId);

      assert.deepEqual(slack.updatedBy, []);
    }),
  );
});

it.layer(getTestDB())("renaming a Manager's Slack app", (it) => {
  it.effect(
    "pushes the new handle to Slack as the app's name and its bot's, whatever the title, and lists it, with a link to open the app once installed",
    () =>
      Effect.gen(function* () {
        const slack = slackApi();
        const manager = yield* openManagerWithToken(slack.layer);

        yield* manager.create("release-bot");
        const created = yield* manager.list();
        yield* manager.installed(slack.appId);
        const answer = yield* manager.rename("Ship captain");
        const after = yield* manager.list();

        assert.deepEqual(answer, { handle: "Ship captain" });
        assert.deepEqual(
          slack.updated.map((manifest) => [
            manifest.display_information.name,
            manifest.features.bot_user.display_name,
          ]),
          [["Ship captain", "Ship captain"]],
        );
        assert.deepEqual(
          [created, after].map(({ managers }) =>
            managers.map(({ handle, slackUrl }: SlackManagerAppRow) => [handle, slackUrl]),
          ),
          [
            [["release-bot", undefined]],
            [["Ship captain", `https://slack.com/app_redirect?app=${slack.appId}&team=${TEAM_ID}`]],
          ],
        );
      }),
  );

  it.effect(
    "keeps the old handle when it would block a public channel's name or Slack refuses it",
    () =>
      Effect.gen(function* () {
        const slack = slackApi({
          updateRefusal: "invalid_manifest",
          updateRefusedAt: "/display_information/name",
        });

        const manager = yield* openManagerWithToken(slack.layer);

        yield* manager.create("release-bot");
        const clashing = yield* manager.rename("Releases");
        const refused = yield* manager.rename("Ship captain");

        const stored = yield* slackManagerAppOfAgent(ring, yield* memberDb(manager.userId), {
          organizationId: manager.workspaceId,
          agentId: manager.agentId,
        });

        assert.deepEqual(
          [clashing, refused, Option.map(stored, ({ handle }) => handle)],
          [
            { handle: null, clashingChannel: "releases" },
            { handle: null, failure: "name_refused" },
            Option.some("release-bot"),
          ],
        );
      }),
  );
});
