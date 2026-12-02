import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import {
  type Agent,
  type AgentBriefText,
  type AgentPlace,
  type AgentStarted,
  createAgent,
  listAgents,
  listPublishedAgents,
  type NewAgent,
  readAgent,
  readAgentOfConversation,
  renameAgent,
  updateAgentBranch,
  updateAgentChoice,
} from "@repo/database/models/agent-store";
import { agentTable } from "@repo/database/schemas/agent";
import { user } from "@repo/database/schemas/auth";
import { conversations } from "@repo/database/schemas/storage";
import { CONVERSATION_KIND, CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import { getTestDB, joinWorkspace, openedPullRequest, startTask } from "@repo/database/testing";
import {
  AGENT_BRIEF,
  type AgentPullRequest,
  CHECK_SUMMARY,
  PULL_REQUEST_STATE,
} from "@repo/features/agent-wire";
import { count, eq } from "drizzle-orm";
import { Effect, Option } from "effect";

/**
 * The coding agents of an account's tasks, through the store's public
 * functions against a real dialect. What is held to is the shape a Start
 * relies on: one Start is one agent with one `coding_agent` conversation,
 * a retry carrying the same key is that agent and not a second, the tabs
 * read a task's agents in the order they were started, and nothing of a
 * task another account owns is read or written.
 *
 * Synthetic accounts, tasks, repositories, and keys throughout.
 */

const openUser = Effect.gen(function* () {
  const db = yield* Database;
  const userId = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id: userId, name: "Test User", email: `${userId}@app.test` });

  return userId;
});

/** An account with one task started. */
const openTask = Effect.gen(function* () {
  const userId = yield* openUser;
  const task = yield* startTask(userId, { name: "Teammate invitations" });

  return { userId, taskId: task.id };
});

/** What a Start hands the agent where the test names nothing: the description's text. */
const TASK_BRIEF: AgentBriefText = {
  descriptionSnapshot: "# Teammate invitations\n\nAny member may invite by email.\n",
  prompt: null,
};

function start(
  taskId: string,
  overrides: Partial<Omit<NewAgent, keyof AgentPlace>> = {},
  brief: AgentBriefText = TASK_BRIEF,
): NewAgent {
  return {
    taskId: taskId,
    idempotencyKey: randomUUID(),
    model: "anthropic/claude-opus-5.5",
    effort: "high",
    repository: "acme/web",
    runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
    ...overrides,
    ...brief,
  };
}

/** The agent a Start answered and made, failing the test where it answered none or found one. */
function started(answer: Option.Option<AgentStarted>): Agent {
  const start = Option.getOrElse(answer, () => assert.fail("the start answered no agent"));
  assert.equal(start.created, true);

  return start.agent;
}

/** The agent a Start answered and found already made, failing the test where it answered none or made one. */
function found(answer: Option.Option<AgentStarted>): Agent {
  const start = Option.getOrElse(answer, () => assert.fail("the start answered no agent"));
  assert.equal(start.created, false);

  return start.agent;
}

const agentRows = (userId: string) =>
  Effect.map(
    Database.use((db) =>
      db.select({ rows: count() }).from(agentTable).where(eq(agentTable.userId, userId)),
    ),
    (rows) => rows[0]?.rows ?? 0,
  );

const conversationKind = (conversationId: string) =>
  Effect.map(
    Database.use((db) =>
      db
        .select({ kind: conversations.kind })
        .from(conversations)
        .where(eq(conversations.id, conversationId)),
    ),
    (rows) => rows[0],
  );

/** A pull request as GitHub answered a read of it. */
const PULL_REQUEST: AgentPullRequest = {
  number: 41,
  title: "Teammate invitations",
  url: "https://github.com/acme/web/pull/41",
  state: PULL_REQUEST_STATE.DRAFT,
  checks: CHECK_SUMMARY.PENDING,
  additions: 120,
  deletions: 4,
  changedFiles: 3,
};

/** What a list reads of an agent: its row without the text it was handed or a Manager's instructions, whether that was a prompt, and its automation's name. */
function listedLine({
  descriptionSnapshot,
  prompt,
  automationOrigin,
  instructions: _instructions,
  ...row
}: Agent) {
  const brief =
    prompt !== null
      ? AGENT_BRIEF.PROMPT
      : descriptionSnapshot !== null
        ? AGENT_BRIEF.DESCRIPTION
        : AGENT_BRIEF.BLANK;

  return { ...row, automationName: automationOrigin?.name ?? null, brief };
}

it.layer(getTestDB())("the coding agents of an account's plans", (it) => {
  it.effect(
    "the pull request an agent opened from the branch it stands on reads back beside the agents of the plans named, none once it stands on another, and nothing of another account's is read or written",
    () =>
      Effect.gen(function* () {
        const { userId, taskId } = yield* openTask;
        const other = yield* openTask;
        const agent = started(yield* createAgent(userId, start(taskId)));
        const theirs = started(yield* createAgent(other.userId, start(other.taskId)));

        yield* updateAgentBranch(userId, agent.id, "agent/invitations");
        yield* openedPullRequest(userId, agent.id, PULL_REQUEST, "acme/web", "agent/invitations");
        // Another account's write names no agent of theirs, and another account's read names none of this one's.
        yield* updateAgentBranch(userId, theirs.id, "agent/invitations");
        yield* openedPullRequest(userId, theirs.id, PULL_REQUEST, "acme/web", "agent/invitations");
        const standing = { ...listedLine(agent), branch: "agent/invitations" };
        assert.deepEqual(yield* listPublishedAgents(userId, [taskId, other.taskId]), [
          { agent: standing, published: PULL_REQUEST, pullRequests: [PULL_REQUEST] },
        ]);
        assert.deepEqual(yield* listPublishedAgents(other.userId, [other.taskId]), [
          { agent: listedLine(theirs), published: null, pullRequests: [] },
        ]);

        yield* updateAgentBranch(userId, agent.id, "agent/next");
        assert.deepEqual(yield* listPublishedAgents(userId, [taskId]), [
          {
            agent: { ...listedLine(agent), branch: "agent/next" },
            published: null,
            pullRequests: [PULL_REQUEST],
          },
        ]);
      }),
  );

  it.effect("a Start is one agent on a conversation of its own, holding what it was handed", () =>
    Effect.gen(function* () {
      const { userId, taskId } = yield* openTask;
      const asked = start(taskId, { model: "openai/gpt-6.1-sol", effort: "xhigh" });

      const agent = started(yield* createAgent(userId, asked));

      assert.equal(agent.taskId, taskId);
      assert.equal(agent.model, asked.model);
      assert.equal(agent.effort, asked.effort);
      assert.equal(agent.descriptionSnapshot, asked.descriptionSnapshot);
      assert.equal(agent.prompt, null);
      assert.equal(agent.repository, asked.repository);
      assert.deepEqual(yield* conversationKind(agent.conversationId), {
        kind: CONVERSATION_KIND.AGENT,
      });
      assert.deepEqual(yield* readAgent(userId, agent.id), Option.some(agent));
    }),
  );

  it.effect("a plan another account owns starts nothing and reads as no agents", () =>
    Effect.gen(function* () {
      const { userId, taskId } = yield* openTask;
      const other = yield* openUser;
      const agent = started(yield* createAgent(userId, start(taskId)));

      assert.deepEqual(yield* createAgent(other, start(taskId)), Option.none());
      assert.equal(yield* agentRows(other), 0);
      assert.deepEqual(yield* listAgents(other, taskId), []);
      assert.deepEqual(yield* readAgent(other, agent.id), Option.none());
    }),
  );

  it.effect(
    "an agent one member started is listed, read, renamed, and re-chosen by another, a non-member reaches none, and a retry key is the starter's own",
    () =>
      Effect.gen(function* () {
        const starter = yield* openUser;
        const teammate = yield* openUser;
        const stranger = yield* openUser;
        const task = yield* startTask(starter, { name: "Teammate invitations" });
        yield* joinWorkspace(task.workspaceId, teammate);
        const asked = start(task.id);
        const agent = started(yield* createAgent(starter, asked));
        assert.equal(agent.userId, starter);

        assert.deepEqual(yield* listAgents(teammate, task.id), [agent]);
        assert.deepEqual(yield* listPublishedAgents(teammate, [task.id]), [
          { agent: listedLine(agent), published: null, pullRequests: [] },
        ]);
        assert.deepEqual(yield* readAgent(teammate, agent.id), Option.some(agent));
        assert.deepEqual(
          yield* readAgentOfConversation(teammate, agent.conversationId),
          Option.some(agent),
        );
        const renamed = yield* renameAgent(teammate, agent.id, "Invite emails");
        assert.equal(Option.getOrUndefined(renamed)?.title, "Invite emails");

        const chosen = yield* updateAgentChoice(teammate, agent.id, {
          model: "openai/gpt-5.5",
          effort: "low",
        });

        assert.equal(Option.getOrUndefined(chosen)?.model, "openai/gpt-5.5");
        assert.equal(
          Option.getOrUndefined(yield* readAgent(starter, agent.id))?.title,
          "Invite emails",
        );

        // The teammate's Start under the starter's key is a Start of their own, and the starter's retry still finds theirs.
        const theirs = started(
          yield* createAgent(teammate, start(task.id, { idempotencyKey: asked.idempotencyKey })),
        );

        assert.notEqual(theirs.id, agent.id);
        assert.equal(theirs.userId, teammate);
        assert.equal(found(yield* createAgent(starter, asked)).id, agent.id);

        assert.deepEqual(yield* listAgents(stranger, task.id), []);
        assert.deepEqual(yield* listPublishedAgents(stranger, [task.id]), []);
        assert.deepEqual(yield* readAgent(stranger, agent.id), Option.none());
        assert.deepEqual(
          yield* readAgentOfConversation(stranger, agent.conversationId),
          Option.none(),
        );
        assert.deepEqual(yield* renameAgent(stranger, agent.id, "Taken"), Option.none());
        assert.deepEqual(
          yield* updateAgentChoice(stranger, agent.id, { model: "x/y", effort: "low" }),
          Option.none(),
        );
        assert.deepEqual(yield* createAgent(stranger, start(task.id)), Option.none());
      }),
  );
});
