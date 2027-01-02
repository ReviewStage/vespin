import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import type { LiveStatement } from "@repo/database/core/live-statement";
import { Database } from "@repo/database/core/query";
import { memberDb, memberQueries } from "@repo/database/core/scoped-db";
import { beginAgentBoot, failAgentBoot } from "@repo/database/models/agent-boot-store";
import { stampManagerNotice } from "@repo/database/models/agent-chat-reads";
import { recordAgentPullRequests } from "@repo/database/models/agent-pull-requests";
import { recordAgentRepositoryHead } from "@repo/database/models/agent-repositories";
import {
  archiveAgentCommitted,
  createAgent,
  listAgents,
  type NewAgent,
  pinAgentCommitted,
  renameAgentCommitted,
  updateManagerBackgroundCommitted,
  updateManagerPersonalNameCommitted,
} from "@repo/database/models/agent-store";
import { createAutomation, recordAutomationRun } from "@repo/database/models/automation-store";
import { devicesNamed, registerDevice } from "@repo/database/models/device-store";
import { HANDED_SWITCH_KEY } from "@repo/database/models/handed-switch";
import { linkOrigins, recordOrigin } from "@repo/database/models/origins";
import { readSyncWindow, syncStanding } from "@repo/database/models/sync-log";
import { addTaskBlock } from "@repo/database/models/task-block-store";
import { listTasksFollowersNamed } from "@repo/database/models/task-follower-store";
import { listTasks } from "@repo/database/models/task-store";
import { readAccountNames } from "@repo/database/models/workspace-store";
import { ORIGIN_KIND, ORIGIN_LINK_HOW, ORIGIN_SUBJECT } from "@repo/database/origin-vocabulary";
import { agentTable } from "@repo/database/schemas/agent";
import { user } from "@repo/database/schemas/auth";
import { automation } from "@repo/database/schemas/automation";
import { inboxMessage } from "@repo/database/schemas/inbox-message";
import { conversations, messages, turns } from "@repo/database/schemas/storage";
import { task } from "@repo/database/schemas/task";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import { TOPIC } from "@repo/database/sync/notification";
import { agentSync, taskSync, userPinSync } from "@repo/database/sync/tables";
import {
  DEVICE_LAYOUT,
  getTestDB,
  joinWorkspace,
  openChiefOfStaff,
  openedPullRequest,
  openManagerAgent,
  openPrivateManager,
  openPrivateTask,
  openWorkspace,
  planOf,
  startTask,
  takeChatLine,
  updateTask,
} from "@repo/database/testing";
import { BOOT_FAILURE } from "@repo/features/agent-boot";
import { STARTING_GRACE_MILLIS } from "@repo/features/agent-status";
import {
  AGENT_FAILURE,
  AGENT_KIND,
  AGENT_MACHINE,
  AGENT_MILESTONE,
  AGENT_OWNER,
  AGENT_STATUS,
  type AgentSummary,
  CHECK_SUMMARY,
  FROM_MESSAGE_HOW,
  type ListedAgent,
  PULL_REQUEST_STATE,
} from "@repo/features/agent-wire";
import {
  AUTOMATION_ACTION,
  AUTOMATION_DEFAULT_GUARDS,
  AUTOMATION_FIRING,
  AUTOMATION_SCOPE,
  AUTOMATION_TRIGGER,
} from "@repo/features/automation-wire";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { INBOX_MESSAGE_AUTHOR } from "@repo/features/inbox-wire";
import { READ_MARK } from "@repo/features/read-mark";
import { agentsOfTask } from "@repo/features/task-agents-model";
import {
  agentPinOf,
  agentPullRequestOf,
  listedAgentOf,
  PERSON_PAGE_READ,
  PERSON_PAGE_TASKS,
  SETTLED_PAGE_SIZE,
  type SettledPageCursor,
  settledPageCursorOf,
  standsLive,
  TASK_LIST_READ,
  TASK_PAGE_READ,
  TASK_RELATIONS_READ,
  TASK_ROWS_READ,
  TASK_SEARCH_LIMIT,
  TASK_SEARCH_READ,
  taskAgentsOfLiveRows,
  taskListOf,
} from "@repo/features/task-list-live";
import {
  DESCRIPTION_ACTOR,
  type HeldTaskSummary,
  TASK_STATUS,
  type TaskSummary,
} from "@repo/features/task-wire";
import {
  MESSAGE_CHANNEL,
  MESSAGE_ROLE,
  TURN_ORIGIN,
  TURN_STATUS,
  type TurnStatus,
} from "@repo/wire";
import { MANAGER_BACKGROUND_KIND, type ManagerBackground } from "@repo/wire/agents";
import { eq, inArray, sql } from "drizzle-orm";
import { Clock, Effect, Record as EffectRecord, Option, Schema } from "effect";
import { SqlClient } from "effect/sql";
import { agentSummary, summaryAccounts, summaryDevices } from "../../agents/coder-host/status.js";
import {
  continuedByOf,
  summaryOf as heldSummaryOf,
  standingsOf,
} from "../../agents/coder-host/stop.js";
import { TURN_FAILURE } from "../../core.js";
import { type SyncMoved, syncMovedOf } from "../../sync/live-query.js";
import { taskListTopics } from "../../sync/reader-topics.js";
import { personPageRead } from "./person-page.js";
import {
  inboxOutsideStatements,
  TASK_LIST_TABLES,
  tasksStatement,
} from "./task-list-statements.js";
import { taskPageRead } from "./task-page.js";
import { taskRelationsRead, taskRowsRead } from "./task-rows.js";
import { taskSearchRead } from "./task-search.js";
import { tasksRead, tasksServed } from "./tasks.js";

const NOW = Date.parse("2026-10-15T09:00:00Z");

const EVERY_TASK = "0";

const openUser = Effect.gen(function* () {
  const db = yield* Database;
  const userId = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id: userId, name: "Test User", email: `${userId}@app.test` });

  return userId;
});

const openAgent = (
  userId: string,
  place: { readonly taskId: string; readonly blank?: boolean },
  ago: number,
  started: Partial<
    Pick<
      NewAgent,
      "runtime" | "machine" | "deviceId" | "startedFrom" | "automationRunId" | "startedByAgentId"
    >
  > = {},
) =>
  Effect.gen(function* () {
    const made = yield* createAgent(userId, {
      ...(place.blank === true
        ? { taskId: place.taskId, descriptionSnapshot: null, prompt: null }
        : { taskId: place.taskId, descriptionSnapshot: "# Invitations\n", prompt: null }),
      idempotencyKey: randomUUID(),
      model: "anthropic/claude-opus-5.5",
      effort: "high",
      repository: "acme/relay",
      ...started,
      runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
    });

    const { agent } = Option.getOrThrow(made);
    const db = yield* Database;
    yield* db
      .update(agentTable)
      .set({ createdAt: new Date(NOW - ago) })
      .where(eq(agentTable.id, agent.id));

    return agent;
  });

const turnOf = (
  agent: { readonly userId: string; readonly conversationId: string },
  status: TurnStatus,
  ago: number,
  options: {
    readonly canceled?: boolean;
    readonly settled?: boolean;
    readonly failure?: string;
    readonly deviceWaitsUntil?: number;
  } = {},
) =>
  Effect.gen(function* () {
    const db = yield* Database;

    const [row] = yield* db
      .insert(turns)
      .values({
        userId: agent.userId,
        conversationId: agent.conversationId,
        origin: TURN_ORIGIN.TYPED,
        status,
        queuedAt: new Date(NOW - ago),
        startedAt: new Date(NOW - ago + 1000),
        settledAt: options.settled === true ? new Date(NOW - ago + 60_000) : null,
        cancelRequestedAt: options.canceled === true ? new Date(NOW - ago + 2000) : null,
        ...(options.deviceWaitsUntil === undefined
          ? undefined
          : { waitsOnDevice: true, waitsUntil: new Date(options.deviceWaitsUntil) }),
        ...(options.failure === undefined ? undefined : { failure: options.failure }),
      })
      .returning({ id: turns.id });

    return row?.id ?? "";
  });

const lineOf = (
  agent: { readonly userId: string; readonly conversationId: string },
  seq: number,
  text: string,
  turnId: string | null,
  ago = 1000,
) =>
  Effect.gen(function* () {
    const db = yield* Database;
    yield* db.insert(messages).values({
      userId: agent.userId,
      conversationId: agent.conversationId,
      seq,
      clientId: randomUUID(),
      role: MESSAGE_ROLE.USER,
      parts: [{ type: "text", text }],
      placedAt: new Date(NOW - ago),
      createdAt: new Date(NOW - ago),
      turnId,
    });
  });

const pinsIn = ({ agents }: typeof TASK_LIST_READ.rows.Type) =>
  agents.flatMap((row) => agentPinOf(row) ?? []);

const runLive = (statement: LiveStatement) =>
  Effect.flatMap(SqlClient.SqlClient, (sql) =>
    sql.unsafe<{ readonly id: string }>(statement.sql, [...statement.params]),
  );

const liveRowsOf = (userId: string, liveSince = EVERY_TASK) =>
  Effect.gen(function* () {
    const statements = Option.getOrThrow(tasksRead.statements({ userId, liveSince }));

    return yield* Schema.decodeUnknownEffect(TASK_LIST_READ.rows)({
      tasks: yield* runLive(statements.tasks),
      agents: yield* runLive(statements.agents),
    });
  });

const taskRowsOf = (userId: string, id: string) =>
  Effect.gen(function* () {
    const statements = Option.getOrThrow(taskRowsRead.statements({ userId, id }));

    const rows = yield* Schema.decodeUnknownEffect(TASK_ROWS_READ.rows)({
      tasks: yield* runLive(statements.tasks),
      agents: yield* runLive(statements.agents),
    });

    return {
      plans: rows.tasks.map((plan) => plan.id),
      agents: rows.agents.map((agent) => agent.id).toSorted(),
    };
  });

const relatedOf = (userId: string, id: string) =>
  Effect.gen(function* () {
    const statements = Option.getOrThrow(taskRelationsRead.statements({ userId, id }));

    const rows = yield* Schema.decodeUnknownEffect(TASK_RELATIONS_READ.rows)({
      tasks: yield* runLive(statements.tasks),
      agents: yield* runLive(statements.agents),
    });

    return {
      plans: rows.tasks.map((plan) => plan.id).toSorted(),
      agents: rows.agents.map((agent) => agent.id).toSorted(),
    };
  });

const searchedOf = (userId: string, query: string) =>
  Effect.gen(function* () {
    const statements = Option.getOrThrow(taskSearchRead.statements({ userId, query }));

    const rows = yield* Schema.decodeUnknownEffect(TASK_SEARCH_READ.rows)({
      tasks: yield* runLive(statements.tasks),
      agents: yield* runLive(statements.agents),
    });

    return {
      plans: rows.tasks.map((plan) => plan.id).toSorted(),
      agents: rows.agents.map((agent) => agent.id).toSorted(),
    };
  });

const settledPageOf = (userId: string, workspaceId: string, before?: SettledPageCursor) =>
  Effect.gen(function* () {
    const statements = Option.getOrThrow(
      taskPageRead.statements({
        userId,
        workspaceId,
        beforeAt: before === undefined ? "" : String(before.finishedAt),
        beforeId: before?.taskId ?? "",
      }),
    );

    const rows = yield* Schema.decodeUnknownEffect(TASK_PAGE_READ.rows)({
      tasks: yield* runLive(statements.tasks),
      agents: yield* runLive(statements.agents),
    });

    const plans = rows.tasks.toSorted(
      (a, b) =>
        (b.completedAt ?? b.updatedAt) - (a.completedAt ?? a.updatedAt) || (a.id < b.id ? 1 : -1),
    );

    return {
      plans: plans.map((plan) => plan.id),
      names: plans.map((plan) => plan.name),
      agents: rows.agents.map((agent) => agent.id).toSorted(),
      next: settledPageCursorOf(rows.tasks),
    };
  });

const personPageOf = (userId: string, workspaceId: string, personId: string) =>
  Effect.gen(function* () {
    const statements = Option.getOrThrow(
      personPageRead.statements({ userId, workspaceId, personId }),
    );

    const rows = yield* Schema.decodeUnknownEffect(PERSON_PAGE_READ.rows)({
      counts: yield* runLive(statements.counts),
      tasks: yield* runLive(statements.tasks),
      agents: yield* runLive(statements.agents),
    });

    return {
      counts: rows.counts.map(({ assigned, created, agents }) => ({ assigned, created, agents })),
      plans: rows.tasks.map((plan) => plan.id).toSorted(),
      agents: rows.agents.map((agent) => agent.id).toSorted(),
    };
  });

const worksForOf = (userId: string, workspaceId: string, personId: string) =>
  Effect.gen(function* () {
    const statements = Option.getOrThrow(
      personPageRead.statements({ userId, workspaceId, personId }),
    );

    const rows = yield* Schema.decodeUnknownEffect(PERSON_PAGE_READ.rows)({
      counts: yield* runLive(statements.counts),
      tasks: yield* runLive(statements.tasks),
      agents: yield* runLive(statements.agents),
    });

    return {
      agents: rows.counts.map(({ agents }) => agents),
      worksFor: Object.fromEntries(rows.agents.map((agent) => [agent.id, agent.worksFor])),
    };
  });

const summaryOf = ({
  workspaceId: _workspaceId,
  repository: _repository,
  repositories: _repositories,
  turnStartedAt: _turnStartedAt,
  settledAt: _settledAt,
  milestones: _milestones,
  worksFor: _worksFor,
  ...agent
}: ListedAgent) => {
  if (agent.kind === AGENT_KIND.MANAGER) return agent;
  const { readThrough: _readThrough, markedUnread: _markedUnread, ...summary } = agent;

  return summary;
};

const liveListOf = (userId: string, now: number) =>
  Effect.map(liveRowsOf(userId), (rows) => taskListOf(rows, now));

const heldTaskAgentsOf = (userId: string, taskId: string, now: number) =>
  Effect.gen(function* () {
    const agents = yield* listAgents(userId, taskId, { includeArchived: true });

    const standing = yield* standingsOf(
      agents.map((agent) => agent.conversationId),
      agents,
    );

    const names = yield* readAccountNames(agents.flatMap(summaryAccounts));

    const continuedBy = yield* continuedByOf(
      yield* memberDb(userId),
      agents.map((agent) => agent.id),
    );

    const macs = yield* devicesNamed(summaryDevices(agents));

    return agents.map((agent) =>
      agentSummary(agent, standing(agent.conversationId), now, names, continuedBy(agent.id), macs),
    );
  });

const clockAt = (now: number) =>
  Effect.map(
    Clock.Clock,
    (running): Clock.Clock => ({
      currentTimeMillisUnsafe: () => now,
      currentTimeMillis: Effect.succeed(now),
      currentTimeNanosUnsafe: () => BigInt(now) * 1_000_000n,
      currentTimeNanos: Effect.succeed(BigInt(now) * 1_000_000n),
      monotonicTimeNanosUnsafe: () => running.monotonicTimeNanosUnsafe(),
      monotonicTimeNanos: running.monotonicTimeNanos,
      sleep: (duration) => running.sleep(duration),
    }),
  );

const heldListOf = (userId: string, now: number) =>
  Effect.gen(function* () {
    const clock = yield* clockAt(now);

    return yield* Effect.provideService(heldList(userId), Clock.Clock, clock);
  });

function countedOf(plan: HeldTaskSummary): TaskSummary {
  const { agents, runsOn: _runsOn, ...rest } = plan;

  if (agents === undefined) return rest;
  const { agents: _agents, pullRequests: _pullRequests, ...counts } = agents;

  return { ...rest, agents: counts };
}

function subTasksAmong(
  tasks: readonly { readonly parentTaskId?: string; readonly status?: string }[],
): ReadonlyMap<string, { readonly finished: number; readonly total: number }> {
  const counts = new Map<string, { finished: number; total: number }>();

  for (const { parentTaskId, status } of tasks) {
    if (parentTaskId === undefined) continue;
    const count = counts.get(parentTaskId) ?? { finished: 0, total: 0 };
    count.total += 1;
    count.finished += status === TASK_STATUS.DONE || status === TASK_STATUS.CANCELED ? 1 : 0;
    counts.set(parentTaskId, count);
  }

  return counts;
}

const heldList = (userId: string) =>
  Effect.gen(function* () {
    const tasks = yield* listTasks(yield* memberDb(userId));
    const ids = tasks.map((each) => each.id);
    const followers = yield* listTasksFollowersNamed(yield* memberDb(userId), ids);
    const subTasks = subTasksAmong(tasks);

    return {
      tasks: (yield* tasksServed.read({ userId, input: {} })).tasks.map((plan) => ({
        ...countedOf(plan),
        ...(subTasks.has(plan.id) ? { subTasks: subTasks.get(plan.id) } : undefined),
        followers: (followers.get(plan.id) ?? []).map(({ userId, assignee, machines }) => ({
          userId,
          assignee,
          machines,
        })),
      })),
    };
  });

const PUBLISHED = {
  number: 42,
  title: "Fix the refresh",
  url: "https://github.com/acme/relay/pull/42",
  state: PULL_REQUEST_STATE.OPEN,
  checks: CHECK_SUMMARY.PASSING,
  additions: 12,
  deletions: 3,
  changedFiles: 2,
  queued: true,
  author: "octo-dev",
} as const;

interface RanNode {
  readonly "Subplan Name"?: string;
  readonly Alias?: string;
  readonly "Relation Name"?: string;
  readonly "Actual Loops": number;
  readonly Plans?: readonly RanNode[];
}

const nodesWithin = (node: RanNode): readonly RanNode[] => [
  node,
  ...(node.Plans ?? []).flatMap(nodesWithin),
];

const ranNodesOf = ({ sql: statement, params }: LiveStatement) =>
  Effect.gen(function* () {
    const client = yield* SqlClient.SqlClient;

    const [explained] = yield* client.unsafe<{
      readonly "QUERY PLAN": readonly { readonly Plan: RanNode }[];
    }>(`explain (analyze, format json) ${statement}`, [...params]);

    return nodesWithin(explained?.["QUERY PLAN"][0]?.Plan ?? assert.fail("nothing was explained"));
  });

it.layer(getTestDB())("the plan list's live statements", (it) => {
  it.effect(
    "deliver a pin of an agent on a plan to the member who pinned it and to no one else",
    () =>
      Effect.gen(function* () {
        const owner = yield* openUser;
        const teammate = yield* openUser;
        const outsider = yield* openUser;
        yield* openWorkspace(outsider);
        const plan = yield* startTask(owner, { name: "Teammate invitations" });
        yield* joinWorkspace(plan.workspaceId, teammate);
        const agent = yield* openAgent(owner, { taskId: plan.id }, 60_000);

        yield* pinAgentCommitted(yield* memberDb(teammate), agent.id, true, "a1");

        const pinsOf = (reader: string) =>
          Effect.map(liveRowsOf(reader), (rows) =>
            pinsIn(rows).map(({ agentId, taskId, pinPosition }) => ({
              agentId,
              taskId,
              pinPosition,
            })),
          );

        assert.deepEqual(yield* pinsOf(teammate), [
          { agentId: agent.id, taskId: plan.id, pinPosition: "a1" },
        ]);
        assert.deepEqual(yield* pinsOf(owner), []);
        assert.deepEqual(yield* pinsOf(outsider), []);
      }),
  );

  it.effect(
    "carry an agent's steps oldest first, a failed turn and the one after it among them, to a member and to no one else",
    () =>
      Effect.gen(function* () {
        const owner = yield* openUser;
        const teammate = yield* openUser;
        const outsider = yield* openUser;
        yield* openWorkspace(outsider);
        const plan = yield* startTask(owner, { name: "Teammate invitations" });
        yield* joinWorkspace(plan.workspaceId, teammate);
        const agent = yield* openAgent(owner, { taskId: plan.id }, 600_000);
        yield* turnOf(agent, TURN_STATUS.SETTLED, 500_000, { settled: true });
        yield* turnOf(agent, TURN_STATUS.FAILED, 400_000, { settled: true });
        yield* turnOf(agent, TURN_STATUS.FAILED, 300_000, { settled: true });
        yield* turnOf(agent, TURN_STATUS.RUNNING, 200_000);

        const milestonesOf = (reader: string) =>
          Effect.map(liveRowsOf(reader), ({ agents }) => agents.map((row) => row.milestones));

        expect(yield* milestonesOf(teammate)).toEqual([
          [
            { kind: AGENT_MILESTONE.STARTED, at: NOW - 600_000 },
            { kind: AGENT_MILESTONE.FAILED, at: NOW - 340_000 },
            { kind: AGENT_MILESTONE.CONTINUED, at: NOW - 300_000 },
            { kind: AGENT_MILESTONE.FAILED, at: NOW - 240_000 },
            { kind: AGENT_MILESTONE.CONTINUED, at: NOW - 200_000 },
          ],
        ]);
        expect(yield* milestonesOf(outsider)).toEqual([]);
      }),
  );

  it.effect("read turns only of the agents the reader reaches, once each for their steps", () =>
    Effect.gen(function* () {
      const reader = yield* openUser;
      const outsider = yield* openUser;
      yield* openWorkspace(outsider);
      const own = yield* startTask(reader, { name: "Teammate invitations" });
      const ownAgent = yield* openAgent(reader, { taskId: own.id }, 600_000);
      yield* turnOf(ownAgent, TURN_STATUS.FAILED, 400_000, { settled: true });

      const others = yield* Effect.forEach(
        ["Billing export", "Invoice audit", "Login page"],
        (name) =>
          Effect.gen(function* () {
            const other = yield* startTask(outsider, { name });
            const agent = yield* openAgent(outsider, { taskId: other.id }, 600_000);
            yield* turnOf(agent, TURN_STATUS.FAILED, 400_000, { settled: true });

            return other.id;
          }),
      );

      const db = yield* Database;
      yield* db
        .update(task)
        .set({ status: TASK_STATUS.DONE, updatedAt: new Date(NOW) })
        .where(inArray(task.id, [own.id, ...others]));

      const { agents } = Option.getOrThrow(
        tasksRead.statements({ userId: reader, liveSince: EVERY_TASK }),
      );

      const { outsideAgents } = inboxOutsideStatements(
        reader,
        sql`select ${task.id} from ${task}`,
        new Date(NOW + 60_000),
        true,
      );

      for (const statement of [agents, Option.getOrThrow(outsideAgents)]) {
        const rows = yield* runLive(statement);
        assert.deepEqual(
          rows.map(({ id }) => id),
          [ownAgent.id],
        );

        const ran = yield* ranNodesOf(statement);
        const turnScans = ran.filter((node) => node["Relation Name"] === "turns");
        assert.ok(turnScans.length > 0, "the plan reads turns");
        assert.deepEqual(
          turnScans.filter((node) => node["Actual Loops"] > rows.length),
          [],
        );

        const stepScans = ran
          .filter((node) => node["Subplan Name"] !== undefined)
          .map((node) => nodesWithin(node).map((inner) => inner["Relation Name"]))
          .filter((relations) => relations.includes("agent_milestone"))
          .map((relations) => relations.filter((relation) => relation === "turns"));

        assert.deepEqual(stepScans, [["turns"]]);
      }
    }),
  );

  it.effect.each([
    { name: "open, touched before the window", status: TASK_STATUS.TODO, ago: 1, stands: true },
    { name: "Done, touched at the window's edge", status: TASK_STATUS.DONE, ago: 0, stands: true },
    {
      name: "Canceled, touched before the window",
      status: TASK_STATUS.CANCELED,
      ago: 1,
      stands: false,
    },
    {
      name: "Done, before the window, pinned by the reader",
      status: TASK_STATUS.DONE,
      ago: 1,
      pin: "reader",
      stands: true,
    },
    {
      name: "Done, before the window, pinned by a teammate",
      status: TASK_STATUS.DONE,
      ago: 1,
      pin: "teammate",
      stands: false,
    },
    {
      name: "Done, before the window, its agent pinned by the reader",
      status: TASK_STATUS.DONE,
      ago: 1,
      pin: "agent",
      stands: true,
    },
  ] as const)("hold a task in the live window as the reader's rule does: $name", (row) =>
    Effect.gen(function* () {
      const db = yield* Database;
      const reader = yield* openUser;
      const teammate = yield* openUser;
      const plan = yield* startTask(reader, { name: "Teammate invitations" });
      yield* joinWorkspace(plan.workspaceId, teammate);
      const agent = yield* openAgent(reader, { taskId: plan.id }, 60_000);
      const pin = "pin" in row ? row.pin : undefined;
      yield* updateTask(reader, plan.id, { status: row.status });

      if (pin === "reader") yield* updateTask(reader, plan.id, { pinned: true });

      if (pin === "teammate") yield* updateTask(teammate, plan.id, { pinned: true });

      if (pin === "agent") yield* pinAgentCommitted(yield* memberDb(reader), agent.id, true, "a1");

      const since = NOW - 24 * 60 * 60_000;
      yield* db
        .update(task)
        .set({ updatedAt: new Date(since - row.ago) })
        .where(eq(task.id, plan.id));

      const served = (yield* liveRowsOf(reader, String(since))).tasks.some(
        ({ id }) => id === plan.id,
      );

      const whole = yield* liveRowsOf(reader);
      const held = whole.tasks.find(({ id }) => id === plan.id);
      assert.ok(held !== undefined);

      const agentPinned = pinsIn(whole).some(({ taskId }) => taskId === plan.id);

      assert.equal(served, row.stands, "the service's window");
      assert.equal(standsLive(held, agentPinned, since), row.stands, "the reader's window");
    }),
  );

  it.effect(
    "deliver the rows the held list is built from, every status, pin, archive, parent, and pull request alike, to every member and to no one else",
    () =>
      Effect.gen(function* () {
        const owner = yield* openUser;
        const teammate = yield* openUser;
        const outsider = yield* openUser;
        yield* openWorkspace(outsider);
        const plan = yield* startTask(owner, { name: "Teammate invitations" });
        const shelved = yield* startTask(owner, { name: "Billing export" });
        yield* joinWorkspace(plan.workspaceId, teammate);

        const done = yield* openAgent(owner, { taskId: plan.id }, 60 * 60_000);
        yield* turnOf(done, TURN_STATUS.SETTLED, 50 * 60_000, { settled: true });
        yield* openedPullRequest(owner, done.id, PUBLISHED);
        const stopping = yield* openAgent(teammate, { taskId: plan.id }, 30 * 60_000);

        const stoppingTurn = yield* turnOf(stopping, TURN_STATUS.RUNNING, 20 * 60_000, {
          canceled: true,
        });

        yield* openAgent(owner, { taskId: plan.id }, 60_000);
        yield* openAgent(owner, { taskId: plan.id }, STARTING_GRACE_MILLIS + 60_000);
        const messaged = yield* openAgent(owner, { taskId: plan.id }, 40 * 60_000);
        const ended = yield* turnOf(messaged, TURN_STATUS.SETTLED, 35 * 60_000, { settled: true });
        yield* lineOf(messaged, 1, "Fix the flaky test.", ended);
        yield* turnOf(messaged, TURN_STATUS.QUEUED, 1000);
        yield* lineOf(messaged, 2, "And the other one.", null);
        const archived = yield* openAgent(owner, { taskId: plan.id }, 90 * 60_000);
        yield* turnOf(archived, TURN_STATUS.FAILED, 80 * 60_000, { settled: true });
        yield* archiveAgentCommitted(yield* memberDb(owner), archived.id, true);
        const unanswered = yield* openAgent(owner, { taskId: plan.id }, 45 * 60_000);

        const answered = yield* turnOf(unanswered, TURN_STATUS.SETTLED, 44 * 60_000, {
          settled: true,
        });

        yield* lineOf(unanswered, 1, "Start the export.", answered);
        yield* lineOf(unanswered, 2, "Are you there?", null, 6 * 60_000);
        const orphaned = yield* openAgent(owner, { taskId: plan.id }, 25 * 60_000);

        const orphanedTurn = yield* turnOf(orphaned, TURN_STATUS.FAILED, 24 * 60_000, {
          settled: true,
          failure: TURN_FAILURE.SESSION_ENDED,
        });

        yield* lineOf(orphaned, 1, "Try again.", null, 60_000);
        const latest = yield* openAgent(owner, { taskId: plan.id }, 30_000);
        yield* turnOf(latest, TURN_STATUS.FAILED, 20_000, { settled: true });

        yield* openAgent(owner, { taskId: shelved.id, blank: true }, STARTING_GRACE_MILLIS * 3);

        const retried = yield* openAgent(owner, { taskId: shelved.id }, 20 * 60_000);
        yield* turnOf(retried, TURN_STATUS.FAILED, 15 * 60_000, { settled: true });
        const retry = yield* openAgent(owner, { taskId: shelved.id }, 10 * 60_000);
        yield* archiveAgentCommitted(yield* memberDb(owner), retry.id, true);
        const limited = yield* openAgent(owner, { taskId: shelved.id }, 5 * 60_000);
        yield* turnOf(limited, TURN_STATUS.FAILED, 4 * 60_000, {
          settled: true,
          failure: TURN_FAILURE.PLAN_LIMIT,
        });
        yield* updateTask(owner, plan.id, { assigneeId: teammate });
        yield* updateTask(owner, shelved.id, { pinned: true });
        yield* updateTask(owner, shelved.id, { status: TASK_STATUS.DONE });
        const runs = yield* startTask(owner, { name: "Local runs" });
        const deviceId = randomUUID();
        yield* registerDevice(owner, { id: deviceId, name: "Studio", ...DEVICE_LAYOUT });

        const local = yield* openAgent(owner, { taskId: runs.id }, 20 * 60_000, {
          runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
          machine: AGENT_MACHINE.DEVICE,
          deviceId,
        });

        const heldTurn = yield* turnOf(local, TURN_STATUS.PAUSED, 18 * 60_000, {
          deviceWaitsUntil: NOW + 60 * 60_000,
        });

        yield* openAgent(owner, { taskId: runs.id }, 15 * 60_000, {
          startedFrom: { agentId: local.id, steps: 2, totalSteps: 2 },
        });
        yield* openAgent(owner, { taskId: runs.id }, 10 * 60_000, {
          startedFrom: { agentId: local.id, messageId: randomUUID(), steps: 1, totalSteps: 2 },
        });

        const unbooted = yield* openAgent(owner, { taskId: runs.id }, 60_000);
        yield* beginAgentBoot(unbooted.id, new Date(NOW - 60_000), undefined);
        yield* failAgentBoot(unbooted.id, BOOT_FAILURE.CHECKOUT_FAILED, new Date(NOW - 30_000));

        const helper = yield* openAgent(owner, { taskId: runs.id }, 5 * 60_000, {
          startedByAgentId: local.id,
        });

        const followUp = yield* startTask(owner, {
          name: "Invite emails",
          origin: { actor: DESCRIPTION_ACTOR.AGENT, agentId: done.id },
        });

        const db = yield* Database;
        yield* db.update(task).set({ parentTaskId: plan.id }).where(eq(task.id, followUp.id));

        for (const reader of [owner, teammate, outsider]) {
          assert.deepEqual(yield* liveListOf(reader, NOW), yield* heldListOf(reader, NOW));
        }

        const byId = (agents: readonly { readonly id: string }[]) =>
          agents.toSorted((a, b) => a.id.localeCompare(b.id));

        const withoutBeat = (agent: AgentSummary): AgentSummary => {
          if (agent.mac === undefined) return agent;
          const { seenAt: _seenAt, ...mac } = agent.mac;

          return { ...agent, mac };
        };

        for (const reader of [owner, teammate]) {
          const taskAgents = taskAgentsOfLiveRows(yield* liveRowsOf(reader), NOW).map(summaryOf);
          assert.deepEqual(
            byId(taskAgents),
            byId(
              [
                ...(yield* heldTaskAgentsOf(reader, plan.id, NOW)),
                ...(yield* heldTaskAgentsOf(reader, shelved.id, NOW)),
                ...(yield* heldTaskAgentsOf(reader, runs.id, NOW)),
              ].map(withoutBeat),
            ),
          );
        }

        const helperRow = taskAgentsOfLiveRows(yield* liveRowsOf(owner), NOW).find(
          (agent) => agent.id === helper.id,
        );

        assert.equal(helperRow?.startedByAgentId, local.id);

        const localRow = taskAgentsOfLiveRows(yield* liveRowsOf(owner), NOW).find(
          (agent) => agent.id === local.id,
        );

        assert.deepEqual(
          [localRow?.turn, localRow?.mac],
          [
            {
              id: heldTurn,
              queuedAt: NOW - 18 * 60_000,
              status: TURN_STATUS.PAUSED,
              waitsUntil: NOW + 60 * 60_000,
              waitsOnDevice: true,
            },
            { name: "Studio", deviceId },
          ],
          "a turn held for an offline Mac says so, beside that Mac's name",
        );
        const read = yield* liveListOf(owner, NOW);
        const originOf = (taskId: string) => read.tasks.find((each) => each.id === taskId)?.origin;
        assert.deepEqual(
          [originOf(plan.id), originOf(followUp.id)],
          [undefined, { actor: DESCRIPTION_ACTOR.AGENT, agentId: done.id }],
        );

        const parentOf = (taskId: string) =>
          read.tasks.find((each) => each.id === taskId)?.parentTaskId;

        assert.deepEqual([parentOf(plan.id), parentOf(followUp.id)], [undefined, plan.id]);
        const agents = read.tasks.find((each) => each.id === plan.id)?.agents;
        assert.deepEqual(
          [agents?.total, agents?.working, agents?.failed, agents?.pullRequestTotal],
          [8, 2, 1, 1],
        );
        assert.equal(read.tasks.find((each) => each.id === shelved.id)?.agents?.failed, 0);
        const rows = yield* liveRowsOf(owner);
        const marked = rows.agents.flatMap((row) => agentPullRequestOf(row) ?? []);
        const [opened] = marked.filter(({ taskId }) => taskId === plan.id);
        assert.equal(opened?.pullRequest.queued, true, "a queued pull request says so");
        assert.equal(opened?.pullRequest.author, "octo-dev", "it names who opened it");
        const liveAgents = agentsOfTask(taskAgentsOfLiveRows(rows, NOW), plan.id);
        assert.deepEqual(
          [unanswered.id, orphaned.id].map(
            (id) => liveAgents.find((line) => line.id === id)?.status,
          ),
          [AGENT_STATUS.COMPLETED, AGENT_STATUS.FAILED],
          "a line no turn took moves nothing: its settled turn reads completed, and its ended session failed",
        );
        assert.deepEqual(
          [stopping.id, orphaned.id].map((id) => liveAgents.find((line) => line.id === id)?.turn),
          [
            {
              id: stoppingTurn,
              queuedAt: NOW - 20 * 60_000,
              status: TURN_STATUS.RUNNING,
              stopAsked: true,
            },
            {
              id: orphanedTurn,
              queuedAt: NOW - 24 * 60_000,
              status: TURN_STATUS.FAILED,
              failure: AGENT_FAILURE.SESSION_ENDED,
            },
          ],
          "each summary carries its newest turn as the row records it, a Stop asked and why it failed among it",
        );
        assert.deepEqual((yield* liveListOf(outsider, NOW)).tasks, []);
      }),
  );

  it.effect(
    "answer the held list with where a task runs and its newest agents, to a member and to no one else",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;
        const owner = yield* openUser;
        const teammate = yield* openUser;
        const outsider = yield* openUser;
        yield* openWorkspace(outsider);
        const plan = yield* startTask(owner, { name: "Teammate invitations" });
        yield* joinWorkspace(plan.workspaceId, teammate);
        const oldest = yield* openAgent(owner, { taskId: plan.id }, 50 * 60_000);
        yield* turnOf(oldest, TURN_STATUS.RUNNING, 49 * 60_000);
        const settledAgo = [40, 30, 20];

        const settled = yield* Effect.forEach(settledAgo, (minutes) =>
          Effect.gen(function* () {
            const agent = yield* openAgent(owner, { taskId: plan.id }, minutes * 60_000);
            yield* turnOf(agent, TURN_STATUS.SETTLED, minutes * 60_000, { settled: true });

            return agent;
          }),
        );

        const [, second, newest] = settled;
        assert.ok(second !== undefined && newest !== undefined);
        yield* openedPullRequest(owner, newest.id, PUBLISHED);
        yield* db
          .update(conversations)
          .set({
            nativeHanded: sql`jsonb_build_object(${HANDED_SWITCH_KEY.PENDING}::text, '{"choice":{"model":"openai/other","effort":"low"}}'::jsonb)`,
          })
          .where(eq(conversations.id, newest.conversationId));
        const placed = yield* startTask(owner, { name: "Studio runs" });
        const deviceId = randomUUID();
        yield* registerDevice(owner, { id: deviceId, name: "Studio", ...DEVICE_LAYOUT });
        yield* openAgent(owner, { taskId: placed.id }, 60_000, {
          machine: AGENT_MACHINE.DEVICE,
          deviceId,
        });

        const heldBy = (userId: string) =>
          Effect.gen(function* () {
            const at = yield* clockAt(NOW);

            return yield* tasksServed
              .read({ userId, input: {} })
              .pipe(Effect.provideService(Clock.Clock, at));
          });

        const { tasks } = yield* heldBy(teammate);
        const heldOf = (id: string) => tasks.find((each) => each.id === id);
        const agents = heldOf(plan.id)?.agents;

        assert.deepEqual(
          agents?.agents.map(({ id }) => id),
          [oldest.id, newest.id, second.id],
          "an agent at work leads, then the newest settled ones, three in all",
        );
        assert.equal(agents?.total, 4);
        assert.equal(
          agents?.agents[1]?.model,
          "anthropic/claude-opus-5.5",
          "a switch still pending does not move the held line",
        );
        assert.equal(agents?.pullRequests[0]?.number, PUBLISHED.number);
        assert.equal(heldOf(plan.id)?.runsOn, undefined);
        const runsOn = heldOf(placed.id)?.runsOn;
        assert.deepEqual(
          [runsOn?.machine, runsOn?.deviceId, runsOn?.device?.name, runsOn?.owner?.userId],
          [AGENT_MACHINE.DEVICE, deviceId, "Studio", owner],
        );
        assert.deepEqual(yield* heldBy(outsider), { tasks: [] });
      }),
  );

  it.effect(
    "deliver one task and its agents, by the task or one of its agents, to a member and to no one else",
    () =>
      Effect.gen(function* () {
        const owner = yield* openUser;
        const teammate = yield* openUser;
        const outsider = yield* openUser;
        yield* openWorkspace(outsider);
        const plan = yield* startTask(owner, { name: "Teammate invitations" });
        const other = yield* startTask(owner, { name: "Billing export" });
        yield* joinWorkspace(plan.workspaceId, teammate);
        const first = yield* openAgent(owner, { taskId: plan.id }, 60_000);
        const second = yield* openAgent(owner, { taskId: plan.id }, 30_000);
        yield* openAgent(owner, { taskId: other.id }, 30_000);
        const whole = { plans: [plan.id], agents: [first.id, second.id].toSorted() };

        assert.deepEqual(yield* taskRowsOf(teammate, plan.id), whole);
        assert.deepEqual(yield* taskRowsOf(teammate, second.id), whole);
        assert.deepEqual(yield* taskRowsOf(outsider, plan.id), { plans: [], agents: [] });

        const web = { repository: "acme/web", headBranch: "invite-page" };
        yield* recordAgentRepositoryHead(owner, first.id, web.repository, web.headBranch);
        yield* recordAgentPullRequests(yield* memberDb(owner), first.id, [
          { ...web, pullRequest: PUBLISHED, failedChecks: [] },
        ]);

        yield* Database.use((db) =>
          db.update(agentTable).set({ cwd: "/workspace" }).where(eq(agentTable.id, first.id)),
        );

        const listed = (yield* liveRowsOf(teammate)).agents.find(({ id }) => id === first.id);
        assert.equal(listed?.repository, "acme/relay");
        assert.equal(listed?.cwd, "/workspace");
        assert.deepEqual(listed?.repositories, [
          { repository: "acme/relay", baseBranch: null, headBranch: null },
          { ...web, baseBranch: null },
        ]);
        assert.deepEqual(listed?.pullRequests, [{ ...PUBLISHED, repository: web.repository }]);
        assert.deepEqual(yield* taskRowsOf(outsider, first.id), { plans: [], agents: [] });
      }),
  );

  it.effect(
    "deliver a task's sub-tasks, parent, and blocks with their agents, to a member and to no one else",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;
        const owner = yield* openUser;
        const teammate = yield* openUser;
        const outsider = yield* openUser;
        yield* openWorkspace(outsider);
        const plan = yield* startTask(owner, { name: "Teammate invitations" });
        const parent = yield* startTask(owner, { name: "Onboarding" });
        const child = yield* startTask(owner, { name: "Invitation emails" });
        const blocker = yield* startTask(owner, { name: "Invitation links" });
        const blocked = yield* startTask(owner, { name: "Seat billing" });
        yield* startTask(owner, { name: "Billing export" });
        yield* joinWorkspace(plan.workspaceId, teammate);
        yield* db.update(task).set({ parentTaskId: parent.id }).where(eq(task.id, plan.id));
        yield* db.update(task).set({ parentTaskId: plan.id }).where(eq(task.id, child.id));
        yield* addTaskBlock(yield* memberDb(owner), {
          blockerTaskId: blocker.id,
          blockedTaskId: plan.id,
        });
        yield* addTaskBlock(yield* memberDb(owner), {
          blockerTaskId: plan.id,
          blockedTaskId: blocked.id,
        });
        const agent = yield* openAgent(owner, { taskId: child.id }, 30_000);
        yield* openAgent(owner, { taskId: plan.id }, 30_000);

        assert.deepEqual(yield* relatedOf(teammate, plan.id), {
          plans: [parent.id, child.id, blocker.id, blocked.id].toSorted(),
          agents: [agent.id],
        });
        assert.deepEqual(yield* relatedOf(outsider, plan.id), { plans: [], agents: [] });
      }),
  );

  it.effect(
    "find a task by every word of its name or by its key, with its agents, for a member and no one else",
    () =>
      Effect.gen(function* () {
        const owner = yield* openUser;
        const teammate = yield* openUser;
        const outsider = yield* openUser;
        yield* openWorkspace(outsider);
        const plan = yield* startTask(owner, { name: "Teammate invitations" });
        const other = yield* startTask(owner, { name: "Billing export" });
        yield* joinWorkspace(plan.workspaceId, teammate);
        const agent = yield* openAgent(owner, { taskId: plan.id }, 60_000);
        yield* openAgent(owner, { taskId: other.id }, 30_000);
        const found = { plans: [plan.id], agents: [agent.id] };
        const db = yield* Database;

        const [numbered] = yield* db
          .select({ number: task.number })
          .from(task)
          .where(eq(task.id, plan.id));

        assert.deepEqual(yield* searchedOf(teammate, "INVITATIONS team"), found);
        assert.deepEqual(yield* searchedOf(teammate, `ACME-${numbered?.number}`), found);
        assert.deepEqual(yield* searchedOf(teammate, "invitations billing"), {
          plans: [],
          agents: [],
        });
        assert.deepEqual(yield* searchedOf(outsider, "invitations"), { plans: [], agents: [] });
      }),
  );

  it.effect("find a task by its key first, among no more name matches than the search's cap", () =>
    Effect.gen(function* () {
      const db = yield* Database;
      const owner = yield* openUser;
      const keyed = yield* startTask(owner, { name: "Billing export" });

      const [numbered] = yield* db
        .select({ number: task.number })
        .from(task)
        .where(eq(task.id, keyed.id));

      const key = `ACME-${numbered?.number}`;

      for (let index = 0; index <= TASK_SEARCH_LIMIT; index += 1) {
        yield* startTask(owner, { name: `Follow up ${key} ${index}` });
      }

      const { plans } = yield* searchedOf(owner, key);

      expect(plans).toHaveLength(TASK_SEARCH_LIMIT);
      expect(plans).toContain(keyed.id);
    }),
  );

  it.effect(
    "page a workspace's settled tasks, newest finished first, past the cursor, to a member and to no one else",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;
        const owner = yield* openUser;
        const teammate = yield* openUser;
        const outsider = yield* openUser;
        yield* openWorkspace(outsider);
        const open = yield* startTask(owner, { name: "Teammate invitations" });
        const elsewhere = yield* startTask(outsider, { name: "Billing export" });
        const { workspaceId } = open;
        yield* joinWorkspace(workspaceId, teammate);

        const finished = Array.from({ length: SETTLED_PAGE_SIZE + 2 }, (_, index) => ({
          id: randomUUID(),
          at: new Date(NOW - (Math.min(index, SETTLED_PAGE_SIZE) + 1) * 60_000),
          index,
        }));

        yield* db.insert(task).values(
          finished.map(({ id, at, index }) => ({
            id,
            organizationId: workspaceId,
            userId: owner,
            name: `Shipped ${index}`,
            number: 1000 + index,
            description: "",
            status: index % 2 === 0 ? TASK_STATUS.DONE : TASK_STATUS.CANCELED,
            completedAt: index === SETTLED_PAGE_SIZE - 1 ? null : at,
            updatedAt: at,
          })),
        );

        yield* db
          .update(task)
          .set({ status: TASK_STATUS.DONE, completedAt: new Date(NOW) })
          .where(eq(task.id, elsewhere.id));

        const first = finished[0]?.id ?? "";
        const agent = yield* openAgent(owner, { taskId: first }, 30_000);
        const tied = finished.slice(SETTLED_PAGE_SIZE).toSorted((a, b) => (a.id < b.id ? 1 : -1));
        const order = [...finished.slice(0, SETTLED_PAGE_SIZE), ...tied].map(({ id }) => id);

        const page = yield* settledPageOf(teammate, workspaceId);
        assert.deepEqual(page.plans, order.slice(0, SETTLED_PAGE_SIZE));
        assert.deepEqual(page.agents, [agent.id]);
        const unkept = finished[SETTLED_PAGE_SIZE - 1];
        assert.deepEqual(page.next, { finishedAt: unkept?.at.getTime(), taskId: unkept?.id });

        yield* updateTask(owner, first, { status: TASK_STATUS.TODO });
        yield* updateTask(owner, order[SETTLED_PAGE_SIZE] ?? "", { name: "Shipped, renamed" });
        const next = yield* settledPageOf(teammate, workspaceId, page.next);
        assert.deepEqual(next.plans, order.slice(SETTLED_PAGE_SIZE));
        assert.deepEqual(next.names[0], "Shipped, renamed");
        assert.deepEqual(next.agents, []);
        assert.equal(next.next, undefined);

        const none = { plans: [], names: [], agents: [], next: undefined };
        assert.deepEqual(yield* settledPageOf(outsider, workspaceId), none);
        assert.deepEqual(yield* settledPageOf(outsider, workspaceId, page.next), none);
      }),
  );
  it.effect(
    "count a task's direct children the reader reaches, the finished apart, and send both parents of a child moved between them past a sync id to a member and no one else",
    () =>
      Effect.gen(function* () {
        const owner = yield* openUser;
        const teammate = yield* openUser;
        const outsider = yield* openUser;
        yield* openWorkspace(outsider);
        const parent = yield* startTask(owner, { name: "Teammate invitations" });
        const other = yield* startTask(owner, { name: "Billing export" });
        yield* joinWorkspace(parent.workspaceId, teammate);
        const shipped = yield* startTask(owner, { name: "Invitation emails" });
        const working = yield* startTask(owner, { name: "Invitation links" });
        const hidden = yield* startTask(owner, { name: "Invitation audit" });
        const grandchild = yield* startTask(owner, { name: "Link expiry" });
        const db = yield* Database;

        for (const child of [shipped, working, hidden]) {
          yield* db.update(task).set({ parentTaskId: parent.id }).where(eq(task.id, child.id));
        }

        yield* db.update(task).set({ parentTaskId: working.id }).where(eq(task.id, grandchild.id));
        yield* updateTask(owner, shipped.id, { status: TASK_STATUS.DONE });
        yield* db
          .update(task)
          .set({ githubAccess: GITHUB_ACCESS.TOKEN, repository: "acme/side" })
          .where(eq(task.id, hidden.id));

        const countsOf = (reader: string) =>
          Effect.map(liveListOf(reader, NOW), (list) =>
            [parent, working, other].map(
              ({ id }) => list.tasks.find((task) => task.id === id)?.subTasks,
            ),
          );

        assert.deepEqual(yield* countsOf(owner), [
          { finished: 1, total: 3 },
          { finished: 0, total: 1 },
          undefined,
        ]);
        assert.deepEqual(yield* countsOf(teammate), [
          { finished: 1, total: 2 },
          { finished: 0, total: 1 },
          undefined,
        ]);
        assert.deepEqual(yield* countsOf(outsider), [undefined, undefined, undefined]);

        yield* db.update(task).set({ parentTaskId: other.id }).where(eq(task.id, shipped.id));

        const moved: SyncMoved = {
          keys: (table) => (table === taskSync ? [shipped.id] : []),
          topics: (table, kind) =>
            table === taskSync && kind === TOPIC.TASK_PARENT ? [parent.id, other.id] : [],
          named: () => [],
        };

        const { delta } = tasksRead;
        assert.ok(delta !== undefined, "the list answers deltas");

        const statements = Option.getOrThrow(
          delta.statements({ userId: teammate, liveSince: EVERY_TASK }, moved),
        );

        const rows = yield* Schema.decodeUnknownEffect(
          Schema.Array(TASK_LIST_READ.parts.tasks.row),
        )(yield* runLive(statements.tasks));

        assert.deepEqual(
          rows
            .map(({ id, subTaskCount, finishedSubTaskCount }) => ({
              id,
              subTaskCount,
              finishedSubTaskCount,
            }))
            .toSorted((a, b) => a.id.localeCompare(b.id)),
          [
            { id: parent.id, subTaskCount: 1, finishedSubTaskCount: 0 },
            { id: other.id, subTaskCount: 1, finishedSubTaskCount: 1 },
            { id: shipped.id, subTaskCount: 0, finishedSubTaskCount: 0 },
          ].toSorted((a, b) => a.id.localeCompare(b.id)),
          "the child and both its parents are sent, each counted anew",
        );
      }),
  );

  it.effect("count sub-tasks and read followers only on the tasks the reader reaches", () =>
    Effect.gen(function* () {
      const reader = yield* openUser;
      const outsider = yield* openUser;
      yield* openWorkspace(outsider);
      const own = yield* startTask(reader, { name: "Teammate invitations" });
      yield* Effect.forEach(["Billing export", "Invoice audit", "Login page"], (name) =>
        startTask(outsider, { name }),
      );

      const statement = Option.getOrThrow(tasksStatement(memberQueries(reader), reader));
      const rows = yield* runLive(statement);
      assert.deepEqual(
        rows.map(({ id }) => id),
        [own.id],
      );

      const perTask = (yield* ranNodesOf(statement)).filter(
        (node) => node.Alias === "sub_task" || node["Relation Name"] === "follower",
      );

      assert.ok(perTask.length > 0, "the plan reads sub-tasks and followers");
      assert.deepEqual(
        perTask.filter((node) => node["Actual Loops"] > rows.length),
        [],
      );
    }),
  );

  it.effect(
    "send past a sync id the moved agents the whole list holds, by agent, chat, task, or pin, and to no one who reads none of them",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;
        const owner = yield* openUser;
        const teammate = yield* openUser;
        const outsider = yield* openUser;
        yield* openWorkspace(outsider);
        const open = yield* startTask(owner, { name: "Teammate invitations" });
        yield* joinWorkspace(open.workspaceId, teammate);
        const past = yield* startTask(owner, { name: "Billing export" });
        const manager = yield* openPrivateManager(owner, open.workspaceId);
        const hidden = yield* openPrivateTask(owner, open.workspaceId, manager.id, "Invoice audit");
        const working = yield* openAgent(owner, { taskId: open.id }, 40_000);
        const beside = yield* openAgent(owner, { taskId: open.id }, 30_000);
        const settled = yield* openAgent(owner, { taskId: past.id }, 20_000);
        const secret = yield* openAgent(owner, { taskId: hidden.id }, 10_000);
        yield* db
          .update(task)
          .set({ status: TASK_STATUS.DONE, updatedAt: new Date(NOW - 60_000) })
          .where(eq(task.id, past.id));

        const all = [working, beside, settled, secret, manager];
        const since = String(NOW);

        const ways = {
          agent: {
            keys: (table) => (table === agentSync ? all.map(({ id }) => id) : []),
            topics: () => [],
            named: () => [],
          },
          chat: {
            keys: () => [],
            topics: (_table, kind) =>
              kind === TOPIC.CONVERSATION ? all.map(({ conversationId }) => conversationId) : [],
            named: () => [],
          },
          task: {
            keys: (table) => (table === taskSync ? [open.id, past.id, hidden.id] : []),
            topics: () => [],
            named: () => [],
          },
          pin: {
            keys: (table) => (table === userPinSync ? [working.id] : []),
            topics: () => [],
            named: () => [],
          },
        } satisfies Record<string, SyncMoved>;

        const { delta } = tasksRead;
        assert.ok(delta !== undefined, "the list answers deltas");

        const sentTo = (userId: string, moved: SyncMoved) =>
          Effect.gen(function* () {
            const statements = Option.getOrThrow(
              delta.statements({ userId, liveSince: since }, moved),
            );

            const rows = yield* Schema.decodeUnknownEffect(
              Schema.Array(TASK_LIST_READ.parts.agents.row),
            )(yield* runLive(statements.agents));

            return rows.map(({ id }) => id).toSorted();
          });

        const planned = yield* planOf(
          Option.getOrThrow(delta.statements({ userId: owner, liveSince: since }, ways.agent))
            .agents.sql,
        );

        expect(planned, "a moved agent is looked up by its key").toMatch(
          /Index Scan using agent_pkey on agent\b.*\n\s+Index Cond: \(id = ANY \(\(InitPlan/,
        );
        expect(planned, "a moved agent never reads through its chat's messages").not.toMatch(
          /(?<!using messages_pkey) on messages\b/,
        );

        const idsOf = (...agents: readonly { readonly id: string }[]) =>
          agents.map(({ id }) => id).toSorted();

        const expected = {
          [owner]: {
            agent: idsOf(working, beside, secret, manager),
            chat: idsOf(working, beside, secret, manager),
            task: idsOf(working, beside, secret),
            pin: idsOf(working, beside),
          },
          [teammate]: {
            agent: idsOf(working, beside),
            chat: idsOf(working, beside),
            task: idsOf(working, beside),
            pin: idsOf(working, beside),
          },
          [outsider]: { agent: [], chat: [], task: [], pin: [] },
        };

        for (const [reader, sent] of Object.entries(expected)) {
          const held = (yield* liveRowsOf(reader, since)).agents.map(({ id }) => id);
          assert.deepEqual(held.toSorted(), sent.agent, "the whole list holds the same agents");
          assert.deepEqual(
            yield* Effect.all(EffectRecord.map(ways, (moved) => sentTo(reader, moved))),
            sent,
          );
        }
      }),
  );

  it.effect("send a task again to the member who marked it unread, and to no one else", () =>
    Effect.gen(function* () {
      const owner = yield* openUser;
      const teammate = yield* openUser;
      const marked = yield* startTask(owner, { name: "Release notes" });
      yield* joinWorkspace(marked.workspaceId, teammate);
      yield* startTask(owner, { name: "Billing export" });

      const { settled: past } = yield* syncStanding();
      yield* updateTask(teammate, marked.id, { readMark: READ_MARK.UNREAD });
      const { settled } = yield* syncStanding();

      const { delta } = tasksRead;
      assert.ok(delta !== undefined, "the list answers deltas");

      const sentTo = (userId: string) =>
        Effect.gen(function* () {
          const window = yield* readSyncWindow({
            past,
            settled,
            tables: TASK_LIST_TABLES.map(({ name }) => name),
            anyTopic: [],
            topics: yield* taskListTopics(userId),
          });

          const statements = Option.getOrThrow(
            delta.statements({ userId, liveSince: EVERY_TASK }, syncMovedOf(window.rows)),
          );

          const rows = yield* Schema.decodeUnknownEffect(
            Schema.Array(TASK_LIST_READ.parts.tasks.row),
          )(yield* runLive(statements.tasks));

          return rows.map(({ id, markedUnread }) => ({ id, markedUnread }));
        });

      assert.deepEqual(yield* sentTo(teammate), [{ id: marked.id, markedUnread: true }]);
      assert.deepEqual(yield* sentTo(owner), []);

      const owners = (yield* liveRowsOf(owner)).tasks.find(({ id }) => id === marked.id);
      assert.equal(owners?.markedUnread, false);
    }),
  );

  it.effect("carry a Manager's notice only to the member it is for", () =>
    Effect.gen(function* () {
      const owner = yield* openUser;
      const teammate = yield* openUser;
      const { workspaceId } = yield* startTask(owner, { name: "Release notes" });
      yield* joinWorkspace(workspaceId, teammate);
      const manager = yield* openManagerAgent(owner, workspaceId);

      const notice = { messageId: "m1", to: teammate, text: "Shipped.", at: 1, needsYou: false };
      yield* stampManagerNotice(manager.id, notice);

      const noticeFor = (userId: string) =>
        Effect.map(
          liveRowsOf(userId),
          (rows) => taskAgentsOfLiveRows(rows, NOW).find(({ id }) => id === manager.id)?.notice,
        );

      expect(yield* noticeFor(teammate)).toEqual(notice);
      expect(yield* noticeFor(owner)).toBeUndefined();
    }),
  );

  it.effect(
    "mark a private Manager and a Chief of Staff as private, and no Manager open to everyone",
    () =>
      Effect.gen(function* () {
        const owner = yield* openUser;
        const { workspaceId } = yield* startTask(owner, { name: "Release notes" });
        const open = yield* openManagerAgent(owner, workspaceId);
        const closed = yield* openPrivateManager(owner, workspaceId);
        const chief = yield* openChiefOfStaff(owner, workspaceId);

        const listed = taskAgentsOfLiveRows(yield* liveRowsOf(owner), NOW);
        const live = new Map(listed.map(({ id, isPrivate }) => [id, isPrivate]));

        expect(live.get(closed.id)).toBe(true);
        expect(live.get(chief.id)).toBe(true);
        expect(live.has(open.id)).toBe(true);
        expect(live.get(open.id)).toBeUndefined();
      }),
  );

  it.effect(
    "name a task's Manager as the held list does, to no teammate who does not see it, and send its tasks again past a sync id once the Manager is renamed",
    () =>
      Effect.gen(function* () {
        const owner = yield* openUser;
        const teammate = yield* openUser;
        const managed = yield* startTask(owner, { name: "Release notes" });
        yield* joinWorkspace(managed.workspaceId, teammate);
        yield* startTask(owner, { name: "Billing export" });
        const manager = yield* openManagerAgent(owner, managed.workspaceId);
        yield* updateTask(owner, managed.id, { managerAgentId: manager.id });

        const managerOf = (list: {
          readonly tasks: readonly Pick<TaskSummary, "id" | "manager">[];
        }) => list.tasks.find(({ id }) => id === managed.id)?.manager;

        assert.deepEqual(managerOf(yield* liveListOf(owner, NOW)), {
          agentId: manager.id,
          name: manager.model,
          face: manager.face,
        });
        assert.deepEqual(
          managerOf(yield* liveListOf(owner, NOW)),
          managerOf(yield* heldListOf(owner, NOW)),
        );

        yield* renameAgentCommitted(yield* memberDb(owner), manager.id, "Release Manager");

        const moved: SyncMoved = {
          keys: (table) => (table === agentSync ? [manager.id] : []),
          topics: () => [],
          named: () => [],
        };

        const { delta } = tasksRead;
        assert.ok(delta !== undefined, "the list answers deltas");

        const statements = Option.getOrThrow(
          delta.statements({ userId: owner, liveSince: EVERY_TASK }, moved),
        );

        const rows = yield* Schema.decodeUnknownEffect(
          Schema.Array(TASK_LIST_READ.parts.tasks.row),
        )(yield* runLive(statements.tasks));

        assert.deepEqual(
          rows.map(({ id, managerName }) => ({ id, managerName })),
          [{ id: managed.id, managerName: "Release Manager" }],
          "the task under the renamed Manager is sent again, and no other",
        );

        const db = yield* Database;
        yield* db
          .update(agentTable)
          .set({ githubAccess: GITHUB_ACCESS.TOKEN, repository: "acme/private" })
          .where(eq(agentTable.id, manager.id));

        const teammates = yield* liveRowsOf(teammate);
        const row = teammates.tasks.find(({ id }) => id === managed.id);
        assert.deepEqual(
          [row?.managerAgentId, row?.managerName, row?.managerFace],
          [null, null, null],
        );
        assert.equal(managerOf(yield* liveListOf(owner, NOW))?.agentId, manager.id);
      }),
  );

  it.effect(
    "carry a Manager's personal name to its workspace's members alone, and none once it is cleared",
    () =>
      Effect.gen(function* () {
        const owner = yield* openUser;
        const teammate = yield* openUser;
        const stranger = yield* openUser;
        const plan = yield* startTask(owner, { name: "Release notes" });
        yield* joinWorkspace(plan.workspaceId, teammate);
        yield* startTask(stranger, { name: "Billing export" });
        const manager = yield* openManagerAgent(owner, plan.workspaceId);
        const db = yield* memberDb(owner);

        const named = (personalName: string | null) =>
          updateManagerPersonalNameCommitted({ db, agentId: manager.id, personalName });

        const seenBy = (userId: string) =>
          Effect.map(liveRowsOf(userId), ({ agents }) =>
            agents
              .filter(({ id }) => id === manager.id)
              .map((row) => [row.personalName, listedAgentOf(row, false, undefined).personalName]),
          );

        yield* named("Ada");
        assert.deepEqual(yield* seenBy(owner), [["Ada", "Ada"]]);
        assert.deepEqual(yield* seenBy(teammate), [["Ada", "Ada"]]);
        assert.deepEqual(yield* seenBy(stranger), []);

        yield* named(null);
        assert.deepEqual(yield* seenBy(owner), [[null, undefined]]);
      }),
  );

  it.effect(
    "carry a manager's background to its workspace's members alone, none once it is cleared, and a kind this build does not know as none",
    () =>
      Effect.gen(function* () {
        const owner = yield* openUser;
        const teammate = yield* openUser;
        const stranger = yield* openUser;
        const plan = yield* startTask(owner, { name: "Release notes" });
        yield* joinWorkspace(plan.workspaceId, teammate);
        yield* startTask(stranger, { name: "Billing export" });
        const manager = yield* openManagerAgent(owner, plan.workspaceId);
        const db = yield* memberDb(owner);
        const wash = { kind: MANAGER_BACKGROUND_KIND.WASH };

        const drawn = (background: ManagerBackground | null) =>
          updateManagerBackgroundCommitted({ db, agentId: manager.id, background });

        const seenBy = (userId: string) =>
          Effect.map(liveRowsOf(userId), ({ agents }) =>
            agents
              .filter(({ id }) => id === manager.id)
              .map((row) => listedAgentOf(row, false, undefined).background),
          );

        yield* drawn(wash);
        assert.deepEqual(yield* seenBy(owner), [wash]);
        assert.deepEqual(yield* seenBy(teammate), [wash]);
        assert.deepEqual(yield* seenBy(stranger), []);

        yield* drawn(null);
        assert.deepEqual(yield* seenBy(owner), [undefined]);

        const store = yield* Database;
        yield* store
          .update(agentTable)
          .set({ background: sql`'{"kind":"later"}'::jsonb` })
          .where(eq(agentTable.id, manager.id));
        assert.deepEqual(yield* seenBy(owner), [undefined]);
      }),
  );

  it.effect(
    "carry the chat message a task or agent came from, and the thread it was a reply in, to whoever can read that chat, reading a way of naming it no build knows as inferred",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;
        const owner = yield* openUser;
        const teammate = yield* openUser;
        const plan = yield* startTask(owner, { name: "Teammate invitations" });
        const other = yield* startTask(owner, { name: "Billing export" });
        const slackDirect = yield* startTask(owner, { name: "Slack direct request" });
        const slackAsk = yield* startTask(owner, { name: "Slack ask reply" });
        yield* joinWorkspace(plan.workspaceId, teammate);
        const agent = yield* openAgent(owner, { taskId: plan.id }, 30_000);
        const chief = yield* openChiefOfStaff(owner, plan.workspaceId);
        const manager = chief.id;
        const named = { agentId: manager, chatId: "a1a1a1a1", how: FROM_MESSAGE_HOW.NAMED };

        const [slackLine] = yield* db
          .insert(messages)
          .values({
            userId: owner,
            conversationId: chief.conversationId,
            seq: 1,
            clientId: randomUUID(),
            role: MESSAGE_ROLE.USER,
            parts: [{ type: "text", text: "Please triage this." }],
            metadata: {
              channel: MESSAGE_CHANNEL.SLACK,
              words: "Please triage this.",
              by: "Hunter",
              by_avatar: "https://slack.example/hunter.png",
            },
            placedAt: new Date(NOW),
            finishedAt: new Date(NOW),
          })
          .returning({ id: messages.id });

        const slackLineId = slackLine?.id ?? assert.fail("slack line was not inserted");

        const chatLine = (
          chatId: string,
          threadRoot: string | null,
          extra: Partial<typeof inboxMessage.$inferInsert> = {},
        ) => ({
          agentId: manager,
          chatId,
          author: INBOX_MESSAGE_AUTHOR.MEMBER,
          authorName: "Ada",
          text: "Ship the invitations.",
          threadRoot,
          clientKey: randomUUID(),
          createdAt: new Date(NOW),
          ...extra,
        });

        yield* db.insert(inboxMessage).values(chatLine("a1a1a1a1", null, { userId: owner }));
        yield* db.insert(inboxMessage).values(chatLine("b2b2b2b2", "a1a1a1a1"));
        yield* db.insert(inboxMessage).values(
          chatLine("c3c3c3c3", null, {
            authorName: "Hunter",
            lineId: slackLineId,
          }),
        );
        yield* db.insert(inboxMessage).values(
          chatLine("d4d4d4d4", null, {
            userId: owner,
            slackAuthor: { name: "Maya" },
          }),
        );
        yield* db.update(task).set({ fromMessage: named }).where(eq(task.id, plan.id));
        yield* db
          .update(task)
          .set({
            fromMessage: { agentId: manager, chatId: "c3c3c3c3", how: FROM_MESSAGE_HOW.ONLY },
          })
          .where(eq(task.id, slackDirect.id));
        yield* db
          .update(task)
          .set({
            fromMessage: {
              agentId: manager,
              chatId: "d4d4d4d4",
              how: FROM_MESSAGE_HOW.ONLY,
              requesterUserId: owner,
            },
          })
          .where(eq(task.id, slackAsk.id));
        yield* db
          .update(agentTable)
          .set({
            fromMessage: sql`${JSON.stringify({ agentId: manager, chatId: "b2b2b2b2", how: "quoted" })}::jsonb`,
          })
          .where(eq(agentTable.id, agent.id));

        const fromMessagesOf = (reader: string) =>
          Effect.map(liveRowsOf(reader), (rows) => {
            const tasks = taskListOf(rows, NOW).tasks;
            const listed = taskAgentsOfLiveRows(rows, NOW).find(({ id }) => id === agent.id);

            return {
              plan: tasks.find(({ id }) => id === plan.id)?.fromMessage,
              other: Object.hasOwn(tasks.find(({ id }) => id === other.id) ?? {}, "fromMessage"),
              slackDirect: tasks.find(({ id }) => id === slackDirect.id)?.fromMessage,
              slackAsk: tasks.find(({ id }) => id === slackAsk.id)?.fromMessage,
              agent: listed?.fromMessage,
              seen: listed !== undefined,
            };
          });

        expect(yield* fromMessagesOf(owner)).toEqual({
          plan: { ...named, requesterUserId: owner },
          other: false,
          slackDirect: {
            agentId: manager,
            chatId: "c3c3c3c3",
            how: FROM_MESSAGE_HOW.ONLY,
            slackAuthor: { name: "Hunter", picture: "https://slack.example/hunter.png" },
          },
          slackAsk: {
            agentId: manager,
            chatId: "d4d4d4d4",
            how: FROM_MESSAGE_HOW.ONLY,
            slackAuthor: { name: "Maya" },
          },
          agent: {
            agentId: manager,
            chatId: "b2b2b2b2",
            how: FROM_MESSAGE_HOW.INFERRED,
            threadRoot: "a1a1a1a1",
          },
          seen: true,
        });
        expect(yield* fromMessagesOf(teammate)).toEqual({
          plan: undefined,
          other: false,
          slackDirect: undefined,
          slackAsk: undefined,
          agent: undefined,
          seen: true,
        });
      }),
  );

  it.effect(
    "carry the automation run a task or agent first came from to whoever can open the automation, and to no one else",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;
        const owner = yield* openUser;
        const teammate = yield* openUser;
        const outsider = yield* openUser;
        yield* openWorkspace(outsider);
        const plan = yield* startTask(owner, { name: "Fix the crash" });
        const { workspaceId } = plan;
        yield* joinWorkspace(workspaceId, teammate);
        const manager = yield* openManagerAgent(owner, workspaceId);
        const agent = yield* openAgent(owner, { taskId: plan.id }, 30_000);
        const asked = yield* openAgent(owner, { taskId: plan.id }, 20_000);

        const made = Option.getOrThrow(
          yield* createAutomation(yield* memberDb(owner), {
            organizationId: workspaceId,
            repositories: ["acme/relay"],
            name: "Crash alerts",
            trigger: { kind: AUTOMATION_TRIGGER.SCHEDULE, cron: "0 2 * * *", timezone: "UTC" },
            action: { kind: AUTOMATION_ACTION.AGENT, prompt: "Fix the crash." },
            guards: AUTOMATION_DEFAULT_GUARDS,
            nextRunAt: null,
            webhookSecretHash: null,
            scope: AUTOMATION_SCOPE.WORKSPACE,
          }),
        );

        const run = Option.getOrThrow(
          yield* recordAutomationRun(made, {
            dedupeKey: randomUUID(),
            firing: { kind: AUTOMATION_FIRING.SCHEDULE, dueAt: NOW },
            firedAt: new Date(NOW),
          }),
        );

        const byRun = yield* recordOrigin({
          source: { kind: ORIGIN_KIND.AUTOMATION_RUN, runId: run.id },
          requesterUserId: null,
        });

        yield* takeChatLine(manager, { member: owner, chatId: "f7f7f7f7", turnId: null });

        const byMessage = yield* recordOrigin({
          source: { kind: ORIGIN_KIND.MEMBER_MESSAGE, managerId: manager.id, chatId: "f7f7f7f7" },
          requesterUserId: owner,
        });

        const inherited = (originId: string) => ({ originId, how: ORIGIN_LINK_HOW.INHERITED });

        yield* linkOrigins({ kind: ORIGIN_SUBJECT.TASK, taskId: plan.id }, [inherited(byRun)]);
        yield* linkOrigins({ kind: ORIGIN_SUBJECT.AGENT, agentId: agent.id }, [
          inherited(byRun),
          inherited(byMessage),
        ]);
        yield* linkOrigins({ kind: ORIGIN_SUBJECT.AGENT, agentId: asked.id }, [
          inherited(byMessage),
          inherited(byRun),
        ]);

        const runsOf = (reader: string) =>
          Effect.map(liveRowsOf(reader), (rows) => ({
            plan: taskListOf(rows, NOW).tasks.find(({ id }) => id === plan.id)?.originRun,
            agents: Object.fromEntries(
              rows.agents
                .filter(({ taskId }) => taskId === plan.id)
                .map((row) => [row.id, listedAgentOf(row, false, undefined).originRun]),
            ),
          }));

        const originRun = {
          runId: run.id,
          automationId: made.id,
          name: "Crash alerts",
          firedAt: NOW,
        };

        const shown = { plan: originRun, agents: { [agent.id]: originRun, [asked.id]: undefined } };

        expect(yield* runsOf(owner)).toEqual(shown);
        expect(yield* runsOf(teammate)).toEqual(shown);
        expect(yield* runsOf(outsider)).toEqual({ plan: undefined, agents: {} });

        const closed = yield* openPrivateManager(owner, workspaceId);
        yield* db
          .update(automation)
          .set({ privateManagerId: closed.id })
          .where(eq(automation.id, made.id));

        expect(yield* runsOf(owner)).toEqual(shown);
        expect(yield* runsOf(teammate)).toEqual({
          plan: undefined,
          agents: { [agent.id]: undefined, [asked.id]: undefined },
        });
      }),
  );

  it.effect("name the run that owns an agent on no task as the held summary does", () =>
    Effect.gen(function* () {
      const owner = yield* openUser;
      const workspaceId = yield* openWorkspace(owner);

      const automation = Option.getOrThrow(
        yield* createAutomation(yield* memberDb(owner), {
          organizationId: workspaceId,
          repositories: ["acme/relay"],
          name: "Nightly triage",
          trigger: { kind: AUTOMATION_TRIGGER.SCHEDULE, cron: "0 2 * * *", timezone: "UTC" },
          action: { kind: AUTOMATION_ACTION.AGENT, prompt: "Triage the new issues." },
          guards: AUTOMATION_DEFAULT_GUARDS,
          nextRunAt: null,
          webhookSecretHash: null,
          scope: AUTOMATION_SCOPE.WORKSPACE,
        }),
      );

      const run = Option.getOrThrow(
        yield* recordAutomationRun(automation, {
          dedupeKey: randomUUID(),
          firing: { kind: AUTOMATION_FIRING.SCHEDULE, dueAt: NOW },
          firedAt: new Date(NOW),
        }),
      );

      const { agent } = Option.getOrThrow(
        yield* createAgent(owner, {
          taskId: null,
          workspaceId,
          idempotencyKey: randomUUID(),
          model: "anthropic/claude-opus-5.5",
          effort: "high",
          repository: "acme/relay",
          descriptionSnapshot: null,
          prompt: "Triage the new issues.",
          runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
          automationRunId: run.id,
        }),
      );

      const row = (yield* liveRowsOf(owner)).agents.find(({ id }) => id === agent.id);
      assert.ok(row !== undefined, "the live list carries the agent");
      const expected = { kind: AGENT_OWNER.RUN, automationId: automation.id, runId: run.id };

      assert.deepEqual(listedAgentOf(row, true, undefined).owner, expected);
      assert.deepEqual((yield* heldSummaryOf(yield* memberDb(owner), agent)).owner, expected);
    }),
  );

  it.effect(
    "count a person's tasks and agents and page the newest of them, to a member and to no one else",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;
        const owner = yield* openUser;
        const person = yield* openUser;
        const reader = yield* openUser;
        const outsider = yield* openUser;
        yield* openWorkspace(outsider);
        const unrelated = yield* startTask(owner, { name: "Teammate invitations" });
        const { workspaceId } = unrelated;
        yield* joinWorkspace(workspaceId, person);
        yield* joinWorkspace(workspaceId, reader);

        const row = (
          name: string,
          minutes: number,
          made: { readonly by: string; readonly to: string | null },
        ) => ({
          id: randomUUID(),
          organizationId: workspaceId,
          userId: made.by,
          assigneeId: made.to,
          name,
          number: 2000 + minutes,
          description: "",
          status: TASK_STATUS.TODO,
          updatedAt: new Date(NOW - minutes * 60_000),
        });

        const assigned = Array.from({ length: PERSON_PAGE_TASKS + 2 }, (_, index) =>
          row(`Assigned ${index}`, index + 1, { by: owner, to: person }),
        );

        const own = row("Their own", 30, { by: person, to: person });

        const created = [
          row("Handed over", 40, { by: person, to: owner }),
          row("Unassigned", 50, { by: person, to: null }),
        ];

        const oldest = assigned.at(-1);

        yield* db
          .insert(task)
          .values([
            ...assigned.map((each) =>
              each === oldest
                ? { ...each, status: TASK_STATUS.DONE, completedAt: each.updatedAt }
                : each,
            ),
            own,
            ...created,
          ]);

        const theirs = yield* openAgent(person, { taskId: oldest?.id ?? "" }, 60_000);
        const archived = yield* openAgent(person, { taskId: own.id }, 90_000);
        yield* db
          .update(agentTable)
          .set({ archivedAt: new Date(NOW) })
          .where(eq(agentTable.id, archived.id));
        const owners = yield* openAgent(owner, { taskId: oldest?.id ?? "" }, 30_000);

        assert.deepEqual(yield* personPageOf(reader, workspaceId, person), {
          counts: [{ assigned: PERSON_PAGE_TASKS + 3, created: 2, agents: 1 }],
          plans: [
            ...assigned.slice(0, PERSON_PAGE_TASKS).map(({ id }) => id),
            ...created.map(({ id }) => id),
            oldest?.id ?? "",
          ].toSorted(),
          agents: [theirs.id, owners.id].toSorted(),
        });

        assert.deepEqual(yield* personPageOf(outsider, workspaceId, person), {
          counts: [{ assigned: 0, created: 0, agents: 0 }],
          plans: [],
          agents: [],
        });
      }),
  );

  it.effect(
    "count on a member's page the agents a teammate's Manager started on their ask, to a member and to no one else",
    () =>
      Effect.gen(function* () {
        const maker = yield* openUser;
        const asker = yield* openUser;
        const outsider = yield* openUser;
        yield* openWorkspace(outsider);
        const { id: taskId, workspaceId } = yield* startTask(maker, { name: "Fix the widget" });
        yield* joinWorkspace(workspaceId, asker);
        const manager = yield* openManagerAgent(maker, workspaceId);
        yield* takeChatLine(manager, { member: asker, chatId: "c4c4c4c4", turnId: null });

        const originId = yield* recordOrigin({
          source: { kind: ORIGIN_KIND.MEMBER_MESSAGE, managerId: manager.id, chatId: "c4c4c4c4" },
          requesterUserId: asker,
        });

        const asked = yield* openAgent(maker, { taskId }, 60_000, {
          startedByAgentId: manager.id,
        });

        yield* linkOrigins({ kind: ORIGIN_SUBJECT.AGENT, agentId: asked.id }, [
          { originId, how: ORIGIN_LINK_HOW.INHERITED },
        ]);

        const own = yield* openAgent(maker, { taskId }, 30_000);
        const chief = yield* openChiefOfStaff(asker, workspaceId);
        yield* takeChatLine(chief, { member: asker, chatId: "d5d5d5d5", turnId: null });

        const privateId = yield* recordOrigin({
          source: { kind: ORIGIN_KIND.MEMBER_MESSAGE, managerId: chief.id, chatId: "d5d5d5d5" },
          requesterUserId: asker,
        });

        const askedPrivately = yield* openAgent(maker, { taskId }, 20_000);

        yield* linkOrigins({ kind: ORIGIN_SUBJECT.AGENT, agentId: askedPrivately.id }, [
          { originId: privateId, how: ORIGIN_LINK_HOW.INHERITED },
        ]);

        const worksFor = { [asked.id]: [asker], [own.id]: [maker] };

        assert.deepEqual(yield* worksForOf(asker, workspaceId, asker), {
          agents: [2],
          worksFor: { ...worksFor, [askedPrivately.id]: [asker] },
        });

        assert.deepEqual(yield* worksForOf(maker, workspaceId, asker), {
          agents: [1],
          worksFor: { ...worksFor, [askedPrivately.id]: [] },
        });

        assert.deepEqual(yield* worksForOf(maker, workspaceId, maker), {
          agents: [1],
          worksFor: { ...worksFor, [askedPrivately.id]: [] },
        });

        assert.deepEqual(yield* worksForOf(outsider, workspaceId, asker), {
          agents: [0],
          worksFor: {},
        });
      }),
  );

  it.effect(
    "send an agent again past a sync id with its starter as whom it works for once the chat line it was asked on is deleted",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;
        const maker = yield* openUser;
        const asker = yield* openUser;
        const { id: taskId, workspaceId } = yield* startTask(maker, { name: "Fix the widget" });
        yield* joinWorkspace(workspaceId, asker);
        const manager = yield* openManagerAgent(maker, workspaceId);
        yield* takeChatLine(manager, { member: asker, chatId: "e6e6e6e6", turnId: null });

        const originId = yield* recordOrigin({
          source: { kind: ORIGIN_KIND.MEMBER_MESSAGE, managerId: manager.id, chatId: "e6e6e6e6" },
          requesterUserId: asker,
        });

        const asked = yield* openAgent(maker, { taskId }, 60_000, {
          startedByAgentId: manager.id,
        });

        yield* linkOrigins({ kind: ORIGIN_SUBJECT.AGENT, agentId: asked.id }, [
          { originId, how: ORIGIN_LINK_HOW.INHERITED },
        ]);

        assert.deepEqual((yield* worksForOf(maker, workspaceId, maker)).worksFor, {
          [asked.id]: [asker],
        });

        const { settled: past } = yield* syncStanding();

        yield* db.delete(inboxMessage).where(eq(inboxMessage.chatId, "e6e6e6e6"));

        const { settled } = yield* syncStanding();

        const window = yield* readSyncWindow({
          past,
          settled,
          tables: TASK_LIST_TABLES.map(({ name }) => name),
          anyTopic: [],
          topics: [[TOPIC.WORKSPACE, workspaceId]],
        });

        const moved = syncMovedOf(window.rows);

        const { delta } = tasksRead;
        assert.ok(delta !== undefined, "the list answers deltas");

        const statements = Option.getOrThrow(
          delta.statements({ userId: maker, liveSince: EVERY_TASK }, moved),
        );

        const rows = yield* Schema.decodeUnknownEffect(
          Schema.Array(TASK_LIST_READ.parts.agents.row),
        )(yield* runLive(statements.agents));

        assert.deepEqual(
          rows.map(({ id, worksFor }) => ({ id, worksFor })),
          [{ id: asked.id, worksFor: [maker] }],
        );
      }),
  );

  it.effect(
    "date an agent's last finished turn by its newest finished turn, past a running one, and not by an older turn closed late",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;
        const owner = yield* openUser;
        const { id: taskId } = yield* startTask(owner, { name: "Teammate invitations" });
        const working = yield* openAgent(owner, { taskId }, 60 * 60_000);
        yield* turnOf(working, TURN_STATUS.SETTLED, 50 * 60_000, { settled: true });
        yield* turnOf(working, TURN_STATUS.RUNNING, 10 * 60_000);
        const unfinished = yield* openAgent(owner, { taskId }, 60 * 60_000);
        yield* turnOf(unfinished, TURN_STATUS.RUNNING, 10 * 60_000);
        const closedLate = yield* openAgent(owner, { taskId }, 60 * 60_000);

        const abandoned = yield* turnOf(closedLate, TURN_STATUS.FAILED, 50 * 60_000, {
          failure: TURN_FAILURE.ABANDONED,
        });

        yield* turnOf(closedLate, TURN_STATUS.SETTLED, 30 * 60_000, { settled: true });

        yield* db
          .update(turns)
          .set({ settledAt: new Date(NOW - 5 * 60_000) })
          .where(eq(turns.id, abandoned));

        const { agents } = yield* liveRowsOf(owner);

        assert.deepEqual(
          Object.fromEntries(agents.map(({ id, lastSettledAt }) => [id, lastSettledAt])),
          {
            [working.id]: NOW - 49 * 60_000,
            [unfinished.id]: null,
            [closedLate.id]: NOW - 29 * 60_000,
          },
        );
      }),
  );
});
