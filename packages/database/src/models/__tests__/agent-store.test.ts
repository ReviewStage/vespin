import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import {
  AGENT_BRIEF,
  type AgentPullRequest,
  CHECK_SUMMARY,
  PULL_REQUEST_STATE,
} from "@repo/features/agent-wire";
import { Viewer } from "@repo/wire";
import { count, eq, sql } from "drizzle-orm";
import { Effect, Option } from "effect";
import { Database } from "../../core/query.js";
import { memberDb, scopedDb } from "../../core/scoped-db.js";
import { agentTable } from "../../schemas/agent.js";
import { CONVERSATION_RUNTIME } from "../../storage-vocabulary.js";
import {
  getTestDB,
  joinWorkspace,
  openAccount,
  openAgentOnOwnTask,
  openedPullRequest,
  openWorkspace,
  startTask,
} from "../../testing/index.js";
import {
  type Agent,
  type AgentBriefText,
  type AgentPlace,
  type AgentStarted,
  createAgent,
  listAgentLines,
  listAgents,
  listPublishedAgentsById,
  type NewAgent,
  readAgent,
  readAgentBriefSizeOfConversation,
  readAgentOfConversation,
  recordAgentFallback,
  renameAgentCommitted,
  updateAgentBranch,
  updateAgentChoice,
} from "../agent-store.js";

const openTask = Effect.gen(function* () {
  const userId = yield* openAccount;
  const task = yield* startTask(userId, { name: "Teammate invitations" });

  return { userId, taskId: task.id };
});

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

function started(answer: Option.Option<AgentStarted>): Agent {
  const start = Option.getOrElse(answer, () => assert.fail("the start answered no agent"));
  assert.equal(start.created, true);

  return start.agent;
}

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

function listedLine({
  descriptionSnapshot,
  prompt,
  automationOrigin,
  managerTemplate: _managerTemplate,
  instructions: _instructions,
  privateManagerId: _privateManagerId,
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

it.layer(getTestDB())("an agent's start", (it) => {
  it.effect("reads a fork that names its source's drive as unable to reach its source", () =>
    Effect.gen(function* () {
      const userId = yield* openAccount;
      const fork = yield* openAgentOnOwnTask(userId, yield* openWorkspace(userId));
      const started = { agentId: randomUUID(), steps: 2, totalSteps: 3, sandbox: "drive-owner" };

      yield* Database.use((db) =>
        db
          .update(agentTable)
          .set({ startedFrom: sql`${JSON.stringify(started)}::jsonb` })
          .where(eq(agentTable.id, fork)),
      );

      const read = Option.getOrThrow(yield* readAgent(userId, fork)).startedFrom;

      assert.deepEqual(read, {
        agentId: started.agentId,
        steps: 2,
        totalSteps: 3,
        sourceUnreachable: true,
      });
    }),
  );
});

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
        yield* updateAgentBranch(userId, theirs.id, "agent/invitations");
        yield* openedPullRequest(userId, theirs.id, PULL_REQUEST, "acme/web", "agent/invitations");
        const standing = { ...agent, branch: "agent/invitations", homeBranch: "agent/invitations" };
        const listed = { ...PULL_REQUEST, repository: "acme/web" };
        assert.deepEqual(yield* listAgentLines(yield* memberDb(userId), taskId), [
          listedLine(standing),
        ]);
        assert.deepEqual(yield* listAgentLines(yield* memberDb(userId), other.taskId), []);
        assert.deepEqual(yield* listPublishedAgentsById(userId, [agent.id, theirs.id]), [
          { agent: standing, published: PULL_REQUEST, pullRequests: [listed] },
        ]);
        assert.deepEqual(yield* listPublishedAgentsById(other.userId, [theirs.id]), [
          { agent: theirs, published: null, pullRequests: [] },
        ]);

        yield* updateAgentBranch(userId, agent.id, "agent/next");
        assert.deepEqual(yield* listPublishedAgentsById(userId, [agent.id]), [
          {
            agent: { ...agent, branch: "agent/next", homeBranch: "agent/next" },
            published: null,
            pullRequests: [listed],
          },
        ]);
      }),
  );

  it.effect("a plan another account owns starts nothing and reads as no agents", () =>
    Effect.gen(function* () {
      const { userId, taskId } = yield* openTask;
      const other = yield* openAccount;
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
        const starter = yield* openAccount;
        const teammate = yield* openAccount;
        const stranger = yield* openAccount;
        const task = yield* startTask(starter, { name: "Teammate invitations" });
        yield* joinWorkspace(task.workspaceId, teammate);
        const asked = start(task.id);
        const agent = started(yield* createAgent(starter, asked));
        assert.equal(agent.userId, starter);

        assert.deepEqual(yield* listAgents(teammate, task.id), [agent]);
        assert.deepEqual(yield* listAgentLines(yield* memberDb(teammate), task.id), [
          listedLine(agent),
        ]);
        assert.deepEqual(yield* listPublishedAgentsById(teammate, [agent.id]), [
          { agent, published: null, pullRequests: [] },
        ]);
        assert.deepEqual(yield* readAgent(teammate, agent.id), Option.some(agent));
        assert.deepEqual(
          yield* readAgentOfConversation(teammate, agent.conversationId),
          Option.some(agent),
        );
        const db = yield* Database;

        const asRunner = (userId: string) =>
          scopedDb(db).for(
            Viewer.cases.Runner.make({ userId, conversationId: agent.conversationId }),
          );

        const { prompt, descriptionSnapshot, instructions: _instructions, ...withoutText } = agent;
        assert.deepEqual(
          yield* readAgentBriefSizeOfConversation(asRunner(teammate), agent.conversationId),
          Option.some({
            ...withoutText,
            briefJsonBytes: Buffer.byteLength(JSON.stringify(prompt ?? descriptionSnapshot ?? "")),
          }),
        );

        const renamed = yield* renameAgentCommitted(
          yield* memberDb(teammate),
          agent.id,
          "Invite emails",
        );

        assert.equal(Option.getOrUndefined(renamed)?.agent.title, "Invite emails");

        yield* recordAgentFallback({
          db: yield* memberDb(starter),
          agentId: agent.id,
          model: agent.model,
          fallbackModel: "openai/gpt-5.4",
        });
        yield* recordAgentFallback({
          db: yield* memberDb(stranger),
          agentId: agent.id,
          model: agent.model,
          fallbackModel: null,
        });

        const fallbackOn = (model: string) =>
          Effect.map(
            updateAgentChoice(teammate, agent.id, { model, effort: "low" }),
            (chosen) => Option.getOrThrow(chosen).fallbackModel,
          );

        assert.equal(yield* fallbackOn(agent.model), "openai/gpt-5.4");
        assert.equal(yield* fallbackOn("openai/gpt-5.5"), null);
        yield* recordAgentFallback({
          db: yield* memberDb(starter),
          agentId: agent.id,
          model: agent.model,
          fallbackModel: "openai/gpt-5.4",
        });
        assert.equal(yield* fallbackOn("openai/gpt-5.5"), null);
        assert.equal(
          Option.getOrUndefined(yield* readAgent(starter, agent.id))?.model,
          "openai/gpt-5.5",
        );
        assert.equal(
          Option.getOrUndefined(yield* readAgent(starter, agent.id))?.title,
          "Invite emails",
        );

        const theirs = started(
          yield* createAgent(teammate, start(task.id, { idempotencyKey: asked.idempotencyKey })),
        );

        assert.notEqual(theirs.id, agent.id);
        assert.equal(theirs.userId, teammate);
        assert.equal(found(yield* createAgent(starter, asked)).id, agent.id);

        assert.deepEqual(yield* listAgents(stranger, task.id), []);
        assert.deepEqual(yield* listAgentLines(yield* memberDb(stranger), task.id), []);
        assert.deepEqual(yield* listPublishedAgentsById(stranger, [agent.id]), []);
        assert.deepEqual(yield* readAgent(stranger, agent.id), Option.none());
        assert.deepEqual(
          yield* readAgentOfConversation(stranger, agent.conversationId),
          Option.none(),
        );
        assert.deepEqual(
          yield* readAgentBriefSizeOfConversation(asRunner(stranger), agent.conversationId),
          Option.none(),
        );
        assert.deepEqual(
          yield* renameAgentCommitted(yield* memberDb(stranger), agent.id, "Taken"),
          Option.none(),
        );
        assert.deepEqual(
          yield* updateAgentChoice(stranger, agent.id, { model: "x/y", effort: "low" }),
          Option.none(),
        );
        assert.deepEqual(yield* createAgent(stranger, start(task.id)), Option.none());
      }),
  );
});
