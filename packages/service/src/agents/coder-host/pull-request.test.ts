import assert from "node:assert/strict";
import { expect, it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { readAgentPullRequests } from "@repo/database/models/agent-pull-requests";
import { readAgentRepositories } from "@repo/database/models/agent-repositories";
import {
  type Agent,
  createAgent,
  hasRepository,
  readAgent,
  settleAgentAuthor,
  type WithRepository,
} from "@repo/database/models/agent-store";
import { linkOrigins, recordOrigin } from "@repo/database/models/origins";
import {
  claimSlackThreadChatRoot,
  linkSlackInstallation,
  recordSlackAgentThread,
} from "@repo/database/models/slack-installation-store";
import { ORIGIN_KIND, ORIGIN_LINK_HOW, ORIGIN_SUBJECT } from "@repo/database/origin-vocabulary";
import { workspacePreference } from "@repo/database/schemas";
import { organization, user } from "@repo/database/schemas/auth";
import { CONVERSATION_RUNTIME, SLACK_THREAD_ORIGIN } from "@repo/database/storage-vocabulary";
import {
  getTestDB,
  joinWorkspace,
  startTask,
  takeChatLine,
  updateTask,
} from "@repo/database/testing";
import { AGENT_AUTHOR, AGENT_KIND, MANAGER_ROLE } from "@repo/features/agent-wire";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { ACTION_RESULT_STATUS, unparsedWire, type WireBoundaryInput } from "@repo/wire";
import { eq } from "drizzle-orm";
import { Clock, Effect, Layer, Option } from "effect";
import { recordingProductAnalytics, SERVER_EVENT } from "../../events/server-events.js";
import { SlackBot, type SlackWebApi, slackBotOver } from "../../slack/slack-bot.js";
import { memoryBlobStore } from "../../testing/blob-store-fake.js";
import {
  connectWorkspaceGitHub,
  GITHUB_APP_WITH_TOKENS,
  GITHUB_FIXTURE,
  type GitHubAccountRow,
  githubReaching,
  type InstallationFixture,
  openGithubUser,
  openTokenMember,
  repositoryIdOf,
  type SentToGitHub,
} from "../../testing/github-app-fake.js";
import { agentRepositoryToken } from "./checkout.js";
import { openPullRequest } from "./pull-request.js";
import { postPullRequestEvidence } from "./pull-request-evidence.js";

const RELAY = { owner: "Acme", name: "Relay", defaultBranch: "trunk" } as const;
const RELAY_FULL_NAME = `${RELAY.owner}/${RELAY.name}`;
const PULLS = `/repos/${RELAY_FULL_NAME}/pulls`;

const DEVELOPER_TOKEN = "ghu_standing";

const INPUT = {
  head: "luke/teammate-invitations",
  title: "Expire teammate invitations",
  body: "Invitations now expire after a week.",
  repository: RELAY_FULL_NAME,
  base: RELAY.defaultBranch,
  draft: false,
};

type Opening = (bearer: string) => Response;

const opened = () =>
  Response.json(
    { number: 12, html_url: `https://github.com/${RELAY_FULL_NAME}/pull/12` },
    { status: 201 },
  );

const LOOKED_UP = new Map<string, () => Response>([
  ["7", () => Response.json({ state: "open" })],
  ["8", () => Response.json({ state: "closed" })],
  ["10", () => Response.json({ message: "Server Error" }, { status: 500 })],
]);

function repository(answer: Opening) {
  const openings: SentToGitHub[] = [];

  const script = (sent: SentToGitHub): Response | undefined => {
    const { pathname } = new URL(sent.url);

    if (sent.method === "GET" && pathname.startsWith(`${PULLS}/`)) {
      return LOOKED_UP.get(pathname.slice(PULLS.length + 1))?.();
    }

    if (pathname !== PULLS || sent.method !== "POST") return undefined;
    openings.push(sent);

    return answer(sent.headers.get("authorization") ?? "");
  };

  return { openings, script };
}

const SLACK_THREAD = { channelId: "C0001", threadTs: "1700000000.000100" } as const;

const SLACK_PERMALINK = "https://acme.slack.com/archives/C0001/p1700000000000100";

const permalinkSlack: SlackWebApi = (method) =>
  Effect.succeed(
    method === "chat.getPermalink" ? { ok: true, permalink: SLACK_PERMALINK } : { ok: true },
  );

const open = (
  opened: {
    readonly installation: InstallationFixture;
    readonly agent: WithRepository<Agent>;
  },
  target: { readonly userId: string; readonly conversationId: string },
  answer: Opening,
  input: WireBoundaryInput = INPUT,
  slack: SlackWebApi | undefined = undefined,
) =>
  Effect.gen(function* () {
    const github = repository(answer);

    const result = yield* openPullRequest(target, opened.agent, unparsedWire(input)).pipe(
      Effect.provide(
        Layer.merge(
          githubReaching([opened.installation], undefined, {}, github.script).layer,
          Layer.succeed(SlackBot, slackBotOver(slack)),
        ),
      ),
    );

    const row = Option.getOrThrow(yield* readAgent(target.userId, opened.agent.id));

    return { result, openings: github.openings, author: row.author, branch: row.branch };
  });

const TEAMMATE_TOKEN = "ghu_teammate";

const openNamedGithubUser = (name: string, row?: GitHubAccountRow) =>
  Effect.gen(function* () {
    const userId = yield* openGithubUser(row);
    const db = yield* Database;
    yield* db.update(user).set({ name }).where(eq(user.id, userId));

    return userId;
  });

const openManagersAgent = (installationId: number) =>
  Effect.gen(function* () {
    const installation: InstallationFixture = {
      id: installationId,
      login: RELAY.owner,
      repositories: [RELAY],
    };

    const now = yield* Clock.currentTimeMillis;
    const owner = yield* openNamedGithubUser("Dana Owner");

    const assignee = yield* openNamedGithubUser("Avery Assignee", {
      accessToken: TEAMMATE_TOKEN,
      refreshToken: "ghr_assignee",
      accessTokenExpiresAt: new Date(now + 7 * GITHUB_FIXTURE.HOUR_MS),
      refreshTokenExpiresAt: new Date(now + 170 * 24 * GITHUB_FIXTURE.HOUR_MS),
    });

    const task = yield* startTask(owner, { name: "Invitations", repository: RELAY_FULL_NAME });
    yield* connectWorkspaceGitHub(task.workspaceId, installation);
    yield* joinWorkspace(task.workspaceId, assignee);
    yield* updateTask(owner, task.id, { assigneeId: assignee });

    const start = {
      taskId: task.id,
      model: "anthropic/claude-opus-5.5",
      effort: "high",
      descriptionSnapshot: null,
      repository: RELAY_FULL_NAME,
      runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
    };

    const manager = Option.getOrThrow(
      yield* createAgent(owner, {
        ...start,
        idempotencyKey: "manager",
        prompt: "Run the invitations work.",
        repository: null,
        kind: AGENT_KIND.MANAGER,
      }),
    ).agent;

    const started = Option.getOrThrow(
      yield* createAgent(owner, {
        ...start,
        idempotencyKey: "coder",
        prompt: "Expire teammate invitations.",
        startedByAgentId: manager.id,
      }),
    ).agent;

    yield* settleAgentAuthor(owner, started.id, AGENT_AUTHOR.DEVELOPER);
    yield* settleAgentAuthor(owner, manager.id, AGENT_AUTHOR.DEVELOPER);
    const agent = Option.getOrThrow(yield* readAgent(owner, started.id));
    const managerAgent = Option.getOrThrow(yield* readAgent(owner, manager.id));
    assert.ok(hasRepository(agent));

    return {
      installation,
      agent,
      target: { userId: owner, conversationId: agent.conversationId },
      teammate: assignee,
      manager: {
        installation,
        agent: managerAgent,
        target: { userId: owner, conversationId: managerAgent.conversationId },
      },
    };
  });

it.layer(getTestDB())("a coding agent's pull request", (it) => {
  it.effect(
    "a Manager's agent on a task assigned to a teammate opens as its own account, never on the assignee's token",
    () =>
      Effect.gen(function* () {
        const managers = yield* openManagersAgent(51);

        const { result, openings } = yield* open(managers, managers.target, opened);

        assert.ok(result.status === ACTION_RESULT_STATUS.ACCEPTED);
        assert.equal(result.openedAs, "developer");
        assert.equal(
          result.mention,
          `[@#12 ${INPUT.title}](https://github.com/${RELAY_FULL_NAME}/pull/12)`,
        );
        assert.deepEqual(
          openings.map((sent) => sent.headers.get("authorization")),
          [`Bearer ${DEVELOPER_TOKEN}`],
        );
        assert.ok(JSON.parse(openings[0]?.body ?? "{}").body.startsWith(`${INPUT.body}\n\n`));
      }),
  );

  it.effect("a workspace that had turned the footer off still gets the footer", () =>
    Effect.gen(function* () {
      const managers = yield* openManagersAgent(53);
      const now = yield* Clock.currentTimeMillis;
      const db = yield* Database;

      yield* db.insert(workspacePreference).values({
        organizationId: managers.agent.organizationId,
        pullRequestFooter: false,
        changedBy: managers.target.userId,
        updatedAt: new Date(now),
      });

      const { openings } = yield* open(managers, managers.target, opened);

      const body: string = JSON.parse(openings[0]?.body ?? "{}").body;

      expect(body.startsWith(`${INPUT.body}\n\n`)).toBe(true);
      expect(body.length).toBeGreaterThan(`${INPUT.body}\n\n`.length);
    }),
  );

  it.effect(
    "a Manager's agent ends its description with who asked, linked to the chat message or the Slack thread the line came from, and its own page, and on a private task links neither",
    () =>
      Effect.gen(function* () {
        const managers = yield* openManagersAgent(52);
        const { manager, agent } = managers;
        const workspaceId = agent.organizationId;
        const owner = managers.target.userId;
        yield* takeChatLine(manager.agent, { member: owner, chatId: "c3c3c3c3", turnId: null });

        const originId = yield* recordOrigin({
          source: {
            kind: ORIGIN_KIND.MEMBER_MESSAGE,
            managerId: manager.agent.id,
            chatId: "c3c3c3c3",
          },
          requesterUserId: owner,
        });

        yield* linkOrigins({ kind: ORIGIN_SUBJECT.AGENT, agentId: agent.id }, [
          { originId, how: ORIGIN_LINK_HOW.INHERITED },
        ]);

        const db = yield* Database;

        const [workspace] = yield* db
          .select({ slug: organization.slug })
          .from(organization)
          .where(eq(organization.id, workspaceId));

        const home = `https://vespin.dev/${workspace?.slug}`;

        const footer = (asked: string) =>
          [
            "<!-- vespin:started -->",
            `<sub>[Requested by Dana Owner](${asked}) · [Agent in Vespin](${home}/agent/${agent.id})</sub>`,
            "<!-- /vespin:started -->",
          ].join("\n");

        const fromChat = yield* open(managers, managers.target, opened);

        assert.equal(
          JSON.parse(fromChat.openings[0]?.body ?? "{}").body,
          `${INPUT.body}\n\n${footer(`${home}/agent/${manager.agent.id}/message/c3c3c3c3`)}`,
        );

        yield* linkSlackInstallation({
          organizationId: workspaceId,
          teamId: "T0001",
          teamName: "Acme",
          teamUrl: "https://team.slack.com/",
          userId: owner,
        });
        yield* recordSlackAgentThread({
          organizationId: workspaceId,
          ...SLACK_THREAD,
          agentId: manager.agent.id,
          userId: owner,
          origin: SLACK_THREAD_ORIGIN.START,
        });
        yield* claimSlackThreadChatRoot({
          organizationId: workspaceId,
          ...SLACK_THREAD,
          agentId: manager.agent.id,
          root: "c3c3c3c3",
        });

        const fromSlack = yield* open(managers, managers.target, opened, INPUT, permalinkSlack);

        assert.equal(
          JSON.parse(fromSlack.openings[0]?.body ?? "{}").body,
          `${INPUT.body}\n\n${footer(SLACK_PERMALINK)}`,
        );

        const onPrivateTask = {
          ...managers,
          agent: { ...agent, isPrivate: true, privateManagerId: manager.agent.id },
        };

        const fromPrivate = yield* open(onPrivateTask, managers.target, opened);

        assert.equal(
          JSON.parse(fromPrivate.openings[0]?.body ?? "{}").body,
          `${INPUT.body}\n\n${footer("").replace("[Requested by Dana Owner]()", "Requested by Dana Owner")}`,
        );
      }),
  );

  it.effect(
    "a worker started for a line in a teammate's own Chief of Staff names that teammate and links their message",
    () =>
      Effect.gen(function* () {
        const managers = yield* openManagersAgent(54);
        const { agent, teammate } = managers;

        const chief = Option.getOrThrow(
          yield* createAgent(teammate, {
            taskId: null,
            model: "anthropic/claude-opus-5.5",
            effort: "high",
            descriptionSnapshot: null,
            repository: null,
            runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
            workspaceId: agent.organizationId,
            idempotencyKey: "chief",
            prompt: "Keep my day.",
            kind: AGENT_KIND.MANAGER,
            managerRole: MANAGER_ROLE.CHIEF_OF_STAFF,
          }),
        ).agent;

        yield* takeChatLine(chief, { member: teammate, chatId: "d4d4d4d4", turnId: null });

        const originId = yield* recordOrigin({
          source: { kind: ORIGIN_KIND.MEMBER_MESSAGE, managerId: chief.id, chatId: "d4d4d4d4" },
          requesterUserId: teammate,
        });

        yield* linkOrigins({ kind: ORIGIN_SUBJECT.AGENT, agentId: agent.id }, [
          { originId, how: ORIGIN_LINK_HOW.INHERITED },
        ]);

        const db = yield* Database;

        const [workspace] = yield* db
          .select({ slug: organization.slug })
          .from(organization)
          .where(eq(organization.id, agent.organizationId));

        const home = `https://vespin.dev/${workspace?.slug}`;
        const { openings } = yield* open(managers, managers.target, opened);

        assert.equal(
          JSON.parse(openings[0]?.body ?? "{}").body,
          [
            `${INPUT.body}\n`,
            "<!-- vespin:started -->",
            `<sub>[Requested by Avery Assignee](${home}/agent/${chief.id}/message/d4d4d4d4) · [Agent in Vespin](${home}/agent/${agent.id})</sub>`,
            "<!-- /vespin:started -->",
          ].join("\n"),
        );
      }),
  );

  it.effect(
    "a requester who can no longer reach the chat still gets the link, read as the member opening the pull request",
    () =>
      Effect.gen(function* () {
        const managers = yield* openManagersAgent(55);
        const { manager, agent } = managers;
        const owner = managers.target.userId;
        const gone = yield* openNamedGithubUser("Rowan Gone");
        yield* takeChatLine(manager.agent, { member: owner, chatId: "e5e5e5e5", turnId: null });

        const originId = yield* recordOrigin({
          source: {
            kind: ORIGIN_KIND.MEMBER_MESSAGE,
            managerId: manager.agent.id,
            chatId: "e5e5e5e5",
          },
          requesterUserId: gone,
        });

        yield* linkOrigins({ kind: ORIGIN_SUBJECT.AGENT, agentId: agent.id }, [
          { originId, how: ORIGIN_LINK_HOW.INHERITED },
        ]);

        const db = yield* Database;

        const [workspace] = yield* db
          .select({ slug: organization.slug })
          .from(organization)
          .where(eq(organization.id, agent.organizationId));

        const home = `https://vespin.dev/${workspace?.slug}`;
        const { openings } = yield* open(managers, managers.target, opened);

        assert.equal(
          JSON.parse(openings[0]?.body ?? "{}").body,
          [
            `${INPUT.body}\n`,
            "<!-- vespin:started -->",
            `<sub>[Requested by Rowan Gone](${home}/agent/${manager.agent.id}/message/e5e5e5e5) · [Agent in Vespin](${home}/agent/${agent.id})</sub>`,
            "<!-- /vespin:started -->",
          ].join("\n"),
        );
      }),
  );

  it.effect(
    "a closing keyword before an open pull request refuses to open, while one before an issue or a closed pull request opens",
    () =>
      Effect.gen(function* () {
        const managers = yield* openManagersAgent(56);

        const refused = yield* open(managers, managers.target, opened, {
          ...INPUT,
          body: "Builds on the expiry work.\n\ncloses #7",
        });

        expect(refused.result).toEqual({
          status: ACTION_RESULT_STATUS.REJECTED,
          reason:
            'Not opened: the body says "closes #7", and #7 is an open pull request, which GitHub would close when this one merges. ' +
            'Write "see #7" to refer to it; keep a closing keyword for an issue.',
        });
        expect(refused.openings).toEqual([]);

        for (const body of ["Fixes #8", "Resolves: #9", "See #7, a prefix #7"]) {
          const { result } = yield* open(managers, managers.target, opened, { ...INPUT, body });

          expect(result.status).toBe(ACTION_RESULT_STATUS.ACCEPTED);
        }
      }),
  );

  it.effect(
    "a closing keyword GitHub cannot be read for refuses to open, while a body without one still opens",
    () =>
      Effect.gen(function* () {
        const managers = yield* openManagersAgent(57);

        const refused = yield* open(managers, managers.target, opened, {
          ...INPUT,
          body: "fixed #10",
        });

        expect(refused.result).toEqual({
          status: ACTION_RESULT_STATUS.REJECTED,
          reason: "Not opened: GitHub could not be reached. The call may be made again.",
        });
        expect(refused.openings).toEqual([]);

        const plain = yield* open(managers, managers.target, opened, {
          ...INPUT,
          body: "See #10",
        });

        expect(plain.result.status).toBe(ACTION_RESULT_STATUS.ACCEPTED);
      }),
  );

  const alreadyExists = () =>
    Response.json(
      {
        message: "Validation Failed",
        errors: [{ message: `A pull request already exists for ${RELAY.owner}:${INPUT.head}.` }],
      },
      { status: 422 },
    );

  const connectionLost = (): Response => {
    throw new Error("the connection was lost");
  };

  const heldByGitHub = (failed: () => Response, bodyOf: (sent: string) => string) => {
    let body = "";
    const lookups: URL[] = [];

    const script = (sent: SentToGitHub): Response | undefined => {
      const url = new URL(sent.url);

      const pull = () => ({
        number: 12,
        title: INPUT.title,
        html_url: `https://github.com/${RELAY_FULL_NAME}/pull/12`,
        state: "open",
        draft: false,
        merged: false,
        additions: 1,
        deletions: 0,
        changed_files: 1,
        body,
        head: { ref: INPUT.head, sha: "re1ay", repo: { full_name: RELAY_FULL_NAME } },
      });

      if (url.pathname === PULLS && sent.method === "POST") {
        body = bodyOf(JSON.parse(sent.body).body);

        return failed();
      }

      if (url.pathname === PULLS) {
        if (url.searchParams.get("state") === "open") lookups.push(url);

        return Response.json([pull()]);
      }

      if (url.pathname === `${PULLS}/12`) return Response.json(pull());

      if (url.pathname.endsWith("/commits/re1ay/check-runs")) {
        return Response.json({ check_runs: [] });
      }

      return url.pathname.endsWith("/commits/re1ay/status")
        ? Response.json({ state: "success", statuses: [] })
        : undefined;
    };

    return { lookups, script };
  };

  it.effect.each([
    {
      name: "the connection is lost",
      installationId: 62,
      failed: connectionLost,
      reason: "Not opened: GitHub could not be reached. The call may be made again.",
      alreadyOpen: false,
    },
    {
      name: "GitHub says it already exists",
      installationId: 63,
      failed: alreadyExists,
      reason: expect.stringContaining("A pull request already exists"),
      alreadyOpen: true,
    },
  ])(
    "a pull request GitHub holds although $name is the agent's where its footer names it, and is refused otherwise",
    ({ installationId, failed, reason, alreadyOpen }) =>
      Effect.gen(function* () {
        const { agent, target, installation } = yield* openManagersAgent(installationId);

        const reaching = (github: ReturnType<typeof heldByGitHub>) =>
          Layer.merge(
            githubReaching([installation], undefined, {}, github.script).layer,
            Layer.succeed(SlackBot, slackBotOver(undefined)),
          );

        const others = yield* openPullRequest(target, agent, unparsedWire(INPUT)).pipe(
          Effect.provide(
            reaching(heldByGitHub(failed, (body) => body.replaceAll(agent.id, "another-agent"))),
          ),
        );

        expect(others).toEqual({ status: ACTION_RESULT_STATUS.REJECTED, reason });
        expect(Option.getOrThrow(yield* readAgent(target.userId, agent.id)).branch).not.toBe(
          INPUT.head,
        );

        const github = heldByGitHub(failed, (body) => body);
        const layer = reaching(github);
        const analytics = recordingProductAnalytics();

        const result = yield* openPullRequest(target, agent, unparsedWire(INPUT)).pipe(
          Effect.provide(Layer.merge(layer, analytics.layer)),
        );

        expect(result).toMatchObject({
          status: ACTION_RESULT_STATUS.ACCEPTED,
          number: 12,
          url: `https://github.com/${RELAY_FULL_NAME}/pull/12`,
          openedAs: "developer",
        });
        expect("alreadyOpen" in result).toBe(alreadyOpen);
        expect("note" in result).toBe(alreadyOpen);
        expect(
          analytics.recorded.filter((event) => event.name === SERVER_EVENT.PULL_REQUEST_CREATE),
        ).toHaveLength(alreadyOpen ? 0 : 1);
        expect(github.lookups.map((url) => Object.fromEntries(url.searchParams))).toEqual([
          { head: `${RELAY.owner}:${INPUT.head}`, base: INPUT.base, state: "open" },
        ]);

        const recorded = Option.getOrThrow(yield* readAgent(target.userId, agent.id));
        expect(recorded.branch).toBe(INPUT.head);

        const linked = yield* readAgentPullRequests(yield* memberDb(target.userId), agent.id);
        expect(linked.map((each) => each.pullRequest.number)).toEqual([12]);

        const evidence = yield* postPullRequestEvidence(
          target,
          recorded,
          unparsedWire({ repository: RELAY_FULL_NAME, number: 12, lines: ["Ran the tests."] }),
        ).pipe(Effect.provide(Layer.merge(layer, memoryBlobStore().layer)));

        expect(evidence.status).toBe(ACTION_RESULT_STATUS.ACCEPTED);
      }),
  );

  const CORE = { owner: "Beta", name: "Core", defaultBranch: "main" } as const;
  const CORE_FULL_NAME = `${CORE.owner}/${CORE.name}`;
  const CORE_PULLS = `/repos/${CORE_FULL_NAME}/pulls`;
  const CORE_URL = `https://github.com/${CORE_FULL_NAME}/pull/3`;
  const IN_CORE = { ...INPUT, repository: CORE_FULL_NAME, base: CORE.defaultBranch };

  const pushableRecord = (login: string, name: string, push = true) =>
    Response.json({
      id: repositoryIdOf({ owner: login, name }),
      name,
      full_name: `${login}/${name}`,
      owner: { login, type: "Organization" },
      private: true,
      default_branch: "main",
      updated_at: "2026-10-01T00:00:00Z",
      pushed_at: "2026-10-01T00:00:00Z",
      html_url: `https://github.com/${login}/${name}`,
      permissions: { admin: false, push, pull: true },
    });

  const coreOpening = (pushes = true) => {
    const openings: SentToGitHub[] = [];

    const script = (sent: SentToGitHub): Response | undefined => {
      const { pathname } = new URL(sent.url);

      if (pathname === "/user") return Response.json({ id: 7, login: "dana", name: "Dana" });

      if (pathname === `/repos/${CORE_FULL_NAME}`) {
        return pushableRecord(CORE.owner, CORE.name, pushes);
      }

      if (pathname === `${CORE_PULLS}/3`) {
        return Response.json({
          number: 3,
          title: INPUT.title,
          html_url: CORE_URL,
          state: "open",
          draft: false,
          merged: false,
          additions: 1,
          deletions: 0,
          changed_files: 1,
          body: "",
          head: { ref: INPUT.head, sha: "c0re", repo: { full_name: CORE_FULL_NAME } },
        });
      }

      if (pathname === `/repos/${CORE_FULL_NAME}/commits/c0re/check-runs`) {
        return Response.json({ check_runs: [] });
      }

      if (pathname === `/repos/${CORE_FULL_NAME}/commits/c0re/status`) {
        return Response.json({ state: "success", statuses: [] });
      }

      if (pathname !== CORE_PULLS) return undefined;

      if (sent.method === "GET") return Response.json([{ number: 3 }]);
      openings.push(sent);

      return Response.json({ number: 3, html_url: CORE_URL }, { status: 201 });
    };

    return { openings, script };
  };

  it.effect(
    "an agent opens and writes evidence in any repository its workspace connects, with a repository of its own or none, and is refused one it does not",
    () =>
      Effect.gen(function* () {
        const { agent, target, installation } = yield* openManagersAgent(58);
        assert.ok(agent.taskId !== null);
        const beta = { id: 59, login: CORE.owner, accountId: 5_900, repositories: [CORE] };
        yield* connectWorkspaceGitHub(agent.organizationId, beta);

        const unhoused = Option.getOrThrow(
          yield* createAgent(target.userId, {
            taskId: agent.taskId,
            idempotencyKey: "unhoused",
            model: "anthropic/claude-opus-5.5",
            effort: "high",
            descriptionSnapshot: null,
            prompt: "Expire them everywhere.",
            repository: null,
            runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
          }),
        ).agent;

        for (const { worker, own } of [
          { worker: agent, own: [RELAY_FULL_NAME] },
          { worker: unhoused, own: [] },
        ]) {
          const at = { userId: target.userId, conversationId: worker.conversationId };
          const github = coreOpening();

          const reaching = Layer.merge(
            githubReaching([installation, beta], undefined, {}, github.script).layer,
            Layer.succeed(SlackBot, slackBotOver(undefined)),
          );

          const refused = yield* openPullRequest(
            at,
            worker,
            unparsedWire({ ...IN_CORE, repository: "Gamma/Elsewhere" }),
          ).pipe(Effect.provide(reaching));

          expect(refused).toEqual({
            status: ACTION_RESULT_STATUS.REJECTED,
            reason:
              "Not opened: your workspace connects no GitHub repository `Gamma/Elsewhere` it can write to. Name one it connects, as owner/name.",
          });

          for (const opening of [
            { head: "agent/first", repository: CORE_FULL_NAME.toLowerCase() },
            { head: INPUT.head, repository: CORE_FULL_NAME },
          ]) {
            const result = yield* openPullRequest(
              at,
              worker,
              unparsedWire({ ...IN_CORE, ...opening }),
            ).pipe(Effect.provide(reaching));

            expect(result).toMatchObject({
              status: ACTION_RESULT_STATUS.ACCEPTED,
              openedAs: "developer",
            });
          }

          const kept = yield* readAgentRepositories(at.userId, worker.id);

          expect(kept.map((each) => each.repository)).toEqual([...own, CORE_FULL_NAME]);
          expect(kept.at(-1)?.headBranch).toBe(INPUT.head);

          const linked = yield* readAgentPullRequests(yield* memberDb(at.userId), worker.id);

          expect(linked.map((each) => [each.repository, each.pullRequest.number])).toEqual([
            [CORE_FULL_NAME, 3],
          ]);

          const evidence = yield* postPullRequestEvidence(
            at,
            worker,
            unparsedWire({ repository: CORE_FULL_NAME, number: 3, lines: ["Ran the tests."] }),
          ).pipe(Effect.provide(Layer.merge(reaching, memoryBlobStore().layer)));

          expect(evidence.status).toBe(ACTION_RESULT_STATUS.ACCEPTED);
        }

        const minted = yield* agentRepositoryToken(target, agent).pipe(
          Effect.provide(githubReaching([installation, beta]).layer),
        );

        expect(minted.fullName).toBe(RELAY_FULL_NAME);
      }),
  );

  it.effect(
    "a member who cannot push to another repository has it opened as the App there, and stays the author in the agent's own",
    () =>
      Effect.gen(function* () {
        const { agent, target, installation } = yield* openManagersAgent(60);
        const beta = { id: 61, login: CORE.owner, accountId: 6_100, repositories: [CORE] };
        yield* connectWorkspaceGitHub(agent.organizationId, beta);

        const result = yield* openPullRequest(target, agent, unparsedWire(IN_CORE)).pipe(
          Effect.provide(
            Layer.merge(
              githubReaching([installation, beta], undefined, {}, coreOpening(false).script).layer,
              Layer.succeed(SlackBot, slackBotOver(undefined)),
            ),
          ),
        );

        expect(result).toMatchObject({
          status: ACTION_RESULT_STATUS.ACCEPTED,
          openedAs: "app",
          note: expect.any(String),
        });

        const kept = Option.getOrThrow(yield* readAgent(target.userId, agent.id));

        expect(kept.author).toBe(AGENT_AUTHOR.DEVELOPER);
      }),
  );

  it.effect(
    "an agent on a member's own token is refused a repository only that token reaches",
    () =>
      Effect.gen(function* () {
        const owner = yield* openTokenMember();
        const task = yield* startTask(owner, { name: "Invitations", repository: RELAY_FULL_NAME });

        const { agent } = Option.getOrThrow(
          yield* createAgent(owner, {
            taskId: task.id,
            idempotencyKey: "token",
            model: "anthropic/claude-opus-5.5",
            effort: "high",
            descriptionSnapshot: null,
            prompt: null,
            repository: RELAY_FULL_NAME,
            githubAccess: GITHUB_ACCESS.TOKEN,
            runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
          }),
        );

        const pushable = (sent: SentToGitHub): Response | undefined => {
          const [, repos, login, name, rest] = new URL(sent.url).pathname.split("/");

          if (repos !== "repos" || login === undefined || rest !== undefined) return undefined;

          return pushableRecord(login, name ?? "");
        };

        const target = { userId: owner, conversationId: agent.conversationId };
        const { layer } = githubReaching([], GITHUB_APP_WITH_TOKENS, {}, pushable);

        const own = yield* agentRepositoryToken(target, agent).pipe(Effect.provide(layer));

        const outside = yield* Effect.flip(
          agentRepositoryToken(target, agent, CORE_FULL_NAME).pipe(Effect.provide(layer)),
        );

        expect(own.access.kind).toBe(GITHUB_ACCESS.TOKEN);
        expect(outside._tag).toBe("CheckoutRefused");
      }),
  );
});
