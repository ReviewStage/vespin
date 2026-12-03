import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import type { LiveStatement } from "@repo/database/core/live-statement";
import { Database } from "@repo/database/core/query";
import { beginAgentBoot, failAgentBoot } from "@repo/database/models/agent-boot-store";
import {
  archiveAgent,
  createAgent,
  listAgents,
  type NewAgent,
  pinAgent,
  renameAgentCommitted,
} from "@repo/database/models/agent-store";
import { createAutomation, recordAutomationRun } from "@repo/database/models/automation-store";
import { devicesNamed, registerDevice } from "@repo/database/models/device-store";
import { addTaskBlock } from "@repo/database/models/task-block-store";
import { listTasksFollowersNamed } from "@repo/database/models/task-follower-store";
import { listTasks, updateTask } from "@repo/database/models/task-store";
import { readAccountNames } from "@repo/database/models/workspace-store";
import { agentTable } from "@repo/database/schemas/agent";
import { user } from "@repo/database/schemas/auth";
import { messages, turns } from "@repo/database/schemas/storage";
import { task } from "@repo/database/schemas/task";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import { TOPIC } from "@repo/database/sync/notification";
import { agentSync, taskSync } from "@repo/database/sync/tables";
import {
  DEVICE_LAYOUT,
  getTestDB,
  joinWorkspace,
  openedPullRequest,
  openManagerAgent,
  openWorkspace,
  startTask,
} from "@repo/database/testing";
import { BOOT_FAILURE } from "@repo/features/agent-boot";
import { STARTING_GRACE_MILLIS } from "@repo/features/agent-status";
import {
  AGENT_FAILURE,
  AGENT_KIND,
  AGENT_MACHINE,
  AGENT_OWNER,
  AGENT_STATUS,
  type AgentSummary,
  CHECK_SUMMARY,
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
import { agentsOfTask, pullRequestsOfTask } from "@repo/features/task-agents-model";
import {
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
  TASK_SEARCH_READ,
  taskAgentPinsOfLiveRows,
  taskAgentsOfLiveRows,
  taskListOfLiveRows,
  taskPullRequestsOfLiveRows,
} from "@repo/features/task-list-live";
import {
  DESCRIPTION_ACTOR,
  type HeldTaskSummary,
  TASK_STATUS,
  type TaskSummary,
} from "@repo/features/task-wire";
import { MESSAGE_ROLE, TURN_ORIGIN, TURN_STATUS, type TurnStatus } from "@repo/wire";
import { eq } from "drizzle-orm";
import { Clock, Effect, Option, Schema } from "effect";
import { SqlClient } from "effect/sql";
import { agentSummary, summaryAccounts, summaryDevices } from "../../agents/coder-host/status.js";
import {
  continuedByOf,
  summaryOf as heldSummaryOf,
  standingsOf,
} from "../../agents/coder-host/stop.js";
import { withTaskAgents } from "../../agents/task-agents.js";
import { TURN_FAILURE } from "../../core.js";
import type { SyncMoved } from "../../sync/live-query.js";
import {
  personPageRead,
  taskPageRead,
  taskRelationsRead,
  taskRowsRead,
  taskSearchRead,
  tasksRead,
} from "./tasks.js";

/**
 * The plan list's live statements against the held read it stands in for:
 * run as raw SQL, decoded as the desktop decodes the
 * rows, and built into the list at the instant the held read was read, they
 * answer what the held read answers, for every member and for no one else.
 *
 * Synthetic accounts, plans, and words throughout.
 */

/** The instant the list is read at. */
const NOW = Date.parse("2026-10-15T09:00:00Z");

/** A live window holding every task, as the test clock writes each at its epoch: what a list read whole by the held read's rule reads. */
const EVERY_TASK = "0";

const openUser = Effect.gen(function* () {
  const db = yield* Database;
  const userId = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id: userId, name: "Test User", email: `${userId}@app.test` });

  return userId;
});

/** An agent the account starts on the plan, started `ago` before the list is read. */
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

/** A turn of the agent's conversation, queued `ago` before the list is read. */
const turnOf = (
  agent: { readonly userId: string; readonly conversationId: string },
  status: TurnStatus,
  ago: number,
  options: {
    readonly canceled?: boolean;
    readonly settled?: boolean;
    readonly failure?: string;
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
        ...(options.failure === undefined ? undefined : { failure: options.failure }),
      })
      .returning({ id: turns.id });

    return row?.id ?? "";
  });

/** A line of the developer's to the agent, taken into the turn named or awaiting one, written `ago` before the list is read. */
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

const runLive = (statement: LiveStatement) =>
  Effect.flatMap(SqlClient.SqlClient, (sql) => sql.unsafe(statement.sql, [...statement.params]));

/** The rows the live statements deliver to the account, decoded as the desktop decodes them. */
const liveRowsOf = (userId: string, liveSince = EVERY_TASK) =>
  Effect.gen(function* () {
    const statements = Option.getOrThrow(tasksRead.statements({ userId, liveSince }));

    return yield* Schema.decodeUnknownEffect(TASK_LIST_READ.rows)({
      tasks: yield* runLive(statements.tasks),
      agents: yield* runLive(statements.agents),
    });
  });

/** The rows one task's read delivers to the account, by the task or the agent `id` names, decoded as the desktop decodes them. */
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

/** The tasks related to the task `id` names and their agents, as its relations' read delivers them to the account, decoded as the desktop decodes them. */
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

/** The tasks and agents a search delivers to the account, decoded as the desktop decodes them. */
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

/** One page of the workspace's settled tasks the account reads past `before`, decoded as the desktop decodes them: its tasks in the order a reader lists them, newest finished first, their names, its agents, and the cursor the next page reads past. */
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

/** A person's page in the workspace as the account reads it, decoded as the desktop decodes it: the counts, then the page's tasks and agents by id. */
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

/** An agent on a plan as the plan's own list names it, the workspace and repository the live list keeps beside it left out. */
const summaryOf = ({
  workspaceId: _workspaceId,
  repository: _repository,
  settledAt: _settledAt,
  ...agent
}: ListedAgent) => {
  // Note that the list carries a coder's read mark beside its summary, which the held list leaves out (`listedAgentOf`).
  if (agent.kind === AGENT_KIND.MANAGER) return agent;
  const { readThrough: _readThrough, markedUnread: _markedUnread, ...summary } = agent;

  return summary;
};

/** The list as the desktop builds it from the live rows, at `now`. */
const liveListOf = (userId: string, now: number) =>
  Effect.map(liveRowsOf(userId), (rows) => taskListOfLiveRows(rows, now));

/** A plan's agents as its own list answers them at `now`, archived ones among them, as the service's endpoint builds them. */
const heldTaskAgentsOf = (userId: string, taskId: string, now: number) =>
  Effect.gen(function* () {
    const agents = yield* listAgents(userId, taskId, { includeArchived: true });

    const standing = yield* standingsOf(
      agents.map((agent) => agent.conversationId),
      agents,
    );

    const names = yield* readAccountNames(agents.flatMap(summaryAccounts));

    const continuedBy = yield* continuedByOf(
      userId,
      agents.map((agent) => agent.id),
    );

    const macs = yield* devicesNamed(summaryDevices(agents));

    return agents.map((agent) =>
      agentSummary(agent, standing(agent.conversationId), now, names, continuedBy(agent.id), macs),
    );
  });

/**
 * A clock reading `now` for the held read alone, sleeping as the test's own
 * does. Note that the test's clock is not moved there, because a store test
 * on Postgres shares its connection pool with that clock.
 */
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

/** The list as the service's collection answers it to the desktop at `now`, archived agents among them. */
const heldListOf = (userId: string, now: number) =>
  Effect.gen(function* () {
    const clock = yield* clockAt(now);

    return yield* Effect.provideService(heldList(userId), Clock.Clock, clock);
  });

/** A plan as the held read answers it, counted as the live list counts it: the lines it keeps for released clients left out. */
function countedOf(plan: HeldTaskSummary): TaskSummary {
  const { agents, ...rest } = plan;

  if (agents === undefined) return rest;
  const { agents: _agents, pullRequests: _pullRequests, ...counts } = agents;

  return { ...rest, agents: counts };
}

/** Each listed task's direct children among `tasks`, the finished ones apart, by the parent's id, as the live row counts them over the tasks its reader reaches. */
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

/** The held list with each plan's followers as the store reads them, which the held read leaves to the live one, and its sub-tasks counted over the held list itself, which the held read carries no count of. */
const heldList = (userId: string) =>
  Effect.gen(function* () {
    const tasks = yield* listTasks(userId);
    const ids = tasks.map((each) => each.id);
    const followers = yield* listTasksFollowersNamed(userId, ids);
    const subTasks = subTasksAmong(tasks);

    return {
      tasks: (yield* withTaskAgents(userId, tasks)).map((plan) => ({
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

        yield* pinAgent(teammate, agent.id, true, "a1");

        const pinsOf = (reader: string) =>
          Effect.map(liveRowsOf(reader), (rows) =>
            taskAgentPinsOfLiveRows(rows).map(({ agentId, taskId, pinPosition }) => ({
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

  // Note that `liveTaskOf` and `standsLive` are one rule written twice, the
  // service's SQL and the reader's own, which lets a task go at the
  // `liveSince` the service answered. Each case runs through both, so a
  // change to one alone (`>` for `>=` at the edge, a pin of the task's or of
  // its agent's forgotten, Canceled read as open) fails here, rather than as
  // a task the reader drops while the service still sends it.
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

      if (pin === "agent") yield* pinAgent(reader, agent.id, true, "a1");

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

      const agentPinned = taskAgentPinsOfLiveRows(whole).some(({ taskId }) => taskId === plan.id);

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

        // A plan's agents in every standing the list says.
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
        // Its second line queued the next turn, which no runner has taken yet.
        yield* turnOf(messaged, TURN_STATUS.QUEUED, 1000);
        yield* lineOf(messaged, 2, "And the other one.", null);
        const archived = yield* openAgent(owner, { taskId: plan.id }, 90 * 60_000);
        yield* turnOf(archived, TURN_STATUS.FAILED, 80 * 60_000, { settled: true });
        yield* archiveAgent(owner, archived.id, true);
        // A line no turn took long ago, and a line after a turn whose session ended for good: the turn alone says each status.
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
        // The newest agent's failure, which alone the row counts, since every other failed before an agent was started after it.
        const latest = yield* openAgent(owner, { taskId: plan.id }, 30_000);
        yield* turnOf(latest, TURN_STATUS.FAILED, 20_000, { settled: true });

        // A settled plan the owner pinned.
        // An agent started blank, long past the starting grace: it reads completed, not failed.
        yield* openAgent(owner, { taskId: shelved.id, blank: true }, STARTING_GRACE_MILLIS * 3);
        // A failure a later agent took over from, which stays taken over once that agent is archived.
        const retried = yield* openAgent(owner, { taskId: shelved.id }, 20 * 60_000);
        yield* turnOf(retried, TURN_STATUS.FAILED, 15 * 60_000, { settled: true });
        const retry = yield* openAgent(owner, { taskId: shelved.id }, 10 * 60_000);
        yield* archiveAgent(owner, retry.id, true);
        // An agent its plan's usage limit stopped since, which is no failure to count.
        const limited = yield* openAgent(owner, { taskId: shelved.id }, 5 * 60_000);
        yield* turnOf(limited, TURN_STATUS.FAILED, 4 * 60_000, {
          settled: true,
          failure: TURN_FAILURE.PLAN_LIMIT,
        });
        yield* updateTask(owner, plan.id, { assigneeId: teammate });
        yield* updateTask(owner, shelved.id, { pinned: true });
        yield* updateTask(owner, shelved.id, { status: TASK_STATUS.DONE });
        // A local agent on the owner's Mac running Claude Code, continued and forked on a plan of its own.
        const runs = yield* startTask(owner, { name: "Local runs" });
        const deviceId = randomUUID();
        yield* registerDevice(owner, { id: deviceId, name: "Studio", ...DEVICE_LAYOUT });

        const local = yield* openAgent(owner, { taskId: runs.id }, 20 * 60_000, {
          runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
          machine: AGENT_MACHINE.DEVICE,
          deviceId,
        });

        yield* openAgent(owner, { taskId: runs.id }, 15 * 60_000, {
          startedFrom: { agentId: local.id, steps: 2, totalSteps: 2 },
        });
        yield* openAgent(owner, { taskId: runs.id }, 10 * 60_000, {
          startedFrom: { agentId: local.id, messageId: randomUUID(), steps: 1, totalSteps: 2 },
        });

        // One whose first launch failed inside its starting grace: failed, as the agent's own summary says, never starting.
        const unbooted = yield* openAgent(owner, { taskId: runs.id }, 60_000);
        yield* beginAgentBoot(unbooted.id, new Date(NOW - 60_000), undefined);
        yield* failAgentBoot(unbooted.id, BOOT_FAILURE.CHECKOUT_FAILED, new Date(NOW - 30_000));

        // One the local agent started with its own start_agent, which names that agent as its starter.
        const helper = yield* openAgent(owner, { taskId: runs.id }, 5 * 60_000, {
          startedByAgentId: local.id,
        });

        // A task made for the owner by a coding agent.
        const followUp = yield* startTask(owner, {
          name: "Invite emails",
          origin: { actor: DESCRIPTION_ACTOR.AGENT, agentId: done.id },
        });

        // The follow-up made a child of the first plan.
        const db = yield* Database;
        yield* db.update(task).set({ parentTaskId: plan.id }).where(eq(task.id, followUp.id));

        for (const reader of [owner, teammate, outsider]) {
          assert.deepEqual(yield* liveListOf(reader, NOW), yield* heldListOf(reader, NOW));
        }

        // Every plan's agents, the archived among them, as each plan's own list names them, for its
        // tabs, their harness, Mac, and continues among it; the live rows come in the order they
        // were started across the plans.
        const byId = (agents: readonly { readonly id: string }[]) =>
          agents.toSorted((a, b) => a.id.localeCompare(b.id));

        // The live row names a Mac and not its last beat, which wakes nothing.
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
        const pullRequests = pullRequestsOfTask(taskPullRequestsOfLiveRows(rows), plan.id);
        assert.equal(pullRequests[0]?.queued, true, "a queued pull request says so");
        assert.equal(pullRequests[0]?.author, "octo-dev", "it names who opened it");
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
        yield* addTaskBlock(owner, { blockerTaskId: blocker.id, blockedTaskId: plan.id });
        yield* addTaskBlock(owner, { blockerTaskId: plan.id, blockedTaskId: blocked.id });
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

        // Two more settled tasks than a page holds, a minute apart, the newest first; the last two finished in the same millisecond, and the one before kept no finish, so its last save stands for it.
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
        // Note that the two finished in one millisecond stand by id, the greater first.
        const tied = finished.slice(SETTLED_PAGE_SIZE).toSorted((a, b) => (a.id < b.id ? 1 : -1));
        const order = [...finished.slice(0, SETTLED_PAGE_SIZE), ...tied].map(({ id }) => id);

        const page = yield* settledPageOf(teammate, workspaceId);
        assert.deepEqual(page.plans, order.slice(0, SETTLED_PAGE_SIZE));
        assert.deepEqual(page.agents, [agent.id]);
        // The page ends on the task that kept no finish: the reader's cursor reads its last save, as the service's order did (`taskFinishedAt`, `FINISHED_AT`).
        const unkept = finished[SETTLED_PAGE_SIZE - 1];
        assert.deepEqual(page.next, { finishedAt: unkept?.at.getTime(), taskId: unkept?.id });

        // A task of the first page reopened, and one of the next renamed, while the reader pages: the next page reads past where the first ended, the rename with it.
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
        // A child on its owner's own token, which the teammate does not reach, and so does not count.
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

        // The finished child moves to the other parent, which the log names as both of its parents (`TOPIC.TASK_PARENT`).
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

        yield* renameAgentCommitted(owner, manager.id, "Release Manager");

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

        // A Manager on its owner's own token is seen by its owner alone, so a teammate's row names none of it.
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

  it.effect("name the run that owns an agent on no task as the held summary does", () =>
    Effect.gen(function* () {
      const owner = yield* openUser;
      const workspaceId = yield* openWorkspace(owner);

      const automation = Option.getOrThrow(
        yield* createAutomation(owner, {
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
      assert.deepEqual((yield* heldSummaryOf(owner, agent)).owner, expected);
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

        /** A task of the workspace, saved `minutes` before the list is read. */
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

        // Two more tasks assigned to them than a page holds, the oldest of them Done; one of them they created themselves, which counts as assigned alone.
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

        // Their agent on the oldest assigned task, past the page's tasks, their archived one, and the owner's beside it.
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
});
