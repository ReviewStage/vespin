import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import {
  notePullRequestsMoved,
  PULL_REQUEST_MOVE,
} from "@repo/database/models/github-pull-request-moves";
import { parseKeyRing } from "@repo/database/models/provider-key-seal";
import {
  fakeWorkspaceSeams,
  getTestDB,
  openTwoTenants,
  TENANT_PULL_REQUEST,
  TENANT_SEARCH_WORD,
  type TestTenant,
} from "@repo/database/testing";
import { ACCOUNT_INBOX_OUTSIDE } from "@repo/features/account-inbox-wire";
import { TRANSCRIPT_HEAD } from "@repo/features/agent-transcript-live";
import { LIVE_MODE, LIVE_PARAM } from "@repo/features/live-read";
import {
  INBOX_RECENT,
  LIVE_FIRST_PAGE,
  LIVE_POLL,
  LIVE_USER_QUERY,
} from "@repo/features/live-wire";
import { MACHINE_COMMAND_KIND } from "@repo/features/machine-command-wire";
import { THREAD_KEY } from "@repo/features/messages-live";
import { Clock, Context, Duration, Effect, Layer, Option, Result } from "effect";
import { SqlClient } from "effect/sql";
import { DiscordServer, discordServerOver } from "../discord/discord-server.js";
import { HostedEnvironment } from "../environment.js";
import { liveProcedures } from "../live/live-procedures.js";
import type { BoundLiveRead } from "../live/live-read-binding.js";
import { modelCatalogOf } from "../providers/model-catalog.js";
import { SlackBot, slackBotOver } from "../slack/slack-bot.js";
import { LinearApp, linearAppService } from "../triggers/linear/linear-app-config.js";
import { SentryApp, sentryAppService } from "../triggers/sentry/sentry-app-config.js";
import { saveWorkspaceVariables } from "../workspace-environment/workspace-environment.js";
import { AGENT_KEY_RING } from "./agent-credentials.js";
import { boundLiveReads } from "./bound-live-reads.js";
import {
  connectWorkspaceGitHub,
  githubReaching,
  type InstallationFixture,
  repositoryIdOf,
} from "./github-app-fake.js";
import { noHostedEnvironment } from "./hosted-environment.js";
import { hostedAnswer } from "./hosted-route.js";
import { CONNECTOR_ASKED_NOTHING, integrationConnectOf } from "./integration-connect.js";

const ORIGIN = "https://app.test";

const SETTLED_FROM = "1000";

const SHORTEST_HOLD = Duration.seconds(20);

export const LIVE_READS = await boundLiveReads();

const idsOf = (tenant: TestTenant) => [
  tenant.taskId,
  tenant.settledTaskId,
  tenant.closedTaskId,
  tenant.agentId,
  tenant.managerId,
  tenant.automationId,
  tenant.itemId,
  tenant.pictureId,
  tenant.closedFileId,
  tenant.taskPageId,
  tenant.agentPageId,
];

const ARGUMENTS = new Map<string, (tenant: TestTenant) => readonly string[]>([
  ["id", idsOf],
  ["workspaceId", (tenant) => [tenant.workspaceId]],
  ["personId", (tenant) => [tenant.userId, tenant.teammateId]],
  ["managerId", (tenant) => [tenant.managerId]],
  ["repository", (tenant) => [tenant.repository]],
  ["root", (tenant) => [tenant.chatId]],
  ["message", (tenant) => [tenant.chatId]],
  ["device", (tenant) => [tenant.deviceId]],
  ["page", (tenant) => [tenant.taskPageId]],
  ["media", (tenant) => [tenant.pictureId, tenant.closedFileId]],
  ["number", () => [String(TENANT_PULL_REQUEST)]],
  ["query", () => [TENANT_SEARCH_WORD]],
  ["kind", () => Object.values(THREAD_KEY)],
  ["kinds", () => [MACHINE_COMMAND_KIND.SHELL]],
]);

const SETTINGS = new Map<string, string>([
  [INBOX_RECENT.SETTLED_FROM, SETTLED_FROM],
  [ACCOUNT_INBOX_OUTSIDE.QUERY, ACCOUNT_INBOX_OUTSIDE.CARRY],
  [TRANSCRIPT_HEAD.QUERY, TRANSCRIPT_HEAD.ASKED],
]);

export type Asked = Readonly<Record<string, string>>;

export function argumentsOf(read: BoundLiveRead, tenants: readonly TestTenant[]): readonly Asked[] {
  return Object.entries(read.declaration.params).reduce<readonly Asked[]>(
    (cases, [name, param]) => {
      if (param === LIVE_PARAM.USER || param === LIVE_PARAM.SERVED) return cases;
      const values = [...new Set(tenants.flatMap((tenant) => ARGUMENTS.get(name)?.(tenant) ?? []))];
      const setting = SETTINGS.get(name);

      if (setting !== undefined) values.push(setting);
      const optional = param === LIVE_PARAM.OPTIONAL_ID || param === LIVE_PARAM.OPTIONAL_TEXT;

      if (!optional && values.length === 0)
        throw new Error(`${read.name} needs ${name}: name its values in ARGUMENTS`);

      return cases.flatMap((asked) => [
        ...(optional ? [asked] : []),
        ...values.map((value) => ({ ...asked, [name]: value })),
      ]);
    },
    [{}],
  );
}

export function pollsOf(read: BoundLiveRead, settledBeforeTwo: number): readonly Asked[] {
  if (read.declaration.mode !== LIVE_MODE.DELTA) return [{}];

  return [
    {},
    { [LIVE_POLL.SYNC]: "" },
    { [LIVE_POLL.SYNC]: String(settledBeforeTwo) },
    ...(read.delta?.page === undefined ? [] : [{ [LIVE_POLL.PAGE]: LIVE_FIRST_PAGE }]),
  ];
}

const installationOf = (tenant: TestTenant, id: number): InstallationFixture => ({
  id,
  login: tenant.mark,
  repositories: [{ owner: tenant.mark, name: "app" }],
});

export const secretValueOf = (tenant: TestTenant) => `${tenant.mark}-secret-plaintext`;

export const configValueOf = (tenant: TestTenant) => `${tenant.mark}-config-plaintext`;

const saveVariables = (tenant: TestTenant) =>
  Effect.gen(function* () {
    const ring = Result.getOrThrow(parseKeyRing(AGENT_KEY_RING));
    const { userId, workspaceId } = tenant;
    yield* saveWorkspaceVariables(ring, yield* memberDb(userId), {
      workspaceId,
      variables: [{ name: "SAVED_SECRET", value: secretValueOf(tenant) }],
      secret: true,
    });
    yield* saveWorkspaceVariables(ring, yield* memberDb(userId), {
      workspaceId,
      variables: [{ name: "SAVED_CONFIG", value: configValueOf(tenant) }],
      secret: false,
    });
  });

const storedSecrets = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  const columns = yield* sql<{ readonly table: string; readonly column: string }>`
    select table_name as "table", column_name as "column" from information_schema.columns
    where table_schema = 'public' and (column_name like '%sealed%' or column_name like '%secret_hash')
  `;

  const held = yield* Effect.forEach(
    columns,
    ({ table, column }) => sql<{ readonly secret: string }>`
      select ${sql(column)}::text as "secret" from ${sql(table)} where ${sql(column)} is not null
    `,
  );

  return held.flat().map(({ secret }) => secret);
});

const openTenants = Effect.gen(function* () {
  const seeded = yield* openTwoTenants;
  const installations: InstallationFixture[] = [];

  for (const tenant of [seeded.one, seeded.two]) {
    const installation = installationOf(tenant, 9_301 + installations.length);
    installations.push(installation);
    yield* connectWorkspaceGitHub(tenant.workspaceId, installation);

    yield* notePullRequestsMoved(
      repositoryIdOf({ owner: tenant.mark, name: "app" }),
      [
        {
          number: TENANT_PULL_REQUEST,
          head: { ref: `${tenant.mark}-branch`, sha: `${tenant.mark}-head` },
        },
      ],
      tenant.now,
      PULL_REQUEST_MOVE.OVERVIEW,
    );
    yield* saveVariables(tenant);
  }

  const secrets = [secretValueOf(seeded.one), secretValueOf(seeded.two), ...(yield* storedSecrets)];

  return { ...seeded, installations, secrets };
});

export class Tenants extends Context.Service<Tenants, Effect.Success<typeof openTenants>>()(
  "ReadIsolationTenants",
) {}

export const TENANTS_SEEDED = Layer.effect(Tenants, openTenants).pipe(
  Layer.provideMerge(getTestDB()),
);

export const ask = (read: BoundLiveRead, userId: string, asked: Asked) =>
  Effect.gen(function* () {
    const { installations } = yield* Tenants;
    const clock = yield* Clock.Clock;

    const services = Layer.mergeAll(
      Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
      Layer.succeed(Database, yield* Database),
      Layer.succeed(HostedEnvironment, {
        ...noHostedEnvironment,
        providerKeyEncryptionKeys: AGENT_KEY_RING,
      }),
      Layer.succeed(Clock.Clock, {
        ...clock,
        sleep: (duration) =>
          Duration.isGreaterThan(duration, SHORTEST_HOLD) ? Effect.void : clock.sleep(duration),
      }),
      integrationConnectOf(() => CONNECTOR_ASKED_NOTHING),
      Layer.succeed(SlackBot, slackBotOver(undefined)),
      Layer.succeed(LinearApp, linearAppService(undefined, ["LINEAR_APP_CLIENT_ID"])),
      Layer.succeed(DiscordServer, discordServerOver(undefined)),
      Layer.succeed(SentryApp, sentryAppService(undefined, ["SENTRY_APP_SLUG"])),
      githubReaching(installations).layer,
      modelCatalogOf([]),
    );

    const procedures = liveProcedures({
      resolveUserId: () => Effect.succeed(Option.some(userId)),
      workspaces: yield* fakeWorkspaceSeams,
    });

    const url = new URL(read.declaration.path, ORIGIN);

    for (const [name, value] of Object.entries(asked)) url.searchParams.set(name, value);
    url.searchParams.set(LIVE_USER_QUERY, userId);
    const response = yield* hostedAnswer({ live: procedures }, services, new Request(url));

    return { status: response.status, text: yield* Effect.promise(() => response.text()) };
  });
