import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { recordAgentPullRequests } from "@repo/database/models/agent-pull-requests";
import { readAgentRepositories } from "@repo/database/models/agent-repositories";
import { readAgent } from "@repo/database/models/agent-store";
import {
  claimAutomationRun,
  createAutomation,
  recordAutomationRun,
} from "@repo/database/models/automation-store";
import { readTaskCounts } from "@repo/database/models/task-counts";
import { writePage } from "@repo/database/models/task-pages";
import { listTaskSections, writeTaskSections } from "@repo/database/models/task-section-store";
import {
  createTaskCommittedOnce,
  listTasks,
  readTask,
  readTaskHeader,
  saveDescriptionText,
} from "@repo/database/models/task-store";
import { storeWriter } from "@repo/database/models/writer";
import { agentTable } from "@repo/database/schemas/agent";
import { turns } from "@repo/database/schemas/storage";
import { task } from "@repo/database/schemas/task";
import {
  createTask,
  leaveWorkspace,
  openHostedStoreTestDatabase,
  openManagerAgent,
} from "@repo/database/testing";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import {
  AGENT_MACHINE,
  CHECK_SUMMARY,
  PULL_REQUEST_STATE,
  type PullRequestState,
} from "@repo/features/agent-wire";
import {
  AUTOMATION_ACTION,
  AUTOMATION_DEFAULT_GUARDS,
  AUTOMATION_FIRING,
  AUTOMATION_TRIGGER,
} from "@repo/features/automation-wire";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { PAGE_SHOWER, taskPageOwner } from "@repo/features/page-wire";
import { TASK_SECTION_WRITE } from "@repo/features/task-section-wire";
import {
  DESCRIPTION_ACTOR,
  TASK_BOUNDS,
  TASK_PRIORITY,
  TASK_RELATION_KIND,
  TASK_STATUS,
} from "@repo/features/task-wire";
import { memorySandbox } from "@repo/sandbox/testing";
import {
  isWireArray,
  type UnparsedWireValue,
  unparsedWire,
  type WireBoundaryInput,
} from "@repo/wire";
import { eq, sql } from "drizzle-orm";
import { Effect, Layer, Option } from "effect";
import { afterAll, expect, test } from "vitest";
import {
  ACTION_RESULT_STATUS,
  isRecord,
  isWireString,
  TURN_STATUS,
  type WireRecord,
} from "../../core.js";
import { SERVER_EVENT } from "../../events/server-events.js";
import { taskHistoryServed } from "../../live/reads/task-history.js";
import { modelCatalogOf } from "../../providers/model-catalog.js";
import {
  CATALOG,
  CHOSEN,
  countedWith,
  DEFAULT_BRANCH,
  listedIds,
  NOW,
  openCoderAgentTools,
  RELAY_FULL_NAME,
  STACKED_BRANCH,
  type StartedAgent,
} from "../../testing/coder-agent-tools-rig.js";
import {
  AGENT_CALLER,
  AGENT_TOOL_REFUSAL,
  READ_PAGE_REFUSAL,
  START_AGENT_REFUSAL,
  UPDATE_TASK_REFUSAL,
} from "../agent-tools.js";
import { calledId } from "../called-id.js";
import { TASK_BLOCK_REFUSAL } from "../task-block-changes.js";
import { runChangeTaskRelation } from "../task-relation-tools.js";
import { NO_SECTION_DELETED, TASK_SECTION_TOOL_REFUSAL } from "../task-section-tools.js";
import {
  CREATE_TASK_REFUSAL,
  READ_TASK_REFUSAL,
  readTaskOtherPrefixRefusal,
} from "../task-tools.js";
import { sessionsRouter } from "./runtime-sessions.js";
import { CODER_TOOL_SET } from "./tool-set.js";

const database = await openHostedStoreTestDatabase();

afterAll(() => database.close());

const { hostOf, agentOn, fakeCoderSessions, peerCaller, turnOn, openWorkspaces } =
  await openCoderAgentTools(database);

const IN_THE_CLOUD = { machine: AGENT_MACHINE.VERCEL } as const;

const tasksCounted = (userId: string) => countedWith(userId, SERVER_EVENT.TASK_CREATE).length;

async function automationRunsOf(
  userId: string,
  workspaceId: string,
  count = 1,
): Promise<{ readonly runIds: readonly string[]; readonly automationId: string }> {
  const made = await database.run(
    Effect.flatMap(memberDb(userId), (db) =>
      createAutomation(db, {
        organizationId: workspaceId,
        repositories: [RELAY_FULL_NAME],
        name: "Flaky-test sweep",
        trigger: { kind: AUTOMATION_TRIGGER.SCHEDULE, cron: "0 2 * * *", timezone: "UTC" },
        action: { kind: AUTOMATION_ACTION.AGENT, prompt: "Sweep the flaky tests." },
        guards: AUTOMATION_DEFAULT_GUARDS,
        nextRunAt: null,
        webhookSecretHash: null,
      }),
    ),
  );

  const automation = Option.getOrThrow(made);
  const runIds: string[] = [];

  for (let index = 0; index < count; index++) {
    const run = await database.run(
      recordAutomationRun(automation, {
        dedupeKey: randomUUID(),
        firing: { kind: AUTOMATION_FIRING.MANUAL },
        firedAt: new Date(NOW + index * 60_000),
      }),
    );

    runIds.push(Option.getOrThrow(run).id);
  }

  return { runIds, automationId: automation.id };
}

test("list_tasks names the open tasks of the caller's workspace, its own marked, and none of another's; start_agent starts on another of them by its taskId, refuses one of another workspace, and one a run's agent starts beside itself belongs to that run, or to a later run handed that agent", async () => {
  const { workspaceId, elsewhere, plans: taskIds, agents } = await openWorkspaces();
  const { caller } = agents;
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), caller, agentSessions.services);

  const listed = await call(AGENT_TOOL.LIST_TASKS, {});
  assert.equal(listed.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(listed));
  assert.ok(isWireArray(listed.tasks));

  const tasks = listed.tasks.flatMap((task) =>
    isRecord(task) ? [{ id: task.id, name: task.name, isYourTask: task.isYourTask }] : [],
  );

  assert.deepEqual(
    [...tasks].sort((a, b) => String(a.name).localeCompare(String(b.name))),
    [
      {
        id: taskIds.billing,
        name: "Billing",
        isYourTask: false,
      },
      {
        id: taskIds.invitations,
        name: "Teammate invitations",
        isYourTask: true,
      },
    ],
  );

  const billing = await call(AGENT_TOOL.LIST_TASKS, { nameContains: "BILLING" });
  assert.deepEqual(
    isWireArray(billing.tasks) ? billing.tasks.map((task) => isRecord(task) && task.id) : [],
    [taskIds.billing],
  );
  assert.equal(billing.nextOffset, null);

  await database.run(
    Effect.flatMap(Database, (db) =>
      db
        .update(task)
        .set({ status: TASK_STATUS.IN_PROGRESS })
        .where(eq(task.id, taskIds.invitations)),
    ),
  );

  const narrowed = await Promise.all(
    [
      { nameContains: "bill" },
      { nameContains: "relay invitations" },
      { status: TASK_STATUS.TODO },
      { status: [TASK_STATUS.TODO, TASK_STATUS.IN_PROGRESS] },
      { status: [TASK_STATUS.BACKLOG, TASK_STATUS.IN_PROGRESS] },
      { status: [TASK_STATUS.DONE] },
    ].map(async (asked) => {
      const answer = await call(AGENT_TOOL.LIST_TASKS, asked);

      return isWireArray(answer.tasks)
        ? answer.tasks.map((task) => (isRecord(task) ? task.name : answer)).toSorted()
        : answer;
    }),
  );

  expect(narrowed).toEqual([
    [],
    ["Teammate invitations"],
    ["Billing"],
    ["Billing", "Teammate invitations"],
    ["Teammate invitations"],
    [],
  ]);
  expect(await call(AGENT_TOOL.LIST_TASKS, { status: [] })).toEqual({
    status: ACTION_RESULT_STATUS.REJECTED,
    reason: AGENT_TOOL_REFUSAL.UNREADABLE_TASKS,
  });
  const paged = await call(AGENT_TOOL.LIST_TASKS, { offset: 1 });
  assert.equal(isWireArray(paged.tasks) ? paged.tasks.length : -1, 1);
  expect([billing.total, paged.total]).toEqual([1, 2]);

  const exportNames = Array.from({ length: 60 }, (_, index) => `Export ${index}`);
  await database.run(
    Effect.flatMap(Database, (db) =>
      db.insert(task).values(
        exportNames.map((name, index) => ({
          organizationId: workspaceId,
          userId: caller.userId,
          name,
          number: 1000 + index,
          description: "",
          status: index < 55 ? TASK_STATUS.DONE : TASK_STATUS.TODO,
          createdAt: new Date(Date.UTC(2020, 0, 1, 0, index)),
        })),
      ),
    ),
  );

  const exportsPage = async (offset: number) => {
    const { tasks, total, nextOffset } = await call(AGENT_TOOL.LIST_TASKS, {
      nameContains: "export",
      status: TASK_STATUS.DONE,
      offset,
    });

    assert.ok(isWireArray(tasks));

    return { names: tasks.map((each) => isRecord(each) && each.name), total, nextOffset };
  };

  const newestDone = exportNames.slice(0, 55).toReversed();
  expect(await exportsPage(0)).toEqual({
    names: newestDone.slice(0, 50),
    total: 55,
    nextOffset: 50,
  });
  expect(await exportsPage(50)).toEqual({
    names: newestDone.slice(50),
    total: 55,
    nextOffset: null,
  });
  assert.deepEqual(await call(AGENT_TOOL.LIST_TASKS, { offset: -1 }), {
    status: ACTION_RESULT_STATUS.REJECTED,
    reason: AGENT_TOOL_REFUSAL.UNREADABLE_TASKS,
  });

  const started = await call(
    AGENT_TOOL.START_AGENT,
    {
      ...CHOSEN,
      runsOn: IN_THE_CLOUD,
      taskId: taskIds.billing,
      prompt: "Add the invoice export.",
    },
    "call-billing",
  );

  assert.equal(started.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(started));
  assert.ok(isRecord(started.agent) && isWireString(started.agent.id));
  const stored = Option.getOrThrow(await database.run(readAgent(caller.userId, started.agent.id)));
  assert.equal(stored.taskId, taskIds.billing);
  assert.equal(started.agent.onYourTask, false, "an agent started on another task is said to be");
  assert.equal(agentSessions.sent.length, 1);

  const again = await call(
    AGENT_TOOL.START_AGENT,
    {
      ...CHOSEN,
      runsOn: IN_THE_CLOUD,
      taskId: taskIds.billing,
      prompt: "Add the invoice export.",
    },
    "call-billing",
  );

  assert.ok(isRecord(again.agent), JSON.stringify(again));
  assert.equal(again.agent.id, started.agent.id);
  await database.run(
    Effect.flatMap(Database, (db) =>
      Effect.andThen(
        db.update(task).set({ organizationId: elsewhere }).where(eq(task.id, taskIds.billing)),
        db
          .update(agentTable)
          .set({ organizationId: elsewhere })
          .where(eq(agentTable.taskId, taskIds.billing)),
      ),
    ),
  );
  assert.deepEqual(
    await call(
      AGENT_TOOL.START_AGENT,
      {
        ...CHOSEN,
        runsOn: IN_THE_CLOUD,
        taskId: taskIds.billing,
        prompt: "Add the invoice export.",
      },
      "call-billing",
    ),
    { status: ACTION_RESULT_STATUS.REJECTED, reason: START_AGENT_REFUSAL.NO_SUCH_TASK },
  );
  assert.equal(agentSessions.sent.length, 1, "the call run again starts nothing");

  assert.deepEqual(
    await call(
      AGENT_TOOL.START_AGENT,
      {
        ...CHOSEN,
        runsOn: IN_THE_CLOUD,
        taskId: taskIds.elsewhere,
        prompt: "Add the invoice export.",
      },
      "call-elsewhere",
    ),
    { status: ACTION_RESULT_STATUS.REJECTED, reason: START_AGENT_REFUSAL.NO_SUCH_TASK },
  );
  assert.equal(agentSessions.sent.length, 1, "a task of another workspace starts nothing");

  const {
    runIds: [run = "", later = ""],
  } = await automationRunsOf(caller.userId, workspaceId, 2);

  const placeOf = async (answer: WireRecord) => {
    assert.equal(answer.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(answer));
    assert.ok(isRecord(answer.agent) && isWireString(answer.agent.id));
    const made = Option.getOrThrow(await database.run(readAgent(caller.userId, answer.agent.id)));

    return [made.taskId, made.organizationId, made.repository, made.automationRunId];
  };

  const runAgent = await agentOn(caller.userId, taskIds.invitations, run);
  const fromRunTask = await peerCaller(hostOf(), runAgent, agentSessions.services);
  assert.deepEqual(
    await placeOf(
      await fromRunTask(
        AGENT_TOOL.START_AGENT,
        {
          ...CHOSEN,
          runsOn: IN_THE_CLOUD,
          taskId: runAgent.taskId,
          prompt: "Sweep.",
        },
        "call-beside",
      ),
    ),
    [taskIds.invitations, workspaceId, null, run],
  );

  assert.ok(await database.run(claimAutomationRun(later, runAgent.id)));
  assert.deepEqual(
    await placeOf(
      await fromRunTask(
        AGENT_TOOL.START_AGENT,
        {
          ...CHOSEN,
          runsOn: IN_THE_CLOUD,
          taskId: runAgent.taskId,
          prompt: "Sweep.",
        },
        "call-later",
      ),
    ),
    [taskIds.invitations, workspaceId, null, later],
  );
  assert.equal(agentSessions.sent.length, 3);
});

async function tasksNamed(userId: string, workspaceId: string, name: string): Promise<string[]> {
  const listed = await database.run(Effect.flatMap(memberDb(userId), listTasks));

  return listed
    .filter((each) => each.workspaceId === workspaceId && each.name === name)
    .map((each) => each.id);
}

test("create_task makes a task in the caller's workspace for the member the agent acts for, refusing one that names the retired plan or repository or no status, with the brief and description given and no agent on it, once under the call's key; start_agent then starts on it by its id, in no repository of its own, from the branch named of the repository named", async () => {
  const { workspaceId, elsewhere, plans: tasks, agents } = await openWorkspaces();
  const bob = agents.teammates.userId;
  const caller = await agentOn(bob, tasks.invitations);
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), caller, agentSessions.services);
  const name = "Invite expiry migration";
  const body = "## Goal\n\nAdd the invitation's expiry.";
  const description = `# ${name}\n\n${body}`;
  const countedBefore = tasksCounted(bob);

  const made = await call(
    AGENT_TOOL.CREATE_TASK,
    {
      name: ` ${name} `,
      status: TASK_STATUS.TODO,
      brief: "Invites should lapse after a week.",
      description,
    },
    "call-new",
  );

  assert.equal(made.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(made));
  assert.ok(isRecord(made.task) && isWireString(made.task.id), JSON.stringify(made));
  const taskId = made.task.id;

  const stored = Option.getOrThrow(
    await database.run(Effect.flatMap(memberDb(bob), (db) => readTask(db, taskId))),
  );

  assert.deepEqual(made.task, {
    id: taskId,
    key: `TW-${stored.task.number}`,
    status: TASK_STATUS.TODO,
    priority: TASK_PRIORITY.NONE,
    assignee: null,
    manager: null,
    name,
    repository: RELAY_FULL_NAME,
  });
  assert.deepEqual(
    [stored.ownerId, stored.task.workspaceId, stored.repository, stored.text, stored.brief],
    [bob, workspaceId, null, body, "Invites should lapse after a week."],
  );

  const history = await database.run(
    taskHistoryServed.read({ userId: bob, input: { id: taskId } }),
  );

  assert.deepEqual(
    history.revisions.map((revision) => revision.agentId),
    [caller.id],
  );
  assert.deepEqual(stored.task.origin, { actor: DESCRIPTION_ACTOR.AGENT, agentId: caller.id });
  assert.equal(agentSessions.sent.length, 0, "a task is made with no agent on it");
  const alice = agents.caller.userId;
  assert.deepEqual(await tasksNamed(alice, workspaceId, name), [taskId]);
  assert.deepEqual(await tasksNamed(alice, elsewhere, name), []);

  const retired = await call(
    AGENT_TOOL.CREATE_TASK,
    { name: "Seats", status: TASK_STATUS.TODO, plan: "## Goal" },
    "call-plan",
  );

  assert.equal(retired.status, ACTION_RESULT_STATUS.REJECTED);
  assert.equal(retired.reason, CREATE_TASK_REFUSAL.RENAMED_DESCRIPTION);

  const placed = await call(
    AGENT_TOOL.CREATE_TASK,
    { name: "Seats", status: TASK_STATUS.TODO, repository: RELAY_FULL_NAME },
    "call-placed",
  );

  assert.match(String(placed.reason), /`create_task` takes no `repository`; it takes `name`/u);
  assert.deepEqual(await tasksNamed(bob, workspaceId, "Seats"), []);

  const crlf = await call(
    AGENT_TOOL.CREATE_TASK,
    {
      name: "Seats",
      status: TASK_STATUS.TODO,
      description: "\r\n# Seats\r\n\r\n## Goal\r\n\r\nBill by seat.",
    },
    "call-crlf",
  );

  assert.ok(isRecord(crlf.task) && isWireString(crlf.task.id), JSON.stringify(crlf));
  const crlfId = crlf.task.id;
  assert.equal(
    Option.getOrThrow(
      await database.run(Effect.flatMap(memberDb(bob), (db) => readTask(db, crlfId))),
    ).text,
    "## Goal\r\n\r\nBill by seat.",
  );

  const kept = await call(
    AGENT_TOOL.CREATE_TASK,
    {
      name: "Limits",
      status: TASK_STATUS.TODO,
      description: "#define MAX 10\n\n## Goal\n\nUpdate limits.",
    },
    "call-define",
  );

  assert.ok(isRecord(kept.task) && isWireString(kept.task.id), JSON.stringify(kept));
  const keptId = kept.task.id;
  assert.equal(
    Option.getOrThrow(
      await database.run(Effect.flatMap(memberDb(bob), (db) => readTask(db, keptId))),
    ).text,
    "#define MAX 10\n\n## Goal\n\nUpdate limits.",
  );

  const sameAsked = { name, status: TASK_STATUS.TODO };

  const again = await Promise.all([
    call(AGENT_TOOL.CREATE_TASK, sameAsked, "call-new"),
    call(AGENT_TOOL.CREATE_TASK, sameAsked, "call-new"),
  ]);

  assert.deepEqual(again, [made, made]);

  const raced = { name: "Raced", status: TASK_STATUS.TODO };

  const racing = await Promise.all([
    call(AGENT_TOOL.CREATE_TASK, raced, "call-race"),
    call(AGENT_TOOL.CREATE_TASK, raced, "call-race"),
  ]);

  assert.ok(
    racing.every((each) => each.status === ACTION_RESULT_STATUS.ACCEPTED),
    JSON.stringify(racing),
  );
  assert.equal((await tasksNamed(bob, workspaceId, "Raced")).length, 1);
  assert.deepEqual(await tasksNamed(bob, workspaceId, name), [taskId]);
  assert.equal(tasksCounted(bob), countedBefore + 4, "each task is counted once, as Bob's");

  const started = await call(
    AGENT_TOOL.START_AGENT,
    {
      ...CHOSEN,
      runsOn: IN_THE_CLOUD,
      taskId,
      repository: RELAY_FULL_NAME,
      branch: DEFAULT_BRANCH,
      prompt: "Write the migration.",
    },
    "call-start",
  );

  assert.ok(isRecord(started.agent) && isWireString(started.agent.id), JSON.stringify(started));
  const startedId = started.agent.id;
  const startedAgent = Option.getOrThrow(await database.run(readAgent(bob, startedId)));
  assert.deepEqual([startedAgent.taskId, startedAgent.repository], [taskId, null]);
  assert.deepEqual(await database.run(readAgentRepositories(bob, startedId)), [
    {
      repository: RELAY_FULL_NAME,
      baseBranch: DEFAULT_BRANCH,
      headBranch: null,
      pullRequest: null,
    },
  ]);

  const startRefused = async (named: WireRecord, reason: string) =>
    assert.deepEqual(
      await call(
        AGENT_TOOL.START_AGENT,
        { ...CHOSEN, runsOn: IN_THE_CLOUD, taskId, prompt: "Write it.", ...named },
        randomUUID(),
      ),
      { status: ACTION_RESULT_STATUS.REJECTED, reason },
    );

  await startRefused({ branch: DEFAULT_BRANCH }, START_AGENT_REFUSAL.REPOSITORY_WITH_BRANCH);
  await startRefused({ repository: RELAY_FULL_NAME }, START_AGENT_REFUSAL.REPOSITORY_WITH_BRANCH);
  await startRefused(
    { repository: RELAY_FULL_NAME, branch: STACKED_BRANCH },
    START_AGENT_REFUSAL.NO_BRANCH,
  );
  await startRefused(
    { repository: "Acme/Elsewhere", branch: DEFAULT_BRANCH },
    START_AGENT_REFUSAL.NOT_REACHABLE,
  );

  assert.deepEqual(await call(AGENT_TOOL.CREATE_TASK, { name: "Unplaced" }, "call-unstanding"), {
    status: ACTION_RESULT_STATUS.REJECTED,
    reason: CREATE_TASK_REFUSAL.NO_STATUS,
  });
  assert.deepEqual(await tasksNamed(bob, workspaceId, "Unplaced"), []);

  const valid = { status: TASK_STATUS.TODO };

  for (const input of [
    { ...valid, name: "   " },
    { ...valid, name: "a".repeat(TASK_BOUNDS.MAX_NAME_CHARS + 1) },
    valid,
  ]) {
    assert.deepEqual(await call(AGENT_TOOL.CREATE_TASK, input, "call-bad"), {
      status: ACTION_RESULT_STATUS.REJECTED,
      reason: CREATE_TASK_REFUSAL.UNREADABLE,
    });
  }

  assert.deepEqual(
    await call(
      AGENT_TOOL.START_AGENT,
      { ...CHOSEN, runsOn: IN_THE_CLOUD, newTask: "Old way", prompt: "Sweep." },
      "call-old",
    ),
    { status: ACTION_RESULT_STATUS.REJECTED, reason: START_AGENT_REFUSAL.NEW_TASK },
  );
  assert.deepEqual(
    await call(
      AGENT_TOOL.START_AGENT,
      { ...CHOSEN, runsOn: IN_THE_CLOUD, task: "Sweep." },
      "call-old-prompt",
    ),
    {
      status: ACTION_RESULT_STATUS.REJECTED,
      reason: "Not started: start_agent takes no task; pass what the agent should do as prompt.",
    },
  );
  assert.deepEqual(await tasksNamed(bob, workspaceId, "Old way"), []);
  assert.equal(agentSessions.sent.length, 1, "a refused start starts nothing");

  await database.run(
    Effect.flatMap(Database, (db) =>
      db.update(agentTable).set({ taskId: null }).where(eq(agentTable.id, caller.id)),
    ),
  );
  assert.deepEqual(
    await call(AGENT_TOOL.START_AGENT, { prompt: "Sweep the invites." }, "call-taskless"),
    { status: ACTION_RESULT_STATUS.REJECTED, reason: START_AGENT_REFUSAL.NO_OWN_TASK },
  );
  assert.equal(
    agentSessions.sent.length,
    1,
    "a taskless agent's start naming no task starts nothing",
  );
});

test("an agent whose starter has left the workspace makes no task in it", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.teammates, agentSessions.services);
  await database.run(leaveWorkspace(workspaceId, agents.teammates.userId));

  const refused = await call(AGENT_TOOL.CREATE_TASK, {
    name: "Left behind",
    status: TASK_STATUS.TODO,
  });

  assert.equal(refused.status, ACTION_RESULT_STATUS.REJECTED, JSON.stringify(refused));
  assert.deepEqual(await tasksNamed(agents.caller.userId, workspaceId, "Left behind"), []);
});

test("update_task refuses a task of another workspace its starter is also in, a stranger's, an id that names no task, a call that names no change, and one naming the retired archived, changing none of them", async () => {
  const { workspaceId, plans: tasks, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);

  const strangersTask = Option.getOrThrow(
    await database.run(readAgent(agents.strangers.userId, agents.strangers.id)),
  ).taskId;

  assert.ok(strangersTask !== null);
  const rejected = (reason: string) => ({ status: ACTION_RESULT_STATUS.REJECTED, reason });

  const settle = (taskId: string) =>
    call(AGENT_TOOL.UPDATE_TASK, { taskId, status: TASK_STATUS.CANCELED });

  assert.deepEqual(await settle(tasks.elsewhere), rejected(UPDATE_TASK_REFUSAL.NO_TASK));
  assert.deepEqual(await settle(strangersTask), rejected(UPDATE_TASK_REFUSAL.NO_TASK));
  assert.deepEqual(await settle(randomUUID()), rejected(UPDATE_TASK_REFUSAL.NO_TASK));
  assert.deepEqual(
    await call(AGENT_TOOL.UPDATE_TASK, { taskId: strangersTask, name: "Mine now" }),
    rejected(UPDATE_TASK_REFUSAL.NO_TASK),
  );
  assert.deepEqual(
    await settle("Billing"),
    rejected(
      "Not run: name the task in taskId by the id list_tasks answered or its key, such as ACME-42.",
    ),
  );
  assert.deepEqual(
    await call(AGENT_TOOL.UPDATE_TASK, { taskId: tasks.billing }),
    rejected(UPDATE_TASK_REFUSAL.UNREADABLE),
  );
  assert.deepEqual(
    await call(AGENT_TOOL.UPDATE_TASK, { taskId: tasks.invitations, archived: true }),
    rejected(UPDATE_TASK_REFUSAL.ARCHIVED),
  );

  const owners = [
    [agents.caller.userId, tasks.invitations],
    [agents.otherWorkspaces.userId, tasks.elsewhere],
    [agents.strangers.userId, strangersTask],
  ] as const;

  for (const [userId, taskId] of owners) {
    const read = Option.getOrThrow(
      await database.run(Effect.flatMap(memberDb(userId), (db) => readTask(db, taskId))),
    );

    assert.equal(read.task.status, TASK_STATUS.TODO, taskId);
    assert.notEqual(read.task.name, "Mine now", taskId);
  }
});

test("update_task adds and takes away a task's blocks, which read_task names on both tasks, and refuses a task of another workspace, a stranger's, and a block that closes a cycle, taking back the call's every change", async () => {
  const { workspaceId, plans: tasks, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);

  const strangersTask = Option.getOrThrow(
    await database.run(readAgent(agents.strangers.userId, agents.strangers.id)),
  ).taskId;

  assert.ok(strangersTask !== null);
  const rejected = (reason: string) => ({ status: ACTION_RESULT_STATUS.REJECTED, reason });

  const blockIds = async (taskId: string) => {
    const read = await call(AGENT_TOOL.READ_TASK, { taskId });
    assert.ok(isRecord(read.task), JSON.stringify(read));

    const ids = (side: UnparsedWireValue) =>
      isWireArray(side) ? side.map((each) => (isRecord(each) ? each.id : undefined)) : side;

    return { blockedBy: ids(read.task.blockedBy), blocks: ids(read.task.blocks) };
  };

  const added = await call(
    AGENT_TOOL.UPDATE_TASK,
    { taskId: tasks.billing, blockedBy: { add: [tasks.invitations] } },
    "call-1",
  );

  assert.equal(added.already, false, JSON.stringify(added));
  assert.deepEqual(await blockIds(tasks.billing), { blockedBy: [tasks.invitations], blocks: [] });
  assert.deepEqual(await blockIds(tasks.invitations), { blockedBy: [], blocks: [tasks.billing] });

  const cycle = await call(
    AGENT_TOOL.UPDATE_TASK,
    { taskId: tasks.billing, name: "Seat billing", blocks: { add: [tasks.invitations] } },
    "call-2",
  );

  assert.deepEqual(cycle, rejected(TASK_BLOCK_REFUSAL.CYCLE));

  for (const other of [tasks.elsewhere, strangersTask]) {
    assert.deepEqual(
      await call(AGENT_TOOL.UPDATE_TASK, { taskId: tasks.billing, blocks: { add: [other] } }),
      rejected(TASK_BLOCK_REFUSAL.NO_TASK),
    );
  }

  const billing = Option.getOrThrow(
    await database.run(
      Effect.flatMap(memberDb(agents.caller.userId), (db) => readTask(db, tasks.billing)),
    ),
  );

  assert.notEqual(billing.task.name, "Seat billing", "the refused block took the rename back");
  assert.deepEqual(await blockIds(tasks.billing), { blockedBy: [tasks.invitations], blocks: [] });

  const removed = await call(
    AGENT_TOOL.UPDATE_TASK,
    { taskId: tasks.invitations, blocks: { remove: [tasks.billing] } },
    "call-3",
  );

  assert.equal(removed.already, false, JSON.stringify(removed));
  assert.deepEqual(await blockIds(tasks.billing), { blockedBy: [], blocks: [] });
});

test("update_task puts a task under a parent and takes it out with null, answering the parent as it then stands, and takes a parent in another repository, and refuses one out of the workspace or under which the task would descend from itself, taking back the call's every change", async () => {
  const { workspaceId, plans: tasks, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);
  const { userId } = agents.caller;

  const apart = await database.run(
    createTask(userId, { organizationId: workspaceId, name: "Apart", repository: "acme/apart" }),
  );

  const rejected = (reason: string) => ({ status: ACTION_RESULT_STATUS.REJECTED, reason });

  const parentOf = async (taskId: string) =>
    Option.getOrThrow(
      await database.run(Effect.flatMap(memberDb(userId), (db) => readTaskHeader(db, taskId))),
    ).parentTaskId;

  const under = await call(
    AGENT_TOOL.UPDATE_TASK,
    { taskId: tasks.billing, parentTaskId: tasks.invitations },
    "call-1",
  );

  assert.ok(isRecord(under.task), JSON.stringify(under));
  assert.deepEqual([under.already, under.task.parentTaskId], [false, tasks.invitations]);
  assert.equal(await parentOf(tasks.billing), tasks.invitations);

  const loop = await call(
    AGENT_TOOL.UPDATE_TASK,
    { taskId: tasks.invitations, name: "Seat invitations", parentTaskId: tasks.billing },
    "call-2",
  );

  assert.deepEqual(loop, rejected(UPDATE_TASK_REFUSAL.PARENT_CYCLE));

  const invitations = Option.getOrThrow(
    await database.run(Effect.flatMap(memberDb(userId), (db) => readTask(db, tasks.invitations))),
  );

  assert.notEqual(
    invitations.task.name,
    "Seat invitations",
    "the refused parent took the rename back",
  );
  assert.deepEqual(
    await call(AGENT_TOOL.UPDATE_TASK, { taskId: tasks.billing, parentTaskId: tasks.elsewhere }),
    rejected(UPDATE_TASK_REFUSAL.NO_PARENT),
  );
  assert.equal(await parentOf(tasks.billing), tasks.invitations);
  await call(AGENT_TOOL.UPDATE_TASK, { taskId: tasks.billing, parentTaskId: apart.id });
  assert.equal(await parentOf(tasks.billing), apart.id);

  const out = await call(
    AGENT_TOOL.UPDATE_TASK,
    { taskId: tasks.billing, parentTaskId: null },
    "call-3",
  );

  assert.ok(isRecord(out.task), JSON.stringify(out));
  assert.deepEqual([out.already, out.task.parentTaskId], [false, null]);
  assert.equal(await parentOf(tasks.billing), null);
});

test("read_page reads a page a teammate showed on another task of the caller's workspace, which read_task lists on its pages, its newest version or one named, its HTML cut on a line to the bound, and nothing of another workspace's, a version never written, or a call naming no version", async () => {
  const { workspaceId, plans: tasks, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);
  const bob = agents.teammates.userId;
  const rows = Array.from({ length: 3_000 }, (_, at) => `<p>row ${at}</p>`).join("\n");

  const shown = Option.getOrThrow(
    await database.run(
      writePage(
        bob,
        taskPageOwner(tasks.billing),
        { title: "Seats", html: "<h1>One</h1>" },
        { kind: PAGE_SHOWER.AGENT, agentId: agents.teammates.id },
      ),
    ),
  );

  await database.run(
    writePage(
      bob,
      taskPageOwner(tasks.billing),
      { pageId: shown.id, title: "Seats by month", html: rows },
      { kind: PAGE_SHOWER.AGENT, agentId: agents.teammates.id },
    ),
  );

  const elsewhere = Option.getOrThrow(
    await database.run(
      writePage(
        agents.otherWorkspaces.userId,
        taskPageOwner(tasks.elsewhere),
        { title: "Theirs", html: "<p/>" },
        { kind: PAGE_SHOWER.AGENT, agentId: agents.otherWorkspaces.id },
      ),
    ),
  );

  const page = (answer: WireRecord) => (isRecord(answer.page) ? answer.page : {});

  expect((await call(AGENT_TOOL.READ_TASK, { taskId: tasks.billing })).pages).toEqual([
    {
      id: shown.id,
      title: "Seats by month",
      newestVersion: 2,
      shownBy: { agentId: agents.teammates.id, name: expect.any(String) },
    },
  ]);
  expect((await call(AGENT_TOOL.READ_TASK, { taskId: tasks.invitations })).pages).toEqual([]);

  const newest = await call(AGENT_TOOL.READ_PAGE, { pageId: shown.id, version: "newest" });
  assert.equal(newest.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(newest));
  const read = page(newest);
  assert.deepEqual(
    [read.title, read.version, read.newestVersion, read.task, read.isYourTask],
    ["Seats by month", 2, 2, { id: tasks.billing, name: "Billing" }, false],
  );
  assert.ok(isWireString(read.html) && read.html.length <= 40_000 && read.html.endsWith("</p>\n"));
  assert.equal(
    (isWireString(read.html) ? read.html.length : 0) + Number(read.leftOutChars),
    rows.length,
  );
  const first = page(await call(AGENT_TOOL.READ_PAGE, { pageId: shown.id, version: 1 }));
  expect(first).toMatchObject({
    version: 1,
    html: "<h1>One</h1>",
    offset: 0,
    totalChars: 12,
    leftOutChars: 0,
    nextOffset: null,
  });

  const refused = { status: ACTION_RESULT_STATUS.REJECTED, reason: READ_PAGE_REFUSAL.NO_PAGE };
  assert.deepEqual(await call(AGENT_TOOL.READ_PAGE, { pageId: shown.id, version: 3 }), refused);
  assert.deepEqual(
    await call(AGENT_TOOL.READ_PAGE, { pageId: elsewhere.id, version: "newest" }),
    refused,
  );

  const unreadable = {
    status: ACTION_RESULT_STATUS.REJECTED,
    reason: READ_PAGE_REFUSAL.UNREADABLE,
  };

  assert.deepEqual(await call(AGENT_TOOL.READ_PAGE, { pageId: shown.id, version: 0 }), unreadable);
  assert.deepEqual(await call(AGENT_TOOL.READ_PAGE, { pageId: shown.id }), unreadable);

  for (const offset of [-1, 1.5]) {
    expect(
      await call(AGENT_TOOL.READ_PAGE, { pageId: shown.id, version: "newest", offset }),
    ).toEqual(unreadable);
  }
});

test("read_page read on from each nextOffset gives back a long page whole, past a line longer than one read and without halving an emoji, and nothing from its end on", async () => {
  const { plans: tasks, workspaceId, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);

  const written = async (html: string) =>
    Option.getOrThrow(
      await database.run(
        writePage(
          agents.caller.userId,
          taskPageOwner(tasks.billing),
          { title: "Seats", html },
          { kind: PAGE_SHOWER.AGENT, agentId: agents.caller.id },
        ),
      ),
    ).id;

  const readAt = async (pageId: string, offset: number) => {
    const { page } = await call(AGENT_TOOL.READ_PAGE, { pageId, version: 1, offset });
    assert.ok(isRecord(page) && isWireString(page.html));

    return { ...page, html: page.html };
  };

  const chunksOf = async (html: string) => {
    const pageId = await written(html);
    const chunks: string[] = [];
    let offset: number | null = 0;

    while (offset !== null) {
      const read = await readAt(pageId, offset);
      const end: number = offset + read.html.length;
      expect(end).toBeGreaterThan(offset);
      expect(read).toMatchObject({
        offset,
        totalChars: html.length,
        leftOutChars: html.length - end,
        nextOffset: end === html.length ? null : end,
      });
      chunks.push(read.html);
      offset = end === html.length ? null : end;
    }

    expect(chunks.join("")).toBe(html);

    return chunks;
  };

  const rows = Array.from({ length: 6_000 }, (_, at) => `<p>row ${at}</p>`).join("\n");
  const rowChunks = await chunksOf(rows);
  expect(rowChunks.length).toBeGreaterThan(2);
  expect(rowChunks.slice(0, -1).every((chunk) => chunk.endsWith("</p>\n"))).toBe(true);

  const font = `@font-face{src:url(data:font/woff2;base64,${"QUJD".repeat(25_000)})}`;
  const fontChunks = await chunksOf(`<style>\n${font}\n</style>\n<h1>Seats</h1>`);
  expect(fontChunks.slice(0, 3)).toEqual([
    "<style>\n",
    font.slice(0, 40_000),
    font.slice(40_000, 80_000),
  ]);

  const [beforeEmoji] = await chunksOf(`${"a".repeat(39_999)}🚀${"b".repeat(10)}`);
  expect(beforeEmoji).toBe("a".repeat(39_999));

  const short = await written("<h1>One</h1>");

  for (const offset of [12, 500]) {
    expect(await readAt(short, offset)).toMatchObject({
      html: "",
      offset,
      totalChars: 12,
      leftOutChars: 0,
      nextOffset: null,
    });
  }
});

test("create_section, update_task's sectionId, and delete_section keep the caller's starter's own sidebar sections of its workspace, as list_tasks then names them and the Mac reads them, once under the call's key, and reach no section or task of another workspace", async () => {
  const { workspaceId, elsewhere, plans: taskIds, agents } = await openWorkspaces();
  const { caller, teammates } = agents;
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), caller, agentSessions.services);

  const sectionsOf = async (userId: string, inWorkspace: string) => {
    const kept = await database.run(Effect.flatMap(memberDb(userId), listTaskSections));
    const sections = kept.sections.filter((section) => section.workspaceId === inWorkspace);
    const ids = new Set(sections.map((section) => section.id));

    return { sections, entries: kept.entries.filter((entry) => ids.has(entry.sectionId)) };
  };

  const made = await call(AGENT_TOOL.CREATE_SECTION, { title: " Growth ", emoji: "🚀" }, "call-1");
  assert.equal(made.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(made));
  assert.ok(isRecord(made.section) && isWireString(made.section.id));
  const growth = made.section.id;
  assert.equal(made.section.title, "Growth");
  assert.deepEqual(await call(AGENT_TOOL.CREATE_SECTION, { title: "Billing" }, "call-1"), made);
  const kept = await sectionsOf(caller.userId, workspaceId);
  assert.deepEqual(
    kept.sections.map((section) => [section.id, section.title, section.icon]),
    [[growth, "Growth", { kind: "emoji", emoji: "🚀" }]],
  );
  assert.deepEqual(await call(AGENT_TOOL.CREATE_SECTION, { title: "  " }), {
    status: ACTION_RESULT_STATUS.REJECTED,
    reason: TASK_SECTION_TOOL_REFUSAL.UNREADABLE_CREATE,
  });

  const move = (taskId: string, sectionId: string | null, callId?: string) =>
    call(AGENT_TOOL.UPDATE_TASK, { taskId, sectionId }, callId);

  const moved = await move(taskIds.billing, growth);
  assert.equal(moved.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(moved));
  assert.ok(isRecord(moved.task));
  assert.deepEqual(
    [moved.task.name, moved.task.section, moved.already],
    ["Billing", { id: growth, title: "Growth" }, false],
  );
  assert.equal((await move(taskIds.billing, growth, "call-again")).already, true);
  const bare = await call(AGENT_TOOL.LIST_TASKS, {});
  assert.ok(isWireArray(bare.tasks) && bare.sections === undefined, JSON.stringify(bare));

  for (const task of bare.tasks) {
    expect(task).not.toHaveProperty("sectionId");
    expect(task).not.toHaveProperty("followers");
  }

  const listed = await call(AGENT_TOOL.LIST_TASKS, { include: ["followers", "sections"] });
  assert.deepEqual(listed.sections, [{ id: growth, title: "Growth" }]);
  assert.ok(isWireArray(listed.tasks));
  assert.deepEqual(
    Object.fromEntries(
      listed.tasks.flatMap((task) => (isRecord(task) ? [[task.id, task.sectionId]] : [])),
    ),
    { [taskIds.billing]: growth, [taskIds.invitations]: null },
  );
  assert.ok(listed.tasks.every((task) => isRecord(task) && isWireArray(task.followers)));
  assert.deepEqual((await sectionsOf(teammates.userId, workspaceId)).sections, []);

  const theirs = randomUUID();

  const madeElsewhere = await database.run(
    Effect.flatMap(memberDb(caller.userId), (db) =>
      writeTaskSections(db, {
        kind: TASK_SECTION_WRITE.CREATE,
        id: theirs,
        workspaceId: elsewhere,
        title: "Elsewhere",
      }),
    ),
  );

  assert.ok(Option.isSome(madeElsewhere));
  assert.deepEqual(await move(taskIds.invitations, theirs), {
    status: ACTION_RESULT_STATUS.REJECTED,
    reason: UPDATE_TASK_REFUSAL.NO_SECTION,
  });
  assert.deepEqual(await move(taskIds.elsewhere, growth), {
    status: ACTION_RESULT_STATUS.REJECTED,
    reason: UPDATE_TASK_REFUSAL.NO_TASK,
  });
  assert.deepEqual(await call(AGENT_TOOL.DELETE_SECTION, { sectionId: theirs }), {
    ...NO_SECTION_DELETED,
  });
  assert.deepEqual((await call(AGENT_TOOL.LIST_TASKS, { include: ["sections"] })).sections, [
    { id: growth, title: "Growth" },
  ]);
  assert.equal((await sectionsOf(caller.userId, elsewhere)).sections.length, 1);

  const out = await move(taskIds.billing, null);
  assert.equal(isRecord(out.task) && out.task.section, null, JSON.stringify(out));
  assert.deepEqual((await sectionsOf(caller.userId, workspaceId)).entries, []);

  const both = await call(AGENT_TOOL.UPDATE_TASK, {
    taskId: taskIds.billing,
    name: "Billing v2",
    sectionId: growth,
  });

  assert.equal(both.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(both));
  assert.deepEqual(await call(AGENT_TOOL.DELETE_SECTION, { sectionId: growth }), {
    status: ACTION_RESULT_STATUS.ACCEPTED,
    section: { id: growth, title: "Growth" },
    tasksBackUnderTasks: 1,
  });
  assert.deepEqual(await sectionsOf(caller.userId, workspaceId), { sections: [], entries: [] });

  const stillThere = await database.run(
    Effect.flatMap(memberDb(teammates.userId), (db) => readTask(db, taskIds.billing)),
  );

  assert.ok(Option.isSome(stillThere), "deleting a section deletes none of its tasks");
  assert.deepEqual(await call(AGENT_TOOL.DELETE_SECTION, { sectionId: growth }), {
    ...NO_SECTION_DELETED,
  });
});

test("list_tasks narrows to a parent's direct sub-tasks by its id or key, or to the top-level tasks by none", async () => {
  const { workspaceId, plans: tasks, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const alice = agents.caller.userId;
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);

  const under = (name: string, parentTaskId: string) =>
    database.run(createTask(alice, { organizationId: workspaceId, name, parentTaskId }));

  const child = await under("Child", tasks.billing);
  const grandchild = await under("Grandchild", child.id);

  const listed = async (parentTaskId: string) =>
    listedIds(await call(AGENT_TOOL.LIST_TASKS, { parentTaskId }), "tasks");

  const read = await call(AGENT_TOOL.READ_TASK, { taskId: tasks.billing });
  assert.ok(isRecord(read.task) && isWireString(read.task.key), JSON.stringify(read));

  expect(await listed(tasks.billing)).toEqual([child.id]);
  expect(await listed(read.task.key)).toEqual([child.id]);
  expect(await listed(child.id)).toEqual([grandchild.id]);
  expect(await listed(grandchild.id)).toEqual([]);
  expect((await listed("none")).toSorted()).toEqual([tasks.billing, tasks.invitations].toSorted());
  expect((await call(AGENT_TOOL.LIST_TASKS, { parentTaskId: "a task" })).status).toBe(
    ACTION_RESULT_STATUS.REJECTED,
  );
});

test("update_task names its task and the tasks it blocks by their keys, read in the caller's workspace, and refuses a key of another workspace's prefix", async () => {
  const { workspaceId, plans: taskIds, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);

  const keyOf = async (taskId: string) => {
    const read = await call(AGENT_TOOL.READ_TASK, { taskId });

    assert.ok(isRecord(read.task) && isWireString(read.task.key), JSON.stringify(read));

    return read.task.key;
  };

  const billing = await keyOf(taskIds.billing);
  const invitations = await keyOf(taskIds.invitations);

  const changed = await call(AGENT_TOOL.UPDATE_TASK, {
    taskId: billing,
    priority: TASK_PRIORITY.HIGH,
    blocks: { add: [invitations] },
  });

  assert.equal(changed.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(changed));
  assert.ok(isRecord(changed.task), JSON.stringify(changed));
  assert.deepEqual(
    [changed.task.id, changed.task.priority, changed.task.blocks],
    [
      taskIds.billing,
      TASK_PRIORITY.HIGH,
      [{ id: taskIds.invitations, name: "Teammate invitations", status: TASK_STATUS.TODO }],
    ],
  );

  const [prefix, number] = billing.split("-");
  const otherPrefix = prefix === "ZZZZ" ? "YYYY" : "ZZZZ";
  assert.deepEqual(
    await call(AGENT_TOOL.UPDATE_TASK, { taskId: `${otherPrefix}-${number}`, name: "Renamed" }),
    {
      status: ACTION_RESULT_STATUS.REJECTED,
      reason:
        `Not run: the key in taskId names no task of your workspace, whose keys open with ${prefix}-; ` +
        `name it by a key such as ${billing}, or by the id list_tasks answered.`,
    },
  );
});

const withoutTable = async (table: string, asking: () => Promise<WireRecord>) => {
  const rename = (from: string, to: string) =>
    database.run(Database.use((db) => db.execute(sql.raw(`alter table ${from} rename to ${to}`))));

  await rename(table, `${table}_away`);

  try {
    return await asking();
  } finally {
    await rename(`${table}_away`, table);
  }
};

test("create_task and read_task refuse in the task's own words when the store fails, and create_task asks for a changed call when its id is taken", async () => {
  const { workspaceId, elsewhere, plans: tasks, agents } = await openWorkspaces();
  const { caller, otherWorkspaces } = agents;
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), caller, agentSessions.services);
  const asked = { name: "Unsaved", status: TASK_STATUS.TODO };

  const notSaved = {
    status: ACTION_RESULT_STATUS.REJECTED,
    reason: "Not run: the task could not be saved just now. The call may be made again.",
  };

  expect(
    await withoutTable("organization", () => call(AGENT_TOOL.CREATE_TASK, asked, "call-unsaved")),
  ).toEqual(notSaved);
  expect(
    await withoutTable("follower", () => call(AGENT_TOOL.READ_TASK, { taskId: tasks.invitations })),
  ).toEqual({
    status: ACTION_RESULT_STATUS.REJECTED,
    reason: "Not read: the task could not be read just now. The call may be made again.",
  });

  await database.run(
    Effect.flatMap(memberDb(otherWorkspaces.userId), (db) =>
      createTaskCommittedOnce(db, {
        id: calledId(caller.userId, "call-taken"),
        organizationId: elsewhere,
        name: "Taken",
        repository: RELAY_FULL_NAME,
      }),
    ),
  );

  expect(await call(AGENT_TOOL.CREATE_TASK, asked, "call-taken")).toEqual({
    status: ACTION_RESULT_STATUS.REJECTED,
    reason:
      "Not made: the id this call gives its task is already taken, and the same call again takes " +
      "the same id; change the name or description and call again.",
  });
  expect(await tasksNamed(caller.userId, workspaceId, "Unsaved")).toEqual([]);
});

test("list_tasks, update_task, change_task_relation, create_section, and delete_section refuse in their own words when the store fails", async () => {
  const { workspaceId, plans: tasks, agents } = await openWorkspaces();
  const { caller } = agents;
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), caller, agentSessions.services);

  const refused = (reason: string) => ({ status: ACTION_RESULT_STATUS.REJECTED, reason });

  const taskNotSaved = refused(
    "Not run: the task could not be saved just now. The call may be made again.",
  );

  const sectionsNotWritten = refused(
    "Not run: the sections could not be written just now. The call may be made again.",
  );

  const changeRelation = () =>
    database.run(
      Effect.gen(function* () {
        const agentSessionsAs = yield* sessionsRouter;

        return yield* runChangeTaskRelation(
          {
            caller: {
              kind: AGENT_CALLER.MEMBER,
              userId: caller.userId,
              workspaceId,
              clientId: "test-client",
            },
            agentSessions: agentSessionsAs(caller.userId),
            agentSessionsAs,
            writer: storeWriter({ tools: CODER_TOOL_SET }),
            clientKey: randomUUID(),
          },
          unparsedWire({
            taskId: tasks.billing,
            otherTaskId: tasks.invitations,
            from: TASK_RELATION_KIND.BLOCKS,
            to: TASK_RELATION_KIND.BLOCKED_BY,
          }),
        );
      }).pipe(
        Effect.provide(
          Layer.mergeAll(agentSessions.services, modelCatalogOf(CATALOG), memorySandbox().layer),
        ),
      ),
    );

  expect(
    await withoutTable("follower", () => call(AGENT_TOOL.LIST_TASKS, { include: ["followers"] })),
  ).toEqual(
    refused("Not listed: the tasks could not be read just now. The call may be made again."),
  );
  expect(
    await withoutTable("task_section", () =>
      call(AGENT_TOOL.UPDATE_TASK, { taskId: tasks.billing, sectionId: null }),
    ),
  ).toEqual(taskNotSaved);
  expect(
    await withoutTable("inbox_item", () =>
      call(AGENT_TOOL.UPDATE_TASK, { taskId: tasks.billing, status: TASK_STATUS.DONE }),
    ),
  ).toEqual(taskNotSaved);
  expect(await withoutTable("task_block", changeRelation)).toEqual(
    refused("Not run: the relation could not be saved just now. The call may be made again."),
  );
  expect(
    await withoutTable("task_section", () => call(AGENT_TOOL.CREATE_SECTION, { title: "Growth" })),
  ).toEqual(sectionsNotWritten);
  expect(
    await withoutTable("task_section", () =>
      call(AGENT_TOOL.DELETE_SECTION, { sectionId: randomUUID() }),
    ),
  ).toEqual(sectionsNotWritten);
});

test("read_task reads a teammate's task of the caller's workspace by its id or its key with its description as saved, reads a long description on from each nextOffset, and reads no task of another workspace", async () => {
  const { workspaceId, plans: taskIds, agents } = await openWorkspaces();
  const { caller, teammates } = agents;
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), caller, agentSessions.services);
  const description = "# Billing\n\nCharge by seat.";
  assert.ok(
    Option.isSome(
      await database.run(
        Effect.flatMap(memberDb(teammates.userId), (db) =>
          saveDescriptionText(db, taskIds.billing, description),
        ),
      ),
    ),
  );

  const read = await call(AGENT_TOOL.READ_TASK, { taskId: taskIds.billing });
  assert.equal(read.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(read));
  assert.ok(isRecord(read.task) && isRecord(read.description));
  assert.deepEqual(
    [read.task.name, read.task.isYourTask, read.task.startedByUserId],
    ["Billing", false, teammates.userId],
  );
  assert.deepEqual(read.description, {
    text: description,
    offset: 0,
    totalChars: description.length,
    leftOutChars: 0,
    nextOffset: null,
    saved: true,
  });
  const own = await call(AGENT_TOOL.READ_TASK, { taskId: taskIds.invitations });
  assert.equal(isRecord(own.task) && own.task.isYourTask, true, JSON.stringify(own));

  const byKey = await call(AGENT_TOOL.READ_TASK, { taskId: read.task.key });
  assert.equal(isRecord(byKey.task) && byKey.task.id, taskIds.billing, JSON.stringify(byKey));

  assert.ok(isWireString(read.task.key));
  const [prefix, number] = read.task.key.split("-");
  const otherPrefix = prefix === "ZZZZ" ? "YYYY" : "ZZZZ";
  assert.deepEqual(await call(AGENT_TOOL.READ_TASK, { taskId: `${otherPrefix}-${number}` }), {
    status: ACTION_RESULT_STATUS.REJECTED,
    reason: readTaskOtherPrefixRefusal({ prefix: String(prefix), key: read.task.key }),
  });

  const line = `${"x".repeat(999)}\n`;
  const long = line.repeat(41);
  await database.run(
    Effect.flatMap(memberDb(teammates.userId), (db) =>
      saveDescriptionText(db, taskIds.billing, long),
    ),
  );

  const readAt = async (offset?: number) =>
    (
      await call(AGENT_TOOL.READ_TASK, {
        taskId: taskIds.billing,
        ...(offset === undefined ? undefined : { offset }),
      })
    ).description;

  expect(await readAt()).toEqual({
    text: line.repeat(40),
    offset: 0,
    totalChars: 41_000,
    leftOutChars: 1_000,
    nextOffset: 40_000,
    saved: true,
  });

  for (const [offset, text] of [
    [40_000, line],
    [41_000, ""],
    [50_000, ""],
  ] as const) {
    expect(await readAt(offset)).toEqual({
      text,
      offset,
      totalChars: 41_000,
      leftOutChars: 0,
      nextOffset: null,
      saved: true,
    });
  }

  const emoji = `${"a".repeat(39_999)}🚀b`;
  await database.run(
    Effect.flatMap(memberDb(teammates.userId), (db) =>
      saveDescriptionText(db, taskIds.billing, emoji),
    ),
  );
  expect(await readAt()).toMatchObject({ text: "a".repeat(39_999), nextOffset: 39_999 });
  expect(await readAt(39_999)).toMatchObject({ text: "🚀b", nextOffset: null });

  for (const offset of [-1, 1.5]) {
    expect(await call(AGENT_TOOL.READ_TASK, { taskId: taskIds.billing, offset })).toEqual({
      status: ACTION_RESULT_STATUS.REJECTED,
      reason: READ_TASK_REFUSAL.UNREADABLE,
    });
  }

  const briefed = await database.run(
    createTask(teammates.userId, {
      organizationId: workspaceId,
      name: "Bulk invites",
      brief: "Allow admins to bulk invite members.",
    }),
  );

  const withBrief = await call(AGENT_TOOL.READ_TASK, { taskId: briefed.id });
  assert.equal(
    isRecord(withBrief.task) && withBrief.task.brief,
    "Allow admins to bulk invite members.",
  );
  assert.equal(isRecord(read.task) && read.task.brief, null);

  for (const taskId of [taskIds.elsewhere, randomUUID(), `${prefix}-99999`]) {
    assert.deepEqual(await call(AGENT_TOOL.READ_TASK, { taskId }), {
      status: ACTION_RESULT_STATUS.REJECTED,
      reason: READ_TASK_REFUSAL.NO_TASK,
    });
  }

  assert.deepEqual(await call(AGENT_TOOL.READ_TASK, { taskId: "not-an-id" }), {
    status: ACTION_RESULT_STATUS.REJECTED,
    reason: READ_TASK_REFUSAL.UNREADABLE,
  });
});

test("create_task, update_task, list_tasks, and read_task carry a task's assignee by their mention link, list_tasks narrows by it, and one who is no member is refused", async () => {
  const { workspaceId, plans: taskIds, agents } = await openWorkspaces();
  const { caller, teammates, strangers, otherWorkspaces } = agents;
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), caller, agentSessions.services);

  const taskOf = (answer: WireRecord) =>
    isRecord(answer.task) ? answer.task : assert.fail(JSON.stringify(answer));

  const listedIds = async (input: WireBoundaryInput) => {
    const listed = await call(AGENT_TOOL.LIST_TASKS, input);
    assert.ok(isWireArray(listed.tasks), JSON.stringify(listed));

    return listed.tasks.map((each) => (isRecord(each) ? each.id : undefined));
  };

  const personLink = (userId: string) =>
    `https://vespin.dev/workspace-${workspaceId}/person/${userId}`;

  const filed = taskOf(
    await call(
      AGENT_TOOL.CREATE_TASK,
      {
        name: "Refund export",
        status: TASK_STATUS.TODO,
        assignee: `[@Bob](${personLink(teammates.userId)})`,
      },
      "call-assigned",
    ),
  );

  assert.ok(isWireString(filed.id) && isWireString(filed.assignee), JSON.stringify(filed));
  assert.ok(filed.assignee.endsWith(`(${personLink(teammates.userId)})`), filed.assignee);
  const filedId = filed.id;

  const stored = Option.getOrThrow(
    await database.run(Effect.flatMap(memberDb(caller.userId), (db) => readTask(db, filedId))),
  );

  assert.equal(stored.task.assignee?.userId, teammates.userId);

  assert.deepEqual(await listedIds({ assignee: filed.assignee }), [filed.id]);
  assert.deepEqual(await listedIds({ assignee: personLink(teammates.userId) }), [filed.id]);
  const unassigned = await listedIds({ assignee: null });
  assert.ok(unassigned.includes(taskIds.billing) && !unassigned.includes(filed.id));
  assert.equal(
    taskOf(await call(AGENT_TOOL.READ_TASK, { taskId: filed.id })).assignee,
    filed.assignee,
  );

  const child = taskOf(
    await call(
      AGENT_TOOL.CREATE_TASK,
      { name: "Child", status: TASK_STATUS.TODO, parentTaskId: filed.id },
      "call-child",
    ),
  );

  assert.ok(isWireString(child.id), JSON.stringify(child));
  const childId = child.id;
  assert.equal(
    Option.getOrThrow(
      await database.run(Effect.flatMap(memberDb(caller.userId), (db) => readTask(db, childId))),
    ).task.assignee,
    undefined,
  );

  const cleared = await call(
    AGENT_TOOL.UPDATE_TASK,
    { taskId: filed.id, assignee: null },
    "call-clear",
  );

  assert.deepEqual([cleared.already, taskOf(cleared).assignee], [false, null]);

  const again = await call(
    AGENT_TOOL.UPDATE_TASK,
    { taskId: filed.id, assignee: null },
    "call-again",
  );

  assert.equal(again.already, true, JSON.stringify(again));

  const started = await call(
    AGENT_TOOL.UPDATE_TASK,
    { taskId: filed.id, status: TASK_STATUS.IN_PROGRESS },
    "call-started",
  );

  assert.deepEqual(
    [taskOf(started).status, taskOf(started).assignee],
    [TASK_STATUS.IN_PROGRESS, null],
  );

  const mine = await call(
    AGENT_TOOL.UPDATE_TASK,
    { taskId: taskIds.billing, assignee: personLink(caller.userId) },
    "call-mine",
  );

  assert.ok(
    String(taskOf(mine).assignee).endsWith(`(${personLink(caller.userId)})`),
    JSON.stringify(mine),
  );

  for (const assignee of [personLink(strangers.userId), "Bob, please"]) {
    assert.deepEqual(await call(AGENT_TOOL.UPDATE_TASK, { taskId: filed.id, assignee }), {
      status: ACTION_RESULT_STATUS.REJECTED,
      reason: UPDATE_TASK_REFUSAL.NOT_MEMBER,
    });
  }

  assert.deepEqual(
    await call(
      AGENT_TOOL.CREATE_TASK,
      {
        name: "Elsewhere's",
        status: TASK_STATUS.TODO,
        assignee: personLink(otherWorkspaces.userId),
      },
      "call-elsewhere",
    ),
    { status: ACTION_RESULT_STATUS.REJECTED, reason: CREATE_TASK_REFUSAL.NOT_MEMBER },
  );
  assert.equal(
    Option.getOrThrow(
      await database.run(Effect.flatMap(memberDb(caller.userId), (db) => readTask(db, filedId))),
    ).task.assignee,
    undefined,
  );
});

test("update_task puts a task under a Manager by its agent link or bare id, which read_task and list_tasks answer back unless the Manager is its starter's alone to see, and refuses any agent that is no Manager of the workspace", async () => {
  const { workspaceId, elsewhere, plans: tasks, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);
  const alice = agents.caller.userId;
  const release = await database.run(openManagerAgent(alice, workspaceId));
  const foreign = await database.run(openManagerAgent(alice, elsewhere));

  const agentLink = (agentId: string) =>
    `https://vespin.dev/workspace-${workspaceId}/agent/${agentId}`;

  const taskOf = (answer: WireRecord) =>
    isRecord(answer.task) ? answer.task : assert.fail(JSON.stringify(answer));

  const put = taskOf(
    await call(
      AGENT_TOOL.UPDATE_TASK,
      { taskId: tasks.invitations, manager: `[@Release](${agentLink(release.id)})` },
      "call-put",
    ),
  );

  assert.ok(
    isWireString(put.manager) && put.manager.endsWith(`(${agentLink(release.id)})`),
    JSON.stringify(put),
  );
  assert.equal(
    Option.getOrThrow(
      await database.run(Effect.flatMap(memberDb(alice), (db) => readTask(db, tasks.invitations))),
    ).task.manager?.agentId,
    release.id,
  );

  assert.equal(
    taskOf(await call(AGENT_TOOL.READ_TASK, { taskId: tasks.invitations })).manager,
    put.manager,
  );
  const listed = await call(AGENT_TOOL.LIST_TASKS, {});
  assert.ok(isWireArray(listed.tasks), JSON.stringify(listed));
  assert.deepEqual(
    listed.tasks
      .filter((each) => isRecord(each) && each.id === tasks.invitations)
      .map((each) => (isRecord(each) ? each.manager : undefined)),
    [put.manager],
  );

  for (const manager of [release.id, ` ${release.id.toUpperCase()} `]) {
    const named = taskOf(
      await call(AGENT_TOOL.UPDATE_TASK, { taskId: tasks.invitations, manager }, "call-bare"),
    );

    assert.equal(named.manager, put.manager, JSON.stringify(named));
  }

  for (const manager of [
    agentLink(agents.teammates.id),
    agentLink(foreign.id),
    agents.teammates.id,
    foreign.id,
    "Release, please",
    release.id.slice(0, -1),
  ]) {
    assert.deepEqual(await call(AGENT_TOOL.UPDATE_TASK, { taskId: tasks.invitations, manager }), {
      status: ACTION_RESULT_STATUS.REJECTED,
      reason: UPDATE_TASK_REFUSAL.NOT_MANAGER,
    });
  }

  const cleared = await call(
    AGENT_TOOL.UPDATE_TASK,
    { taskId: tasks.invitations, manager: null },
    "call-clear",
  );

  assert.deepEqual([cleared.already, taskOf(cleared).manager], [false, null]);

  const own = await database.run(openManagerAgent(alice, workspaceId));
  await database.run(
    Effect.gen(function* () {
      yield* (yield* Database)
        .update(agentTable)
        .set({ githubAccess: GITHUB_ACCESS.TOKEN, repository: RELAY_FULL_NAME })
        .where(eq(agentTable.id, own.id));
    }),
  );

  const privately = await call(
    AGENT_TOOL.UPDATE_TASK,
    { taskId: tasks.invitations, manager: agentLink(own.id) },
    "call-private",
  );

  assert.equal(taskOf(privately).manager, null, JSON.stringify(privately));
  assert.equal(
    taskOf(await call(AGENT_TOOL.READ_TASK, { taskId: tasks.invitations })).manager,
    null,
  );
  assert.equal(
    Option.getOrThrow(
      await database.run(Effect.flatMap(memberDb(alice), (db) => readTask(db, tasks.invitations))),
    ).task.manager?.agentId,
    own.id,
  );
});

test("list_workspace_members answers the members of the agent's own workspace alone, each by a mention link update_task takes as its assignee", async () => {
  const { workspaceId, plans, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);

  const listed = await call(AGENT_TOOL.LIST_WORKSPACE_MEMBERS, {});

  assert.equal(listed.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(listed));
  assert.ok(isWireArray(listed.members));
  assert.deepEqual(
    listed.members.map((each) => (isRecord(each) ? [each.userId, each.role] : each)),
    [
      [agents.caller.userId, "owner"],
      [agents.teammates.userId, "member"],
    ],
  );

  const bob = listed.members[1];
  assert.ok(isRecord(bob) && isWireString(bob.mention));

  const assigned = await call(AGENT_TOOL.UPDATE_TASK, {
    taskId: plans.invitations,
    assignee: bob.mention,
  });

  assert.equal(assigned.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(assigned));
  assert.equal(
    Option.getOrThrow(
      await database.run(
        Effect.flatMap(memberDb(agents.caller.userId), (db) => readTask(db, plans.invitations)),
      ),
    ).task.assignee?.userId,
    agents.teammates.userId,
  );
});

test("list_tasks counts each task's open pull requests once and its agents at work, leaving out paused and archived agents and those the caller cannot open", async () => {
  const { workspaceId, plans: tasks, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const alice = agents.caller.userId;
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);
  const hidden = await agentOn(alice, tasks.billing);
  const paused = await agentOn(alice, tasks.invitations);

  const publish = (agent: StartedAgent, number: number, state: PullRequestState) =>
    Effect.flatMap(memberDb(agent.userId), (db) =>
      recordAgentPullRequests(db, agent.id, [
        {
          repository: RELAY_FULL_NAME,
          headBranch: `agent/${number}`,
          pullRequest: {
            number,
            title: "Expire teammate invitations",
            url: `https://github.com/${RELAY_FULL_NAME}/pull/${number}`,
            state,
            checks: CHECK_SUMMARY.PASSING,
            additions: 12,
            deletions: 3,
            changedFiles: 2,
          },
          failedChecks: [],
        },
      ]),
    );

  await turnOn(agents.caller, false);
  await turnOn(agents.archived, false);
  await turnOn(agents.teammates, true);
  await turnOn(hidden, false);
  const pausedTurn = await turnOn(paused, false);
  await database.run(
    Effect.gen(function* () {
      yield* publish(agents.caller, 41, PULL_REQUEST_STATE.OPEN);
      yield* publish(paused, 41, PULL_REQUEST_STATE.OPEN);
      yield* publish(agents.caller, 42, PULL_REQUEST_STATE.MERGED);
      yield* publish(agents.archived, 43, PULL_REQUEST_STATE.DRAFT);
      yield* publish(hidden, 44, PULL_REQUEST_STATE.OPEN);
      const db = yield* Database;
      yield* db
        .update(turns)
        .set({ status: TURN_STATUS.PAUSED, waitsUntil: new Date(NOW) })
        .where(eq(turns.id, pausedTurn));
      yield* db
        .update(agentTable)
        .set({ githubAccess: GITHUB_ACCESS.TOKEN, repository: "acme/private" })
        .where(eq(agentTable.id, hidden.id));
    }),
  );

  const listed = await call(AGENT_TOOL.LIST_TASKS, {});
  assert.ok(isWireArray(listed.tasks), JSON.stringify(listed));
  expect(listed.tasks).toHaveLength(2);
  expect(listed.tasks).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ id: tasks.invitations, openPrCount: 2, activeAgentCount: 1 }),
      expect.objectContaining({ id: tasks.billing, openPrCount: 0, activeAgentCount: 0 }),
    ]),
  );

  const own = await database.run(
    Effect.flatMap(memberDb(alice), (db) => readTaskCounts(db, [tasks.billing])),
  );

  expect(own.get(tasks.billing)).toEqual({ openPrCount: 1, activeAgentCount: 1 });
});
