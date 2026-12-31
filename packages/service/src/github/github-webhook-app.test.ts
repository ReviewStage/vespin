import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { Database, type DatabaseServices } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { beginAgentBoot } from "@repo/database/models/agent-boot-store";
import { agentQueueNow } from "@repo/database/models/agent-queue-store";
import { recordAgentRepositoryHead } from "@repo/database/models/agent-repositories";
import {
  type Agent,
  archiveAgentCommitted,
  createAgent,
  listPublishedAgentsById,
  updateAgentBranch,
} from "@repo/database/models/agent-store";
import { agentWakeupBooked, bookAgentWakeup } from "@repo/database/models/agent-wakeups";
import { createAutomation, listAutomationRuns } from "@repo/database/models/automation-store";
import { registerDevice } from "@repo/database/models/device-store";
import { DUE_CHECK_KIND, type DueCheck, DueCheckListener } from "@repo/database/models/due-checks";
import { recordGitHubMentionAgent } from "@repo/database/models/github-mention-store";
import { noteGitHubRepository } from "@repo/database/models/github-repositories";
import type { HostWorkspaceSeedKey } from "@repo/database/models/host-workspace-seeds";
import {
  claimedRedPullRequestNotice,
  releasedRedPullRequestNotice,
} from "@repo/database/models/red-pull-requests";
import {
  checkedAppRepositoryIds,
  setAppRepositoriesChecked,
} from "@repo/database/models/workspace-repositories";
import {
  addWorkspaceTokenRepositories,
  listWorkspaceTokenRepositories,
} from "@repo/database/models/workspace-token-repository-store";
import { storeWriter } from "@repo/database/models/writer";
import { agentTable } from "@repo/database/schemas/agent";
import { agentBootTable } from "@repo/database/schemas/agent-boot";
import { account, user } from "@repo/database/schemas/auth";
import { githubPullRequestMove } from "@repo/database/schemas/github-pull-request-move";
import { githubRepository } from "@repo/database/schemas/github-repository";
import { messages } from "@repo/database/schemas/storage";
import { CONVERSATION_RUNTIME, MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import {
  DEVICE_LAYOUT,
  getTestDB,
  openHost,
  openManagerAgent,
  openRunningTurn,
  openWorkspace,
  startTask,
  updateTask,
} from "@repo/database/testing";
import { noDatabase } from "@repo/database/testing/no-database";
import { BOOT_PHASE } from "@repo/features/agent-boot";
import {
  AGENT_MILESTONE,
  AGENT_PAYER,
  type AgentPullRequest,
  REVIEW_STATE,
} from "@repo/features/agent-wire";
import {
  AUTOMATION_ACTION,
  AUTOMATION_DEFAULT_GUARDS,
  AUTOMATION_TRIGGER,
  GITHUB_TRIGGER_EVENT,
} from "@repo/features/automation-wire";
import { DEVICE_CAPABILITY } from "@repo/features/device-agent-wire";
import { AGENT_DEFAULT_CHOICE, MODEL_PROVIDER } from "@repo/features/models-wire";
import { SOCIAL_PROVIDER } from "@repo/features/sign-in-provider";
import { TASK_LIST_READ } from "@repo/features/task-list-live";
import { RUN_STATUS } from "@repo/features/turn-run";
import { memorySandbox } from "@repo/sandbox/testing";
import {
  GITHUB_LINE_EVENT,
  MESSAGE_CHANNEL,
  TURN_STATUS,
  type WireBoundaryInput,
} from "@repo/wire";
import { and, eq } from "drizzle-orm";
import { Clock, Effect, Exit, Layer, Option, Redacted, Schema } from "effect";
import { HttpRouter } from "effect/http";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";
import { routedSessions } from "../agents/coder-host/runtime-sessions.js";
import { HostSeedBuilds } from "../agents/host-workspace-seed.js";
import type { SessionsForAccount } from "../automations/automation-runs.js";
import { DUE_CHECK_OUTCOME } from "../due-checks/due-check-handler.js";
import { HostedEnvironment, type HostedEnvironmentValues } from "../environment.js";
import {
  recordingProductAnalytics,
  SERVER_EVENT,
  SERVER_TASK_SOURCE,
} from "../events/server-events.js";
import { HOSTED_API_ERROR, HOSTED_HTTP_STATUS } from "../http/http.js";
import { HOSTED_REFUSAL } from "../http/http-effect.js";
import { tasksRead } from "../live/reads/tasks.js";
import { modelCatalogOf } from "../providers/model-catalog.js";
import { connectAgentApiKeys } from "../testing/agent-credentials.js";
import { endedAt } from "../testing/agent-turns.js";
import {
  connectWorkspaceGitHub,
  type FakeGitHub,
  GITHUB_FIXTURE,
  GITHUB_FIXTURE_MEMBER,
  githubReaching,
  openGithubUser,
  type SentToGitHub,
} from "../testing/github-app-fake.js";
import { noHostedEnvironment } from "../testing/hosted-environment.js";
import { recordingHarness } from "../testing/native-harness-fake.js";
import {
  agentWakeOf,
  checksCompletedWakeOf,
  isCiCheckWakeupPrompt,
  wakeAgents,
} from "./agent-wakes.js";
import { GitHubApp } from "./github-app.js";
import { LINK_OUTCOME } from "./github-installations.js";
import { postTurnToGitHub } from "./github-mentions.js";
import {
  type DeliveryToRead,
  GitHubDeliveryReads,
  githubWebhookApp,
} from "./github-webhook-app.js";
import { unqueuedPullRequestDueCheck } from "./unqueued-pull-requests.js";

const SUITE = Layer.merge(getTestDB(), memorySandbox().layer);

const ORIGIN = "https://app.test";
const WEBHOOK = "/api/github/webhook";
const SECRET = "whsec-fixture-luke";

const RELAY = { owner: "Acme", name: "Relay" } as const;
const RELAY_FULL_NAME = `${RELAY.owner}/${RELAY.name}`;

let nextInstallationId = 700_000;

const installationOfRelay = () => {
  const id = nextInstallationId;
  nextInstallationId += 2;

  return { id, accountId: id + 1, login: RELAY.owner, repositories: [RELAY] };
};

const HEAD_SHA = "0123abcd";

interface PullRequestFixture {
  state: "open" | "closed";
  merged: boolean;
  conclusion: string;
  queued?: boolean;
  checksForbidden?: boolean;
  autoMerge?: boolean;
  unresolvedThreads?: number;
  mergeStateStatus?: string;
  headBranch?: string;
  githubDown?: boolean;
  enqueueAnswered?: boolean;
  runs?: readonly { name: string; status: string; conclusion: string | null }[];
  suites?: readonly { slug: string; status: string; runs: number }[];
  required?: readonly string[];
  workflows?: Readonly<Record<string, string>>;
}

function relayRepository(pull: PullRequestFixture, ref: string, number = 41) {
  const base = `/repos/${RELAY.owner}/${RELAY.name}`;

  const pullJson = () => ({
    number,
    title: "Teammate invitations",
    html_url: `https://github.com/${RELAY_FULL_NAME}/pull/${number}`,
    state: pull.state,
    draft: false,
    merged: pull.merged,
    additions: 210,
    deletions: 14,
    changed_files: 6,
    head: { ref, sha: HEAD_SHA },
  });

  return (sent: SentToGitHub): Response | undefined => {
    const url = new URL(sent.url);

    if (url.pathname === "/graphql" && pull.githubDown === true) {
      return Response.json({ message: "Server Error" }, { status: 502 });
    }

    if (url.pathname === "/graphql" && sent.body.includes("WorkflowFiles")) {
      const entries = Object.entries(pull.workflows ?? {}).map(([name, text]) => ({
        name,
        object: { text },
      }));

      return Response.json({
        data: { repository: { object: pull.workflows === undefined ? null : { entries } } },
      });
    }

    if (url.pathname === "/graphql" && sent.method === "POST" && sent.body.includes("mutation")) {
      const mergeQueueEntry = pull.enqueueAnswered === false ? null : { position: 1 };

      return Response.json({ data: { enqueuePullRequest: { mergeQueueEntry } } });
    }

    if (url.pathname === "/graphql" && sent.method === "POST") {
      const mergeQueueEntry = pull.queued === true ? { position: 1 } : null;
      const autoMergeRequest = pull.autoMerge === true ? { mergeMethod: "SQUASH" } : null;

      const reviewThreads = {
        nodes: [
          { isResolved: true },
          ...Array.from({ length: pull.unresolvedThreads ?? 0 }, () => ({ isResolved: false })),
        ],
      };

      return Response.json({
        data: {
          repository: {
            pullRequest: {
              id: `PR_${number}`,
              state: pull.state.toUpperCase(),
              headRefName: pull.headBranch ?? ref,
              headRefOid: HEAD_SHA,
              mergeStateStatus: pull.mergeStateStatus ?? "CLEAN",
              mergeQueueEntry,
              autoMergeRequest,
              reviewThreads,
            },
          },
        },
      });
    }

    if (!url.pathname.startsWith(base)) return undefined;
    const path = url.pathname.slice(base.length);

    if (path === "") return undefined;

    if (path === "/pulls") return Response.json([pullJson()]);

    if (path === `/pulls/${number}`) return Response.json(pullJson());

    if (pull.checksForbidden === true && path.startsWith(`/commits/${HEAD_SHA}/`)) {
      return Response.json({ message: "Resource not accessible by integration" }, { status: 403 });
    }

    if (path === `/commits/${HEAD_SHA}/check-runs`) {
      const runs = pull.runs ?? [
        { name: "build", status: "completed", conclusion: pull.conclusion },
      ];

      return Response.json({ total_count: runs.length, check_runs: runs });
    }

    if (path === `/commits/${HEAD_SHA}/check-suites` && pull.suites !== undefined) {
      return Response.json({
        total_count: pull.suites.length,
        check_suites: pull.suites.map((suite) => ({
          status: suite.status,
          app: { slug: suite.slug },
          latest_check_runs_count: suite.runs,
        })),
      });
    }

    if (path === "/rules/branches/main" && pull.required !== undefined) {
      return Response.json([
        { type: "pull_request", parameters: { required_approving_review_count: 0 } },
        {
          type: "required_status_checks",
          parameters: {
            required_status_checks: pull.required.map((context) => ({ context })),
            strict_required_status_checks_policy: false,
          },
        },
      ]);
    }

    if (path === `/commits/${HEAD_SHA}/status`) {
      return Response.json({ state: "pending", total_count: 0, statuses: [] });
    }

    return Response.json({ message: "Not Found" }, { status: 404 });
  };
}

function environment(secret: string | undefined): HostedEnvironmentValues {
  return {
    ...noHostedEnvironment,
    githubWebhookSecret: secret === undefined ? undefined : Redacted.make(secret),
  };
}

interface Answer {
  readonly status: number;
  readonly body: WireBoundaryInput;
}

const HARNESS = recordingHarness();

const MODEL_CATALOG = modelCatalogOf([
  {
    id: AGENT_DEFAULT_CHOICE.model,
    name: "Claude Opus 5.5",
    provider: MODEL_PROVIDER.ANTHROPIC,
    efforts: ["low", "medium", "high", "max"],
  },
]);

const SEEDS_ASKED: HostWorkspaceSeedKey[] = [];

const ANALYTICS = recordingProductAnalytics();

const openWebhook = (
  github: FakeGitHub,
  secret: string | undefined,
  held: Partial<HostedEnvironmentValues> = {},
) =>
  Effect.gen(function* () {
    const client = yield* SqlClient.SqlClient;

    const services = Layer.mergeAll(
      memorySandbox().layer,
      Layer.succeed(SqlClient.SqlClient, client),
      Layer.succeed(Database, yield* Database),
      Layer.succeed(Clock.Clock, yield* Clock.Clock),
      Layer.succeed(HostedEnvironment, { ...environment(secret), ...held }),
      github.layer,
      MODEL_CATALOG,
      HARNESS.layer,
      ANALYTICS.layer,
      Layer.succeed(HostSeedBuilds, {
        started: (key) => Effect.sync(() => void SEEDS_ASKED.push(key)),
      }),
    );

    const { handler, dispose } = HttpRouter.toWebHandler(
      githubWebhookApp().pipe(HttpRouter.provideRequest(services)),
      { disableLogger: true },
    );

    const send = (request: Request) =>
      Effect.promise(async (): Promise<Answer> => {
        const response = await handler(request);

        // SAFETY: the group answers JSON; the test compares it as the wire value it is.
        return { status: response.status, body: (await response.json()) as WireBoundaryInput };
      });

    return { send, close: Effect.promise(() => dispose()) };
  });

const answer = (
  github: FakeGitHub,
  secret: string | undefined,
  request: Request,
  held: Partial<HostedEnvironmentValues> = {},
) =>
  Effect.gen(function* () {
    const webhook = yield* openWebhook(github, secret, held);
    const answered = yield* webhook.send(request);
    yield* webhook.close;

    return answered;
  });

type Signing = { readonly secret: string } | { readonly signature: string };

function delivery(
  event: string,
  payload: WireBoundaryInput,
  signing: Signing = { secret: SECRET },
  deliveryId: string = randomUUID(),
): Request {
  return rawDelivery(event, JSON.stringify(payload), signing, deliveryId);
}

function rawDelivery(
  event: string,
  body: string,
  signing: Signing = { secret: SECRET },
  deliveryId: string = randomUUID(),
): Request {
  const signature =
    "signature" in signing
      ? signing.signature
      : `sha256=${createHmac("sha256", signing.secret).update(body).digest("hex")}`;

  return new Request(new URL(WEBHOOK, ORIGIN), {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-github-event": event,
      "x-github-delivery": deliveryId,
      "x-hub-signature-256": signature,
    },
    body,
  });
}

const repository = { full_name: RELAY_FULL_NAME, private: true };

function pullRequestDelivery(action: string, ref: string, number = 41) {
  return { action, repository, pull_request: { number, title: "Ignored", head: { ref } } };
}

const openAgent = (pull: PullRequestFixture, number = 41) =>
  Effect.gen(function* () {
    const owner = yield* openGithubUser();

    const task = yield* startTask(owner, {
      name: "Teammate invitations",
      repository: RELAY_FULL_NAME,
    });

    yield* connectAgentApiKeys(owner);

    const installation = installationOfRelay();
    assert.equal(
      yield* connectWorkspaceGitHub(task.workspaceId, installation),
      LINK_OUTCOME.LINKED,
    );

    const started = yield* createAgent(owner, {
      taskId: task.id,
      idempotencyKey: randomUUID(),
      model: "anthropic/claude-opus-5.5",
      effort: "high",
      descriptionSnapshot: "# Teammate invitations\n",
      prompt: null,
      repository: RELAY_FULL_NAME,
      runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
      payer: AGENT_PAYER.API_KEY,
    });

    const agent: Agent = Option.getOrElse(started, () =>
      assert.fail("the start made no agent"),
    ).agent;

    const ref = `agent/teammate-invitations-${randomUUID()}`;
    yield* updateAgentBranch(owner, agent.id, ref);

    const github = githubReaching(
      [installation],
      undefined,
      undefined,
      relayRepository(pull, ref, number),
    );

    const kept = (): Effect.Effect<
      AgentPullRequest | null | undefined,
      unknown,
      DatabaseServices
    > => Effect.map(listPublishedAgentsById(owner, [agent.id]), ([found]) => found?.published);

    return { github, kept, ref, owner, agent, task, installation };
  });

const refusal = (status: number, error: string): Answer => ({ status, body: { error } });

interface CommentWriter {
  readonly login: string;
  readonly id: number;
  readonly association: string;
}

const MEMBER_WRITER: CommentWriter = {
  login: GITHUB_FIXTURE_MEMBER.LOGIN,
  id: Number(GITHUB_FIXTURE_MEMBER.ID),
  association: "MEMBER",
};

let nextCommentId = 1;

function commentDelivery(
  installationId: number,
  on: { readonly number: number; readonly pullRequest: boolean },
  body: string,
  writer: CommentWriter,
  commentId: number = nextCommentId++,
) {
  const kind = on.pullRequest ? "pull" : "issues";

  return {
    action: "created",
    installation: { id: installationId },
    repository,
    issue: {
      number: on.number,
      title: "Invitations expire too early",
      html_url: `https://github.com/${RELAY_FULL_NAME}/${kind}/${on.number}`,
      ...(on.pullRequest && { pull_request: { url: "ignored" } }),
    },
    comment: {
      id: commentId,
      body,
      html_url: `https://github.com/${RELAY_FULL_NAME}/${kind}/${on.number}#issuecomment-${commentId}`,
      created_at: "2026-11-13T12:00:00Z",
      author_association: writer.association,
      user: { login: writer.login, id: writer.id, type: "User" },
    },
    sender: { login: writer.login, id: writer.id, type: "User" },
  };
}

function appWrites(
  github: FakeGitHub,
): readonly { readonly path: string; readonly body: string }[] {
  const base = `/repos/${RELAY.owner}/${RELAY.name}/issues`;

  return github.sent
    .filter((sent) => sent.method === "POST" && new URL(sent.url).pathname.startsWith(base))
    .map((sent) => ({ path: new URL(sent.url).pathname.slice(base.length), body: sent.body }));
}

it.layer(SUITE)("the GitHub App's webhook", (it) => {
  it.effect(
    "a deployment holding no secret refuses every delivery, and a delivery whose signature does not hold is refused, each before GitHub is asked",
    () =>
      Effect.gen(function* () {
        const pull = { state: "closed", merged: true, conclusion: "success" } as const;
        const { github, kept, ref } = yield* openAgent({ ...pull });

        assert.deepEqual(
          yield* answer(
            github,
            undefined,
            delivery("pull_request", pullRequestDelivery("closed", ref)),
          ),
          refusal(HOSTED_HTTP_STATUS.SERVICE_UNAVAILABLE, HOSTED_API_ERROR.UNAVAILABLE),
        );

        for (const signing of [
          { secret: "not-the-secret" },
          { signature: "sha256=" },
          { signature: "" },
        ]) {
          assert.deepEqual(
            yield* answer(
              github,
              SECRET,
              delivery("pull_request", pullRequestDelivery("closed", ref), signing),
            ),
            refusal(HOSTED_HTTP_STATUS.UNAUTHORIZED, HOSTED_API_ERROR.INVALID_TOKEN),
          );
          assert.deepEqual(
            yield* answer(github, SECRET, rawDelivery("push", "{", signing)),
            refusal(HOSTED_HTTP_STATUS.UNAUTHORIZED, HOSTED_API_ERROR.INVALID_TOKEN),
          );
        }

        assert.deepEqual(github.sent, []);
        assert.equal(yield* kept(), null);
        assert.deepEqual(
          yield* answer(github, SECRET, new Request(new URL(WEBHOOK, ORIGIN))),
          refusal(HOSTED_HTTP_STATUS.METHOD_NOT_ALLOWED, HOSTED_API_ERROR.METHOD_NOT_ALLOWED),
        );
      }),
  );

  it.effect("a delivery sent again starts one run", () =>
    Effect.gen(function* () {
      const { github, owner, task } = yield* openAgent({
        state: "open",
        merged: false,
        conclusion: "success",
      });

      const automation = Option.getOrThrow(
        yield* createAutomation(yield* memberDb(owner), {
          organizationId: task.workspaceId,
          repositories: [RELAY_FULL_NAME],
          name: "Triage issues",
          trigger: { kind: AUTOMATION_TRIGGER.GITHUB, event: GITHUB_TRIGGER_EVENT.ISSUE_OPENED },
          action: { kind: AUTOMATION_ACTION.AGENT, prompt: "Triage the issue." },
          guards: AUTOMATION_DEFAULT_GUARDS,
          nextRunAt: null,
          webhookSecretHash: null,
        }),
      );

      const opened = {
        action: "opened",
        repository,
        sender: { login: "octo-member", id: 4242, type: "User" },
        issue: {
          number: 7,
          title: "Invitations expire too early",
          html_url: `https://github.com/${RELAY_FULL_NAME}/issues/7`,
          labels: [],
        },
      };

      const deliveryId = randomUUID();

      const send = () =>
        answer(github, SECRET, delivery("issues", opened, { secret: SECRET }, deliveryId));

      assert.deepEqual(
        [(yield* send()).status, (yield* send()).status],
        [HOSTED_HTTP_STATUS.OK, HOSTED_HTTP_STATUS.OK],
      );
      assert.equal((yield* listAutomationRuns(yield* memberDb(owner), automation.id)).length, 1);
    }),
  );

  it.effect("an event nothing reads is answered before its body is parsed", () =>
    Effect.gen(function* () {
      const github = githubReaching([installationOfRelay()]);

      expect(yield* answer(github, SECRET, rawDelivery("workflow_job", "{"))).toEqual({
        status: HOSTED_HTTP_STATUS.OK,
        body: { read: 0 },
      });
      expect((yield* answer(github, SECRET, rawDelivery("push", "{"))).status).toBe(
        HOSTED_HTTP_STATUS.BAD_REQUEST,
      );
    }),
  );

  it.effect(
    "a repository is noted once an hour per name, on every repository event, and its pull requests move each time",
    () =>
      Effect.gen(function* () {
        const id = 880_417;
        const number = 41;
        const webhook = yield* openWebhook(githubReaching([installationOfRelay()]), SECRET);

        const sighted = (name: string) => ({
          id,
          name,
          owner: { login: "Noted" },
          full_name: `Noted/${name}`,
          updated_at: "2026-12-18T12:00:00Z",
        });

        const comment = (name: string) =>
          webhook.send(
            delivery("issue_comment", {
              action: "deleted",
              repository: sighted(name),
              issue: { number, pull_request: {} },
            }),
          );

        const noted = Database.use((db) =>
          db
            .select({ fullName: githubRepository.fullName })
            .from(githubRepository)
            .where(eq(githubRepository.id, id)),
        );

        const forget = Database.use((db) =>
          db.delete(githubRepository).where(eq(githubRepository.id, id)),
        );

        const movedAt = Effect.map(
          Database.use((db) =>
            db
              .select({ at: githubPullRequestMove.movedAt })
              .from(githubPullRequestMove)
              .where(eq(githubPullRequestMove.repositoryId, id)),
          ),
          ([move]) => move?.at.getTime() ?? 0,
        );

        yield* comment("relay");
        expect(yield* noted).toEqual([{ fullName: "Noted/relay" }]);
        const firstMove = yield* movedAt;

        yield* TestClock.adjust("30 minutes");
        yield* comment("relay");
        expect(yield* movedAt).toBeGreaterThan(firstMove);

        yield* forget;
        expect((yield* comment("relay")).status).toBe(HOSTED_HTTP_STATUS.OK);
        expect(yield* noted).toEqual([]);
        expect(yield* movedAt).toBe(0);

        yield* webhook.send(
          delivery("repository", { action: "archived", repository: sighted("relay") }),
        );
        expect(yield* noted).toEqual([{ fullName: "Noted/relay" }]);

        yield* comment("renamed");
        expect(yield* noted).toEqual([{ fullName: "Noted/renamed" }]);

        yield* forget;
        yield* TestClock.adjust("61 minutes");
        yield* comment("renamed");
        expect(yield* noted).toEqual([{ fullName: "Noted/renamed" }]);
        yield* webhook.close;
      }).pipe(Effect.provide(TestClock.layer())),
  );

  it.effect(
    "an agent's log keeps a failed check and its rerun after the checks pass, and a redelivered review once",
    () =>
      Effect.gen(function* () {
        const run = (status: string, conclusion: string | null) => [
          { name: "test", status, conclusion },
        ];

        const pull: PullRequestFixture = {
          state: "open",
          merged: false,
          conclusion: "failure",
          runs: run("completed", "failure"),
        };

        const number = 42_202;
        const { github, ref, owner, agent } = yield* openAgent(pull, number);

        const checkRun = delivery("check_run", {
          action: "created",
          repository,
          check_run: {
            head_sha: HEAD_SHA,
            check_suite: { head_branch: ref },
            pull_requests: [{ number, head: { ref } }],
          },
        });

        const suite = () =>
          delivery("check_suite", {
            action: "completed",
            repository,
            check_suite: { head_branch: ref, pull_requests: [{ number, head: { ref } }] },
          });

        const review = (login: string, id: number) =>
          delivery("pull_request_review", {
            action: "submitted",
            repository,
            sender: { login },
            review: {
              id,
              state: "approved",
              body: "",
              html_url: `https://github.com/${RELAY_FULL_NAME}/pull/${number}#pullrequestreview-${id}`,
              submitted_at: "1970-01-01T00:00:00Z",
            },
            pull_request: { number, head: { ref }, user: { login: "octo-author" } },
          });

        yield* answer(
          github,
          SECRET,
          delivery("pull_request", pullRequestDelivery("opened", ref, number)),
        );
        yield* answer(github, SECRET, suite());
        pull.runs = run("queued", null);
        yield* answer(github, SECRET, checkRun);
        pull.runs = run("completed", "success");
        yield* answer(github, SECRET, suite());
        yield* answer(github, SECRET, review("octo-author", 91_001));
        yield* answer(github, SECRET, review("octo-reviewer", 91_002));
        yield* answer(github, SECRET, review("octo-reviewer", 91_002));
        pull.state = "closed";
        pull.merged = true;
        yield* answer(
          github,
          SECRET,
          delivery("pull_request", pullRequestDelivery("closed", ref, number)),
        );

        const { agents } = Option.getOrThrow(
          tasksRead.statements({ userId: owner, liveSince: "0" }),
        );

        const rows = yield* Effect.flatMap(SqlClient.SqlClient, (sql) =>
          sql.unsafe(agents.sql, [...agents.params]),
        ).pipe(
          Effect.flatMap(Schema.decodeUnknownEffect(Schema.Array(TASK_LIST_READ.parts.agents.row))),
        );

        const milestones = rows.find((row) => row.id === agent.id)?.milestones ?? [];

        expect(milestones.filter(({ kind }) => kind !== AGENT_MILESTONE.STARTED)).toEqual([
          { kind: AGENT_MILESTONE.PULL_REQUEST_OPENED, at: 0, number },
          { kind: AGENT_MILESTONE.CHECKS_FAILED, at: 0, number, failedChecks: ["test"] },
          { kind: AGENT_MILESTONE.CHECKS_RERUN, at: 0, number },
          { kind: AGENT_MILESTONE.CHECKS_PASSED, at: 0, number },
          {
            kind: AGENT_MILESTONE.REVIEWED,
            at: 0,
            number,
            by: "octo-reviewer",
            review: REVIEW_STATE.APPROVED,
          },
          { kind: AGENT_MILESTONE.MERGED, at: 0, number },
        ]);
      }),
  );

  it.effect(
    "a repository granted or created on GitHub is checked in the installation's workspace alone and leaves a member's token, one a member unchecked stays unchecked, and a late grant keeps a newer name",
    () =>
      Effect.gen(function* () {
        const owner = yield* openGithubUser();
        const workspace = yield* openWorkspace(owner);
        const elsewhere = yield* openWorkspace(yield* openGithubUser());
        const [installation, other] = [installationOfRelay(), installationOfRelay()];
        yield* connectWorkspaceGitHub(workspace, { ...installation, repositories: [] });
        yield* connectWorkspaceGitHub(elsewhere, { ...other, repositories: [] });
        const [granted, created, hidden] = [8_810_001, 8_810_002, 8_810_003];
        const nameOf = (id: number) => `acme/repository-${id}`;
        const renamed = `${nameOf(granted)}-renamed`;
        const owners = yield* memberDb(owner);
        yield* noteGitHubRepository({ id: granted, fullName: renamed, updatedAt: new Date(1) });
        yield* addWorkspaceTokenRepositories(owners, workspace, [renamed], new Date(1));

        yield* setAppRepositoriesChecked(
          owners,
          workspace,
          [{ id: hidden, fullName: `${nameOf(hidden)}-renamed`, updatedAt: new Date(1) }],
          false,
          new Date(2),
        );
        const github = githubReaching([installation]);

        const added = yield* answer(
          github,
          SECRET,
          delivery("installation_repositories", {
            action: "added",
            installation: { id: installation.id },
            repositories_added: [granted, hidden].map((id) => ({ id, full_name: nameOf(id) })),
          }),
        );

        const made = yield* answer(
          github,
          SECRET,
          delivery("repository", {
            action: "created",
            installation: { id: installation.id },
            repository: {
              id: created,
              name: `repository-${created}`,
              full_name: nameOf(created),
              owner: { login: "acme" },
              updated_at: "2026-12-30T00:00:00Z",
            },
          }),
        );

        const [named] = yield* Database.use((db) =>
          db
            .select({ fullName: githubRepository.fullName })
            .from(githubRepository)
            .where(eq(githubRepository.id, granted)),
        );

        expect([added.status, made.status]).toEqual([200, 200]);
        expect(yield* checkedAppRepositoryIds(workspace)).toEqual(new Set([granted, created]));
        expect(yield* checkedAppRepositoryIds(elsewhere)).toEqual(new Set());
        expect(yield* listWorkspaceTokenRepositories(owners, workspace)).toEqual([]);
        expect(named?.fullName).toBe(renamed);
      }),
  );

  it.effect("repositories granted or created on GitHub build the seed of the workspace's Mac", () =>
    Effect.gen(function* () {
      const owner = yield* openGithubUser();
      const mac = yield* openHost(owner);
      yield* registerDevice(owner, {
        id: mac.deviceId,
        name: "Studio",
        ...DEVICE_LAYOUT,
        capabilities: [DEVICE_CAPABILITY.VM_SEEDS],
      });
      const installation = installationOfRelay();
      yield* connectWorkspaceGitHub(mac.organizationId, installation);

      const github = githubReaching([installation]);

      const granted = yield* answer(
        github,
        SECRET,
        delivery("installation_repositories", {
          action: "added",
          installation: { id: installation.id },
          repositories_added: [],
        }),
      );

      expect(granted.status).toBe(200);
      expect(SEEDS_ASKED).toEqual([mac]);

      SEEDS_ASKED.length = 0;
      yield* answer(
        github,
        SECRET,
        delivery("repository", {
          action: "created",
          installation: { id: installation.id },
          repository: {
            id: 8_810_004,
            name: "seeded",
            full_name: "acme/seeded",
            owner: { login: "acme" },
            updated_at: "2026-12-30T00:00:00Z",
          },
        }),
      );
      expect(SEEDS_ASKED).toEqual([mac]);
    }),
  );

  it.effect(
    "a user revoking the App's authorization clears that GitHub user's tokens alone, keeps the row, and the user's token for GitHub's MCP server asks for a new sign-in",
    () =>
      Effect.gen(function* () {
        const revoked = 800_000;
        const kept = revoked + 1;

        const accountWith = (githubUserId: number) =>
          Effect.gen(function* () {
            const userId = `user-${randomUUID()}`;
            yield* Database.use((db) =>
              db
                .insert(user)
                .values({ id: userId, name: "Test User", email: `${userId}@app.test` }),
            );

            for (const [providerId, accountId] of [
              [SOCIAL_PROVIDER.GITHUB, String(githubUserId)],
              ["google", `google-${userId}`],
            ] as const) {
              yield* Database.use((db) =>
                db.insert(account).values({
                  id: `account-${randomUUID()}`,
                  accountId,
                  providerId,
                  userId,
                  accessToken: "sealed-fixture-access",
                  refreshToken: "sealed-fixture-refresh",
                  accessTokenExpiresAt: new Date(0),
                  refreshTokenExpiresAt: new Date(0),
                }),
              );
            }

            return userId;
          });

        const providersOf = (userId: string) =>
          Effect.map(
            Database.use((db) =>
              db
                .select({ providerId: account.providerId })
                .from(account)
                .where(eq(account.userId, userId)),
            ),
            (rows) => rows.map((row) => row.providerId).sort(),
          );

        const githubTokensOf = (userId: string) =>
          Database.use((db) =>
            db
              .select({
                accessToken: account.accessToken,
                refreshToken: account.refreshToken,
                accessTokenExpiresAt: account.accessTokenExpiresAt,
                refreshTokenExpiresAt: account.refreshTokenExpiresAt,
              })
              .from(account)
              .where(
                and(eq(account.userId, userId), eq(account.providerId, SOCIAL_PROVIDER.GITHUB)),
              ),
          );

        const revoking = yield* accountWith(revoked);
        const other = yield* accountWith(kept);
        const github = githubReaching([]);

        const answered = yield* answer(
          github,
          SECRET,
          delivery("github_app_authorization", {
            action: "revoked",
            sender: { id: revoked, login: "octo" },
          }),
        );

        const read = yield* Effect.gen(function* () {
          return yield* (yield* GitHubApp).userToken(revoking);
        }).pipe(Effect.provide(github.layer), Effect.flip);

        assert.equal(answered.status, 200);
        assert.deepEqual(yield* providersOf(revoking), ["github", "google"]);
        assert.deepEqual(yield* githubTokensOf(revoking), [
          {
            accessToken: null,
            refreshToken: null,
            accessTokenExpiresAt: null,
            refreshTokenExpiresAt: null,
          },
        ]);
        assert.equal(read._tag, "GitHubSignInRequired");
        assert.deepEqual(yield* providersOf(other), ["github", "google"]);
        assert.deepEqual(
          (yield* githubTokensOf(other)).map((row) => row.accessToken),
          ["sealed-fixture-access"],
        );
      }),
  );
  it.effect(
    "a mention inside code or by a writer without write access is not heard, and one by a writer who is no member is answered so and starts nothing",
    () =>
      Effect.gen(function* () {
        const owner = yield* openGithubUser();
        const installation = installationOfRelay();
        const { workspaceId } = yield* startTask(owner, { name: "Elsewhere" });
        yield* connectWorkspaceGitHub(workspaceId, installation);
        const github = githubReaching([installation]);
        const on = { number: 9, pullRequest: false };
        const words = `@${GITHUB_FIXTURE.SLUG} please fix this`;

        const quoted = `~~~\n${words}\n~~~`;

        yield* answer(
          github,
          SECRET,
          delivery("issue_comment", commentDelivery(installation.id, on, quoted, MEMBER_WRITER)),
        );

        assert.deepEqual(appWrites(github), []);

        const outsider = { ...MEMBER_WRITER, association: "CONTRIBUTOR" };
        yield* answer(
          github,
          SECRET,
          delivery("issue_comment", commentDelivery(installation.id, on, words, outsider)),
        );
        assert.deepEqual(appWrites(github), []);

        const stranger = { login: "stranger", id: 777_001, association: "COLLABORATOR" };
        yield* answer(
          github,
          SECRET,
          delivery("issue_comment", commentDelivery(installation.id, on, words, stranger)),
        );

        assert.deepEqual(
          appWrites(github).map((write) => write.path),
          ["/9/comments"],
        );

        const started = yield* Database.use((db) =>
          db.select().from(agentTable).where(eq(agentTable.userId, owner)),
        );

        assert.deepEqual(started, []);
      }),
  );
  it.effect(
    "a member's mention on an issue counts one task made, however often GitHub sends it",
    () =>
      Effect.gen(function* () {
        const owner = yield* openGithubUser();
        const installation = installationOfRelay();
        const { workspaceId } = yield* startTask(owner, { name: "Elsewhere" });
        yield* connectWorkspaceGitHub(workspaceId, installation);
        const github = githubReaching([installation]);

        const comment = commentDelivery(
          installation.id,
          { number: 9, pullRequest: false },
          `@${GITHUB_FIXTURE.SLUG} please fix this`,
          MEMBER_WRITER,
        );

        const tasksCounted = () =>
          ANALYTICS.recorded.filter(
            (event) => event.userId === owner && event.name === SERVER_EVENT.TASK_CREATE,
          );

        const counted = [
          {
            name: SERVER_EVENT.TASK_CREATE,
            userId: owner,
            workspaceId,
            properties: { source: SERVER_TASK_SOURCE.GITHUB },
          },
        ];

        yield* answer(github, SECRET, delivery("issue_comment", comment));
        expect(tasksCounted()).toEqual(counted);

        yield* answer(github, SECRET, delivery("issue_comment", comment));
        expect(tasksCounted()).toEqual(counted);
      }),
  );
  it.effect(
    "a member's mention hands the agent on its pull request no message it links to read",
    () =>
      Effect.gen(function* () {
        const number = 41_091;
        const pull = { state: "open", merged: false, conclusion: "success" } as const;
        const { github, ref, agent, installation } = yield* openAgent({ ...pull }, number);
        yield* answer(
          github,
          SECRET,
          delivery("pull_request", pullRequestDelivery("opened", ref, number)),
        );
        yield* beginAgentBoot(agent.id, new Date(yield* Clock.currentTimeMillis), undefined);
        const linked = `https://vespin.dev/acme/agent/${agent.id}/message/a1a1a1a1`;
        const words = `@${GITHUB_FIXTURE.SLUG} please fix this: ${linked}`;

        const comment = commentDelivery(
          installation.id,
          { number, pullRequest: true },
          words,
          MEMBER_WRITER,
        );

        yield* answer(github, SECRET, delivery("issue_comment", comment));
        const [line] = (yield* agentQueueNow(agent.id)).messages;
        expect(line?.text).toContain(linked);
        expect(line?.line?.serverWords?.trim()).toBe(`@${GITHUB_FIXTURE.SLUG} please fix this:`);
      }),
  );
  it.effect(
    "an agent's answer to a mention is posted on GitHub with every credential redacted and its links kept",
    () =>
      Effect.gen(function* () {
        const { github, agent } = yield* openAgent({
          state: "open",
          merged: false,
          conclusion: "success",
        });

        yield* recordGitHubMentionAgent({
          agentId: agent.id,
          userId: agent.userId,
          repository: RELAY_FULL_NAME,
          number: 41,
        });
        const jwt = `eyJ${"a".repeat(20)}.${"b".repeat(20)}.${"c".repeat(20)}`;
        const token = `ghp_${"f".repeat(36)}`;
        const link = `https://github.com/${RELAY_FULL_NAME}/blob/main/packages/invitations/src/expiry.ts`;
        const pull = "https://github.com/stageinc/vespin/pull/15290";

        const turnId = yield* endedAt(
          agent,
          RUN_STATUS.SUCCEEDED,
          yield* Clock.currentTimeMillis,
          `Pushed with ${token} after curl -H "Authorization: Bearer ${jwt}" passed.\n\nThe fix is in [expiry.ts](${link}), as ${pull} did.`,
        );

        yield* postTurnToGitHub(
          {
            userId: agent.userId,
            conversationId: agent.conversationId,
            turnId,
            status: TURN_STATUS.SETTLED,
            failure: null,
            failureDetail: null,
            ranMs: 0,
          },
          Option.some(agent),
        ).pipe(Effect.provide(github.layer));

        const [posted] = appWrites(github);
        assert.ok(posted !== undefined, "nothing was posted on GitHub");
        expect(posted.path).toBe("/41/comments");
        expect(JSON.parse(posted.body).body).toContain(
          `Pushed with [redacted] after curl -H "Authorization: [redacted] passed.\n\nThe fix is in [expiry.ts](${link}), as ${pull} did.\n\n[Open in `,
        );
      }),
  );
  it.effect(
    "a review our App posts while an agent's first launch still boots waits in its queue behind the boot rather than being dropped, and one posted while its first turn runs is not told",
    () =>
      Effect.gen(function* () {
        const pull = { state: "open", merged: false, conclusion: "success" } as const;
        const { github, ref, agent } = yield* openAgent({ ...pull });
        const now = yield* Clock.currentTimeMillis;
        yield* beginAgentBoot(agent.id, new Date(now), undefined);
        const appLogin = `${GITHUB_FIXTURE.SLUG}[bot]`;

        const reviewed = Effect.fnUntraced(function* (id: number) {
          const wake = yield* agentWakeOf(
            "pull_request_review",
            {
              action: "submitted",
              repository,
              sender: { login: appLogin },
              review: {
                id,
                state: "COMMENTED",
                body: "The invitation's expiry is read in the wrong zone.",
                html_url: `https://github.com/${RELAY_FULL_NAME}/pull/41#pullrequestreview-${id}`,
                submitted_at: "2026-11-13T12:00:00Z",
              },
              pull_request: { number: 41, head: { ref } },
            },
            now,
          );

          assert.ok(wake !== undefined);

          return yield* wakeAgents(routedSessions, wake, randomUUID(), appLogin).pipe(
            Effect.provide(Layer.mergeAll(github.layer, HARNESS.layer)),
          );
        });

        assert.equal(yield* reviewed(5_001), 1);
        assert.equal((yield* agentQueueNow(agent.id)).messages.length, 1);

        yield* Database.use((db) =>
          db
            .update(agentBootTable)
            .set({ phase: BOOT_PHASE.HANDING_OFF })
            .where(eq(agentBootTable.agentId, agent.id)),
        );
        yield* openRunningTurn(agent, []);

        assert.equal(yield* reviewed(5_002), 0);
      }),
  );
  it("classifies CI and PR-check wakeup prompts conservatively", () => {
    for (const prompt of [
      "Read the checks on pull request #41",
      "Read the checks.",
      "Check CI status on PR #41",
      "Poll GitHub Actions on branch agent/fix",
      "Wait for check runs to finish",
      "Verify status checks on #41",
      "Run gh pr checks on #41",
      "Check if all checks are green",
    ]) {
      expect(isCiCheckWakeupPrompt(prompt)).toBe(true);
    }

    for (const prompt of [
      "Remind the developer about the deploy window",
      "Follow up on Slack if Dean has not replied",
      "Check if PR #41 was reviewed by @alice",
      "Check if PR #41 has been merged",
      "Run health checks on staging",
      "Check Vercel deployment logs",
      "Check if the production migration finished",
    ]) {
      expect(isCiCheckWakeupPrompt(prompt)).toBe(false);
    }
  });
  it.effect(
    "wakes on a completed check run unless it passed while its own suite is still in flight",
    () =>
      Effect.gen(function* () {
        const wakeKind = (
          conclusion: string,
          suite: { readonly status?: string | null; readonly head_branch?: string | null },
        ) =>
          Effect.map(
            checksCompletedWakeOf(
              "check_run",
              {
                action: "completed",
                repository: { ...repository, html_url: `https://github.com/${RELAY_FULL_NAME}` },
                check_run: {
                  head_sha: HEAD_SHA,
                  conclusion,
                  completed_at: "2026-12-23T12:00:00Z",
                  app: { slug: "github-actions", id: 15_368 },
                  check_suite: { head_branch: "feature/checks", ...suite },
                  pull_requests: [{ number: 41, head: { ref: "feature/checks" } }],
                },
              },
              0,
            ),
            (wake) => wake?.kind,
          );

        for (const status of ["queued", "in_progress"]) {
          for (const conclusion of ["success", "neutral", "skipped"]) {
            expect(yield* wakeKind(conclusion, { status })).toBeUndefined();
          }

          for (const conclusion of ["failure", "timed_out", "action_required", "cancelled"]) {
            expect(yield* wakeKind(conclusion, { status })).toBe("checks-completed");
          }
        }

        for (const suite of [
          { status: "completed" },
          { status: null },
          {},
          { status: "in_progress", head_branch: null },
          { status: "in_progress", head_branch: "feature/same-head" },
        ]) {
          expect(yield* wakeKind("success", suite)).toBe("checks-completed");
        }
      }),
  );
  it.effect(
    "skips green checks-completed wakes only when auto-merge is armed, and cancels CI wakeups while preserving unrelated timers",
    () =>
      Effect.gen(function* () {
        const pull: PullRequestFixture = {
          state: "open",
          merged: false,
          conclusion: "success",
          autoMerge: true,
        };

        const { github, ref, agent } = yield* openAgent(pull);
        const now = yield* Clock.currentTimeMillis;
        const due = new Date(now + 300_000);
        const dueSince = new Date(now);
        yield* beginAgentBoot(agent.id, new Date(now), undefined);

        yield* answer(github, SECRET, delivery("pull_request", pullRequestDelivery("opened", ref)));

        const suitePayload = (conclusion: string) => ({
          action: "completed",
          repository: { ...repository, html_url: `https://github.com/${RELAY_FULL_NAME}` },
          check_suite: {
            head_branch: ref,
            head_sha: HEAD_SHA,
            conclusion,
            updated_at: "2026-11-13T12:00:00Z",
            app: { slug: "github-actions", id: 15_368 },
            pull_requests: [{ number: 41 }],
          },
        });

        const wakeCompleted = Effect.fnUntraced(function* (conclusion: string) {
          const wake = yield* checksCompletedWakeOf("check_suite", suitePayload(conclusion), now);

          if (wake === undefined) throw new Error("expected checks-completed wake");

          return yield* wakeAgents(routedSessions, wake, randomUUID(), undefined).pipe(
            Effect.provide(Layer.mergeAll(github.layer, HARNESS.layer)),
          );
        });

        yield* bookAgentWakeup(agent.id, {
          at: due,
          prompt: "Read the checks on pull request #41",
        });

        expect(yield* wakeCompleted("success")).toBe(0);
        expect(yield* agentWakeupBooked(agent.id, dueSince)).toBe(false);

        yield* bookAgentWakeup(agent.id, {
          at: due,
          prompt: "Follow up on Slack about the deploy window",
        });

        expect(yield* wakeCompleted("success")).toBe(0);
        expect(yield* agentWakeupBooked(agent.id, dueSince)).toBe(true);

        pull.autoMerge = false;
        yield* bookAgentWakeup(agent.id, {
          at: due,
          prompt: "Check CI status on PR #41",
        });

        expect(yield* wakeCompleted("success")).toBe(1);
        expect(yield* agentWakeupBooked(agent.id, dueSince)).toBe(false);

        yield* bookAgentWakeup(agent.id, {
          at: due,
          prompt: "Act on the review of #41 and its checks",
        });

        expect(yield* wakeCompleted("success")).toBe(1);
        expect(yield* agentWakeupBooked(agent.id, dueSince)).toBe(false);

        expect(yield* wakeCompleted("success")).toBe(1);

        const notice =
          "Your scheduled wakeup was canceled because checks finished. If you still wait on anything else, call `schedule_wakeup` again.";

        const told = (yield* agentQueueNow(agent.id)).messages.map(({ text }) =>
          text.includes(notice),
        );

        expect(told).toEqual([true, true, false]);

        pull.autoMerge = true;
        pull.conclusion = "failure";
        expect(yield* wakeCompleted("failure")).toBe(1);
      }),
  );
  it.effect(
    "tells the agent when open review threads keep an armed pull request with green checks out of the queue",
    () =>
      Effect.gen(function* () {
        const pull: PullRequestFixture = {
          state: "open",
          merged: false,
          conclusion: "success",
          autoMerge: false,
          unresolvedThreads: 2,
        };

        const { github, ref, agent } = yield* openAgent(pull);
        const now = yield* Clock.currentTimeMillis;
        yield* beginAgentBoot(agent.id, new Date(now), undefined);

        yield* answer(github, SECRET, delivery("pull_request", pullRequestDelivery("opened", ref)));

        const wake = yield* checksCompletedWakeOf(
          "check_suite",
          {
            action: "completed",
            repository: { ...repository, html_url: `https://github.com/${RELAY_FULL_NAME}` },
            check_suite: {
              head_branch: ref,
              head_sha: HEAD_SHA,
              conclusion: "success",
              updated_at: "2026-12-15T19:50:13Z",
              app: { slug: "github-actions", id: 15_368 },
              pull_requests: [{ number: 41 }],
            },
          },
          now,
        );

        if (wake === undefined) throw new Error("expected checks-completed wake");

        const woken = () =>
          wakeAgents(routedSessions, wake, randomUUID(), undefined).pipe(
            Effect.provide(Layer.mergeAll(github.layer, HARNESS.layer)),
          );

        expect(yield* woken()).toBe(1);
        pull.autoMerge = true;
        expect(yield* woken()).toBe(1);

        const [unarmed, held] = (yield* agentQueueNow(agent.id)).messages;
        expect(unarmed?.text).not.toContain("review threads");
        expect(held?.text).toContain("None failed, but 2 review threads are still open");
        expect(held?.text).toContain("resolveReviewThread");
      }),
  );
  it.effect(
    "queues an armed pull request with green checks that GitHub left unqueued once its recheck comes due",
    () =>
      Effect.gen(function* () {
        const pull: PullRequestFixture = {
          state: "open",
          merged: false,
          conclusion: "success",
          autoMerge: true,
        };

        const { github, ref, agent } = yield* openAgent(pull);
        const now = yield* Clock.currentTimeMillis;
        yield* beginAgentBoot(agent.id, new Date(now), undefined);
        yield* answer(github, SECRET, delivery("pull_request", pullRequestDelivery("opened", ref)));
        const armed: DueCheck[] = [];
        const services = Layer.mergeAll(github.layer, HARNESS.layer);

        const wake = yield* checksCompletedWakeOf(
          "check_suite",
          {
            action: "completed",
            repository: { ...repository, html_url: `https://github.com/${RELAY_FULL_NAME}` },
            check_suite: {
              head_branch: ref,
              head_sha: HEAD_SHA,
              conclusion: "success",
              updated_at: "2026-12-15T19:50:13Z",
              app: { slug: "github-actions", id: 15_368 },
              pull_requests: [{ number: 41 }],
            },
          },
          now,
        );

        if (wake === undefined) throw new Error("expected checks-completed wake");

        expect(
          yield* wakeAgents(routedSessions, wake, randomUUID(), undefined).pipe(
            Effect.provideService(DueCheckListener, {
              heard: (check) => Effect.sync(() => void armed.push(check)),
            }),
            Effect.provide(services),
          ),
        ).toBe(0);

        const [recheck] = armed;
        expect(armed).toHaveLength(1);
        expect(recheck?.kind).toBe(DUE_CHECK_KIND.UNQUEUED_PULL_REQUEST);
        expect(recheck?.dueAt).toBeGreaterThanOrEqual(now + 180_000);

        if (recheck === undefined) throw new Error("expected an armed recheck");

        const enqueues = () =>
          github.sent.filter((sent) => sent.body.includes("enqueuePullRequest"));

        const recheckOutcome = Effect.map(
          Effect.provide(unqueuedPullRequestDueCheck.handle(recheck.id, recheck.dueAt), services),
          (answered) => answered.outcome,
        );

        pull.mergeStateStatus = "BLOCKED";
        expect(yield* recheckOutcome).toBe(DUE_CHECK_OUTCOME.SETTLED);
        pull.mergeStateStatus = "CLEAN";
        pull.queued = true;
        expect(yield* recheckOutcome).toBe(DUE_CHECK_OUTCOME.SETTLED);
        pull.queued = false;
        pull.headBranch = "agent/someone-elses-branch";
        expect(yield* recheckOutcome).toBe(DUE_CHECK_OUTCOME.SETTLED);
        pull.headBranch = ref;
        pull.autoMerge = false;
        expect(yield* recheckOutcome).toBe(DUE_CHECK_OUTCOME.SETTLED);
        expect(enqueues()).toHaveLength(0);
        pull.autoMerge = true;
        pull.githubDown = true;
        expect(yield* Effect.exit(recheckOutcome)).toSatisfy(Exit.isFailure);
        pull.githubDown = false;
        pull.enqueueAnswered = false;
        expect(yield* recheckOutcome).toBe(DUE_CHECK_OUTCOME.SETTLED);
        pull.enqueueAnswered = true;
        github.sent.length = 0;

        expect(yield* recheckOutcome).toBe(DUE_CHECK_OUTCOME.ACTED);

        const [enqueue] = enqueues();
        expect(enqueues()).toHaveLength(1);
        expect(JSON.parse(enqueue?.body ?? "{}").variables).toEqual({
          pullRequestId: "PR_41",
          expectedHeadOid: HEAD_SHA,
        });
      }),
  );
  it.effect("arms no queue recheck for a pull request without auto-merge armed", () =>
    Effect.gen(function* () {
      const pull: PullRequestFixture = { state: "open", merged: false, conclusion: "success" };
      const { github, ref, agent } = yield* openAgent(pull);
      const now = yield* Clock.currentTimeMillis;
      yield* beginAgentBoot(agent.id, new Date(now), undefined);
      yield* answer(github, SECRET, delivery("pull_request", pullRequestDelivery("opened", ref)));
      const armed: DueCheck[] = [];

      const wake = yield* checksCompletedWakeOf(
        "check_suite",
        {
          action: "completed",
          repository: { ...repository, html_url: `https://github.com/${RELAY_FULL_NAME}` },
          check_suite: {
            head_branch: ref,
            head_sha: HEAD_SHA,
            conclusion: "success",
            updated_at: "2026-12-15T19:50:13Z",
            app: { slug: "github-actions", id: 15_368 },
            pull_requests: [{ number: 41 }],
          },
        },
        now,
      );

      if (wake === undefined) throw new Error("expected checks-completed wake");

      expect(
        yield* wakeAgents(routedSessions, wake, randomUUID(), undefined).pipe(
          Effect.provideService(DueCheckListener, {
            heard: (check) => Effect.sync(() => void armed.push(check)),
          }),
          Effect.provide(Layer.mergeAll(github.layer, HARNESS.layer)),
        ),
      ).toBe(1);

      expect(armed).toHaveLength(0);
      expect(github.sent.filter((sent) => sent.body.includes("enqueuePullRequest"))).toHaveLength(
        0,
      );
    }),
  );
  it.effect.each([
    { of: "in the repository", inRepository: true },
    { of: "in no repository", inRepository: false },
  ])(
    "waits for the head's real CI before telling the agent $of every check finished, then tells it once",
    ({ inRepository }) =>
      Effect.gen(function* () {
        const reviewers = [
          { name: "CodeRabbit", status: "completed", conclusion: "neutral" },
          { name: "cubic · AI code reviewer", status: "completed", conclusion: "neutral" },
        ];

        const reviewerSuites = [
          { slug: "coderabbitai", status: "completed", runs: 1 },
          { slug: "cubic-dev-ai", status: "completed", runs: 1 },
          { slug: "greptile-apps", status: "queued", runs: 0 },
        ];

        const pull: PullRequestFixture = {
          state: "open",
          merged: false,
          conclusion: "success",
          runs: reviewers,
          suites: reviewerSuites,
          required: ["CI"],
        };

        const { github, ref, agent } = yield* openAgent(pull);
        const now = yield* Clock.currentTimeMillis;
        yield* beginAgentBoot(agent.id, new Date(now), undefined);
        yield* answer(github, SECRET, delivery("pull_request", pullRequestDelivery("opened", ref)));

        if (!inRepository) {
          yield* Database.use((db) =>
            db.update(agentTable).set({ repository: null }).where(eq(agentTable.id, agent.id)),
          );
        }

        const wake = yield* checksCompletedWakeOf(
          "check_run",
          {
            action: "completed",
            repository: { ...repository, html_url: `https://github.com/${RELAY_FULL_NAME}` },
            check_run: {
              head_sha: HEAD_SHA,
              completed_at: "2026-12-16T11:22:12Z",
              app: { slug: "coderabbitai", id: 347_564 },
              check_suite: { head_branch: ref },
              pull_requests: [{ number: 41, head: { ref } }],
            },
          },
          now,
        );

        if (wake === undefined) throw new Error("expected checks-completed wake");

        const woken = () =>
          wakeAgents(routedSessions, wake, randomUUID(), undefined).pipe(
            Effect.provide(Layer.mergeAll(github.layer, HARNESS.layer)),
          );

        expect(yield* woken()).toBe(0);

        pull.suites = [...reviewerSuites, { slug: "github-actions", status: "queued", runs: 0 }];
        expect(yield* woken()).toBe(0);

        pull.runs = [
          ...reviewers,
          { name: "Turnstile Select plan", status: "completed", conclusion: "success" },
        ];
        pull.suites = [
          ...reviewerSuites,
          { slug: "github-actions", status: "in_progress", runs: 1 },
        ];
        expect(yield* woken()).toBe(0);
        expect((yield* agentQueueNow(agent.id)).messages).toHaveLength(0);
        expect(
          github.sent.filter((sent) =>
            /\/(?:reviews|comments)\b/u.test(new URL(sent.url).pathname),
          ),
        ).toHaveLength(0);

        pull.runs = [
          ...pull.runs,
          { name: "Lint", status: "completed", conclusion: "success" },
          { name: "CI", status: "completed", conclusion: "success" },
        ];
        pull.suites = [...reviewerSuites, { slug: "github-actions", status: "completed", runs: 3 }];
        yield* woken();
        yield* woken();

        const told = (yield* agentQueueNow(agent.id)).messages;
        expect(told).toHaveLength(1);
        expect(told[0]?.text).toContain(HEAD_SHA);
      }),
  );

  const reviewedOnlyHead = (workflows: Readonly<Record<string, string>>) =>
    Effect.gen(function* () {
      const reviewer = { name: "CodeRabbit", status: "completed", conclusion: "neutral" };

      const pull: PullRequestFixture = {
        state: "open",
        merged: false,
        conclusion: "success",
        runs: [reviewer],
        suites: [{ slug: "coderabbitai", status: "completed", runs: 1 }],
        workflows,
      };

      const { github, ref, agent } = yield* openAgent(pull);
      const now = yield* Clock.currentTimeMillis;
      yield* beginAgentBoot(agent.id, new Date(now), undefined);
      yield* answer(github, SECRET, delivery("pull_request", pullRequestDelivery("opened", ref)));

      const wake = yield* checksCompletedWakeOf(
        "status",
        {
          state: "success",
          sha: HEAD_SHA,
          updated_at: "2026-12-16T11:22:12Z",
          repository: { ...repository, html_url: `https://github.com/${RELAY_FULL_NAME}` },
          sender: { login: "octo-member", id: 4242 },
          branches: [{ name: ref }],
        },
        now,
      );

      if (wake === undefined) throw new Error("expected checks-completed wake");

      const woken = () =>
        wakeAgents(routedSessions, wake, randomUUID(), undefined).pipe(
          Effect.provide(Layer.mergeAll(github.layer, HARNESS.layer)),
        );

      return { pull, reviewer, agent, woken };
    });

  it.effect(
    "without required checks, waits for a GitHub Actions suite where a workflow runs on pull requests",
    () =>
      Effect.gen(function* () {
        const { pull, reviewer, woken } = yield* reviewedOnlyHead({
          "deploy.yml": "on:\n  push:\n    branches: [main]\njobs: {}\n",
          "ci.yaml": "on:\n  pull_request_target:\n    branches: [main]\njobs: {}\n",
        });

        expect(yield* woken()).toBe(0);

        pull.runs = [reviewer, { name: "build", status: "completed", conclusion: "success" }];
        pull.suites = [
          { slug: "coderabbitai", status: "completed", runs: 1 },
          { slug: "github-actions", status: "completed", runs: 1 },
        ];
        expect(yield* woken()).toBe(1);
      }),
  );
  it.effect(
    "without required checks, tells the agent once where every workflow runs only outside pull requests",
    () =>
      Effect.gen(function* () {
        const { agent, woken } = yield* reviewedOnlyHead({
          "deploy.yml": [
            "on:",
            "  push:",
            "    branches: [main]",
            "  workflow_dispatch:",
            "jobs:",
            "  deploy:",
            "    if: github.event.pull_request == null",
            "    runs-on: ubuntu-latest",
            "    steps: [{ run: echo pull_request }]",
            "",
          ].join("\n"),
          "release.yml": "on: [release, schedule]\njobs: {}\n",
          "README.md": "on: pull_request\n",
        });

        yield* woken();
        yield* woken();

        const told = (yield* agentQueueNow(agent.id)).messages;
        expect(told).toHaveLength(1);
        expect(told[0]?.text).toContain(HEAD_SHA);
      }),
  );
  it.effect(
    "cancels only CI wakeups on check-failed, merged, or closed without skipping wakes",
    () =>
      Effect.gen(function* () {
        const pull: PullRequestFixture = {
          state: "open",
          merged: false,
          conclusion: "failure",
          autoMerge: true,
        };

        const { github, ref, agent } = yield* openAgent(pull);
        const now = yield* Clock.currentTimeMillis;
        const due = new Date(now + 300_000);
        const dueSince = new Date(now);
        yield* beginAgentBoot(agent.id, new Date(now), undefined);

        yield* answer(github, SECRET, delivery("pull_request", pullRequestDelivery("opened", ref)));

        const failWake = yield* agentWakeOf(
          "check_suite",
          {
            action: "completed",
            repository: { ...repository, html_url: `https://github.com/${RELAY_FULL_NAME}` },
            check_suite: {
              head_branch: ref,
              head_sha: HEAD_SHA,
              conclusion: "failure",
              updated_at: "2026-11-13T12:00:00Z",
              app: { slug: "github-actions", id: 15_368 },
              pull_requests: [{ number: 41 }],
            },
          },
          now,
        );

        if (failWake === undefined) throw new Error("expected check-failed wake");

        yield* bookAgentWakeup(agent.id, {
          at: due,
          prompt: "Check CI on PR #41",
        });

        expect(
          yield* wakeAgents(routedSessions, failWake, randomUUID(), undefined).pipe(
            Effect.provide(Layer.mergeAll(github.layer, HARNESS.layer)),
          ),
        ).toBe(1);
        expect(yield* agentWakeupBooked(agent.id, dueSince)).toBe(false);

        yield* bookAgentWakeup(agent.id, {
          at: due,
          prompt: "Remind the developer about the deploy window",
        });

        expect(
          yield* wakeAgents(routedSessions, failWake, randomUUID(), undefined).pipe(
            Effect.provide(Layer.mergeAll(github.layer, HARNESS.layer)),
          ),
        ).toBe(1);
        expect(yield* agentWakeupBooked(agent.id, dueSince)).toBe(true);

        const endWake = (merged: boolean) =>
          agentWakeOf(
            "pull_request",
            {
              action: "closed",
              repository,
              sender: { login: "octo-member", id: 4242 },
              pull_request: {
                number: 41,
                html_url: `https://github.com/${RELAY_FULL_NAME}/pull/41`,
                state: "closed",
                merged,
                closed_at: "2026-11-13T12:05:00Z",
                head: { ref },
              },
            },
            now,
          );

        const mergedWake = yield* endWake(true);

        if (mergedWake === undefined) throw new Error("expected merged wake");
        expect(
          yield* wakeAgents(routedSessions, mergedWake, randomUUID(), undefined).pipe(
            Effect.provide(Layer.mergeAll(github.layer, HARNESS.layer)),
          ),
        ).toBe(1);
        expect(yield* agentWakeupBooked(agent.id, dueSince)).toBe(true);

        yield* bookAgentWakeup(agent.id, {
          at: due,
          prompt: "Check CI on PR #41",
        });

        expect(
          yield* wakeAgents(routedSessions, mergedWake, randomUUID(), undefined).pipe(
            Effect.provide(Layer.mergeAll(github.layer, HARNESS.layer)),
          ),
        ).toBe(1);
        expect(yield* agentWakeupBooked(agent.id, dueSince)).toBe(false);

        yield* bookAgentWakeup(agent.id, {
          at: due,
          prompt: "Check CI on PR #41",
        });

        const closedWake = yield* endWake(false);

        if (closedWake === undefined) throw new Error("expected closed wake");
        expect(
          yield* wakeAgents(routedSessions, closedWake, randomUUID(), undefined).pipe(
            Effect.provide(Layer.mergeAll(github.layer, HARNESS.layer)),
          ),
        ).toBe(1);
        expect(yield* agentWakeupBooked(agent.id, dueSince)).toBe(false);

        const reasons = (yield* agentQueueNow(agent.id)).messages.map(
          ({ text }) => /Your scheduled wakeup was canceled because ([^.]+)\./u.exec(text)?.[1],
        );

        expect(reasons).toEqual([
          "a check failed",
          undefined,
          undefined,
          "the pull request merged",
          "the pull request closed",
        ]);
      }),
  );

  it.effect(
    "a failing suite tells an idle agent of its failure alone, even when it finishes the head, and a passing one that finishes the head still tells it",
    () =>
      Effect.gen(function* () {
        const pull: PullRequestFixture = {
          state: "open",
          merged: false,
          conclusion: "failure",
          required: ["test"],
          runs: [{ name: "test", status: "completed", conclusion: "failure" }],
        };

        const { github, ref, agent } = yield* openAgent(pull);
        yield* beginAgentBoot(agent.id, new Date(yield* Clock.currentTimeMillis), undefined);

        const suite = (conclusion: string) =>
          answer(
            github,
            SECRET,
            delivery("check_suite", {
              action: "completed",
              repository: { ...repository, html_url: `https://github.com/${RELAY_FULL_NAME}` },
              check_suite: {
                head_branch: ref,
                head_sha: HEAD_SHA,
                conclusion,
                app: { slug: "github-actions", id: 15_368 },
                pull_requests: [{ number: 41, head: { ref } }],
              },
            }),
          );

        const told = Effect.map(agentQueueNow(agent.id), ({ messages: lines }) =>
          lines.map(({ text }) => text.split(/[`:]/u)[0]?.trim()),
        );

        yield* suite("failure");
        expect(yield* told).toEqual(["A check failed on your branch"]);

        pull.runs = [{ name: "test", status: "completed", conclusion: "success" }];
        yield* suite("success");
        expect(yield* told).toEqual(["A check failed on your branch", "Every check finished on"]);
      }),
  );

  it.effect(
    "strictly allowlists known boilerplate [bot] issue_comment wakes while never filtering failed deploys, actionable bot comments, human comments, or pull_request_review findings",
    () =>
      Effect.gen(function* () {
        const now = Date.parse("2026-12-11T12:00:00Z");

        const prComment = (login: string, body: string, editedFrom?: string) =>
          agentWakeOf(
            "issue_comment",
            {
              action: editedFrom === undefined ? "created" : "edited",
              ...(editedFrom !== undefined && { changes: { body: { from: editedFrom } } }),
              repository,
              sender: { login },
              comment: {
                id: 901,
                html_url: `https://github.com/${RELAY_FULL_NAME}/pull/41#issuecomment-901`,
                created_at: "2026-12-11T12:00:00Z",
                body,
              },
              issue: { number: 41, pull_request: { url: "ignored" } },
            },
            now,
          );

        expect(
          yield* prComment(
            "coderabbitai[bot]",
            "<!-- This is an auto-generated comment: summarize by coderabbit.ai -->\n## Walkthrough\nChanges summary.",
          ),
        ).toBeUndefined();

        expect(
          yield* prComment(
            "coderabbitai[bot]",
            "<!-- This is an auto-generated comment: skip review by coderabbit.ai -->\n> [!IMPORTANT]\n> ## Review skipped",
          ),
        ).toBeUndefined();

        expect(
          yield* prComment(
            "cubic-dev-ai[bot]",
            "<!-- cubic:review-summary:start -->\n**All reported issues were addressed** across 4 files\n<!-- cubic:review-summary:end -->",
          ),
        ).toBeUndefined();

        expect(
          yield* prComment(
            "vercel[bot]",
            "[vc]: #abc123\nThe latest updates on your projects. Learn more about [Vercel for GitHub](https://vercel.link/github-learn-more).\n| Project | Deployment | Actions |\n| vespin | ![Ready](https://vercel.com/static/status/ready.svg) [Ready](https://vercel.com/stage-review/vespin/abc) | [Preview](https://vespin-git-fix-error-handling.vercel.app) |",
          ),
        ).toBeUndefined();

        expect(
          yield* prComment(
            "vercel[bot]",
            "[vc]: #abc123\nThe latest updates on your projects. Learn more about [Vercel for GitHub](https://vercel.link/github-learn-more).\n| Project | Deployment |\n| vespin | ![Error](https://vercel.com/static/status/error.svg) [Error](https://vercel.com/stage-review/vespin/abc) |",
          ),
        ).toBeDefined();

        expect(
          yield* prComment(
            "vercel[bot]",
            "[vc]: #abc123\nThe latest updates on your projects. Learn more about [Vercel for GitHub](https://vercel.link/github-learn-more).\n| app | ![Ready](https://vercel.com/static/status/ready.svg) |\n| docs | ![Error](https://vercel.com/static/status/error.svg) |",
          ),
        ).toBeDefined();

        expect(
          yield* prComment(
            "coderabbitai[bot]",
            "Good question — the retry loop uses exponential backoff with jitter.",
          ),
        ).toBeDefined();

        expect(
          yield* prComment("cubic-dev-ai[bot]", "Found a race condition in the webhook handler."),
        ).toBeDefined();

        expect(
          yield* prComment("sentry[bot]", "New unresolved issue detected on this branch."),
        ).toBeDefined();

        expect(
          yield* prComment(
            "dean",
            "<!-- This is an auto-generated comment: summarize by coderabbit.ai -->\n## Walkthrough",
          ),
        ).toBeDefined();

        const qodo = "qodo-free-for-open-source-projects[bot]";
        const placeholder = "<h3>Qodo is busy working</h3>\n\nCheck back in a few minutes.";
        const summary = "<h3>PR Summary by Qodo</h3>\n\nfix: expire invitations later";
        const findings = "<h3>Code Review by Qodo</h3>\n\n<code>🐞 Bugs (1)</code>";

        const superseded =
          '<h3>Code Review by Qodo</h3>\n\n<img src="line.svg" height="10%">\n\n<h3>New Review Started</h3>\nThis review has been superseded by a new analysis';

        for (const noise of [placeholder, summary, superseded]) {
          expect(yield* prComment(qodo, noise)).toBeUndefined();
          expect(yield* prComment(qodo, noise, placeholder)).toBeUndefined();
          expect(yield* prComment("dean", noise)).toBeDefined();
        }

        for (const result of [
          findings,
          `${summary}\n${findings}`,
          `${findings}\nThe test quotes <h3>New Review Started</h3> and <h3>PR Summary by Qodo</h3>.`,
          "<h3>Code Review by Qodo</h3>\n<h3>Great, no issues found!</h3>",
          "[Code review](https://github.com) by qodo was updated up to the latest commit",
        ]) {
          expect(yield* prComment(qodo, result)).toBeDefined();
        }

        expect(yield* prComment(qodo, findings, placeholder)).toMatchObject({ words: findings });
        expect(yield* prComment(qodo, findings, findings)).toBeUndefined();
        expect(yield* prComment("dean", findings, placeholder)).toBeUndefined();

        expect(yield* prComment("dean", "/qodo-review\n")).toBeUndefined();
        expect(yield* prComment("dean", "/agentic_review")).toBeUndefined();
        expect(yield* prComment("dean", "/qodo-review missed the null case")).toBeDefined();
        expect(yield* prComment("dean", "/rebase")).toBeDefined();

        expect(
          yield* agentWakeOf(
            "pull_request_review",
            {
              action: "submitted",
              repository,
              sender: { login: "coderabbitai[bot]" },
              review: {
                id: 7001,
                state: "COMMENTED",
                body: "Potential null dereference on line 42.",
                html_url: `https://github.com/${RELAY_FULL_NAME}/pull/41#pullrequestreview-7001`,
                submitted_at: "2026-12-11T12:00:00Z",
              },
              pull_request: { number: 41, head: { ref: "agent/test" } },
            },
            now,
          ),
        ).toBeDefined();
      }),
  );

  it.effect(
    "caps [bot] review wakes at 3 rounds per PR, notifies the task's Manager once per capped cycle, and resets on human comment or review without capping humans",
    () =>
      Effect.gen(function* () {
        const pull = { state: "open", merged: false, conclusion: "success" } as const;
        const prNumber = 41_042;
        const { github, ref, owner, agent, task } = yield* openAgent({ ...pull }, prNumber);
        yield* answer(
          github,
          SECRET,
          delivery("pull_request", pullRequestDelivery("opened", ref, prNumber)),
        );
        const manager = yield* openManagerAgent(owner, task.workspaceId);
        yield* updateTask(owner, task.id, { managerAgentId: manager.id });
        const now = yield* Clock.currentTimeMillis;
        yield* beginAgentBoot(agent.id, new Date(now), undefined);
        const appLogin = `${GITHUB_FIXTURE.SLUG}[bot]`;

        const sendReview = Effect.fnUntraced(function* (
          login: string,
          id: number,
          deliveryId: string = randomUUID(),
        ) {
          const wake = yield* agentWakeOf(
            "pull_request_review",
            {
              action: "submitted",
              repository,
              sender: { login },
              review: {
                id,
                state: "COMMENTED",
                body: `Review ${id}`,
                html_url: `https://github.com/${RELAY_FULL_NAME}/pull/${prNumber}#pullrequestreview-${id}`,
                submitted_at: "2026-12-11T12:00:00Z",
              },
              pull_request: { number: prNumber, head: { ref } },
            },
            now,
          );

          if (wake === undefined) throw new Error("expected wake");

          return yield* wakeAgents(routedSessions, wake, deliveryId, appLogin).pipe(
            Effect.provide(Layer.mergeAll(github.layer, HARNESS.layer)),
          );
        });

        const sendComment = Effect.fnUntraced(function* (login: string, id: number, body: string) {
          const wake = yield* agentWakeOf(
            "issue_comment",
            {
              action: "created",
              repository,
              sender: { login },
              comment: {
                id,
                html_url: `https://github.com/${RELAY_FULL_NAME}/pull/${prNumber}#issuecomment-${id}`,
                created_at: "2026-12-11T12:05:00Z",
                body,
              },
              issue: { number: prNumber, pull_request: { url: "ignored" } },
            },
            now,
          );

          if (wake === undefined) throw new Error("expected wake");

          return yield* wakeAgents(routedSessions, wake, randomUUID(), appLogin).pipe(
            Effect.provide(Layer.mergeAll(github.layer, HARNESS.layer)),
          );
        });

        const managerMessages = () =>
          Database.use((db) =>
            db
              .select({ id: messages.id, clientId: messages.clientId })
              .from(messages)
              .where(eq(messages.conversationId, manager.conversationId)),
          );

        const round3Delivery = randomUUID();
        expect(yield* sendReview("coderabbitai[bot]", 8_001)).toBe(1);
        expect(yield* sendReview("coderabbitai[bot]", 8_002)).toBe(1);
        expect(yield* sendReview("coderabbitai[bot]", 8_003, round3Delivery)).toBe(1);

        expect(yield* sendReview("coderabbitai[bot]", 8_003, round3Delivery)).toBe(1);
        expect(yield* managerMessages()).toHaveLength(0);

        expect(yield* sendReview("coderabbitai[bot]", 8_004)).toBe(0);
        expect(yield* managerMessages()).toHaveLength(1);

        expect(yield* sendReview("cubic-dev-ai[bot]", 8_005)).toBe(0);
        expect(yield* managerMessages()).toHaveLength(1);

        expect(yield* sendReview("dean", 8_006)).toBe(1);

        expect(yield* sendReview("coderabbitai[bot]", 8_007)).toBe(1);
        expect(yield* sendReview("coderabbitai[bot]", 8_008)).toBe(1);
        expect(yield* sendReview("coderabbitai[bot]", 8_009)).toBe(1);
        expect(yield* sendReview("coderabbitai[bot]", 8_010)).toBe(0);
        expect(yield* managerMessages()).toHaveLength(2);

        expect(yield* sendComment("dean", 8_011, "Please take another look.")).toBe(1);
        expect(yield* sendReview("coderabbitai[bot]", 8_012)).toBe(1);
      }),
  );

  it.effect(
    "tells the task's Manager once per head when a check fails on an archived agent's open pull request",
    () =>
      Effect.gen(function* () {
        const pull: PullRequestFixture = { state: "open", merged: false, conclusion: "failure" };
        const prNumber = 41_077;
        const { github, ref, owner, agent, task } = yield* openAgent(pull, prNumber);
        yield* answer(
          github,
          SECRET,
          delivery("pull_request", pullRequestDelivery("opened", ref, prNumber)),
        );
        const manager = yield* openManagerAgent(owner, task.workspaceId);
        yield* updateTask(owner, task.id, { managerAgentId: manager.id });
        yield* archiveAgentCommitted(yield* memberDb(owner), agent.id, true);
        const now = yield* Clock.currentTimeMillis;

        const failWake = yield* agentWakeOf(
          "check_suite",
          {
            action: "completed",
            repository: { ...repository, html_url: `https://github.com/${RELAY_FULL_NAME}` },
            check_suite: {
              head_branch: ref,
              head_sha: HEAD_SHA,
              conclusion: "failure",
              updated_at: "2026-12-15T12:00:00Z",
              app: { slug: "github-actions", id: 15_368 },
              pull_requests: [{ number: prNumber }],
            },
          },
          now,
        );

        if (failWake === undefined) throw new Error("expected check-failed wake");

        const sendFailure = (sessionsFor: SessionsForAccount = routedSessions) =>
          wakeAgents(sessionsFor, failWake, randomUUID(), undefined).pipe(
            Effect.provide(Layer.mergeAll(github.layer, HARNESS.layer)),
          );

        const managerWords = () =>
          Database.use((db) =>
            db
              .select({ parts: messages.parts })
              .from(messages)
              .where(eq(messages.conversationId, manager.conversationId)),
          );

        pull.conclusion = "success";
        expect(yield* sendFailure()).toBe(0);
        expect(yield* managerWords()).toHaveLength(0);

        const notice = {
          organizationId: agent.organizationId,
          repository: RELAY_FULL_NAME.toLowerCase(),
          number: prNumber,
          managerAgentId: manager.id,
          at: new Date(now),
        };

        pull.conclusion = "failure";
        expect(yield* sendFailure(() => Effect.fail(HOSTED_REFUSAL.UNAVAILABLE))).toBe(0);
        expect(yield* managerWords()).toHaveLength(0);
        expect(yield* claimedRedPullRequestNotice(notice)).toBe(true);
        yield* releasedRedPullRequestNotice(notice);

        expect(yield* sendFailure()).toBe(1);
        expect(yield* sendFailure()).toBe(1);
        const told = yield* managerWords();
        expect(told).toHaveLength(1);
        const words = JSON.stringify(told[0]?.parts);
        expect(words).toContain(`#${prNumber}`);
        expect(words).toContain("- build");

        expect(yield* claimedRedPullRequestNotice(notice)).toBe(false);
      }),
  );

  it.effect(
    "still tells the task's Manager when the archived agent's head checks cannot be read",
    () =>
      Effect.gen(function* () {
        const pull: PullRequestFixture = {
          state: "open",
          merged: false,
          conclusion: "success",
          checksForbidden: true,
        };

        const prNumber = 41_078;
        const { github, ref, owner, agent, task } = yield* openAgent(pull, prNumber);
        yield* answer(
          github,
          SECRET,
          delivery("pull_request", pullRequestDelivery("opened", ref, prNumber)),
        );
        const manager = yield* openManagerAgent(owner, task.workspaceId);
        yield* updateTask(owner, task.id, { managerAgentId: manager.id });
        yield* archiveAgentCommitted(yield* memberDb(owner), agent.id, true);
        const now = yield* Clock.currentTimeMillis;

        const failWake = yield* agentWakeOf(
          "check_suite",
          {
            action: "completed",
            repository: { ...repository, html_url: `https://github.com/${RELAY_FULL_NAME}` },
            check_suite: {
              head_branch: ref,
              head_sha: HEAD_SHA,
              conclusion: "failure",
              updated_at: "2026-12-15T12:00:00Z",
              app: { slug: "github-actions", id: 15_368 },
              pull_requests: [{ number: prNumber }],
            },
          },
          now,
        );

        if (failWake === undefined) throw new Error("expected check-failed wake");

        const sendFailure = () =>
          wakeAgents(routedSessions, failWake, randomUUID(), undefined).pipe(
            Effect.provide(Layer.mergeAll(github.layer, HARNESS.layer)),
          );

        const managerWords = () =>
          Database.use((db) =>
            db
              .select({ parts: messages.parts })
              .from(messages)
              .where(eq(messages.conversationId, manager.conversationId)),
          );

        expect(yield* sendFailure()).toBe(1);
        expect(yield* managerWords()).toHaveLength(1);
      }),
  );

  it.effect(
    "counts committed PR review wakes in messages, caps cleanly when the task has no Manager, and resets on a committed human comment",
    () =>
      Effect.gen(function* () {
        const pull = { state: "open", merged: false, conclusion: "success" } as const;
        const { github, ref, agent } = yield* openAgent({ ...pull });
        const now = yield* Clock.currentTimeMillis;
        yield* beginAgentBoot(agent.id, new Date(now), undefined);
        const appLogin = `${GITHUB_FIXTURE.SLUG}[bot]`;
        const writer = yield* storeWriter({ tools: {} });
        const target = { userId: agent.userId, conversationId: agent.conversationId };

        const writeWakeLine = (
          clientKey: string,
          event: typeof GITHUB_LINE_EVENT.REVIEW | typeof GITHUB_LINE_EVENT.COMMENT,
          by: string,
        ) =>
          writer.writeAwaitingLine(
            target,
            {
              text: `${event} by ${by}`,
              clientKey,
              sender: { kind: MESSAGE_SENDER.GITHUB, login: by },
              metadata: {
                channel: MESSAGE_CHANNEL.GITHUB,
                event,
                repository: RELAY_FULL_NAME,
                number: 41,
                url: `https://github.com/${RELAY_FULL_NAME}/pull/41`,
                by,
                outside_words: false,
              },
            },
            Effect.succeed(true),
          );

        const sendBotReview = Effect.fnUntraced(function* (id: number) {
          const wake = yield* agentWakeOf(
            "pull_request_review",
            {
              action: "submitted",
              repository,
              sender: { login: "coderabbitai[bot]" },
              review: {
                id,
                state: "COMMENTED",
                body: `Review ${id}`,
                html_url: `https://github.com/${RELAY_FULL_NAME}/pull/41#pullrequestreview-${id}`,
                submitted_at: "2026-12-11T12:00:00Z",
              },
              pull_request: { number: 41, head: { ref } },
            },
            now,
          );

          if (wake === undefined) throw new Error("expected wake");

          return yield* wakeAgents(routedSessions, wake, randomUUID(), appLogin).pipe(
            Effect.provide(Layer.mergeAll(github.layer, HARNESS.layer)),
          );
        });

        yield* writeWakeLine("committed-1", GITHUB_LINE_EVENT.REVIEW, "coderabbitai[bot]");
        yield* writeWakeLine("committed-2", GITHUB_LINE_EVENT.REVIEW, "coderabbitai[bot]");
        yield* writeWakeLine("committed-3", GITHUB_LINE_EVENT.REVIEW, "cubic-dev-ai[bot]");

        expect(yield* sendBotReview(9_004)).toBe(0);

        yield* writeWakeLine("committed-human", GITHUB_LINE_EVENT.COMMENT, "dean");
        expect(yield* sendBotReview(9_005)).toBe(1);
      }),
  );

  it.effect(
    "hands off a mention, and any other delivery only when an agent is on its branches, head, or pull request",
    () =>
      Effect.gen(function* () {
        const recorded: DeliveryToRead[] = [];

        const recordHand = Layer.succeed(GitHubDeliveryReads, {
          hand: (item) =>
            Effect.sync(() => {
              recorded.push(item);

              return { read: 0, told: 0 };
            }),
        });

        const sendRecorded = (github: FakeGitHub, request: Request) =>
          Effect.gen(function* () {
            const client = yield* SqlClient.SqlClient;

            const services = Layer.mergeAll(
              memorySandbox().layer,
              Layer.succeed(SqlClient.SqlClient, client),
              Layer.succeed(Database, yield* Database),
              Layer.succeed(Clock.Clock, yield* Clock.Clock),
              Layer.succeed(HostedEnvironment, environment(SECRET)),
              github.layer,
              MODEL_CATALOG,
              HARNESS.layer,
              recordHand,
            );

            const { handler, dispose } = HttpRouter.toWebHandler(
              githubWebhookApp().pipe(HttpRouter.provideRequest(services)),
              { disableLogger: true },
            );

            const response = yield* Effect.promise(() => handler(request));
            // SAFETY: the group answers JSON; the test compares it as the wire value it is.
            const body = (yield* Effect.promise(() => response.json())) as WireBoundaryInput;
            yield* Effect.promise(() => dispose());

            return { status: response.status, body } satisfies Answer;
          });

        const pull: PullRequestFixture = { state: "open", merged: false, conclusion: "success" };
        const prNumber = 42_101;
        const { github, ref, owner, agent, task } = yield* openAgent(pull, prNumber);

        const lowerRepo = {
          full_name: RELAY_FULL_NAME.toLowerCase(),
          html_url: `https://github.com/${RELAY_FULL_NAME.toLowerCase()}`,
          private: true,
        };

        const unmatchedRepo = {
          full_name: "OtherOrg/Unmatched",
          html_url: "https://github.com/OtherOrg/Unmatched",
          private: true,
        };

        const checkRunPayload = (
          repo: typeof lowerRepo,
          headBranch: string,
          headSha: string,
          number: number,
        ) => ({
          action: "completed",
          repository: repo,
          check_run: {
            head_sha: headSha,
            completed_at: "2026-12-18T12:00:00Z",
            app: { slug: "github-actions", id: 15_368 },
            check_suite: { head_branch: headBranch },
            pull_requests: [{ number, head: { ref: headBranch } }],
          },
        });

        const reviewPayload = (repo: typeof lowerRepo, headBranch: string, number: number) => ({
          action: "submitted",
          repository: repo,
          sender: { login: "alice" },
          review: {
            id: 77_001,
            state: "COMMENTED",
            body: "Looks good",
            html_url: `https://github.com/${repo.full_name}/pull/${number}#pullrequestreview-77001`,
            submitted_at: "2026-12-18T12:00:00Z",
          },
          pull_request: { number, head: { ref: headBranch } },
        });

        const commentPayload = (
          repo: typeof lowerRepo,
          number: number,
          body: string,
          installationId?: number,
        ) => {
          const base = {
            action: "created",
            repository: repo,
            sender: { login: "alice" },
            issue: {
              number,
              title: "Teammate invitations",
              html_url: `https://github.com/${repo.full_name}/pull/${number}`,
              pull_request: {},
            },
            comment: {
              id: 88_001,
              html_url: `https://github.com/${repo.full_name}/pull/${number}#issuecomment-88001`,
              created_at: "2026-12-18T12:00:00Z",
              body,
              author_association: "MEMBER",
              user: { id: 101, login: "alice", type: "User" },
            },
          };

          if (installationId === undefined) return base;

          return { ...base, installation: { id: installationId } };
        };

        const checkSuitePayload = (repo: typeof lowerRepo, headBranch: string, number: number) => ({
          action: "requested",
          repository: repo,
          check_suite: {
            head_branch: headBranch,
            pull_requests: [{ number, head: { ref: headBranch } }],
          },
        });

        const checkSuiteWithoutHeadRef = (
          repo: typeof lowerRepo,
          headBranch: string,
          headSha: string,
          number: number,
        ) => ({
          action: "completed",
          repository: repo,
          check_suite: {
            head_branch: headBranch,
            head_sha: headSha,
            conclusion: "failure",
            updated_at: "2026-12-18T12:00:00Z",
            app: { slug: "github-actions", id: 15_368 },
            pull_requests: [{ number }],
          },
        });

        expect(
          (yield* sendRecorded(
            github,
            delivery(
              "issue_comment",
              commentPayload(unmatchedRepo, 999, `@${GITHUB_FIXTURE.SLUG} please check`, 1),
            ),
          )).status,
        ).toBe(200);
        expect(recorded).toHaveLength(1);
        recorded.length = 0;

        expect(
          (yield* sendRecorded(
            github,
            delivery("pull_request", {
              action: "opened",
              repository: unmatchedRepo,
              pull_request: { number: 999, title: "Ignored", head: { ref: "feature/other" } },
            }),
          )).status,
        ).toBe(200);
        expect(recorded).toHaveLength(0);

        expect(
          (yield* sendRecorded(
            github,
            delivery("check_suite", checkSuitePayload(unmatchedRepo, "feature/other", 999)),
          )).status,
        ).toBe(200);
        expect(recorded).toHaveLength(0);

        expect(
          (yield* sendRecorded(
            github,
            delivery("status", {
              state: "success",
              sha: HEAD_SHA,
              updated_at: "2026-12-18T12:00:00Z",
              repository: unmatchedRepo,
              sender: { login: "ci" },
              branches: [{ name: "feature/other" }],
            }),
          )).status,
        ).toBe(200);
        expect(recorded).toHaveLength(0);

        const droppedCheckRun = yield* sendRecorded(
          github,
          delivery("check_run", checkRunPayload(unmatchedRepo, "feature/other", HEAD_SHA, 999)),
        );

        expect(droppedCheckRun.status).toBe(200);
        expect(droppedCheckRun.body).toEqual({ read: 0, queued: 0, told: 0 });
        expect(recorded).toHaveLength(0);

        yield* sendRecorded(
          github,
          delivery("pull_request_review", reviewPayload(unmatchedRepo, "feature/other", 999)),
        );
        expect(recorded).toHaveLength(0);

        yield* sendRecorded(
          github,
          delivery("issue_comment", commentPayload(unmatchedRepo, 999, "Plain comment")),
        );
        expect(recorded).toHaveLength(0);

        yield* sendRecorded(
          github,
          delivery(
            "check_suite",
            checkSuiteWithoutHeadRef(unmatchedRepo, "feature/other", HEAD_SHA, 999),
          ),
        );
        expect(recorded).toHaveLength(0);

        yield* sendRecorded(
          github,
          delivery("pull_request_review", reviewPayload(lowerRepo, ref, prNumber)),
        );
        expect(recorded).toHaveLength(1);
        recorded.length = 0;

        yield* sendRecorded(
          github,
          delivery("check_suite", checkSuitePayload(lowerRepo, ref, prNumber)),
        );
        expect(recorded).toHaveLength(1);
        recorded.length = 0;

        yield* sendRecorded(
          github,
          delivery("check_suite", checkSuitePayload(lowerRepo, "feature/other", 999)),
        );
        expect(recorded).toHaveLength(0);

        const extraBranch = "agent/extra-repo-branch";

        const extraRepo = {
          full_name: "Acme/Sidecar",
          html_url: "https://github.com/Acme/Sidecar",
          private: true,
        };

        const extraStarted = yield* createAgent(owner, {
          taskId: task.id,
          idempotencyKey: randomUUID(),
          model: "anthropic/claude-opus-5.5",
          effort: "high",
          descriptionSnapshot: "# Extra repo\n",
          prompt: null,
          repository: RELAY_FULL_NAME,
          extraRepositories: [{ repository: extraRepo.full_name, baseBranch: "main" }],
          runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
          payer: AGENT_PAYER.API_KEY,
        });

        const extraAgent = Option.getOrElse(extraStarted, () =>
          assert.fail("the start made no extra agent"),
        ).agent;

        yield* recordAgentRepositoryHead(owner, extraAgent.id, extraRepo.full_name, extraBranch);
        yield* sendRecorded(
          github,
          delivery("check_suite", checkSuitePayload(extraRepo, extraBranch, 501)),
        );
        expect(recorded).toHaveLength(1);
        recorded.length = 0;

        yield* sendRecorded(
          github,
          delivery(
            "pull_request_review",
            reviewPayload(
              { ...extraRepo, full_name: extraRepo.full_name.toLowerCase() },
              extraBranch,
              501,
            ),
          ),
        );
        expect(recorded).toHaveLength(1);
        recorded.length = 0;
        yield* archiveAgentCommitted(yield* memberDb(owner), extraAgent.id, true);
        yield* sendRecorded(
          github,
          delivery(
            "pull_request_review",
            reviewPayload(
              { ...extraRepo, full_name: extraRepo.full_name.toLowerCase() },
              extraBranch,
              501,
            ),
          ),
        );
        expect(recorded).toHaveLength(0);

        yield* answer(
          github,
          SECRET,
          delivery("pull_request", pullRequestDelivery("opened", ref, prNumber)),
        );

        yield* sendRecorded(
          github,
          delivery("check_run", checkRunPayload(lowerRepo, ref, HEAD_SHA, prNumber)),
        );
        expect(recorded).toHaveLength(1);
        recorded.length = 0;

        yield* sendRecorded(
          github,
          delivery("check_run", checkRunPayload(lowerRepo, ref, "deadbeef", prNumber)),
        );
        expect(recorded).toHaveLength(0);

        yield* sendRecorded(
          github,
          delivery("check_run", checkRunPayload(lowerRepo, "other-branch", HEAD_SHA, prNumber)),
        );
        expect(recorded).toHaveLength(0);

        yield* sendRecorded(
          github,
          delivery("issue_comment", commentPayload(lowerRepo, prNumber, "Plain PR comment")),
        );
        expect(recorded).toHaveLength(1);
        recorded.length = 0;

        yield* updateAgentBranch(owner, agent.id, "agent/moved-branch");
        yield* sendRecorded(
          github,
          delivery("check_suite", checkSuitePayload(lowerRepo, ref, prNumber)),
        );
        expect(recorded).toHaveLength(1);
        recorded.length = 0;

        yield* sendRecorded(
          github,
          delivery("pull_request_review", reviewPayload(lowerRepo, ref, prNumber)),
        );
        expect(recorded).toHaveLength(1);
        recorded.length = 0;

        yield* archiveAgentCommitted(yield* memberDb(owner), agent.id, true);

        yield* sendRecorded(
          github,
          delivery("check_run", checkRunPayload(lowerRepo, ref, HEAD_SHA, prNumber)),
        );
        yield* sendRecorded(
          github,
          delivery("pull_request_review", reviewPayload(lowerRepo, ref, prNumber)),
        );
        yield* sendRecorded(
          github,
          delivery("issue_comment", commentPayload(lowerRepo, prNumber, "Plain PR comment")),
        );
        expect(recorded).toHaveLength(0);

        yield* sendRecorded(
          github,
          delivery("check_suite", checkSuiteWithoutHeadRef(lowerRepo, ref, HEAD_SHA, prNumber)),
        );
        expect(recorded).toHaveLength(1);
      }),
  );

  it.effect("fails open and enqueues a delivery when the database pre-check errors", () =>
    Effect.gen(function* () {
      const recorded: DeliveryToRead[] = [];
      const github = githubReaching([installationOfRelay()]);

      const services = Layer.mergeAll(
        memorySandbox().layer,
        noDatabase,
        Layer.succeed(Clock.Clock, yield* Clock.Clock),
        Layer.succeed(HostedEnvironment, environment(SECRET)),
        github.layer,
        MODEL_CATALOG,
        HARNESS.layer,
        Layer.succeed(GitHubDeliveryReads, {
          hand: (item) =>
            Effect.sync(() => {
              recorded.push(item);

              return { read: 0, told: 0 };
            }),
        }),
      );

      const { handler, dispose } = HttpRouter.toWebHandler(
        githubWebhookApp().pipe(HttpRouter.provideRequest(services)),
        { disableLogger: true },
      );

      const checkSuite = delivery("check_suite", {
        action: "requested",
        repository,
        check_suite: { head_branch: "feature/fail-open", pull_requests: [] },
      });

      const checkRun = delivery("check_run", {
        action: "completed",
        repository: {
          full_name: RELAY_FULL_NAME,
          html_url: `https://github.com/${RELAY_FULL_NAME}`,
        },
        check_run: {
          head_sha: HEAD_SHA,
          completed_at: "2026-12-18T12:00:00Z",
          app: { slug: "github-actions", id: 15_368 },
          check_suite: { head_branch: "feature/fail-open" },
          pull_requests: [{ number: 42, head: { ref: "feature/fail-open" } }],
        },
      });

      const answered = yield* Effect.forEach([checkRun, checkSuite], (request) =>
        Effect.promise(() => handler(request)),
      );

      yield* Effect.promise(() => dispose());

      expect(answered.map(({ status }) => status)).toEqual([200, 200]);
      expect(recorded.map(({ event }) => event)).toEqual(["check_run", "check_suite"]);
    }),
  );
});
