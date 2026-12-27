import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import {
  openAgentEnvironment,
  setAgentVariables,
} from "@repo/database/models/agent-environment-store";
import {
  addCustomMcpServer,
  readCustomMcpServer,
} from "@repo/database/models/custom-mcp-server-store";
import { readGitHubTokenRow, saveGitHubToken } from "@repo/database/models/github-token-store";
import {
  type KeyRing,
  openCustomMcpCredential,
  openGitHubToken,
  openProviderKey,
  openWorkspaceProviderKey,
  parseKeyRing,
  sealAgentVariable,
  sealCustomMcpCredential,
  sealGitHubToken,
  sealProviderKey,
  sealWorkspaceProviderKey,
  sealWorkspaceVariable,
} from "@repo/database/models/provider-key-seal";
import {
  listEveryProviderKeyRow,
  listProviderKeyRows,
  saveProviderKey,
  saveWorkspaceProviderKey,
} from "@repo/database/models/provider-key-store";
import {
  saveSlackConfigToken,
  slackConfigTokenOf,
} from "@repo/database/models/slack-config-token-store";
import {
  heldSlackMemberToken,
  linkSlackInstallation,
  openSlackBot,
  saveSlackBotToken,
  saveSlackMemberToken,
} from "@repo/database/models/slack-installation-store";
import {
  createSlackManagerApp,
  installSlackManagerApp,
  slackManagerAppOfAgent,
} from "@repo/database/models/slack-manager-app-store";
import {
  openWorkspaceEnvironmentNamingSecrets,
  setWorkspaceVariables,
} from "@repo/database/models/workspace-environment-store";
import { accountProviderKey } from "@repo/database/schemas/account-provider-key";
import { user } from "@repo/database/schemas/auth";
import { customMcpServer } from "@repo/database/schemas/custom-mcp-server";
import { githubPersonalToken } from "@repo/database/schemas/github-personal-token";
import { getTestDB, openAccount, openPrivateManager, openWorkspace } from "@repo/database/testing";
import { CUSTOM_MCP_AUTH, CUSTOM_MCP_STATUS } from "@repo/features/custom-mcp-wire";
import {
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_PROVIDER,
  type ProviderKeyKind,
  type ProviderKeyProvider,
} from "@repo/features/provider-key-wire";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { Effect, Option, Redacted, Result } from "effect";
import { HOSTED_API_ERROR, HOSTED_HTTP_STATUS } from "../http/http.js";
import { handleProviderKeyRewrap, type ProviderKeyRewrapOptions } from "./provider-key-rewrap.js";

const KEK = {
  ONE: `1:${Buffer.alloc(32, 1).toString("base64")}`,
  TWO: `2:${Buffer.alloc(32, 2).toString("base64")}`,
} as const;

function ring(value: string): KeyRing {
  const parsed = parseKeyRing(Redacted.make(value));

  if (Result.isFailure(parsed)) return expect.unreachable(`not a ring: ${parsed.failure}`);

  return parsed.success;
}

const storeKey = (
  keys: KeyRing,
  userId: string,
  workspaceId: string,
  provider: ProviderKeyProvider,
  key: string,
  kind: ProviderKeyKind = PROVIDER_KEY_KIND.API_KEY,
) =>
  saveProviderKey({
    userId,
    workspaceId,
    provider,
    kind,
    sealed: sealProviderKey(keys, { userId, provider, kind }, Redacted.make(key)),
    hint: "sk-…test",
    fastAccess: null,
    now: new Date(0),
  });

const openedUnder = (
  keys: KeyRing,
  userId: string,
  workspaceId: string,
  kind: ProviderKeyKind = PROVIDER_KEY_KIND.API_KEY,
) =>
  Effect.map(listProviderKeyRows(userId, workspaceId, kind), (rows) =>
    rows.map((row) => {
      const opened = openProviderKey(keys, { userId, provider: row.provider, kind }, row);

      return [
        row.provider,
        row.keyVersion,
        Result.isSuccess(opened) ? Redacted.value(opened.success) : "unreadable",
      ];
    }),
  );

it.layer(getTestDB())("the provider key rewrap", (it) => {
  it.effect(
    "the endpoint rewraps only for a POST under the deployment's secret, and answers the counts and the version they moved onto",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;
        yield* db.delete(accountProviderKey);
        yield* db.delete(githubPersonalToken);
        const owner = `user-${randomUUID()}`;
        yield* db.insert(user).values({ id: owner, name: "Test User", email: `${owner}@app.test` });
        const workspace = yield* openWorkspace(owner);
        yield* storeKey(
          ring(KEK.ONE),
          owner,
          workspace,
          PROVIDER_KEY_PROVIDER.OPENAI,
          "sk-proj-endpoint-openai",
        );
        const secret = Redacted.make("cron-secret-for-this-test");
        const keys = Redacted.make(`${KEK.TWO},${KEK.ONE}`);

        const ask = (
          init: { method?: string; bearer?: string },
          held: Pick<ProviderKeyRewrapOptions, "cronSecret" | "keys"> = {
            cronSecret: secret,
            keys,
          },
        ) =>
          Effect.gen(function* () {
            const response = yield* handleProviderKeyRewrap({
              request: new Request("https://app.test/api/maintenance/provider-keys-rewrap", {
                method: init.method ?? "POST",
                headers:
                  init.bearer === undefined ? {} : { authorization: `Bearer ${init.bearer}` },
              }),
              ...held,
            });

            return { status: response.status, body: yield* Effect.promise(() => response.json()) };
          });

        const wrongMethod = yield* ask({ method: "GET", bearer: "cron-secret-for-this-test" });
        const noBearer = yield* ask({});
        const wrongBearer = yield* ask({ bearer: "not-the-secret" });

        const noRing = yield* ask(
          { bearer: "cron-secret-for-this-test" },
          { cronSecret: secret, keys: undefined },
        );

        const moved = yield* ask({ bearer: "cron-secret-for-this-test" });

        expect(wrongMethod).toEqual({
          status: HOSTED_HTTP_STATUS.METHOD_NOT_ALLOWED,
          body: { error: HOSTED_API_ERROR.METHOD_NOT_ALLOWED },
        });

        for (const refused of [noBearer, wrongBearer]) {
          expect(refused).toEqual({
            status: HOSTED_HTTP_STATUS.UNAUTHORIZED,
            body: { error: HOSTED_API_ERROR.INVALID_TOKEN },
          });
        }

        expect(noRing).toEqual({
          status: HOSTED_HTTP_STATUS.SERVICE_UNAVAILABLE,
          body: { error: HOSTED_API_ERROR.UNAVAILABLE },
        });
        expect(moved.status).toBe(HOSTED_HTTP_STATUS.OK);
        expect(moved.body).toEqual({
          version: 2,
          moved: 1,
          current: 0,
          changed: 0,
          unreadable: 0,
        });
        expect(yield* openedUnder(ring(KEK.TWO), owner, workspace)).toEqual([
          [PROVIDER_KEY_PROVIDER.OPENAI, 2, "sk-proj-endpoint-openai"],
        ]);
      }),
  );

  it.effect("every lasting secret opens after a rotation with the old key dropped", () =>
    Effect.gen(function* () {
      const db = yield* Database;
      yield* db.delete(accountProviderKey);
      yield* db.delete(githubPersonalToken);
      const old = ring(KEK.ONE);
      const now = new Date(0);
      const userId = yield* openAccount;
      const organizationId = yield* openWorkspace(userId);
      const member = yield* memberDb(userId);
      const managed = yield* member.requireRole(organizationId, WORKSPACE_ROLE.OWNER);
      const agentId = (yield* openPrivateManager(userId, organizationId)).id;
      const serverId = randomUUID();
      const teamId = "T0001";
      const app = { organizationId, agentId, appId: "A0001" };
      const bot = { botUserId: "UBOT", botId: "B0001", scopes: ["chat:write"] };

      yield* storeKey(old, userId, organizationId, PROVIDER_KEY_PROVIDER.OPENAI, "provider-key");
      yield* saveWorkspaceProviderKey(managed, {
        provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
        sealed: sealWorkspaceProviderKey(
          old,
          { organizationId, provider: PROVIDER_KEY_PROVIDER.ANTHROPIC },
          Redacted.make("workspace-provider-key"),
        ),
        hint: "sk-…test",
        fastAccess: null,
        now,
      });
      yield* saveGitHubToken(
        member,
        sealGitHubToken(old, userId, Redacted.make("github-token")),
        { hint: "…oken", githubUserId: "1", githubLogin: "octocat", expiresAt: null },
        now,
      );
      yield* setWorkspaceVariables(
        managed,
        [
          {
            name: "SHARED",
            sealed: sealWorkspaceVariable(
              old,
              { organizationId, name: "SHARED" },
              Redacted.make("workspace-variable"),
            ),
          },
        ],
        true,
        now,
      );
      yield* setAgentVariables(
        member,
        agentId,
        [
          {
            name: "OWN",
            sealed: sealAgentVariable(
              old,
              { organizationId, agentId, name: "OWN" },
              Redacted.make("agent-variable"),
            ),
          },
        ],
        true,
        now,
      );
      yield* addCustomMcpServer(
        { organizationId, userId },
        {
          id: serverId,
          name: "docs",
          url: "https://mcp.example.com",
          auth: CUSTOM_MCP_AUTH.HEADER,
          status: CUSTOM_MCP_STATUS.CONNECTED,
          sealed: sealCustomMcpCredential(
            old,
            { userId, serverId },
            Redacted.make("mcp-credential"),
          ),
          tools: [],
          at: now,
        },
      );
      const [original] = yield* db.select().from(customMcpServer);

      if (original === undefined) return expect.unreachable("the MCP server is gone");

      const elsewhere = yield* openWorkspace(userId);
      yield* db
        .insert(customMcpServer)
        .values({ ...original, id: randomUUID(), organizationId: elsewhere });

      yield* linkSlackInstallation({
        organizationId,
        teamId,
        teamName: "Team",
        teamUrl: "https://team.slack.com/",
        userId,
      });
      yield* saveSlackBotToken(old, {
        organizationId,
        teamId,
        appId: "A0000",
        ...bot,
        enterpriseId: null,
        isEnterpriseInstall: false,
        token: Redacted.make("slack-bot-token"),
      });
      yield* saveSlackMemberToken(old, {
        organizationId,
        userId,
        teamId,
        slackUserId: "UMEMBER",
        token: Redacted.make("slack-member-token"),
        scopes: ["chat:write"],
      });
      yield* saveSlackConfigToken(old, member, {
        workspaceId: organizationId,
        accessToken: Redacted.make("slack-config-access"),
        refreshToken: Redacted.make("slack-config-refresh"),
        accessTokenExpiresAt: now,
      });
      yield* createSlackManagerApp(old, member, {
        ...app,
        teamId,
        clientId: "1.2",
        clientSecret: Redacted.make("manager-client-secret"),
        signingSecret: Redacted.make("manager-signing-secret"),
        handle: "manager",
      });
      yield* installSlackManagerApp(old, {
        ...app,
        ...bot,
        botToken: Redacted.make("manager-bot-token"),
      });

      const rewrap = Effect.gen(function* () {
        const response = yield* handleProviderKeyRewrap({
          request: new Request("https://app.test/api/maintenance/provider-keys-rewrap", {
            method: "POST",
            headers: { authorization: "Bearer cron-secret-for-this-test" },
          }),
          cronSecret: Redacted.make("cron-secret-for-this-test"),
          keys: Redacted.make(`${KEK.TWO},${KEK.ONE}`),
        });

        return yield* Effect.promise(() => response.json());
      });

      expect(yield* rewrap).toEqual({
        version: 2,
        moved: 14,
        current: 0,
        changed: 0,
        unreadable: 0,
      });
      expect(yield* rewrap).toEqual({
        version: 2,
        moved: 0,
        current: 14,
        changed: 0,
        unreadable: 0,
      });

      const next = ring(KEK.TWO);
      const github = yield* readGitHubTokenRow(member);
      const copied = yield* readCustomMcpServer({ organizationId: elsewhere, userId }, "docs");
      const mcp = yield* readCustomMcpServer({ organizationId, userId }, "docs");
      const slackBot = Option.getOrThrow(yield* openSlackBot(next, organizationId));

      const slackMember = Option.getOrThrow(
        yield* heldSlackMemberToken(next, member, organizationId),
      );

      const config = Option.getOrThrow(yield* slackConfigTokenOf(next, member, organizationId));

      const manager = Option.getOrThrow(
        yield* slackManagerAppOfAgent(next, member, { organizationId, agentId }),
      );

      const shared = (yield* listEveryProviderKeyRow()).find((row) => row.userId === null);

      if (
        github === undefined ||
        mcp?.sealed === undefined ||
        copied?.sealed === undefined ||
        shared === undefined
      ) {
        return expect.unreachable("a row is gone");
      }

      expect(yield* openedUnder(next, userId, organizationId)).toEqual([
        [PROVIDER_KEY_PROVIDER.OPENAI, 2, "provider-key"],
      ]);
      expect(
        (yield* openWorkspaceEnvironmentNamingSecrets(next, organizationId)).environment,
      ).toEqual({
        SHARED: "workspace-variable",
      });
      expect((yield* openAgentEnvironment(next, organizationId, agentId)).environment).toEqual({
        OWN: "agent-variable",
      });
      expect(
        [
          Result.getOrThrow(openGitHubToken(next, userId, github)),
          Result.getOrThrow(openCustomMcpCredential(next, { userId, serverId }, mcp.sealed)),
          Result.getOrThrow(openCustomMcpCredential(next, { userId, serverId }, copied.sealed)),
          Result.getOrThrow(openWorkspaceProviderKey(next, shared, shared)),
          slackBot.token,
          slackMember.token,
          config.accessToken,
          config.refreshToken,
          manager.clientSecret,
          manager.signingSecret,
          Option.getOrThrow(manager.bot).token,
        ].map(Redacted.value),
      ).toEqual([
        "github-token",
        "mcp-credential",
        "mcp-credential",
        "workspace-provider-key",
        "slack-bot-token",
        "slack-member-token",
        "slack-config-access",
        "slack-config-refresh",
        "manager-client-secret",
        "manager-signing-secret",
        "manager-bot-token",
      ]);
    }),
  );
});
