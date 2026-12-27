import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database, type DatabaseServices } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { readAgent } from "@repo/database/models/agent-store";
import { listAutomations } from "@repo/database/models/automation-store";
import {
  linkIntegrationInstallation,
  markIntegrationInstallationDeleted,
} from "@repo/database/models/integration-installation-store";
import { readAgentOriginsUngated } from "@repo/database/models/origins";
import { linkSlackInstallation } from "@repo/database/models/slack-installation-store";
import { ORIGIN_KIND } from "@repo/database/origin-vocabulary";
import { agentBootTable } from "@repo/database/schemas/agent-boot";
import { member as memberTable } from "@repo/database/schemas/auth";
import {
  automationRun as automationRunTable,
  automation as automationTable,
} from "@repo/database/schemas/automation";
import { personalWorkspace } from "@repo/database/schemas/personal-workspace";
import { messages, turns } from "@repo/database/schemas/storage";
import { MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import {
  getTestDB,
  joinWorkspace,
  leaveWorkspace,
  openChiefOfStaff,
  openRunningTurn,
  openWorkspace,
  startTask,
} from "@repo/database/testing";
import { automationPath, HOSTED_API_ERROR, HOSTED_SERVICE_PATH } from "@repo/features";
import { BOOT_PHASE } from "@repo/features/agent-boot";
import { AGENT_FAILURE, AGENT_STATUS } from "@repo/features/agent-wire";
import {
  AUTOMATION_RUNS_READ,
  AUTOMATIONS_READ,
  type AutomationsLiveRows,
  automationRunsOfLiveRows,
  automationSummaryOf,
} from "@repo/features/automation-live";
import { SCHEDULE_PRESET } from "@repo/features/automation-schedule";
import {
  AUTOMATION_ACTION,
  AUTOMATION_BOUNDS,
  AUTOMATION_DEFAULT_GUARDS,
  AUTOMATION_FIRING,
  AUTOMATION_RUN_STATUS,
  AUTOMATION_SCOPE,
  AUTOMATION_TARGET,
  AUTOMATION_TRIGGER,
  AUTOMATION_WEBHOOK,
  automationAnswerSchema,
  automationListAnswerSchema,
  automationRunAnswerSchema,
  automationRunDailyAnswerSchema,
  automationRunsAnswerSchema,
  automationWorkspaceRunsAnswerSchema,
  GITHUB_TRIGGER_EVENT,
} from "@repo/features/automation-wire";
import { orderedLiveRows } from "@repo/features/live-read";
import { AGENT_DEFAULT_CHOICE, MODEL_PROVIDER } from "@repo/features/models-wire";
import {
  LINEAR_TRIGGER_EVENT,
  SENTRY_TRIGGER_EVENT,
  SLACK_TRIGGER_EVENT,
  TRIGGER_PROVIDER,
} from "@repo/features/trigger-catalog";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import {
  MESSAGE_CHANNEL,
  MESSAGE_ROLE,
  TURN_ORIGIN,
  TURN_STATUS,
  type TurnStatus,
  unparsedWire,
  type WireBoundaryInput,
} from "@repo/wire";
import { readEither } from "@repo/wire/effect";
import { sentLineId } from "@repo/wire/host-ids";
import { eq } from "drizzle-orm";
import { Clock, type Context, Effect, Layer, Option, Redacted, Result, Schema } from "effect";
import type * as HttpClient from "effect/http/HttpClient";
import { SqlClient } from "effect/sql";
import { expect } from "vitest";
import { CODER_REFUSAL } from "../agents/coder-host/bounds.js";
import {
  type AgentSessions,
  SESSION_CANCEL_OUTCOME,
  SESSION_RESET_OUTCOME,
  SESSION_SEND_OUTCOME,
} from "../agents/sessions/agent-sessions.js";
import { requestUserId } from "../auth/bearer.js";
import { TURN_FAILURE } from "../core.js";
import { recordingProductAnalytics } from "../events/server-events.js";
import type { GitHubApp } from "../github/github-app.js";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import { automationRunsRead, automationsRead } from "../live/reads/automations.js";
import {
  type ModelCatalog,
  modelCatalogOf,
  type OfferedModel,
} from "../providers/model-catalog.js";
import type { WebServices } from "../runtime.js";
import { SlackBot, slackBotOver } from "../slack/slack-bot.js";
import { connectAgentApiKeys } from "../testing/agent-credentials.js";
import {
  connectWorkspaceGitHub,
  githubReaching,
  type InstallationFixture,
  openGithubUser,
} from "../testing/github-app-fake.js";
import { hostedFetchAsClient } from "../testing/hosted-client.js";
import { harnessFor, openedOnBoot, scriptedHarnessLayer } from "../testing/native-harness-fake.js";
import { LinearApp, linearAppService } from "../triggers/linear/linear-app-config.js";
import { SentryApp, sentryAppService } from "../triggers/sentry/sentry-app-config.js";
import { summaryOf } from "./automation-writes.js";
import { automationsProcedures } from "./automations-procedures.js";

const automationRunPath = (automationId: string): string => `${automationPath(automationId)}/run`;

const automationRunsPath = (automationId: string): string => `${automationPath(automationId)}/runs`;

const automationRunsDailyPath = (automationId: string, query?: string): string =>
  `${automationPath(automationId)}/runs/daily${query === undefined ? "" : `?${query}`}`;

const ANALYTICS = recordingProductAnalytics();

const ORIGIN = "https://app.test";
const RELAY = { owner: "Acme", name: "Relay" } as const;

const INSTALLATIONS: readonly InstallationFixture[] = Array.from({ length: 24 }, (_, index) => ({
  id: 7_000 + index,
  login: RELAY.owner,
  accountId: 70_000 + index,
  repositories: [RELAY],
}));

let installationsConnected = 0;

const CATALOG: readonly OfferedModel[] = [
  {
    id: AGENT_DEFAULT_CHOICE.model,
    name: "Claude Opus 5.5",
    provider: MODEL_PROVIDER.ANTHROPIC,
    efforts: ["low", "medium", "high", "max"],
  },
];

const PROMPT = "Triage the issues opened since yesterday and fix the smallest one.";

const SECRET = Redacted.make("secret");

const TRIGGER_APPS = Layer.mergeAll(
  Layer.succeed(
    SentryApp,
    sentryAppService({ slug: "vespin", clientId: "client", clientSecret: SECRET }, []),
  ),
  Layer.succeed(
    LinearApp,
    linearAppService({ clientId: "client", clientSecret: SECRET, webhookSecret: SECRET }, []),
  ),
);

const NO_TRIGGER_APPS = Layer.mergeAll(
  Layer.succeed(SentryApp, sentryAppService(undefined, [])),
  Layer.succeed(LinearApp, linearAppService(undefined, [])),
);

interface Answer {
  readonly status: number;
  readonly body: WireBoundaryInput;
}

function sessionCookieOf(userId: string): string {
  return `better-auth.session_token=${userId}`;
}

const standing = (bearers: ReadonlyMap<string, string>, triggerApps = TRIGGER_APPS) =>
  Effect.gen(function* () {
    const opened: string[] = [];
    const openedAs: string[] = [];

    const sessionsAs = (caller: string): AgentSessions =>
      openedOnBoot({
        open: (message) =>
          Effect.sync(() => {
            opened.push(message.conversationId);
            openedAs.push(caller);

            return { outcome: SESSION_SEND_OUTCOME.ACCEPTED, sessionId: `wrun_${randomUUID()}` };
          }),
        send: () => Effect.succeed({ outcome: SESSION_SEND_OUTCOME.FAILED, status: 500 }),
        cancel: () => Effect.succeed({ outcome: SESSION_CANCEL_OUTCOME.ACCEPTED }),
        reset: () => Effect.succeed({ outcome: SESSION_RESET_OUTCOME.RESET }),
      });

    const sessions = new Map(
      [...bearers.values()].map((userId) => [sessionCookieOf(userId), userId]),
    );

    const services = yield* Effect.context<
      | DatabaseServices
      | GitHubApp
      | HttpClient.HttpClient
      | ModelCatalog
      | SentryApp
      | LinearApp
      | SlackBot
    >().pipe(
      Effect.provide(
        Layer.mergeAll(
          Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
          Layer.succeed(Database, yield* Database),
          Layer.succeed(Clock.Clock, yield* Clock.Clock),
          githubReaching(INSTALLATIONS).layer,
          ANALYTICS.layer,
          modelCatalogOf(CATALOG),
          triggerApps,
          Layer.succeed(SlackBot, slackBotOver(undefined)),
          scriptedHarnessLayer((account) => sessionsAs(harnessFor(account))),
        ),
      ),
    );

    // SAFETY: the automation procedures yield the database, the clock, GitHub, its HTTP client, the catalog, the trigger apps, and the Slack bot alone, which is all a test provides of the web runtime's services.
    const webServices = services as Context.Context<WebServices>;

    const handle = hostedFetchAsClient({
      automations: automationsProcedures({
        resolveUserId: (incoming: Request) =>
          requestUserId(
            incoming,
            (input) => {
              const sub = bearers.get(input.headers.get("authorization") ?? "");

              return Effect.succeed(sub === undefined ? undefined : { sub });
            },
            (input) =>
              Effect.succeed(Option.fromNullishOr(sessions.get(input.headers.get("cookie") ?? ""))),
          ),
      }),
    });

    const ask = (
      path: string,
      bearer: string | undefined,
      init: {
        readonly method?: string;
        readonly body?: unknown;
        readonly cookie?: string;
      } = {},
    ) =>
      Effect.gen(function* () {
        const headers = new Headers({ "content-type": "application/json" });

        if (bearer !== undefined) headers.set("authorization", `Bearer ${bearer}`);

        if (init.cookie !== undefined) headers.set("cookie", init.cookie);
        const sent = init.body === undefined ? undefined : JSON.stringify(init.body);

        if (sent !== undefined) {
          headers.set("content-length", String(new TextEncoder().encode(sent).byteLength));
        }

        const response = yield* Effect.promise(() =>
          handle(
            new Request(`${ORIGIN}${path}`, {
              method: init.method ?? "GET",
              headers,
              ...(sent === undefined ? undefined : { body: sent }),
            }),
            webServices,
          ),
        );

        const text = yield* Effect.promise(() => response.text());
        // SAFETY: the router answers JSON; the test reads it as the wire value it is.
        const body = (text.length === 0 ? text : JSON.parse(text)) as WireBoundaryInput;

        return { status: response.status, body } satisfies Answer;
      });

    return { ask, opened, openedAs };
  });

function readAnswer<S extends Schema.ConstraintDecoder<unknown>>(
  schema: S,
  status: number,
  answer: Answer,
): S["Type"] {
  assert.equal(answer.status, status, JSON.stringify(answer.body));
  const read = readEither(schema)(unparsedWire(answer.body));

  if (Result.isFailure(read)) assert.fail(`not the answer: ${JSON.stringify(answer.body)}`);

  return read.success;
}

const openAccounts = Effect.gen(function* () {
  const owner = yield* openGithubUser();
  const other = yield* openGithubUser();

  const task = yield* startTask(owner, {
    name: "Issue triage",
    repository: `${RELAY.owner}/${RELAY.name}`,
  });

  yield* connectAgentApiKeys(owner);
  yield* openWorkspace(other);
  yield* connectAgentApiKeys(other);

  const installation = INSTALLATIONS[installationsConnected++];
  assert.ok(installation);
  yield* connectWorkspaceGitHub(task.workspaceId, installation);

  const { ask, opened, openedAs } = yield* standing(
    new Map([
      [`Bearer ${owner}`, owner],
      [`Bearer ${other}`, other],
    ]),
  );

  return { owner, other, task, ask, opened, openedAs };
});

const weekdays = (
  workspaceId: string,
  repositories: readonly string[] = [`${RELAY.owner}/${RELAY.name}`],
) => ({
  workspaceId,
  repositories,
  name: "Morning triage",
  trigger: {
    kind: AUTOMATION_TRIGGER.SCHEDULE,
    cron: SCHEDULE_PRESET.WEEKDAYS,
    timezone: "America/New_York",
  },
  action: { kind: AUTOMATION_ACTION.AGENT, prompt: PROMPT },
});

const pausedByAnOlderBuild = (id: string) =>
  Database.use((db) =>
    db
      .update(automationTable)
      .set({ enabled: false, nextRunAt: null })
      .where(eq(automationTable.id, id)),
  );

const encodeList = Schema.encodeSync(automationListAnswerSchema);

const newestFirst = (rows: AutomationsLiveRows["automations"]) =>
  orderedLiveRows(AUTOMATIONS_READ.parts.automations, rows);

const listedApart = (userId: string, organizationId?: string) =>
  Effect.gen(function* () {
    const listed = yield* listAutomations(yield* memberDb(userId), { organizationId });

    return {
      automations: yield* Effect.forEach(listed, (each) =>
        Effect.flatMap(memberDb(userId), (db) => summaryOf(db, each)),
      ),
    };
  });

const TRIGGERS = [
  {
    kind: AUTOMATION_TRIGGER.INTEGRATION,
    provider: TRIGGER_PROVIDER.SENTRY,
    event: SENTRY_TRIGGER_EVENT.ALERT_TRIGGERED,
  },
  {
    kind: AUTOMATION_TRIGGER.INTEGRATION,
    provider: TRIGGER_PROVIDER.LINEAR,
    event: LINEAR_TRIGGER_EVENT.ISSUE_CREATED,
  },
  {
    kind: AUTOMATION_TRIGGER.INTEGRATION,
    provider: TRIGGER_PROVIDER.SLACK,
    event: SLACK_TRIGGER_EVENT.MESSAGE_POSTED,
  },
] as const;

it.layer(getTestDB())("the automation routes", (it) => {
  for (const trigger of TRIGGERS) {
    const { provider } = trigger;

    it.effect(
      `an automation is made on or moved to a ${provider} trigger only once its workspace connects ${provider}, and one saved on it still changes once disconnected`,
      () =>
        Effect.gen(function* () {
          const { owner, task, ask } = yield* openAccounts;
          const { workspaceId } = task;
          const scheduled = weekdays(workspaceId, []);

          const post = (body: WireBoundaryInput) =>
            ask(HOSTED_SERVICE_PATH.AUTOMATIONS, owner, { method: "POST", body });

          const { automation } = readAnswer(
            automationAnswerSchema,
            HOSTED_HTTP_STATUS.CREATED,
            yield* post(scheduled),
          );

          const change = (body: WireBoundaryInput) =>
            ask(automationPath(automation.id), owner, { method: "PATCH", body });

          const refused = {
            status: HOSTED_HTTP_STATUS.CONFLICT,
            body: { error: HOSTED_API_ERROR.TRIGGER_NOT_CONNECTED },
          };

          expect(yield* post({ ...scheduled, trigger })).toEqual(refused);
          expect(yield* change({ trigger })).toEqual(refused);

          const externalId = randomUUID();

          if (provider === TRIGGER_PROVIDER.SLACK) {
            yield* linkSlackInstallation({
              organizationId: workspaceId,
              teamId: externalId,
              teamName: "Team",
              teamUrl: "https://team.slack.com/",
              userId: owner,
            });
          } else {
            yield* linkIntegrationInstallation({
              provider,
              externalId,
              organizationId: workspaceId,
              userId: owner,
            });
          }

          expect((yield* post({ ...scheduled, trigger })).status).toBe(HOSTED_HTTP_STATUS.CREATED);
          expect((yield* change({ trigger })).status).toBe(HOSTED_HTTP_STATUS.OK);

          if (provider === TRIGGER_PROVIDER.SLACK) return;
          yield* markIntegrationInstallationDeleted(provider, externalId);
          expect((yield* change({ trigger, name: "Renamed" })).status).toBe(HOSTED_HTTP_STATUS.OK);

          const unconfigured = yield* standing(
            new Map([[`Bearer ${owner}`, owner]]),
            NO_TRIGGER_APPS,
          );

          expect(
            yield* unconfigured.ask(HOSTED_SERVICE_PATH.AUTOMATIONS, owner, {
              method: "POST",
              body: { ...scheduled, trigger },
            }),
          ).toEqual({
            status: HOSTED_HTTP_STATUS.CONFLICT,
            body: { error: HOSTED_API_ERROR.TRIGGER_UNAVAILABLE },
          });
        }),
    );
  }

  it.effect(
    "an automation on a workspace is refused for an account outside it, one naming a plan, not naming its repositories, on a repository its installation does not reach, or on a GitHub event with no repository, and is made on a GitHub event, and in no repository on any other trigger",
    () =>
      Effect.gen(function* () {
        const { owner, other, task, ask } = yield* openAccounts;
        const relay = `${RELAY.owner}/${RELAY.name}`;

        const post = (by: string, body: WireBoundaryInput) =>
          ask(HOSTED_SERVICE_PATH.AUTOMATIONS, by, { method: "POST", body });

        const outside = yield* post(other, weekdays(task.workspaceId, [relay]));

        const onPlan = yield* post(owner, {
          ...weekdays(task.workspaceId, [relay]),
          taskId: task.id,
        });

        const { repositories: _none, ...bare } = weekdays(task.workspaceId, [relay]);
        const noRepositories = yield* post(owner, bare);
        const unreached = yield* post(owner, weekdays(task.workspaceId, ["acme/elsewhere"]));

        const github = {
          trigger: { kind: AUTOMATION_TRIGGER.GITHUB, event: GITHUB_TRIGGER_EVENT.ISSUE_OPENED },
        };

        const onGitHubNowhere = yield* post(owner, {
          ...weekdays(task.workspaceId, []),
          ...github,
        });

        const onGitHub = yield* post(owner, { ...weekdays(task.workspaceId, [relay]), ...github });
        const nowhere = yield* post(owner, weekdays(task.workspaceId, []));

        assert.deepEqual(
          [
            outside.status,
            onPlan.status,
            noRepositories.status,
            unreached.status,
            onGitHubNowhere.status,
            onGitHub.status,
            nowhere.status,
          ],
          [
            HOSTED_HTTP_STATUS.NOT_FOUND,
            HOSTED_HTTP_STATUS.BAD_REQUEST,
            HOSTED_HTTP_STATUS.BAD_REQUEST,
            HOSTED_HTTP_STATUS.FORBIDDEN,
            HOSTED_HTTP_STATUS.CONFLICT,
            HOSTED_HTTP_STATUS.CREATED,
            HOSTED_HTTP_STATUS.CREATED,
          ],
        );
      }),
  );

  it.effect(
    "an automation is made with its schedule's first due instant and read, changed, and deleted by its own account alone",
    () =>
      Effect.gen(function* () {
        const { owner, other, task, ask } = yield* openAccounts;
        const now = yield* Clock.currentTimeMillis;

        const made = readAnswer(
          automationAnswerSchema,
          HOSTED_HTTP_STATUS.CREATED,
          yield* ask(HOSTED_SERVICE_PATH.AUTOMATIONS, owner, {
            method: "POST",
            body: weekdays(task.workspaceId),
          }),
        );

        const { automation } = made;
        assert.equal(made.webhookSecret, undefined, "a schedule has no secret");
        assert.equal(automation.enabled, true);
        assert.equal(automation.taskName, null);
        assert.deepEqual(automation.guards, AUTOMATION_DEFAULT_GUARDS);
        assert.equal(automation.lastRun, null);
        assert.ok(automation.nextRunAt !== null && automation.nextRunAt > now);
        assert.ok([13, 14].includes(new Date(automation.nextRunAt).getUTCHours()));

        const listed = readAnswer(
          automationListAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
          yield* ask(`${HOSTED_SERVICE_PATH.AUTOMATIONS}?workspaceId=${task.workspaceId}`, owner),
        );

        assert.deepEqual(
          listed.automations.map((each) => each.id),
          [automation.id],
        );

        const onPlan = readAnswer(
          automationListAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
          yield* ask(`${HOSTED_SERVICE_PATH.AUTOMATIONS}?taskId=${task.id}`, owner),
        );

        assert.deepEqual(onPlan.automations, []);

        const othersList = readAnswer(
          automationListAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
          yield* ask(HOSTED_SERVICE_PATH.AUTOMATIONS, other),
        );

        assert.deepEqual(othersList.automations, []);

        for (const [path, method] of [
          [automationPath(automation.id), "GET"],
          [automationPath(automation.id), "PATCH"],
          [automationPath(automation.id), "DELETE"],
          [automationRunsPath(automation.id), "GET"],
        ] as const) {
          const refused = yield* ask(path, other, {
            method,
            ...(method === "PATCH" ? { body: { enabled: false } } : undefined),
          });

          assert.equal(refused.status, HOSTED_HTTP_STATUS.NOT_FOUND, `${method} ${path}`);
        }

        const renamed = readAnswer(
          automationAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
          yield* ask(automationPath(automation.id), owner, {
            method: "PATCH",
            body: { name: "Weekday triage" },
          }),
        );

        assert.equal(renamed.automation.name, "Weekday triage");
        assert.equal(
          renamed.automation.nextRunAt,
          automation.nextRunAt,
          "a rename keeps the due instant",
        );

        const deleted = yield* ask(automationPath(automation.id), owner, { method: "DELETE" });
        assert.equal(deleted.status, HOSTED_HTTP_STATUS.OK);
        const gone = yield* ask(automationPath(automation.id), owner);
        assert.equal(gone.status, HOSTED_HTTP_STATUS.NOT_FOUND);
      }),
  );

  it.effect(
    "an automation's runs are answered newest first, a page as a released client asks, and the page fired before a run it names below that, to its own account alone",
    () =>
      Effect.gen(function* () {
        const { owner, other, task, ask } = yield* openAccounts;

        const { automation } = readAnswer(
          automationAnswerSchema,
          HOSTED_HTTP_STATUS.CREATED,
          yield* ask(HOSTED_SERVICE_PATH.AUTOMATIONS, owner, {
            method: "POST",
            body: weekdays(task.workspaceId),
          }),
        );

        const runId = (at: number) => `00000000-0000-4000-8000-${String(at).padStart(12, "0")}`;
        const firedAt = (at: number) => new Date(Date.UTC(2026, 0, 1, 0, at === 4 ? 5 : at));

        yield* Database.use((db) =>
          db.insert(automationRunTable).values(
            Array.from({ length: 55 }, (_, at) => ({
              id: runId(at),
              automationId: automation.id,
              userId: owner,
              dedupeKey: `run-${at}`,
              firing: { kind: AUTOMATION_FIRING.MANUAL },
              status: AUTOMATION_RUN_STATUS.SKIPPED,
              firedAt: firedAt(at),
            })),
          ),
        );

        const idsOf = (path: string) =>
          Effect.map(ask(path, owner), (answer) =>
            readAnswer(automationRunsAnswerSchema, HOSTED_HTTP_STATUS.OK, answer).runs.map(
              (run) => run.id,
            ),
          );

        const down = (newest: number, oldest: number) =>
          Array.from({ length: newest - oldest + 1 }, (_, index) => runId(newest - index));

        const below = `${automationRunsPath(automation.id)}?before=${runId(5)}`;
        assert.deepEqual(yield* idsOf(automationRunsPath(automation.id)), down(54, 5));
        assert.deepEqual(yield* idsOf(below), down(4, 0));

        const refused = yield* ask(below, other);
        assert.equal(refused.status, HOSTED_HTTP_STATUS.NOT_FOUND);
      }),
  );

  it.effect(
    "a workspace's runs are paged below the run a reader names, newest first across its automations, each with its automation, to its own account alone",
    () =>
      Effect.gen(function* () {
        const { owner, other, task, ask } = yield* openAccounts;

        const made = (name: string) =>
          Effect.map(
            ask(HOSTED_SERVICE_PATH.AUTOMATIONS, owner, {
              method: "POST",
              body: { ...weekdays(task.workspaceId), name },
            }),
            (answer) =>
              readAnswer(automationAnswerSchema, HOSTED_HTTP_STATUS.CREATED, answer).automation,
          );

        const triage = yield* made("Triage");
        const digest = yield* made("Digest");
        const runId = (at: number) => `00000000-0000-4000-9000-${String(at).padStart(12, "0")}`;
        const ofRun = (at: number) => (at % 2 === 0 ? triage : digest);

        const firedAt = (at: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, at === 104 ? 105 : at));

        yield* Database.use((db) =>
          db.insert(automationRunTable).values(
            Array.from({ length: 110 }, (_, at) => ({
              id: runId(at),
              automationId: ofRun(at).id,
              userId: owner,
              dedupeKey: `run-${at}`,
              firing: { kind: AUTOMATION_FIRING.MANUAL },
              status: AUTOMATION_RUN_STATUS.SKIPPED,
              firedAt: firedAt(at),
            })),
          ),
        );

        const below = (at: number) =>
          `${HOSTED_SERVICE_PATH.AUTOMATION_WORKSPACE_RUNS}?workspaceId=${task.workspaceId}&before=${runId(at)}`;

        const runsOf = (path: string, userId: string) =>
          Effect.map(ask(path, userId), (answer) =>
            readAnswer(automationWorkspaceRunsAnswerSchema, HOSTED_HTTP_STATUS.OK, answer).runs.map(
              (run) => [run.id, run.automation.name],
            ),
          );

        const down = (newest: number, oldest: number) =>
          Array.from({ length: newest - oldest + 1 }, (_, index) => {
            const at = newest - index;

            return [runId(at), ofRun(at).name];
          });

        assert.deepEqual(yield* runsOf(below(105), owner), down(104, 5));
        assert.deepEqual(yield* runsOf(below(5), owner), down(4, 0));
        assert.deepEqual(yield* runsOf(below(105), other), []);
      }),
  );

  it.effect(
    "a webhook's secret is answered once and kept only as its hash, and a paused automation resumed is due again with why it was paused cleared",
    () =>
      Effect.gen(function* () {
        const { owner, task, ask } = yield* openAccounts;

        const hooked = readAnswer(
          automationAnswerSchema,
          HOSTED_HTTP_STATUS.CREATED,
          yield* ask(HOSTED_SERVICE_PATH.AUTOMATIONS, owner, {
            method: "POST",
            body: { ...weekdays(task.workspaceId), trigger: { kind: AUTOMATION_TRIGGER.WEBHOOK } },
          }),
        );

        const secret = hooked.webhookSecret ?? "";
        assert.ok(secret.length >= 40, "a secret of real length is answered");

        const [row] = yield* Database.use((db) =>
          db
            .select({ hash: automationTable.webhookSecretHash })
            .from(automationTable)
            .where(eq(automationTable.id, hooked.automation.id)),
        );

        assert.equal(row?.hash, createHash("sha256").update(secret).digest("hex"));
        const read = yield* ask(automationPath(hooked.automation.id), owner);
        assert.equal(JSON.stringify(read.body).includes(secret), false, "a read never answers it");

        const scheduled = readAnswer(
          automationAnswerSchema,
          HOSTED_HTTP_STATUS.CREATED,
          yield* ask(HOSTED_SERVICE_PATH.AUTOMATIONS, owner, {
            method: "POST",
            body: weekdays(task.workspaceId),
          }),
        ).automation;

        yield* pausedByAnOlderBuild(scheduled.id);

        const paused = readAnswer(
          automationAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
          yield* ask(automationPath(scheduled.id), owner),
        ).automation;

        const resumed = readAnswer(
          automationAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
          yield* ask(automationPath(scheduled.id), owner, {
            method: "PATCH",
            body: { enabled: true },
          }),
        ).automation;

        assert.equal(paused.enabled, false);
        assert.equal(
          paused.pausedReason,
          null,
          "a desktop from before still reads the key, always null",
        );
        assert.equal(paused.nextRunAt, null);
        assert.equal(resumed.enabled, true);
        assert.equal(resumed.pausedReason, null);
        assert.equal(resumed.nextRunAt, scheduled.nextRunAt);
      }),
  );

  it.effect(
    "the live statements of a workspace's automations and of one's runs deliver what the held list and history answer, each run's agent and why it failed alike, and nothing to another account",
    () =>
      Effect.gen(function* () {
        const { owner, other, task: plan, ask } = yield* openAccounts;

        const made = (name: string) =>
          Effect.map(
            ask(HOSTED_SERVICE_PATH.AUTOMATIONS, owner, {
              method: "POST",
              body: { ...weekdays(plan.workspaceId), name },
            }),
            (answer) =>
              readAnswer(automationAnswerSchema, HOSTED_HTTP_STATUS.CREATED, answer).automation,
          );

        const ran = yield* made("Morning triage");
        yield* made("Never ran");

        const runOnce = (automationId = ran.id) =>
          Effect.map(
            ask(automationRunPath(automationId), owner, {
              method: "POST",
              body: { idempotencyKey: randomUUID() },
            }),
            (answer) =>
              readAnswer(automationRunAnswerSchema, HOSTED_HTTP_STATUS.CREATED, answer).run,
          );

        const refused = yield* runOnce();
        const agent = Option.getOrThrow(yield* readAgent(owner, refused.agent?.id ?? ""));
        yield* Database.use((db) =>
          db.insert(turns).values({
            userId: owner,
            conversationId: agent.conversationId,
            origin: TURN_ORIGIN.TYPED,
            status: TURN_STATUS.FAILED,
            failure: TURN_FAILURE.MODEL,
            failureDetail: `checkout: ${CODER_REFUSAL.NOT_REACHABLE}`,
          }),
        );
        yield* runOnce();
        yield* Database.use((db) =>
          db.insert(automationRunTable).values({
            automationId: ran.id,
            userId: owner,
            dedupeKey: randomUUID(),
            firing: { kind: AUTOMATION_FIRING.MANUAL },
            status: AUTOMATION_RUN_STATUS.STARTED,
            agentId: agent.id,
            firedAt: new Date(Date.UTC(2100, 0, 1)),
          }),
        );

        const endedOn = (name: string, status: TurnStatus, failure: string | null) =>
          Effect.gen(function* () {
            const automation = yield* made(name);
            const started = yield* runOnce(automation.id);
            const each = Option.getOrThrow(yield* readAgent(owner, started.agent?.id ?? ""));
            yield* Database.use((db) =>
              db.insert(turns).values({
                userId: owner,
                conversationId: each.conversationId,
                origin: TURN_ORIGIN.TYPED,
                status,
                failure,
                settledAt: new Date(),
              }),
            );

            return automation.id;
          });

        const ended = yield* endedOn(
          "Session ended",
          TURN_STATUS.FAILED,
          TURN_FAILURE.SESSION_ENDED,
        );

        const settled = yield* endedOn("Settled", TURN_STATUS.SETTLED, null);

        const now = yield* Clock.currentTimeMillis;
        const sql = yield* SqlClient.SqlClient;

        const run = (statement: { readonly sql: string; readonly params: readonly unknown[] }) =>
          sql.unsafe(statement.sql, [...statement.params]);

        for (const reader of [owner, other]) {
          const statements = Option.getOrThrow(
            automationsRead.statements({ userId: reader, workspaceId: plan.workspaceId }),
          );

          const rows = yield* Schema.decodeUnknownEffect(AUTOMATIONS_READ.rows)({
            automations: yield* run(statements.automations),
          });

          const held = readAnswer(
            automationListAnswerSchema,
            HOSTED_HTTP_STATUS.OK,
            yield* ask(
              `${HOSTED_SERVICE_PATH.AUTOMATIONS}?workspaceId=${plan.workspaceId}`,
              reader,
            ),
          );

          assert.deepEqual(
            newestFirst(rows.automations).map((row) => automationSummaryOf(row, now)),
            held.automations,
          );
          assert.deepEqual(held, yield* listedApart(reader, plan.workspaceId));
        }

        const statements = Option.getOrThrow(
          automationRunsRead.statements({
            userId: owner,
            id: ran.id,
            workspaceId: plan.workspaceId,
          }),
        );

        const runs = automationRunsOfLiveRows(
          yield* Schema.decodeUnknownEffect(AUTOMATION_RUNS_READ.rows)({
            runs: yield* run(statements.runs),
          }),
          now,
        );

        const history = readAnswer(
          automationRunsAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
          yield* ask(automationRunsPath(ran.id), owner),
        );

        assert.deepEqual(runs, history.runs);
        assert.deepEqual(
          runs.map((each) => `${each.agent?.status}:${each.agent?.failureReason ?? ""}`).toSorted(),
          [
            `${AGENT_STATUS.COMPLETED}:`,
            `${AGENT_STATUS.FAILED}:${AGENT_FAILURE.GITHUB}`,
            `${AGENT_STATUS.RUNNING}:`,
          ],
        );

        for (const [automationId, said] of [
          [ended, `${AGENT_STATUS.FAILED}:${AGENT_FAILURE.SESSION_ENDED}`],
          [settled, `${AGENT_STATUS.COMPLETED}:`],
        ] as const) {
          const read = Option.getOrThrow(
            automationRunsRead.statements({
              userId: owner,
              id: automationId,
              workspaceId: plan.workspaceId,
            }),
          );

          const [only] = automationRunsOfLiveRows(
            yield* Schema.decodeUnknownEffect(AUTOMATION_RUNS_READ.rows)({
              runs: yield* run(read.runs),
            }),
            now,
          );

          const heldRuns = readAnswer(
            automationRunsAnswerSchema,
            HOSTED_HTTP_STATUS.OK,
            yield* ask(automationRunsPath(automationId), owner),
          ).runs;

          assert.deepEqual([only], heldRuns);
          assert.equal(`${only?.agent?.status}:${only?.agent?.failureReason ?? ""}`, said);
        }

        const outsiders = Option.getOrThrow(
          automationRunsRead.statements({
            userId: other,
            id: ran.id,
            workspaceId: plan.workspaceId,
          }),
        );

        assert.deepEqual(yield* run(outsiders.runs), []);

        yield* joinWorkspace(plan.workspaceId, other, WORKSPACE_ROLE.MEMBER);
        const chief = yield* openChiefOfStaff(owner, plan.workspaceId);
        const privateAutomation = yield* made("Private brief");

        yield* Database.use((db) =>
          db.insert(automationRunTable).values({
            automationId: privateAutomation.id,
            userId: owner,
            dedupeKey: randomUUID(),
            firing: { kind: AUTOMATION_FIRING.MANUAL },
            status: AUTOMATION_RUN_STATUS.STARTED,
            agentId: chief.id,
            firedAt: new Date(now),
          }),
        );

        const teammateLiveList = Option.getOrThrow(
          automationsRead.statements({ userId: other, workspaceId: plan.workspaceId }),
        );

        const teammateListRows = yield* Schema.decodeUnknownEffect(AUTOMATIONS_READ.rows)({
          automations: yield* run(teammateLiveList.automations),
        });

        const teammateHttpList = readAnswer(
          automationListAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
          yield* ask(`${HOSTED_SERVICE_PATH.AUTOMATIONS}?workspaceId=${plan.workspaceId}`, other),
        );

        const teammateLiveRuns = Option.getOrThrow(
          automationRunsRead.statements({
            userId: other,
            id: privateAutomation.id,
            workspaceId: plan.workspaceId,
          }),
        );

        const teammateRunsRows = yield* Schema.decodeUnknownEffect(AUTOMATION_RUNS_READ.rows)({
          runs: yield* run(teammateLiveRuns.runs),
        });

        const teammateHttpRuns = readAnswer(
          automationRunsAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
          yield* ask(automationRunsPath(privateAutomation.id), other),
        );

        assert.deepEqual(
          newestFirst(teammateListRows.automations).map((row) => automationSummaryOf(row, now)),
          teammateHttpList.automations,
        );
        assert.deepEqual(automationRunsOfLiveRows(teammateRunsRows, now), teammateHttpRuns.runs);
        assert.equal(
          teammateHttpList.automations.find((item) => item.id === privateAutomation.id)?.lastRun
            ?.agent ?? null,
          null,
        );
        assert.equal(teammateHttpRuns.runs[0]?.agent ?? null, null);
      }),
  );

  it.effect(
    "the served list answers a first load, and each change after it, as the list read apart and the live rows do",
    () =>
      Effect.gen(function* () {
        const { owner, other, task, ask } = yield* openAccounts;
        const sql = yield* SqlClient.SqlClient;
        const listPath = `${HOSTED_SERVICE_PATH.AUTOMATIONS}?workspaceId=${task.workspaceId}`;

        const agreed = (count: number) =>
          Effect.gen(function* () {
            for (const reader of [owner, other]) {
              const first = yield* ask(listPath, reader);
              const everywhere = yield* ask(HOSTED_SERVICE_PATH.AUTOMATIONS, reader);
              const apart = yield* listedApart(reader, task.workspaceId);

              const { automations } = Option.getOrThrow(
                automationsRead.statements({ userId: reader, workspaceId: task.workspaceId }),
              );

              const rows = yield* Schema.decodeUnknownEffect(AUTOMATIONS_READ.rows)({
                automations: yield* sql.unsafe(automations.sql, automations.params),
              });

              const now = yield* Clock.currentTimeMillis;

              const live = newestFirst(rows.automations).map((row) =>
                automationSummaryOf(row, now),
              );

              assert.equal(first.status, HOSTED_HTTP_STATUS.OK);
              assert.equal(JSON.stringify(first.body), JSON.stringify(encodeList(apart)));
              assert.equal(
                JSON.stringify(everywhere.body),
                JSON.stringify(encodeList(yield* listedApart(reader))),
              );
              assert.deepEqual(live, apart.automations);
              assert.equal(live.length, reader === owner ? count : 0);
            }
          });

        const made = (name: string) =>
          Effect.map(
            ask(HOSTED_SERVICE_PATH.AUTOMATIONS, owner, {
              method: "POST",
              body: { ...weekdays(task.workspaceId), name },
            }),
            (answer) =>
              readAnswer(automationAnswerSchema, HOSTED_HTTP_STATUS.CREATED, answer).automation.id,
          );

        const change = (id: string, body: { readonly name: string; readonly enabled: boolean }) =>
          Effect.map(ask(automationPath(id), owner, { method: "PATCH", body }), ({ status }) =>
            assert.equal(status, HOSTED_HTTP_STATUS.OK),
          );

        yield* agreed(0);
        const first = yield* made("First");
        yield* agreed(1);
        const second = yield* made("Second");
        yield* agreed(2);
        yield* change(first, { name: "Renamed", enabled: false });
        yield* agreed(2);

        const ran = yield* ask(automationRunPath(second), owner, {
          method: "POST",
          body: { idempotencyKey: randomUUID() },
        });

        const { run } = readAnswer(automationRunAnswerSchema, HOSTED_HTTP_STATUS.CREATED, ran);
        yield* agreed(2);

        const removed = yield* ask(automationPath(first), owner, { method: "DELETE" });
        assert.equal(removed.status, HOSTED_HTTP_STATUS.OK);
        yield* agreed(1);

        const agent = Option.getOrThrow(yield* readAgent(owner, run.agent?.id ?? ""));
        const on = { userId: owner, conversationId: agent.conversationId };

        const [settled] = yield* Database.use((db) =>
          db
            .insert(turns)
            .values({
              ...on,
              origin: TURN_ORIGIN.TYPED,
              status: TURN_STATUS.SETTLED,
              queuedAt: new Date(0),
              settledAt: new Date(0),
            })
            .returning({ id: turns.id }),
        );

        yield* Database.use((db) =>
          db.insert(messages).values({
            ...on,
            seq: 100_000,
            turnId: settled?.id ?? null,
            clientId: sentLineId(run.id),
            role: MESSAGE_ROLE.USER,
            parts: [{ type: "text", text: PROMPT }],
            metadata: { channel: MESSAGE_CHANNEL.AUTOMATION },
            placedAt: new Date(0),
            finishedAt: new Date(0),
            sender: MESSAGE_SENDER.AUTOMATION,
            senderName: "Second",
          }),
        );
        yield* openRunningTurn(on, [{ member: owner }]);

        const [rested] = readAnswer(
          automationListAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
          yield* ask(listPath, owner),
        ).automations;

        assert.equal(
          rested?.lastRun?.agent?.status,
          AGENT_STATUS.COMPLETED,
          "a later chat turn is not the run's",
        );
      }),
  );

  it.effect(
    "a Run now over a browser's session cookie starts the automation's agent as one over the bearer does, through its harness acting for the automation's creator, naming the member who pressed it as the run's requester, and another account's cookie runs nothing",
    () =>
      Effect.gen(function* () {
        const { owner, other, task, ask, openedAs } = yield* openAccounts;

        const made = () =>
          Effect.map(
            ask(HOSTED_SERVICE_PATH.AUTOMATIONS, owner, {
              method: "POST",
              body: weekdays(task.workspaceId),
            }),
            (answer) =>
              readAnswer(automationAnswerSchema, HOSTED_HTTP_STATUS.CREATED, answer).automation,
          );

        const byCookie = yield* made();
        const byBearer = yield* made();

        const runNow = (id: string, bearer: string | undefined, cookie?: string) =>
          ask(automationRunPath(id), bearer, {
            method: "POST",
            body: { idempotencyKey: randomUUID() },
            ...(cookie === undefined ? undefined : { cookie }),
          });

        const stranger = yield* runNow(byCookie.id, undefined, sessionCookieOf(other));

        const overCookie = readAnswer(
          automationRunAnswerSchema,
          HOSTED_HTTP_STATUS.CREATED,
          yield* runNow(byCookie.id, undefined, sessionCookieOf(owner)),
        );

        const overBearer = readAnswer(
          automationRunAnswerSchema,
          HOSTED_HTTP_STATUS.CREATED,
          yield* runNow(byBearer.id, owner),
        );

        assert.equal(stranger.status, HOSTED_HTTP_STATUS.NOT_FOUND);
        assert.deepEqual(
          [overCookie.run.status, overBearer.run.status],
          [AUTOMATION_RUN_STATUS.STARTED, AUTOMATION_RUN_STATUS.STARTED],
        );
        assert.deepEqual(overCookie.run.firing, { kind: AUTOMATION_FIRING.MANUAL, userId: owner });
        assert.deepEqual(openedAs, [harnessFor(owner), harnessFor(owner)]);

        const asked = yield* readAgentOriginsUngated(overBearer.run.agent?.id ?? "");

        assert.deepEqual(
          asked.map((each) => [each.source.kind, each.requesterUserId]),
          [[ORIGIN_KIND.AUTOMATION_RUN, owner]],
        );
      }),
  );

  it.effect(
    "a teammate changes and runs the owner's personal automation over a session cookie, and the run starts the creator's agent through its harness acting for that creator, whose plan or key pays",
    () =>
      Effect.gen(function* () {
        const { owner, other, task, ask, openedAs } = yield* openAccounts;
        yield* joinWorkspace(task.workspaceId, other);

        const { automation } = readAnswer(
          automationAnswerSchema,
          HOSTED_HTTP_STATUS.CREATED,
          yield* ask(HOSTED_SERVICE_PATH.AUTOMATIONS, owner, {
            method: "POST",
            body: weekdays(task.workspaceId),
          }),
        );

        const renamed = yield* ask(automationPath(automation.id), undefined, {
          method: "PATCH",
          body: { name: "Renamed by a teammate" },
          cookie: sessionCookieOf(other),
        });

        assert.equal(renamed.status, HOSTED_HTTP_STATUS.OK);

        const { run } = readAnswer(
          automationRunAnswerSchema,
          HOSTED_HTTP_STATUS.CREATED,
          yield* ask(automationRunPath(automation.id), undefined, {
            method: "POST",
            body: { idempotencyKey: randomUUID() },
            cookie: sessionCookieOf(other),
          }),
        );

        assert.equal(run.status, AUTOMATION_RUN_STATUS.STARTED);
        assert.deepEqual(run.firing, { kind: AUTOMATION_FIRING.MANUAL, userId: other });
        assert.deepEqual(openedAs, [harnessFor(owner)]);
      }),
  );

  it.effect(
    "an automation keeps whose it is, where its runs land, and whether a successful run's agent is archived; a workspace scope in a personal workspace and an agent the account cannot read are refused",
    () =>
      Effect.gen(function* () {
        const { owner, task, ask } = yield* openAccounts;

        const made = (body: WireBoundaryInput) =>
          ask(HOSTED_SERVICE_PATH.AUTOMATIONS, owner, { method: "POST", body });

        const { automation } = readAnswer(
          automationAnswerSchema,
          HOSTED_HTTP_STATUS.CREATED,
          yield* made(weekdays(task.workspaceId)),
        );

        const { run } = readAnswer(
          automationRunAnswerSchema,
          HOSTED_HTTP_STATUS.CREATED,
          yield* ask(automationRunPath(automation.id), owner, {
            method: "POST",
            body: { idempotencyKey: randomUUID() },
          }),
        );

        const agentId = run.agent?.id ?? "";

        const continued = readAnswer(
          automationAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
          yield* ask(automationPath(automation.id), owner, {
            method: "PATCH",
            body: {
              target: { kind: AUTOMATION_TARGET.SAME_AGENT, agentId },
              archiveSuccessful: true,
            },
          }),
        ).automation;

        const strangerAgent = yield* ask(automationPath(automation.id), owner, {
          method: "PATCH",
          body: { target: { kind: AUTOMATION_TARGET.SAME_AGENT, agentId: randomUUID() } },
        });

        const personal = yield* openWorkspace(owner);
        yield* Database.use((db) =>
          db
            .insert(personalWorkspace)
            .values({ userId: owner, organizationId: personal, createdAt: new Date(0) }),
        );
        const installation = INSTALLATIONS[installationsConnected++];
        assert.ok(installation);
        yield* connectWorkspaceGitHub(personal, installation);

        const foreignTargetCreate = yield* made({
          ...weekdays(personal),
          target: { kind: AUTOMATION_TARGET.SAME_AGENT, agentId },
        });

        const personalAutomation = readAnswer(
          automationAnswerSchema,
          HOSTED_HTTP_STATUS.CREATED,
          yield* made(weekdays(personal)),
        ).automation;

        const foreignTargetPatch = yield* ask(automationPath(personalAutomation.id), owner, {
          method: "PATCH",
          body: { target: { kind: AUTOMATION_TARGET.SAME_AGENT, agentId } },
        });

        assert.equal(foreignTargetCreate.status, HOSTED_HTTP_STATUS.BAD_REQUEST);
        assert.equal(foreignTargetPatch.status, HOSTED_HTTP_STATUS.BAD_REQUEST);

        const inPersonalWorkspace = yield* made({
          ...weekdays(personal),
          scope: AUTOMATION_SCOPE.WORKSPACE,
        });

        const shared = readAnswer(
          automationAnswerSchema,
          HOSTED_HTTP_STATUS.CREATED,
          yield* made({ ...weekdays(task.workspaceId), scope: AUTOMATION_SCOPE.WORKSPACE }),
        ).automation;

        assert.deepEqual(
          [
            automation.scope,
            automation.repositories,
            automation.target,
            automation.archiveSuccessful,
          ],
          [
            AUTOMATION_SCOPE.PERSONAL,
            [`${RELAY.owner}/${RELAY.name}`],
            { kind: AUTOMATION_TARGET.NEW_AGENT },
            true,
          ],
          "a new automation is its owner's, on its plan's repository, a new agent each run",
        );
        assert.deepEqual(
          [continued.target, continued.archiveSuccessful],
          [{ kind: AUTOMATION_TARGET.SAME_AGENT, agentId }, true],
        );
        assert.deepEqual(strangerAgent.body, { error: HOSTED_API_ERROR.INVALID_REQUEST });
        assert.deepEqual(inPersonalWorkspace.body, { error: HOSTED_API_ERROR.INVALID_REQUEST });
        assert.equal(shared.scope, AUTOMATION_SCOPE.WORKSPACE);
      }),
  );

  it.effect(
    "a personal automation is its creator's, seen, paused, and deleted by owners and admins; a workspace one is seen, run, and paused by every member and changed by its creator and admins; a creator who left reaches nothing of theirs",
    () =>
      Effect.gen(function* () {
        const { owner, task } = yield* openAccounts;
        const member = yield* openGithubUser();
        const admin = yield* openGithubUser();
        yield* joinWorkspace(task.workspaceId, member, WORKSPACE_ROLE.MEMBER);
        yield* joinWorkspace(task.workspaceId, admin, WORKSPACE_ROLE.MEMBER);
        yield* connectAgentApiKeys(member);
        yield* connectAgentApiKeys(admin);
        yield* Database.use((db) =>
          db
            .update(memberTable)
            .set({ role: `${WORKSPACE_ROLE.MEMBER},${WORKSPACE_ROLE.ADMIN}` })
            .where(eq(memberTable.userId, admin)),
        );

        const { ask } = yield* standing(
          new Map([
            [`Bearer ${owner}`, owner],
            [`Bearer ${member}`, member],
            [`Bearer ${admin}`, admin],
          ]),
        );

        const make = (by: string, body: WireBoundaryInput) =>
          Effect.map(
            ask(HOSTED_SERVICE_PATH.AUTOMATIONS, by, { method: "POST", body }),
            (answer) =>
              readAnswer(automationAnswerSchema, HOSTED_HTTP_STATUS.CREATED, answer).automation,
          );

        const listed = (by: string) =>
          Effect.map(ask(HOSTED_SERVICE_PATH.AUTOMATIONS, by), (answer) =>
            readAnswer(automationListAnswerSchema, HOSTED_HTTP_STATUS.OK, answer)
              .automations.map((each) => each.id)
              .toSorted(),
          );

        const remove = (by: string, id: string) =>
          Effect.map(ask(automationPath(id), by, { method: "DELETE" }), (answer) => answer.status);

        const personal = yield* make(owner, weekdays(task.workspaceId));

        const shared = yield* make(owner, {
          ...weekdays(task.workspaceId),
          scope: AUTOMATION_SCOPE.WORKSPACE,
        });

        const leavers = yield* make(member, weekdays(task.workspaceId));

        const everyone = [personal.id, shared.id, leavers.id].toSorted();

        assert.deepEqual(yield* listed(member), everyone);
        assert.deepEqual(yield* listed(admin), everyone);

        yield* leaveWorkspace(task.workspaceId, member);
        assert.deepEqual(yield* listed(member), [], "a creator who left reaches nothing of theirs");
        assert.equal(
          yield* remove(admin, leavers.id),
          HOSTED_HTTP_STATUS.OK,
          "and an admin deletes it",
        );
      }),
  );

  it.effect(
    "an automation made under an id its creator chose answers its creator's retry with that automation, and refuses a teammate who can read it as taken",
    () =>
      Effect.gen(function* () {
        const { owner, task } = yield* openAccounts;
        const member = yield* openGithubUser();
        yield* joinWorkspace(task.workspaceId, member, WORKSPACE_ROLE.MEMBER);
        yield* connectAgentApiKeys(member);

        const { ask } = yield* standing(
          new Map([
            [`Bearer ${owner}`, owner],
            [`Bearer ${member}`, member],
          ]),
        );

        const id = randomUUID();

        const make = (by: string) =>
          ask(HOSTED_SERVICE_PATH.AUTOMATIONS, by, {
            method: "POST",
            body: { ...weekdays(task.workspaceId), id, scope: AUTOMATION_SCOPE.WORKSPACE },
          });

        const made = yield* make(owner);
        const retried = yield* make(owner);
        const taken = yield* make(member);

        assert.deepEqual(
          [made, retried].map(
            (answer) =>
              readAnswer(automationAnswerSchema, HOSTED_HTTP_STATUS.CREATED, answer).automation.id,
          ),
          [id, id],
        );
        assert.deepEqual(
          [taken.status, taken.body],
          [HOSTED_HTTP_STATUS.CONFLICT, { error: HOSTED_API_ERROR.ID_TAKEN }],
        );
      }),
  );

  it.effect(
    "an unsigned caller is refused as unauthenticated before its input is read, a filter named twice is refused as invalid, and a body past its bound is refused as too large, each as the old group answered it",
    () =>
      Effect.gen(function* () {
        const { owner, task, ask } = yield* openAccounts;

        const { automation } = readAnswer(
          automationAnswerSchema,
          HOSTED_HTTP_STATUS.CREATED,
          yield* ask(HOSTED_SERVICE_PATH.AUTOMATIONS, owner, {
            method: "POST",
            body: weekdays(task.workspaceId),
          }),
        );

        const unsignedMalformed = yield* ask(automationPath(automation.id), undefined, {
          method: "PATCH",
          body: { enabled: "yes", owner: "someone-else" },
        });

        const unsignedMade = yield* ask(HOSTED_SERVICE_PATH.AUTOMATIONS, undefined, {
          method: "POST",
          body: { name: 7 },
        });

        const twice = yield* ask(
          `${HOSTED_SERVICE_PATH.AUTOMATIONS}?taskId=${task.id}&taskId=${task.id}`,
          owner,
        );

        const oversized = yield* ask(HOSTED_SERVICE_PATH.AUTOMATIONS, owner, {
          method: "POST",
          body: {
            ...weekdays(task.workspaceId),
            action: {
              kind: AUTOMATION_ACTION.AGENT,
              prompt: "\u0001".repeat(AUTOMATION_BOUNDS.MAX_PROMPT_CHARS * 2),
            },
          },
        });

        for (const unsigned of [unsignedMalformed, unsignedMade]) {
          assert.equal(unsigned.status, HOSTED_HTTP_STATUS.UNAUTHORIZED);
          assert.deepEqual(unsigned.body, { error: HOSTED_API_ERROR.INVALID_TOKEN });
        }

        assert.equal(twice.status, HOSTED_HTTP_STATUS.BAD_REQUEST, JSON.stringify(twice.body));
        assert.deepEqual(twice.body, { error: HOSTED_API_ERROR.INVALID_REQUEST });
        assert.equal(oversized.status, HOSTED_HTTP_STATUS.PAYLOAD_TOO_LARGE);
        assert.deepEqual(oversized.body, { error: HOSTED_API_ERROR.REQUEST_TOO_LARGE });
      }),
  );

  it.effect(
    "automations.run accepts a webhook test payload, replays a stored webhook run payload scoped to the automation, and rejects invalid or cross-automation requests",
    () =>
      Effect.gen(function* () {
        const { owner, other, task, ask } = yield* openAccounts;

        const { automation: hooked } = readAnswer(
          automationAnswerSchema,
          HOSTED_HTTP_STATUS.CREATED,
          yield* ask(HOSTED_SERVICE_PATH.AUTOMATIONS, owner, {
            method: "POST",
            body: {
              ...weekdays(task.workspaceId),
              name: "Webhook triage",
              trigger: { kind: AUTOMATION_TRIGGER.WEBHOOK },
            },
          }),
        );

        const { automation: scheduled } = readAnswer(
          automationAnswerSchema,
          HOSTED_HTTP_STATUS.CREATED,
          yield* ask(HOSTED_SERVICE_PATH.AUTOMATIONS, owner, {
            method: "POST",
            body: { ...weekdays(task.workspaceId), name: "Scheduled triage" },
          }),
        );

        const sample = '{"event":"dispute.created","id":"dp_123"}';

        const { run: sent } = readAnswer(
          automationRunAnswerSchema,
          HOSTED_HTTP_STATUS.CREATED,
          yield* ask(automationRunPath(hooked.id), owner, {
            method: "POST",
            body: { idempotencyKey: randomUUID(), payload: sample },
          }),
        );

        expect(sent.status).toBe(AUTOMATION_RUN_STATUS.STARTED);
        expect(sent.firing).toEqual({
          kind: AUTOMATION_FIRING.WEBHOOK,
          bytes: Buffer.byteLength(sample, "utf8"),
        });

        const { run: replayed } = readAnswer(
          automationRunAnswerSchema,
          HOSTED_HTTP_STATUS.CREATED,
          yield* ask(automationRunPath(hooked.id), owner, {
            method: "POST",
            body: { idempotencyKey: randomUUID(), replayRunId: sent.id },
          }),
        );

        expect(replayed.status).toBe(AUTOMATION_RUN_STATUS.STARTED);
        expect(replayed.firing).toEqual({
          kind: AUTOMATION_FIRING.WEBHOOK,
          bytes: Buffer.byteLength(sample, "utf8"),
        });

        const both = yield* ask(automationRunPath(hooked.id), owner, {
          method: "POST",
          body: { idempotencyKey: randomUUID(), payload: sample, replayRunId: sent.id },
        });

        expect(both.status).toBe(HOSTED_HTTP_STATUS.BAD_REQUEST);

        const withNull = yield* ask(automationRunPath(hooked.id), owner, {
          method: "POST",
          body: { idempotencyKey: randomUUID(), payload: "bad\u0000byte" },
        });

        expect(withNull.status).toBe(HOSTED_HTTP_STATUS.BAD_REQUEST);

        const tooLarge = yield* ask(automationRunPath(hooked.id), owner, {
          method: "POST",
          body: {
            idempotencyKey: randomUUID(),
            payload: "x".repeat(AUTOMATION_WEBHOOK.MAX_BODY_BYTES + 1),
          },
        });

        expect(tooLarge.status).toBe(HOSTED_HTTP_STATUS.BAD_REQUEST);

        const onScheduled = yield* ask(automationRunPath(scheduled.id), owner, {
          method: "POST",
          body: { idempotencyKey: randomUUID(), payload: sample },
        });

        expect(onScheduled.status).toBe(HOSTED_HTTP_STATUS.BAD_REQUEST);

        const missingReplay = yield* ask(automationRunPath(hooked.id), owner, {
          method: "POST",
          body: { idempotencyKey: randomUUID(), replayRunId: randomUUID() },
        });

        expect(missingReplay.status).toBe(HOSTED_HTTP_STATUS.NOT_FOUND);

        const strangerReplay = yield* ask(automationRunPath(hooked.id), other, {
          method: "POST",
          body: { idempotencyKey: randomUUID(), replayRunId: sent.id },
        });

        expect(strangerReplay.status).toBe(HOSTED_HTTP_STATUS.NOT_FOUND);

        const paused = yield* ask(automationPath(hooked.id), owner, {
          method: "PATCH",
          body: { enabled: false },
        });

        expect(paused.status).toBe(HOSTED_HTTP_STATUS.OK);

        const { run: pausedReplay } = readAnswer(
          automationRunAnswerSchema,
          HOSTED_HTTP_STATUS.CREATED,
          yield* ask(automationRunPath(hooked.id), owner, {
            method: "POST",
            body: { idempotencyKey: randomUUID(), replayRunId: sent.id },
          }),
        );

        expect(pausedReplay.status).toBe(AUTOMATION_RUN_STATUS.STARTED);

        const { run: manualRun } = readAnswer(
          automationRunAnswerSchema,
          HOSTED_HTTP_STATUS.CREATED,
          yield* ask(automationRunPath(hooked.id), owner, {
            method: "POST",
            body: { idempotencyKey: randomUUID() },
          }),
        );

        const replayManual = yield* ask(automationRunPath(hooked.id), owner, {
          method: "POST",
          body: { idempotencyKey: randomUUID(), replayRunId: manualRun.id },
        });

        expect(replayManual.status).toBe(HOSTED_HTTP_STATUS.NOT_FOUND);
      }),
  );

  it.effect(
    "aggregates daily automation runs by outcome within a range and isolates across workspaces",
    () =>
      Effect.gen(function* () {
        const { owner, other, task, ask } = yield* openAccounts;

        const { automation } = readAnswer(
          automationAnswerSchema,
          HOSTED_HTTP_STATUS.CREATED,
          yield* ask(HOSTED_SERVICE_PATH.AUTOMATIONS, owner, {
            method: "POST",
            body: weekdays(task.workspaceId),
          }),
        );

        const now = yield* Clock.currentTimeMillis;
        const dayMs = 86_400_000;
        const todayStart = Math.floor(now / dayMs) * dayMs;
        const dayTwoAgo = new Date(todayStart - 2 * dayMs + 3_600_000);
        const dayOneAgo = new Date(todayStart - dayMs + 3_600_000);
        const dayOutside = new Date(todayStart - 10 * dayMs + 3_600_000);
        const dayKey = (at: Date) => at.toISOString().slice(0, 10);

        yield* Database.use((tx) =>
          tx.insert(automationRunTable).values([
            {
              automationId: automation.id,
              userId: owner,
              dedupeKey: `ok-${randomUUID()}`,
              firing: { kind: AUTOMATION_FIRING.MANUAL },
              status: AUTOMATION_RUN_STATUS.STARTED,
              firedAt: dayTwoAgo,
              settledAt: new Date(dayTwoAgo.getTime() + 60_000),
            },
            {
              automationId: automation.id,
              userId: owner,
              dedupeKey: `fail-${randomUUID()}`,
              firing: { kind: AUTOMATION_FIRING.MANUAL },
              status: AUTOMATION_RUN_STATUS.FAILED,
              firedAt: dayTwoAgo,
              settledAt: new Date(dayTwoAgo.getTime() + 1_000),
            },
            {
              automationId: automation.id,
              userId: owner,
              dedupeKey: `skip-${randomUUID()}`,
              firing: { kind: AUTOMATION_FIRING.MANUAL },
              status: AUTOMATION_RUN_STATUS.SKIPPED,
              firedAt: dayTwoAgo,
              settledAt: new Date(dayTwoAgo.getTime() + 1_000),
            },
            {
              automationId: automation.id,
              userId: owner,
              dedupeKey: `queued-${randomUUID()}`,
              firing: { kind: AUTOMATION_FIRING.MANUAL },
              status: AUTOMATION_RUN_STATUS.QUEUED,
              firedAt: dayOneAgo,
              settledAt: null,
            },
            {
              automationId: automation.id,
              userId: owner,
              dedupeKey: `old-${randomUUID()}`,
              firing: { kind: AUTOMATION_FIRING.MANUAL },
              status: AUTOMATION_RUN_STATUS.STARTED,
              firedAt: dayOutside,
              settledAt: new Date(dayOutside.getTime() + 60_000),
            },
          ]),
        );

        const from = dayKey(new Date(todayStart - 3 * dayMs));
        const to = dayKey(new Date(todayStart));

        const startRun = () =>
          Effect.map(
            ask(automationRunPath(automation.id), owner, {
              method: "POST",
              body: { idempotencyKey: randomUUID() },
            }),
            (answer) =>
              readAnswer(automationRunAnswerSchema, HOSTED_HTTP_STATUS.CREATED, answer).run,
          );

        const startingRun = yield* startRun();
        const bootFailedRun = yield* startRun();
        const pausedRun = yield* startRun();
        const failedTurnRun = yield* startRun();

        const startingAgent = Option.getOrThrow(
          yield* readAgent(owner, startingRun.agent?.id ?? ""),
        );

        const bootFailedAgent = Option.getOrThrow(
          yield* readAgent(owner, bootFailedRun.agent?.id ?? ""),
        );

        const pausedAgent = Option.getOrThrow(yield* readAgent(owner, pausedRun.agent?.id ?? ""));

        const failedTurnAgent = Option.getOrThrow(
          yield* readAgent(owner, failedTurnRun.agent?.id ?? ""),
        );

        const deadlineAt = new Date(now + 60_000);

        yield* Database.use((tx) => tx.delete(turns).where(eq(turns.userId, owner)));

        yield* Database.use((tx) =>
          tx
            .insert(agentBootTable)
            .values([
              {
                agentId: startingAgent.id,
                phase: BOOT_PHASE.STARTING,
                phaseAt: new Date(now),
                deadlineAt,
              },
              {
                agentId: bootFailedAgent.id,
                phase: BOOT_PHASE.FAILED,
                phaseAt: new Date(now),
                deadlineAt,
              },
            ])
            .onConflictDoUpdate({
              target: agentBootTable.agentId,
              set: { phase: BOOT_PHASE.FAILED },
            }),
        );

        yield* Database.use((tx) =>
          tx
            .update(agentBootTable)
            .set({ phase: BOOT_PHASE.STARTING })
            .where(eq(agentBootTable.agentId, startingAgent.id)),
        );

        yield* Database.use((tx) =>
          tx.insert(turns).values([
            {
              userId: owner,
              conversationId: pausedAgent.conversationId,
              origin: TURN_ORIGIN.TYPED,
              status: TURN_STATUS.PAUSED,
            },
            {
              userId: owner,
              conversationId: failedTurnAgent.conversationId,
              origin: TURN_ORIGIN.TYPED,
              status: TURN_STATUS.FAILED,
              failure: TURN_FAILURE.MODEL,
              settledAt: new Date(now),
            },
          ]),
        );

        const answer = readAnswer(
          automationRunDailyAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
          yield* ask(automationRunsDailyPath(automation.id, `from=${from}&to=${to}`), owner),
        );

        expect(answer.from).toBe(from);
        expect(answer.to).toBe(to);
        expect(answer.days).toEqual([
          { day: dayKey(dayTwoAgo), succeeded: 1, failed: 1, skipped: 1, inProgress: 0 },
          { day: dayKey(dayOneAgo), succeeded: 0, failed: 0, skipped: 0, inProgress: 1 },
          { day: dayKey(new Date(todayStart)), succeeded: 0, failed: 2, skipped: 0, inProgress: 2 },
        ]);

        const outsiderRead = yield* ask(
          automationRunsDailyPath(automation.id, `from=${from}&to=${to}`),
          other,
        );

        expect(outsiderRead.status).toBe(HOSTED_HTTP_STATUS.NOT_FOUND);
      }),
  );
});
