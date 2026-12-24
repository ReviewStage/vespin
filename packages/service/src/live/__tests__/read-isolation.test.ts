import { expect, it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import {
  notePullRequestsMoved,
  PULL_REQUEST_MOVE,
} from "@repo/database/models/github-pull-request-moves";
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
import { Clock, Context, Duration, Effect, Layer, Option } from "effect";
import { SqlClient } from "effect/sql";
import { HostedEnvironment } from "../../environment.js";
import { HOSTED_HTTP_STATUS } from "../../http/http.js";
import { modelCatalogOf } from "../../providers/model-catalog.js";
import { SlackBot, slackBotOver } from "../../slack/slack-bot.js";
import { AGENT_KEY_RING } from "../../testing/agent-credentials.js";
import { boundLiveReads } from "../../testing/bound-live-reads.js";
import {
  connectWorkspaceGitHub,
  githubReaching,
  type InstallationFixture,
  repositoryIdOf,
} from "../../testing/github-app-fake.js";
import { noHostedEnvironment } from "../../testing/hosted-environment.js";
import { hostedAnswer } from "../../testing/hosted-route.js";
import {
  CONNECTOR_ASKED_NOTHING,
  integrationConnectOf,
} from "../../testing/integration-connect.js";
import { LinearApp, linearAppService } from "../../triggers/linear/linear-app-config.js";
import { SentryApp, sentryAppService } from "../../triggers/sentry/sentry-app-config.js";
import { liveProcedures } from "../live-procedures.js";
import type { BoundLiveRead } from "../live-read-binding.js";

const ORIGIN = "https://app.test";

const SETTLED_FROM = "1000";

const SHORTEST_HOLD = Duration.seconds(20);

const READS = await boundLiveReads();

const ANSWERED: ReadonlySet<number> = new Set([
  HOSTED_HTTP_STATUS.OK,
  HOSTED_HTTP_STATUS.BAD_REQUEST,
  HOSTED_HTTP_STATUS.FORBIDDEN,
  HOSTED_HTTP_STATUS.NOT_FOUND,
]);

const idsOf = (tenant: TestTenant) => [
  tenant.taskId,
  tenant.settledTaskId,
  tenant.agentId,
  tenant.managerId,
  tenant.automationId,
  tenant.itemId,
  tenant.pictureId,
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
  ["device", (tenant) => [tenant.deviceId]],
  ["page", (tenant) => [tenant.taskPageId]],
  ["media", (tenant) => [tenant.pictureId]],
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

type Asked = Readonly<Record<string, string>>;

function withoutZeroCounts(text: string, { personId }: Asked): string {
  if (personId === undefined) return text;
  const row = JSON.stringify({ personId, assigned: 0, created: 0, agents: 0 });

  return text.replaceAll(JSON.stringify(row).slice(1, -1), "");
}

function argumentsOf(read: BoundLiveRead, tenants: readonly TestTenant[]): readonly Asked[] {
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

function pollsOf(read: BoundLiveRead, settledBeforeTwo: number): readonly Asked[] {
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
  }

  return { ...seeded, installations };
});

class Tenants extends Context.Service<Tenants, Effect.Success<typeof openTenants>>()(
  "ReadIsolationTenants",
) {}

const SEEDED = Layer.effect(Tenants, openTenants).pipe(Layer.provideMerge(getTestDB()));

const ask = (read: BoundLiveRead, userId: string, asked: Asked) =>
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

it.effect("covers every live read the service registers", () =>
  Effect.gen(function* () {
    const procedures = liveProcedures({
      resolveUserId: () => Effect.succeedNone,
      workspaces: yield* fakeWorkspaceSeams,
    });

    expect(READS.map((read) => read.name).toSorted()).toEqual(Object.keys(procedures).toSorted());
  }).pipe(Effect.provide(getTestDB())),
);

it.layer(SEEDED)("a live read asked by a member of tenant one", (it) => {
  for (const read of READS) {
    it.effect(`${read.name} answers no row of tenant two, and tenant two its own`, () =>
      Effect.gen(function* () {
        const { one, two, settledBeforeTwo, wordsOfTwo } = yield* Tenants;
        const polls = pollsOf(read, settledBeforeTwo);
        const leaks: unknown[] = [];

        for (const asked of argumentsOf(read, [one, two])) {
          for (const poll of polls) {
            const { status, text } = yield* ask(read, one.userId, { ...asked, ...poll });
            const said = withoutZeroCounts(text, asked);
            const words = wordsOfTwo.filter((word) => said.includes(word));

            if (words.length > 0 || !ANSWERED.has(status))
              leaks.push({ asked, poll, status, words });
          }
        }

        expect(leaks).toEqual([]);
        const unheld: Asked[] = [];

        for (const poll of polls) {
          let held = false;

          for (const asked of argumentsOf(read, [two])) {
            const { text } = yield* ask(read, two.userId, { ...asked, ...poll });
            const said = withoutZeroCounts(text, asked);
            held ||= wordsOfTwo.some((word) => said.includes(word));
          }

          if (!held) unheld.push(poll);
        }

        expect(unheld, `the seed gives tenant two no row of ${read.name}`).toEqual([]);
      }),
    );
  }
});
