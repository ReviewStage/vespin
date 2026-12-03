import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import {
  type Agent,
  createAgent,
  hasRepository,
  readAgent,
  settleAgentAuthor,
  type WithRepository,
} from "@repo/database/models/agent-store";
import { updateTask } from "@repo/database/models/task-store";
import { user } from "@repo/database/schemas/auth";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import { getTestDB, joinWorkspace, openRunningTurn, startTask } from "@repo/database/testing";
import { AGENT_AUTHOR, AGENT_KIND } from "@repo/features/agent-wire";
import { ACTION_RESULT_STATUS, unparsedWire, type WireBoundaryInput } from "@repo/wire";
import { eq } from "drizzle-orm";
import { Clock, Effect, Option } from "effect";
import {
  connectWorkspaceGitHub,
  GITHUB_FIXTURE,
  GITHUB_FIXTURE_INSTALLATION_TOKEN,
  type GitHubAccountRow,
  githubReaching,
  type InstallationFixture,
  openGithubUser,
  type SentToGitHub,
} from "../../testing/github-app-fake.js";
import { openPullRequest } from "./pull-request.js";

/**
 * A coding agent's pull request, opened by the service: as the developer it
 * writes as, on their own token, in one call on the agent's repository; as
 * the App where it writes as the App; and as the App in the developer's
 * place where GitHub refuses their token, the agent's row recording why;
 * and on its starter's own token alone where that is its credential. A
 * Manager's agent opens as its own account, never its task's assignee, and
 * a Manager's own pull request as the member who asked for its turn, as the
 * App naming them where GitHub refuses their token.
 * A refusal of the pull request itself opens nothing and moves nothing.
 * GitHub is a script and the store PGlite; synthetic accounts and tokens
 * throughout.
 */

const RELAY = { owner: "Acme", name: "Relay", defaultBranch: "trunk" } as const;
const RELAY_FULL_NAME = `${RELAY.owner}/${RELAY.name}`;
const PULLS = `/repos/${RELAY_FULL_NAME}/pulls`;

/** The token the developer's GitHub sign-in left on their row (`standingGithubRow`). */
const DEVELOPER_TOKEN = "ghu_standing";

const INPUT = {
  head: "luke/teammate-invitations",
  title: "Expire teammate invitations",
  body: "Invitations now expire after a week.",
  repository: RELAY_FULL_NAME,
  base: RELAY.defaultBranch,
  draft: false,
};

/** How GitHub answers an opening, by the bearer it came on. */
type Opening = (bearer: string) => Response;

const opened = () =>
  Response.json(
    { number: 12, html_url: `https://github.com/${RELAY_FULL_NAME}/pull/12` },
    { status: 201 },
  );

/** GitHub answering a pull request's opening as given, every opening written down. */
function repository(answer: Opening) {
  const openings: SentToGitHub[] = [];

  const script = (sent: SentToGitHub): Response | undefined => {
    if (new URL(sent.url).pathname !== PULLS || sent.method !== "POST") return undefined;
    openings.push(sent);

    return answer(sent.headers.get("authorization") ?? "");
  };

  return { openings, script };
}

/** Opens the agent's pull request against the GitHub given. */
const open = (
  opened: {
    readonly installation: InstallationFixture;
    readonly agent: WithRepository<Agent>;
  },
  target: { readonly userId: string; readonly conversationId: string },
  answer: Opening,
  input: WireBoundaryInput = INPUT,
) =>
  Effect.gen(function* () {
    const github = repository(answer);

    const result = yield* openPullRequest(target, opened.agent, unparsedWire(input)).pipe(
      Effect.provide(githubReaching([opened.installation], undefined, {}, github.script).layer),
    );

    const row = Option.getOrThrow(yield* readAgent(target.userId, opened.agent.id));

    return { result, openings: github.openings, author: row.author, branch: row.branch };
  });

/** The token the teammate's own GitHub sign-in left on their row. */
const TEAMMATE_TOKEN = "ghu_teammate";

/** A signed-in account renamed as given, so a line naming it reads it apart. */
const openNamedGithubUser = (name: string, row?: GitHubAccountRow) =>
  Effect.gen(function* () {
    const userId = yield* openGithubUser(row);
    const db = yield* Database;
    yield* db.update(user).set({ name }).where(eq(user.id, userId));

    return userId;
  });

/** A coder a Manager of the owner's started, writing as the owner, on a task assigned to a signed-in teammate. */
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
    assert.ok(hasRepository(managerAgent));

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
        assert.deepEqual(
          openings.map((sent) => sent.headers.get("authorization")),
          [`Bearer ${DEVELOPER_TOKEN}`],
        );
        assert.equal(JSON.parse(openings[0]?.body ?? "{}").body, INPUT.body);
      }),
  );

  it.effect(
    "a Manager's own pull request in a turn a teammate asked for opens on the teammate's token, else as the App naming them, never on the owner's",
    () =>
      Effect.gen(function* () {
        const { manager, teammate } = yield* openManagersAgent(53);
        yield* openRunningTurn(manager.target, [{ member: teammate }]);

        const asTeammate = yield* open(manager, manager.target, opened);

        const appOnly = (bearer: string) =>
          bearer === `Bearer ${GITHUB_FIXTURE_INSTALLATION_TOKEN}`
            ? opened()
            : Response.json({ message: "Bad credentials" }, { status: 401 });

        const asApp = yield* open(manager, manager.target, appOnly);

        assert.ok(asTeammate.result.status === ACTION_RESULT_STATUS.ACCEPTED);
        assert.equal(asTeammate.result.openedAs, "asker");
        assert.deepEqual(
          asTeammate.openings.map((sent) => sent.headers.get("authorization")),
          [`Bearer ${TEAMMATE_TOKEN}`],
        );
        assert.ok(asApp.result.status === ACTION_RESULT_STATUS.ACCEPTED);
        assert.equal(asApp.result.openedAs, "app");
        assert.deepEqual(
          asApp.openings.map((sent) => sent.headers.get("authorization")),
          [`Bearer ${TEAMMATE_TOKEN}`, `Bearer ${GITHUB_FIXTURE_INSTALLATION_TOKEN}`],
        );
        assert.equal(
          JSON.parse(asApp.openings[1]?.body ?? "{}").body,
          `${INPUT.body}\n\nRequested by Avery Assignee.`,
        );
        assert.equal(asApp.author, AGENT_AUTHOR.DEVELOPER, "the row is left as it stood");
      }),
  );
});
