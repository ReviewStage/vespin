import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { writeMemberPreferences } from "@repo/database/models/account-store";
import {
  createAgent,
  fillAgentTitle,
  readAgent,
  readAgentOfConversation,
  updateManagerInstructionsCommitted,
} from "@repo/database/models/agent-store";
import { registerDevice } from "@repo/database/models/device-store";
import { queryManagerChat } from "@repo/database/models/manager-chat-messages";
import { listManagerMembers } from "@repo/database/models/manager-member-store";
import {
  listMemories,
  listPinnedMemories,
  rememberMemory,
  WORKSPACE_MEMORIES,
} from "@repo/database/models/memory-store";
import { removeWorkspaceMember } from "@repo/database/models/organization-store";
import { linkOrigins, readSubjectOrigins } from "@repo/database/models/origins";
import { claimRuntimeSession } from "@repo/database/models/recorded-session";
import { listTaskFollowers } from "@repo/database/models/task-follower-store";
import { readTask } from "@repo/database/models/task-store";
import { storeWriter } from "@repo/database/models/writer";
import { ORIGIN_KIND, ORIGIN_LINK_HOW, ORIGIN_SUBJECT } from "@repo/database/origin-vocabulary";
import { agentTable } from "@repo/database/schemas/agent";
import { device } from "@repo/database/schemas/device";
import { origin } from "@repo/database/schemas/origin";
import { messages, turns } from "@repo/database/schemas/storage";
import { task } from "@repo/database/schemas/task";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import {
  createTask,
  DEVICE_LAYOUT,
  openHostedStoreTestDatabase,
  openPrivateManager,
  openRunningTurn,
  takeChatLine,
  WORKSPACE_ROLE,
  workspaceDb,
} from "@repo/database/testing";
import { AGENT_PERMISSION_MODE } from "@repo/features/agent-approval-wire";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import {
  AGENT_KIND,
  AGENT_MACHINE,
  AGENT_PAYER,
  agentMessageReplyLine,
  FROM_MESSAGE_HOW,
  MANAGER_ROLE,
  type ManagerRole,
} from "@repo/features/agent-wire";
import { DEVICE_CAPABILITY } from "@repo/features/device-agent-wire";
import { MANAGER_FACE_CHARACTER, MANAGER_FACE_COLOR } from "@repo/features/manager-face";
import {
  chiefOfStaffStarterInstructions,
  MANAGER_TEMPLATE_DRAFT,
} from "@repo/features/manager-templates";
import { MEMORY_BOUNDS } from "@repo/features/memory-wire";
import { TASK_STATUS } from "@repo/features/task-wire";
import { memorySandbox } from "@repo/sandbox/testing";
import { isWireArray, MESSAGE_CHANNEL, unparsedWire, type WireBoundaryInput } from "@repo/wire";
import { pngBytes } from "@repo/wire/testing";
import { and, desc, eq, sql } from "drizzle-orm";
import { Effect, Layer, Option } from "effect";
import { afterAll, expect, test } from "vitest";
import { ACTION_RESULT_STATUS, isRecord, isWireString, type WireRecord } from "../../core.js";
import { modelCatalogOf } from "../../providers/model-catalog.js";
import {
  AGENT_CHOICE,
  CATALOG,
  type CallingAgent,
  CHOSEN,
  listedIds,
  NOTE,
  NOW,
  OPUS,
  openCoderAgentTools,
  RELAY_FULL_NAME,
  sentWords,
  sessionId,
} from "../../testing/coder-agent-tools-rig.js";
import {
  AGENT_CALLER,
  AGENT_TOOL_REFUSAL,
  runReadAgentStanding,
  UPDATE_AGENT_REFUSAL,
} from "../agent-tools.js";
import { NEW_MEMORY } from "../memory-tools.js";
import { MESSAGE_AGENT_REFUSAL } from "./agent-message.js";
import type { InboxSandboxDoor } from "./inbox-image.js";
import { CREATE_MANAGER_REFUSAL, runCreateManager } from "./manager-create.js";
import { sessionsRouter } from "./runtime-sessions.js";
import { CODER_TOOL_SET } from "./tool-set.js";

const database = await openHostedStoreTestDatabase();

afterAll(() => database.close());

const {
  hostOf,
  fakeCoderSessions,
  peerCaller,
  heardBy,
  openWorkspaces,
  managerOn,
  storedStart,
  openSides,
  idOfAgent,
} = await openCoderAgentTools(database);

const IN_THE_CLOUD = { machine: AGENT_MACHINE.VERCEL } as const;

test("a Manager on a turn a teammate opened acts as its own starter: the agent it starts, the memory it keeps, and the task it makes are the starter's, the task assigned to the teammate", async () => {
  const { workspaceId, plans: tasks, agents } = await openWorkspaces();
  const owner = agents.caller.userId;
  const manager = await managerOn(owner, workspaceId);
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), manager, agentSessions.services);
  await database.run(openRunningTurn(manager, [{ member: agents.teammates.userId }]));

  const started = await call(AGENT_TOOL.START_AGENT, {
    ...CHOSEN,
    runsOn: IN_THE_CLOUD,
    taskId: tasks.invitations,
    prompt: "Write the migration that adds the invitation's expiry.",
  });

  assert.equal((await storedStart(owner, started)).userId, owner);
  assert.equal(agentSessions.sent.at(-1)?.account, owner);

  const kept = await call(
    AGENT_TOOL.SAVE_MEMORY,
    { text: "Deploys go out from main.", replaces: NEW_MEMORY.NEW },
    "keep",
  );

  assert.equal(kept.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(kept));
  assert.deepEqual(
    (
      await database.run(Effect.flatMap(memberDb(owner), (db) => listMemories(db, workspaceId)))
    ).map((memory) => memory.userId),
    [owner],
  );

  const made = await call(
    AGENT_TOOL.CREATE_TASK,
    { name: "Seat limits", status: TASK_STATUS.TODO },
    "make",
  );

  assert.ok(isRecord(made.task) && isWireString(made.task.id), JSON.stringify(made));
  const madeId = made.task.id;

  const stored = Option.getOrThrow(
    await database.run(Effect.flatMap(memberDb(owner), (db) => readTask(db, madeId))),
  );

  assert.deepEqual(
    [stored.ownerId, stored.task.assignee?.userId],
    [owner, agents.teammates.userId],
  );

  const teammateFollowers = Option.getOrThrow(
    await database.run(Effect.flatMap(memberDb(owner), (db) => listTaskFollowers(db, madeId))),
  );

  expect(teammateFollowers.map(({ userId }) => userId)).toEqual([agents.teammates.userId]);

  await database.run(openRunningTurn(manager, [{ slack: "Hunter" }]));

  const fromSlackGuest = await call(
    AGENT_TOOL.CREATE_TASK,
    { name: "Slack guest request", status: TASK_STATUS.TODO },
    "make-slack-guest",
  );

  const slackGuestTaskId =
    isRecord(fromSlackGuest.task) && isWireString(fromSlackGuest.task.id)
      ? fromSlackGuest.task.id
      : undefined;

  expect(slackGuestTaskId).toBeDefined();

  if (slackGuestTaskId === undefined) return;

  const storedSlackGuest = Option.getOrThrow(
    await database.run(Effect.flatMap(memberDb(owner), (db) => readTask(db, slackGuestTaskId))),
  );

  expect(storedSlackGuest.task.assignee).toBeUndefined();

  const slackGuestFollowers = Option.getOrThrow(
    await database.run(
      Effect.flatMap(memberDb(owner), (db) => listTaskFollowers(db, slackGuestTaskId)),
    ),
  );

  expect(slackGuestFollowers).toEqual([]);
});

test("save_memory pins, or rewrites a pinned memory's words, only on a turn opened by the words of a member still in the workspace, and refuses a pin past the cap", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const owner = agents.caller.userId;
  const manager = await managerOn(owner, workspaceId);
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), manager, agentSessions.services);

  const pinned = async () =>
    (await database.run(listPinnedMemories(workspaceId))).map((memory) => memory.text);

  const pin = (text: string, key: string) =>
    call(AGENT_TOOL.SAVE_MEMORY, { text, replaces: NEW_MEMORY.NEW, pinned: true }, key);

  await database.run(openRunningTurn(manager, [{ automation: "Nightly triage" }]));
  const byAutomation = await pin("Never force-push to main.", "automation");

  await database.run(openRunningTurn(manager, []));
  const unopened = await pin("Never force-push to main.", "unopened");

  await database.run(openRunningTurn(manager, [{ member: agents.teammates.userId }]));
  await database.run(
    Effect.flatMap(workspaceDb(agents.teammates.userId, workspaceId, WORKSPACE_ROLE.MEMBER), (db) =>
      removeWorkspaceMember(db, agents.teammates.userId),
    ),
  );
  const byFormerMember = await pin("Never force-push to main.", "left");

  expect([byAutomation.status, unopened.status, byFormerMember.status]).toEqual([
    ACTION_RESULT_STATUS.REJECTED,
    ACTION_RESULT_STATUS.REJECTED,
    ACTION_RESULT_STATUS.REJECTED,
  ]);
  expect(String(byAutomation.reason)).toContain("Pin this?");
  expect(
    await database.run(
      Effect.flatMap(memberDb(agents.caller.userId), (db) => listMemories(db, workspaceId)),
    ),
  ).toEqual([]);

  await database.run(openRunningTurn(manager, [{ member: owner }]));
  const byMember = await pin("Never force-push to main.", "member");

  expect(byMember).toMatchObject({
    status: ACTION_RESULT_STATUS.ACCEPTED,
    memory: { text: "Never force-push to main.", pinned: true },
  });
  expect(await pinned()).toEqual(["Never force-push to main."]);

  await database.run(openRunningTurn(manager, []));

  const rewritten = await call(
    AGENT_TOOL.SAVE_MEMORY,
    { text: "never force-push to main", replaces: NEW_MEMORY.NEW },
    "rewrite",
  );

  expect(rewritten.status).toBe(ACTION_RESULT_STATUS.REJECTED);
  expect(await pinned()).toEqual(["Never force-push to main."]);

  await database.run(openRunningTurn(manager, [{ member: owner }]));

  for (let at = 1; at < MEMORY_BOUNDS.MAX_PINNED; at += 1) {
    await database.run(
      Effect.flatMap(memberDb(owner), (db) =>
        rememberMemory(
          db,
          workspaceId,
          `Pinned memory number ${at}.`,
          undefined,
          undefined,
          WORKSPACE_MEMORIES,
          undefined,
          true,
        ),
      ),
    );
  }

  const full = await pin("One more pinned memory.", "full");

  expect(full.status).toBe(ACTION_RESULT_STATUS.REJECTED);
  expect(String(full.reason)).toContain("unpin one first");
  expect(await pinned()).toHaveLength(MEMORY_BOUNDS.MAX_PINNED);
});

test("a worker a Manager starts naming no permission mode inherits the Manager's own permission mode", async () => {
  const { workspaceId, plans: tasks, agents } = await openWorkspaces();
  const owner = agents.caller.userId;
  const manager = await managerOn(owner, workspaceId);
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), manager, agentSessions.services);
  await database.run(
    Effect.flatMap(memberDb(owner), (db) =>
      writeMemberPreferences(db, workspaceId, { agentPermissionMode: AGENT_PERMISSION_MODE.ASK }),
    ),
  );

  const fromFullAccess = await call(
    AGENT_TOOL.START_AGENT,
    {
      model: OPUS,
      effort: "low",
      runsOn: IN_THE_CLOUD,
      taskId: tasks.invitations,
      prompt: "Write the migration that adds the invitation's expiry.",
    },
    "manager-full-access",
  );

  expect((await storedStart(owner, fromFullAccess)).permissionMode).toBe(
    AGENT_PERMISSION_MODE.FULL_ACCESS,
  );

  const askingManager = await managerOn(owner, workspaceId);

  const askingAgent = Option.getOrThrow(
    await database.run(readAgentOfConversation(owner, askingManager.conversationId)),
  );

  await database.run(
    Database.use((db) =>
      db
        .update(agentTable)
        .set({ permissionMode: AGENT_PERMISSION_MODE.ASK })
        .where(eq(agentTable.id, askingAgent.id)),
    ),
  );

  const askCall = await peerCaller(hostOf(), askingManager, agentSessions.services);

  const fromAsk = await askCall(
    AGENT_TOOL.START_AGENT,
    {
      model: OPUS,
      effort: "low",
      runsOn: IN_THE_CLOUD,
      taskId: tasks.invitations,
      prompt: "Write the follow-up test for the invitation's expiry.",
    },
    "manager-ask",
  );

  expect((await storedStart(owner, fromAsk)).permissionMode).toBe(AGENT_PERMISSION_MODE.ASK);
});

test("start_agent without model resolves to the member's default model for both Managers and coding agents, while allowing explicit model overrides", async () => {
  const { workspaceId, plans: tasks, agents } = await openWorkspaces();
  const owner = agents.caller.userId;
  const manager = await managerOn(owner, workspaceId);
  const agentSessions = await fakeCoderSessions(workspaceId);
  const managerCall = await peerCaller(hostOf(), manager, agentSessions.services);
  const workerCall = await peerCaller(hostOf(), agents.caller, agentSessions.services);

  const defaultModel = "cursor/grok-4.7";

  await database.run(
    Effect.flatMap(memberDb(owner), (db) =>
      writeMemberPreferences(db, workspaceId, {
        agent: { model: defaultModel, effort: "high" },
      }),
    ),
  );

  const managerOmitted = await managerCall(
    AGENT_TOOL.START_AGENT,
    {
      runsOn: IN_THE_CLOUD,
      taskId: tasks.invitations,
      prompt: "Use the developer's configured default model.",
    },
    "manager-default-model",
  );

  const managerOmittedStored = await storedStart(owner, managerOmitted);
  expect([managerOmittedStored.model, managerOmittedStored.effort]).toEqual([defaultModel, "high"]);

  const workerOmitted = await workerCall(
    AGENT_TOOL.START_AGENT,
    {
      runsOn: IN_THE_CLOUD,
      taskId: tasks.invitations,
      prompt: "Worker omitting model also uses the member's configured default model.",
    },
    "worker-default-model",
  );

  const workerOmittedStored = await storedStart(owner, workerOmitted);
  expect([workerOmittedStored.model, workerOmittedStored.effort]).toEqual([defaultModel, "high"]);

  const managerOverride = await managerCall(
    AGENT_TOOL.START_AGENT,
    {
      model: OPUS,
      effort: "low",
      runsOn: IN_THE_CLOUD,
      taskId: tasks.invitations,
      prompt: "Pick another connected model when appropriate.",
    },
    "manager-override-model",
  );

  const managerOverrideStored = await storedStart(owner, managerOverride);
  expect([managerOverrideStored.model, managerOverrideStored.effort]).toEqual([OPUS, "low"]);
});

test("a Manager's create_task, start_agent, and create_manager each record the member's chat message it names, refuse unnamed calls on a multi-message turn, accept none, and a coding agent's record none", async () => {
  const { workspaceId, plans: tasks, agents } = await openWorkspaces();
  const owner = agents.caller.userId;
  const manager = await managerOn(owner, workspaceId);
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), manager, agentSessions.services);
  const coder = await peerCaller(hostOf(), agents.caller, agentSessions.services);
  const turnId = await database.run(openRunningTurn(manager, []));

  const managerId = Option.getOrThrow(
    await database.run(readAgentOfConversation(owner, manager.conversationId)),
  ).id;

  for (const chatId of ["a1a1a1a1", "b2b2b2b2", "c3c3c3c3"]) {
    await database.run(
      takeChatLine({ ...manager, id: managerId }, { member: owner, chatId, turnId }),
    );
  }

  const made = async (
    caller: typeof call,
    name: string,
    fromMessage: string | undefined,
  ): Promise<string> => {
    const answer = await caller(
      AGENT_TOOL.CREATE_TASK,
      {
        name,
        status: TASK_STATUS.TODO,
        ...(fromMessage === undefined ? undefined : { fromMessage }),
      },
      `make-${name}`,
    );

    assert.ok(isRecord(answer.task) && isWireString(answer.task.id), JSON.stringify(answer));

    return answer.task.id;
  };

  const unnamedTask = await call(
    AGENT_TOOL.CREATE_TASK,
    { name: "Seat limits", status: TASK_STATUS.TODO },
    "make-Seat limits-unnamed",
  );

  assert.equal(unnamedTask.status, ACTION_RESULT_STATUS.REJECTED, JSON.stringify(unnamedTask));

  const madeTasks = [
    await made(call, "Flaky inbox-store test", "a1a1a1a1"),
    await made(call, "Remind picker", "b2b2b2b2"),
    await made(call, "iOS drafts", "c3c3c3c3"),
    await made(call, "Seat limits", "none"),
    await made(coder, "Invite copy", "a1a1a1a1"),
  ];

  const started = await call(
    AGENT_TOOL.START_AGENT,
    {
      ...CHOSEN,
      runsOn: IN_THE_CLOUD,
      taskId: tasks.invitations,
      prompt: "Fix the flaky inbox-store test.",
      fromMessage: "a1a1a1a1",
    },
    "start",
  );

  const startedId = (await storedStart(owner, started)).id;

  const managerMade = await call(
    AGENT_TOOL.CREATE_MANAGER,
    { name: "Release manager", model: OPUS, effort: "low", fromMessage: "c3c3c3c3" },
    "make-manager",
  );

  assert.ok(
    isRecord(managerMade.agent) && isWireString(managerMade.agent.id),
    JSON.stringify(managerMade),
  );

  const madeManagerId = managerMade.agent.id;

  const taskSources = await database.run(
    Database.use((db) => db.select({ id: task.id, fromMessage: task.fromMessage }).from(task)),
  );

  const agentSources = await database.run(
    Database.use((db) =>
      db.select({ id: agentTable.id, fromMessage: agentTable.fromMessage }).from(agentTable),
    ),
  );

  const sourceOf = (rows: typeof taskSources, id: string) =>
    rows.find((row) => row.id === id)?.fromMessage ?? null;

  const from = (chatId: string, how: string) => ({ agentId: managerId, chatId, how });

  assert.deepEqual(
    {
      tasks: madeTasks.map((id) => sourceOf(taskSources, id)),
      agent: sourceOf(agentSources, startedId),
      manager: sourceOf(agentSources, madeManagerId),
    },
    {
      tasks: [
        from("a1a1a1a1", FROM_MESSAGE_HOW.NAMED),
        from("b2b2b2b2", FROM_MESSAGE_HOW.NAMED),
        from("c3c3c3c3", FROM_MESSAGE_HOW.NAMED),
        null,
        null,
      ],
      agent: from("a1a1a1a1", FROM_MESSAGE_HOW.NAMED),
      manager: from("c3c3c3c3", FROM_MESSAGE_HOW.NAMED),
    },
  );
});

test("a Manager acting on its own records its initiative only for the task it makes, never for a create it is refused", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const owner = agents.caller.userId;
  const manager = await managerOn(owner, workspaceId);
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), manager, agentSessions.services);

  const managerId = Option.getOrThrow(
    await database.run(readAgentOfConversation(owner, manager.conversationId)),
  ).id;

  await database.run(openRunningTurn(manager, []));

  const refused = await call(
    AGENT_TOOL.CREATE_TASK,
    { name: "Seat limits", manager: randomUUID(), status: TASK_STATUS.TODO },
    "refused",
  );

  const made = await call(
    AGENT_TOOL.CREATE_TASK,
    { name: "Seat limits", status: TASK_STATUS.TODO },
    "made",
  );

  assert.ok(isRecord(made.task) && isWireString(made.task.id), JSON.stringify(made));

  const initiatives = await database.run(
    Database.use((db) =>
      db
        .select({ id: origin.id })
        .from(origin)
        .where(and(eq(origin.kind, ORIGIN_KIND.INITIATIVE), eq(origin.agentId, managerId))),
    ),
  );

  const linked = await database.run(
    readSubjectOrigins(owner, { kind: ORIGIN_SUBJECT.TASK, taskId: made.task.id }),
  );

  assert.deepEqual(
    [refused.status, linked.map((each) => each.id)],
    [ACTION_RESULT_STATUS.REJECTED, initiatives.map((each) => each.id)],
  );
  assert.equal(initiatives.length, 1);
});

test("a Manager's message_agent carries the member's message it acts on, so the Manager it reaches links the task it makes to that message, and a coding agent's task inherits its own origins", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const owner = agents.caller.userId;
  const chief = await managerOn(owner, workspaceId);
  const manager = await managerOn(owner, workspaceId);
  const agentSessions = await fakeCoderSessions(workspaceId);
  const chiefCall = await peerCaller(hostOf(), chief, agentSessions.services);
  const call = await peerCaller(hostOf(), manager, agentSessions.services);
  const coder = await peerCaller(hostOf(), agents.caller, agentSessions.services);
  const chiefTurn = await database.run(openRunningTurn(chief, []));

  const idOf = async (agent: CallingAgent) =>
    Option.getOrThrow(await database.run(readAgentOfConversation(owner, agent.conversationId))).id;

  const chiefId = await idOf(chief);
  const managerId = await idOf(manager);

  await database.run(
    takeChatLine(
      { ...chief, id: chiefId },
      { member: owner, chatId: "a1a1a1a1", turnId: chiefTurn },
    ),
  );

  const relayed = await chiefCall(
    AGENT_TOOL.MESSAGE_AGENT,
    { agentId: managerId, text: NOTE },
    "relay",
  );

  assert.equal(relayed.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(relayed));

  const [managerTurn] = await database.run(
    Database.use((db) =>
      db
        .select({ id: turns.id })
        .from(turns)
        .where(eq(turns.conversationId, manager.conversationId)),
    ),
  );

  assert.ok(managerTurn !== undefined, "the relay queues the Manager a turn");
  await database.run(
    Database.use((db) =>
      db
        .update(messages)
        .set({ turnId: managerTurn.id })
        .where(
          and(
            eq(messages.conversationId, manager.conversationId),
            sql`${messages.metadata} ->> 'channel' = ${MESSAGE_CHANNEL.AGENT_MESSAGE}`,
          ),
        ),
    ),
  );

  const made = await call(
    AGENT_TOOL.CREATE_TASK,
    { name: "Seat limits", status: TASK_STATUS.TODO },
    "make",
  );

  assert.ok(isRecord(made.task) && isWireString(made.task.id), JSON.stringify(made));

  const [carried] = await database.run(
    readSubjectOrigins(owner, { kind: ORIGIN_SUBJECT.TASK, taskId: made.task.id }),
  );

  assert.ok(carried !== undefined, "the task is linked to the relayed message");
  await database.run(
    linkOrigins({ kind: ORIGIN_SUBJECT.AGENT, agentId: agents.caller.id }, [
      { originId: carried.id, how: ORIGIN_LINK_HOW.NAMED },
    ]),
  );

  const workerMade = await coder(
    AGENT_TOOL.CREATE_TASK,
    { name: "Invite copy", status: TASK_STATUS.TODO },
    "make-worker",
  );

  assert.ok(
    isRecord(workerMade.task) && isWireString(workerMade.task.id),
    JSON.stringify(workerMade),
  );

  const sources = await database.run(
    Database.use((db) => db.select({ id: task.id, fromMessage: task.fromMessage }).from(task)),
  );

  const sourceOf = (id: string) => sources.find((row) => row.id === id)?.fromMessage ?? null;
  const fromChief = { agentId: chiefId, chatId: "a1a1a1a1", how: FROM_MESSAGE_HOW.INFERRED };

  assert.deepEqual(
    {
      requester: carried.requesterUserId,
      task: sourceOf(made.task.id),
      worker: sourceOf(workerMade.task.id),
    },
    { requester: owner, task: fromChief, worker: fromChief },
  );
});

test("a Chief of Staff acting on its own relays its initiative, so the task a teammate's Manager makes from it names no requester", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const served = agents.teammates.userId;
  const owner = agents.caller.userId;
  const chief = await managerOn(served, workspaceId, MANAGER_ROLE.CHIEF_OF_STAFF);
  const manager = await managerOn(owner, workspaceId);
  const agentSessions = await fakeCoderSessions(workspaceId);
  const chiefCall = await peerCaller(hostOf(), chief, agentSessions.services);
  const call = await peerCaller(hostOf(), manager, agentSessions.services);

  await database.run(openRunningTurn(chief, []));

  const managerId = Option.getOrThrow(
    await database.run(readAgentOfConversation(owner, manager.conversationId)),
  ).id;

  const relayed = await chiefCall(
    AGENT_TOOL.MESSAGE_AGENT,
    { agentId: managerId, text: NOTE },
    "relay",
  );

  assert.equal(relayed.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(relayed));

  const [managerTurn] = await database.run(
    Database.use((db) =>
      db
        .select({ id: turns.id })
        .from(turns)
        .where(eq(turns.conversationId, manager.conversationId)),
    ),
  );

  assert.ok(managerTurn !== undefined, "the relay queues the Manager a turn");
  await database.run(
    Database.use((db) =>
      db
        .update(messages)
        .set({ turnId: managerTurn.id })
        .where(eq(messages.conversationId, manager.conversationId)),
    ),
  );

  const made = await call(
    AGENT_TOOL.CREATE_TASK,
    { name: "Seat limits", status: TASK_STATUS.TODO },
    "make",
  );

  assert.ok(isRecord(made.task) && isWireString(made.task.id), JSON.stringify(made));

  const linked = await database.run(
    readSubjectOrigins(served, { kind: ORIGIN_SUBJECT.TASK, taskId: made.task.id }),
  );

  assert.deepEqual(
    linked.map((each) => [each.source.kind, each.requesterUserId]),
    [[ORIGIN_KIND.INITIATIVE, null]],
  );
});

test("a Manager running an automation on a member's message hands the run's agent that member as its requester", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const owner = agents.caller.userId;
  const asker = agents.teammates.userId;
  const manager = await managerOn(owner, workspaceId);
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), manager, agentSessions.services);
  const turnId = await database.run(openRunningTurn(manager, []));

  const managerId = Option.getOrThrow(
    await database.run(readAgentOfConversation(owner, manager.conversationId)),
  ).id;

  await database.run(
    takeChatLine({ ...manager, id: managerId }, { member: asker, chatId: "b2b2b2b2", turnId }),
  );

  const created = await call(
    AGENT_TOOL.SAVE_AUTOMATION,
    {
      name: "Agent audit",
      prompt: "Audit our agents' tool sets.",
      trigger: { kind: "schedule", cron: "0 9 * * 1", timezone: "Europe/London" },
      repositories: [RELAY_FULL_NAME],
      model: OPUS,
      effort: "high",
      scope: "personal",
      archiveSuccessful: false,
      runsOn: { machine: AGENT_MACHINE.VERCEL },
    },
    "make",
  );

  assert.ok(
    isRecord(created.automation) && isWireString(created.automation.id),
    JSON.stringify(created),
  );

  const ran = await call(AGENT_TOOL.RUN_AUTOMATION, { automationId: created.automation.id }, "run");
  assert.ok(isRecord(ran.run) && isRecord(ran.run.agent), JSON.stringify(ran));

  const linked = await database.run(
    readSubjectOrigins(owner, { kind: ORIGIN_SUBJECT.AGENT, agentId: String(ran.run.agent.id) }),
  );

  assert.deepEqual(
    linked.map((each) => [each.source.kind, each.requesterUserId]),
    [
      [ORIGIN_KIND.AUTOMATION_RUN, null],
      [ORIGIN_KIND.MEMBER_MESSAGE, asker],
    ],
  );
});

test("a Chief of Staff and a teammate's public Manager message each other, while a teammate's coding agent and private Manager never reach it, and none of them reads it", async () => {
  const { workspaceId, elsewhere, agents } = await openWorkspaces();
  const served = agents.caller.userId;
  const teammate = agents.teammates.userId;
  const chief = await managerOn(served, workspaceId, MANAGER_ROLE.CHIEF_OF_STAFF);
  const manager = await managerOn(teammate, workspaceId);
  const secret = await database.run(openPrivateManager(teammate, workspaceId));
  const secretSession = sessionId();

  const claimed = await database.run(claimRuntimeSession(secret, secretSession, new Date(NOW)));
  expect(claimed).toBe(true);

  const agentSessions = await fakeCoderSessions(workspaceId);
  const caller = (agent: CallingAgent) => peerCaller(hostOf(), agent, agentSessions.services);
  const asChief = await caller(chief);
  const asManager = await caller(manager);
  const chiefId = await idOfAgent(chief);
  const managerId = await idOfAgent(manager);
  const noAgent = { status: ACTION_RESULT_STATUS.REJECTED, reason: MESSAGE_AGENT_REFUSAL.NO_AGENT };
  const lastWords = () => sentWords(agentSessions.sent.at(-1)?.body);

  const asked = await asChief(
    AGENT_TOOL.MESSAGE_AGENT,
    { agentId: managerId, text: NOTE },
    "asked",
  );

  expect(asked.status, JSON.stringify(asked)).toBe(ACTION_RESULT_STATUS.ACCEPTED);
  expect(asked).not.toHaveProperty("note");
  expect(lastWords()).toBe(NOTE);

  expect(await asManager(AGENT_TOOL.REACT_TO_AGENT, { agentId: chiefId, name: "eyes" })).toEqual({
    status: ACTION_RESULT_STATUS.ACCEPTED,
    messageId: asked.messageId,
  });

  const answered = await asManager(
    AGENT_TOOL.MESSAGE_AGENT,
    { agentId: chiefId, text: NOTE },
    "answered",
  );

  expect(answered.status, JSON.stringify(answered)).toBe(ACTION_RESULT_STATUS.ACCEPTED);
  expect(answered).not.toHaveProperty("note");

  const [gathered] = await database.run(
    Database.use((db) =>
      db
        .select({ parts: messages.parts })
        .from(messages)
        .where(eq(messages.conversationId, chief.conversationId))
        .orderBy(desc(messages.seq))
        .limit(1),
    ),
  );

  const [reported] = gathered?.parts ?? [];
  assert.ok(reported?.type === "text");
  expect(reported.text.endsWith(`${NOTE}\n\n${agentMessageReplyLine(managerId)}`)).toBe(true);

  const oneWay = await asChief(
    AGENT_TOOL.MESSAGE_AGENT,
    { agentId: agents.teammates.id, text: NOTE },
    "one-way",
  );

  expect(oneWay).toMatchObject({
    status: ACTION_RESULT_STATUS.ACCEPTED,
    note: expect.stringContaining("cannot answer you with message_agent"),
  });
  expect(lastWords()).toBe(NOTE);
  expect(await heardBy(agents.teammates, agentSessions.sent.at(-1)?.body)).not.toContain(
    "agent-id=",
  );

  const handed = agentSessions.sent.length;

  for (const outside of [agents.teammates, { ...secret, sessionId: secretSession }]) {
    const call = await caller(outside);

    expect(
      await call(AGENT_TOOL.MESSAGE_AGENT, { agentId: chiefId, text: NOTE }, randomUUID()),
    ).toEqual(noAgent);
  }

  const elsewheresManager = await caller(await managerOn(agents.otherWorkspaces.userId, elsewhere));

  for (const [call, agentId] of [
    [elsewheresManager, chiefId],
    [await caller(await managerOn(served, workspaceId)), secret.id],
    [asChief, secret.id],
  ] as const) {
    expect(await call(AGENT_TOOL.MESSAGE_AGENT, { agentId, text: NOTE }, randomUUID())).toEqual(
      noAgent,
    );
  }

  const nearby = await asManager(
    AGENT_TOOL.MESSAGE_AGENT,
    { agentId: chiefId.slice(0, 8), text: NOTE },
    "prefix",
  );

  expect(nearby).toEqual(noAgent);
  expect(agentSessions.sent.length).toBe(handed);

  expect(listedIds(await asManager(AGENT_TOOL.LIST_AGENTS, {}), "agents")).not.toContain(chiefId);

  for (const tool of [AGENT_TOOL.READ_AGENT, AGENT_TOOL.READ_AGENT_CHANGES]) {
    expect(await asManager(tool, { agentId: chiefId })).toEqual({
      status: ACTION_RESULT_STATUS.REJECTED,
      reason: AGENT_TOOL_REFUSAL.NO_AGENT,
    });
  }
});

function sandboxHolding(path: string, text: string): InboxSandboxDoor {
  return sandboxHoldingBytes(path, new TextEncoder().encode(text));
}

function sandboxHoldingBytes(path: string, bytes: Uint8Array): InboxSandboxDoor {
  const checkout = "/vercel/sandbox/repository";

  return () =>
    Promise.resolve({
      checkout,
      readFile: ({ path: asked }: { readonly path: string }) =>
        Promise.resolve(
          asked === `${checkout}/${path}`
            ? new ReadableStream<Uint8Array>({
                start(controller) {
                  controller.enqueue(bytes);
                  controller.close();
                },
              })
            : null,
        ),
    });
}

test("show_page from a Manager stands the page on the Manager with no chat row, a coding agent of the workspace reads it and revises it in place, and the coder's own page stands on its task with no chat row", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const owner = agents.caller.userId;
  const manager = await managerOn(owner, workspaceId);

  const managerId = Option.getOrThrow(
    await database.run(readAgentOfConversation(owner, manager.conversationId)),
  ).id;

  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), manager, agentSessions.services);
  const coder = await peerCaller(hostOf(), agents.caller, agentSessions.services);
  const sandbox = sandboxHolding("plan.html", "<h1>Plan</h1>");

  const shown = await call(
    AGENT_TOOL.SHOW_PAGE,
    { title: "Plan", path: "plan.html" },
    "call-show",
    sandbox,
  );

  assert.equal(shown.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(shown));
  const page = isRecord(shown.page) ? shown.page : assert.fail(JSON.stringify(shown));
  assert.deepEqual(
    [page.version, page.agentId, page.taskId, shown.message_id],
    [1, managerId, undefined, undefined],
  );

  const chat = await database.run(
    Effect.flatMap(memberDb(owner), (db) =>
      queryManagerChat(db, managerId, { from: { manager: true }, limit: 10 }),
    ),
  );

  assert.deepEqual(chat, []);

  const read = await coder(AGENT_TOOL.READ_PAGE, { pageId: String(page.id), version: "newest" });
  assert.deepEqual(
    isRecord(read.page) ? [read.page.title, read.page.version, read.page.agent] : [],
    ["Plan", 1, { id: managerId }],
  );

  const revised = await coder(
    AGENT_TOOL.SHOW_PAGE,
    { title: "Plan, revised", path: "plan.html", page: String(page.id) },
    "call-revise",
    sandbox,
  );

  assert.deepEqual(
    isRecord(revised.page)
      ? [revised.page.id, revised.page.version, revised.page.agentId, revised.message_id]
      : [],
    [page.id, 2, managerId, undefined],
  );

  const managerRevised = await call(
    AGENT_TOOL.SHOW_PAGE,
    { title: "Plan, final", path: "plan.html", page: String(page.id) },
    "call-manager-revise",
    sandbox,
  );

  assert.deepEqual(
    isRecord(managerRevised.page)
      ? [
          managerRevised.page.id,
          managerRevised.page.version,
          managerRevised.page.agentId,
          managerRevised.message_id,
        ]
      : [],
    [page.id, 3, managerId, undefined],
  );

  const chatAfterUpdate = await database.run(
    Effect.flatMap(memberDb(owner), (db) =>
      queryManagerChat(db, managerId, { from: { manager: true }, limit: 10 }),
    ),
  );

  assert.deepEqual(chatAfterUpdate, []);

  const coded = await coder(
    AGENT_TOOL.SHOW_PAGE,
    { title: "Seats", path: "plan.html" },
    "call-coder",
    sandbox,
  );

  assert.deepEqual(
    [coded.status, isRecord(coded.page) ? coded.page.taskId : undefined, coded.message_id],
    [ACTION_RESULT_STATUS.ACCEPTED, agents.caller.taskId, undefined],
  );
});

test("show_media from a Manager keeps the picture and answers its id with no chat row, and chat_send draws that id beside its words", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const owner = agents.caller.userId;
  const manager = await managerOn(owner, workspaceId);

  const managerId = Option.getOrThrow(
    await database.run(readAgentOfConversation(owner, manager.conversationId)),
  ).id;

  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), manager, agentSessions.services);
  const sandbox = sandboxHoldingBytes("form.png", pngBytes(4, 3));

  const shown = await call(
    AGENT_TOOL.SHOW_MEDIA,
    { images: [{ path: "form.png", caption: "The form" }] },
    "call-show-media",
    sandbox,
  );

  const [picture] = isWireArray(shown.pictures) ? shown.pictures : [];
  expect([shown.status, shown.message_id]).toEqual([ACTION_RESULT_STATUS.ACCEPTED, undefined]);

  const chatOf = () =>
    database.run(
      Effect.flatMap(memberDb(owner), (db) =>
        queryManagerChat(db, managerId, { from: { manager: true }, limit: 10 }),
      ),
    );

  expect(await chatOf()).toEqual([]);

  const sent = await call(
    AGENT_TOOL.SEND_TO_USER,
    {
      text: `The form now reads well.\n\n![The form](${isRecord(picture) ? String(picture.id) : ""})`,
      thread: "new",
      intent: "result",
      to: `[@Owner](https://vespin.dev/acme/person/${owner})`,
    },
    "call-chat-send",
    sandbox,
  );

  expect(sent.status).toBe(ACTION_RESULT_STATUS.ACCEPTED);
  expect((await chatOf()).map((line) => [line.text.trim(), line.attachments.length])).toEqual([
    ["The form now reads well.", 1],
  ]);
});

test("a Chief of Staff makes a private Manager for its member and those it names, listed and read as private, while a shared or private Manager makes none, and privateTo, the input's old name, limits access just the same", async () => {
  const { workspaceId, agents, alice, manager, caller } = await openSides();
  const bob = agents.teammates.userId;
  const outsider = await database.createUser();
  const chief = await caller(await managerOn(alice, workspaceId, MANAGER_ROLE.CHIEF_OF_STAFF));
  const shared = await managerOn(alice, workspaceId);
  const sharedId = await idOfAgent(shared);
  const asked = { name: "Fundraise", model: OPUS, effort: "low" };

  const make = async (
    call: typeof chief,
    input: Readonly<Record<string, WireBoundaryInput>>,
  ): Promise<WireRecord> => call(AGENT_TOOL.CREATE_MANAGER, { ...asked, ...input }, randomUUID());

  const membersOf = async (input: Readonly<Record<string, WireBoundaryInput>>) => {
    const made = await make(chief, input);
    const id = isRecord(made.agent) ? String(made.agent.id) : assert.fail(JSON.stringify(made));
    const read = await chief(AGENT_TOOL.READ_AGENT, { agentId: id });
    const members = await database.run(listManagerMembers(id));

    return {
      isPrivate: isRecord(read.agent) ? read.agent.isPrivate : undefined,
      members: members.map(({ userId }) => userId).sort(),
    };
  };

  const both = { isPrivate: true, members: [alice, bob].sort() };
  const mention = `[@Bob](https://vespin.dev/acme/person/${bob})`;

  for (const input of ["sharedWith", "privateTo"]) {
    expect(await membersOf({ [input]: [] })).toEqual({ isPrivate: true, members: [alice] });
    expect(await membersOf({ [input]: [mention, alice] })).toEqual(both);
    expect(await membersOf({ [input]: [bob, mention] })).toEqual(both);
  }

  expect(await membersOf({})).toEqual({ isPrivate: false, members: [] });

  const listed = await chief(AGENT_TOOL.LIST_AGENTS, { manager: true });
  const rows = isWireArray(listed.agents) ? listed.agents.filter(isRecord) : [];
  const privacy = new Map(rows.map(({ id, isPrivate }) => [id, isPrivate]));
  expect([privacy.get(manager.id), privacy.get(sharedId)]).toEqual([true, false]);

  const refused = async (call: typeof chief, input: Readonly<Record<string, WireBoundaryInput>>) =>
    (await make(call, input)).reason;

  expect(await refused(chief, { sharedWith: [outsider] })).toBe(
    CREATE_MANAGER_REFUSAL.NOT_IN_WORKSPACE,
  );
  expect(await refused(chief, { sharedWith: [bob], privateTo: [] })).toContain(
    "takes no `privateTo`",
  );

  const deputy = await caller(shared);

  for (const input of [
    { sharedWith: [] },
    { sharedWith: [bob] },
    { sharedWith: [bob], propose: true },
    { privateTo: [] },
    { privateTo: [bob], propose: true },
  ]) {
    expect(await refused(deputy, input)).toBe(CREATE_MANAGER_REFUSAL.SHARED_CALLER);
  }

  const session = sessionId();
  const own = { userId: alice, conversationId: manager.conversationId };
  expect(await database.run(claimRuntimeSession(own, session, new Date(NOW)))).toBe(true);
  const insider = await caller({ ...own, sessionId: session });

  for (const input of [{}, { sharedWith: [] }]) {
    expect((await make(insider, input)).status).toBe(ACTION_RESULT_STATUS.REJECTED);
  }
});

test("create_manager runs in the cloud unless runsOn names a device of the member's own, by name or id, and refuses one unknown, a teammate's, or away", async () => {
  const { workspaceId, agents, alice, caller } = await openSides();
  const chief = await caller(await managerOn(alice, workspaceId, MANAGER_ROLE.CHIEF_OF_STAFF));
  const [studio, attic, garage] = [randomUUID(), randomUUID(), randomUUID()];

  await database.run(
    Effect.gen(function* () {
      for (const [userId, id, name] of [
        [alice, studio, "Studio"],
        [alice, attic, "Attic"],
        [agents.teammates.userId, garage, "Garage"],
      ] as const) {
        yield* registerDevice(userId, {
          id,
          name,
          ...DEVICE_LAYOUT,
          capabilities: [DEVICE_CAPABILITY.GITHUB_SIGN_IN],
        });
      }

      const db = yield* Database;
      yield* db
        .update(device)
        .set({ lastSeenAt: new Date(Date.now() - 86_400_000) })
        .where(eq(device.id, attic));
    }),
  );

  const make = (place: { readonly runsOn?: WireRecord }) =>
    chief(
      AGENT_TOOL.CREATE_MANAGER,
      { name: "Releases", model: OPUS, effort: "low", ...place },
      randomUUID(),
    );

  const placeOf = async (place: { readonly runsOn?: WireRecord }) => {
    const made = await storedStart(alice, await make(place));

    return [made.kind, made.machine, made.deviceId];
  };

  const onDevice = (deviceId: string) => ({ runsOn: { machine: AGENT_MACHINE.DEVICE, deviceId } });
  const named = (name: string) => ({ runsOn: { machine: AGENT_MACHINE.DEVICE, device: name } });
  const inCloud = [AGENT_KIND.MANAGER, AGENT_MACHINE.VERCEL, null];
  const onStudio = [AGENT_KIND.MANAGER, AGENT_MACHINE.DEVICE, studio];

  expect(await placeOf({})).toEqual(inCloud);
  expect(await placeOf({ runsOn: { machine: AGENT_MACHINE.VERCEL } })).toEqual(inCloud);
  expect(await placeOf(onDevice(studio))).toEqual(onStudio);
  expect(await placeOf(named("studio"))).toEqual(onStudio);

  for (const place of [onDevice(randomUUID()), onDevice(garage), named("test's garage")]) {
    expect(await make(place)).toEqual({
      status: ACTION_RESULT_STATUS.REJECTED,
      reason: CREATE_MANAGER_REFUSAL.NOT_OWN_DEVICE,
    });
  }

  expect((await make(named("Basement"))).reason).toContain('is named "Basement"');
  expect((await make(onDevice(attic))).reason).toContain("is offline");
});

test("a Chief of Staff hands work to its member's private and shared Managers alike, and a private agent answers its own member's Chief of Staff but never a teammate's", async () => {
  const { workspaceId, agents, alice, inside, raise, caller } = await openSides();
  const chief = await managerOn(alice, workspaceId, MANAGER_ROLE.CHIEF_OF_STAFF);

  const theirs = await managerOn(agents.teammates.userId, workspaceId, MANAGER_ROLE.CHIEF_OF_STAFF);

  const deputy = await caller(chief);
  expect((await deputy(AGENT_TOOL.READ_TASK, { taskId: raise.id })).status).toBe(
    ACTION_RESULT_STATUS.ACCEPTED,
  );

  for (const agentId of [inside.id, agents.caller.id]) {
    const sent = await deputy(AGENT_TOOL.MESSAGE_AGENT, { agentId, text: NOTE }, randomUUID());
    expect(sent.status, JSON.stringify(sent)).toBe(ACTION_RESULT_STATUS.ACCEPTED);
  }

  const insider = await caller(inside);

  const answered = await insider(AGENT_TOOL.MESSAGE_AGENT, {
    agentId: await idOfAgent(chief),
    text: NOTE,
  });

  expect(answered.status, JSON.stringify(answered)).toBe(ACTION_RESULT_STATUS.ACCEPTED);

  const away = { agentId: await idOfAgent(theirs), text: NOTE };

  expect(await insider(AGENT_TOOL.MESSAGE_AGENT, away, randomUUID())).toEqual({
    status: ACTION_RESULT_STATUS.REJECTED,
    reason: MESSAGE_AGENT_REFUSAL.NO_AGENT,
  });
});

test.each([
  { name: "leaving agentId out", named: false },
  { name: "naming its own agentId", named: true },
])(
  "a Chief of Staff $name renames itself through update_agent and stays one, but never a teammate's",
  async ({ named }) => {
    const { workspaceId, agents, alice, caller } = await openSides();
    const chief = await managerOn(alice, workspaceId, MANAGER_ROLE.CHIEF_OF_STAFF);
    const { userId } = agents.teammates;
    const theirs = await managerOn(userId, workspaceId, MANAGER_ROLE.CHIEF_OF_STAFF);
    const deputy = await caller(chief);
    const agentId = await idOfAgent(chief);

    const renamed = await deputy(AGENT_TOOL.UPDATE_AGENT, {
      ...(named ? { agentId } : undefined),
      title: "Friday",
    });

    expect(renamed.status, JSON.stringify(renamed)).toBe(ACTION_RESULT_STATUS.ACCEPTED);

    const after = Option.getOrThrow(await database.run(readAgent(alice, agentId)));
    expect([after.title, after.managerRole]).toEqual(["Friday", MANAGER_ROLE.CHIEF_OF_STAFF]);

    expect(
      await deputy(AGENT_TOOL.UPDATE_AGENT, { agentId: await idOfAgent(theirs), title: "Taken" }),
    ).toEqual({ status: ACTION_RESULT_STATUS.REJECTED, reason: AGENT_TOOL_REFUSAL.NO_AGENT });
  },
);

test.each([
  { name: "leaving agentId out", named: false },
  { name: "naming its own agentId", named: true },
])(
  "an agent $name changes its own title, pin, and servers through update_agent, a Manager its personal name, face, and instructions too, which a coding agent is refused",
  async ({ named }) => {
    const { workspaceId, agents, alice, caller } = await openSides();
    const manager = await managerOn(alice, workspaceId);
    const face = { character: MANAGER_FACE_CHARACTER.CAT, color: MANAGER_FACE_COLOR.TEAL };
    const settings = { title: "Emails", pinned: true, disabledServers: ["notion"] };
    const managed = { personalName: "Ada", face, instructions: "Keep replies short." };

    const updatesItself = async (
      self: CallingAgent,
      changes: Readonly<Record<string, WireBoundaryInput>>,
    ) => {
      const agentId = await idOfAgent(self);
      const call = await caller(self);

      const answer = await call(AGENT_TOOL.UPDATE_AGENT, {
        ...(named ? { agentId } : undefined),
        ...changes,
      });

      return { answer, after: Option.getOrThrow(await database.run(readAgent(alice, agentId))) };
    };

    const coder = await updatesItself(agents.caller, settings);
    expect(coder.answer).toMatchObject({
      status: ACTION_RESULT_STATUS.ACCEPTED,
      agent: { id: agents.caller.id, ...settings },
    });
    expect(coder.after).toMatchObject({ title: "Emails", disabledServers: ["notion"] });

    const refused = await updatesItself(agents.caller, { ...managed, title: "Not this" });
    expect(refused.answer).toEqual({
      status: ACTION_RESULT_STATUS.REJECTED,
      reason: UPDATE_AGENT_REFUSAL.NOT_A_MANAGER,
    });
    expect(refused.after.title).toBe("Emails");

    const unnamed = await updatesItself(agents.caller, { personalName: "Ada" });
    expect(unnamed.answer.reason).toBe(UPDATE_AGENT_REFUSAL.NOT_A_MANAGER);

    const lead = await updatesItself(manager, { ...settings, ...managed });
    expect(lead.answer).toMatchObject({
      status: ACTION_RESULT_STATUS.ACCEPTED,
      agent: { ...settings, ...managed },
    });
    expect(lead.after).toMatchObject({ title: "Emails", disabledServers: ["notion"], ...managed });

    for (const cleared of [null, "", "  "]) {
      await updatesItself(manager, { personalName: "Ada" });
      const { answer, after } = await updatesItself(manager, { personalName: cleared });
      expect(answer).toMatchObject({
        status: ACTION_RESULT_STATUS.ACCEPTED,
        agent: { title: "Emails", personalName: null },
      });
      expect(after).toMatchObject({ title: "Emails", personalName: null });
    }
  },
);

test("read_agent returns a Manager's resolved standing instructions only when includeInstructions is true, and omits them for coding agents", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);
  const owner = agents.teammates.userId;

  const makeManager = async (
    userId: string,
    overrides: {
      readonly instructions?: string;
      readonly managerTemplate?: "backend";
      readonly managerRole?: ManagerRole;
    },
  ) => {
    const started = Option.getOrThrow(
      await database.run(
        createAgent(userId, {
          ...AGENT_CHOICE,
          payer: AGENT_PAYER.API_KEY,
          idempotencyKey: randomUUID(),
          taskId: null,
          workspaceId,
          descriptionSnapshot: null,
          prompt: null,
          runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
          kind: AGENT_KIND.MANAGER,
          ...overrides,
        }),
      ),
    );

    return started.agent;
  };

  const customInstructions = "Always check migrations before changing a table.";
  const customManager = await makeManager(owner, { instructions: customInstructions });
  const templateManager = await makeManager(owner, { managerTemplate: "backend" });

  const chief = await makeManager(agents.caller.userId, {
    managerRole: MANAGER_ROLE.CHIEF_OF_STAFF,
  });

  const blankManager = await makeManager(owner, {});

  const byTemplate = await call(AGENT_TOOL.LIST_AGENTS, { words: "integrations", manager: true });

  expect(listedIds(byTemplate, "agents")).toEqual([templateManager.id]);

  const byNullSplit = await call(AGENT_TOOL.LIST_AGENTS, {
    words: "data\u0000model",
    manager: true,
  });

  expect(listedIds(byNullSplit, "agents")).toEqual([templateManager.id]);

  const byNullOnly = await call(AGENT_TOOL.LIST_AGENTS, { words: "\u0000", manager: true });

  expect(listedIds(byNullOnly, "agents")).toEqual([]);

  const omitted = await call(AGENT_TOOL.READ_AGENT, { agentId: customManager.id });
  expect(omitted.status).toBe(ACTION_RESULT_STATUS.ACCEPTED);
  expect(isRecord(omitted.agent)).toBe(true);
  expect(isRecord(omitted.agent) && "instructions" in omitted.agent).toBe(false);

  const optedOut = await call(AGENT_TOOL.READ_AGENT, {
    agentId: customManager.id,
    includeInstructions: false,
  });

  expect(optedOut.status).toBe(ACTION_RESULT_STATUS.ACCEPTED);
  expect(isRecord(optedOut.agent) && "instructions" in optedOut.agent).toBe(false);

  const listed = await call(AGENT_TOOL.LIST_AGENTS, {});
  expect(listed.status).toBe(ACTION_RESULT_STATUS.ACCEPTED);
  const listedAgents = isWireArray(listed.agents) ? listed.agents : [];

  const listedCustom = listedAgents.find(
    (entry) => isRecord(entry) && entry.id === customManager.id,
  );

  expect(isRecord(listedCustom)).toBe(true);
  expect(isRecord(listedCustom) && "instructions" in listedCustom).toBe(false);

  const customRead = await call(AGENT_TOOL.READ_AGENT, {
    agentId: customManager.id,
    includeInstructions: true,
  });

  expect(customRead.status).toBe(ACTION_RESULT_STATUS.ACCEPTED);
  expect(isRecord(customRead.agent) ? customRead.agent.instructions : undefined).toBe(
    customInstructions,
  );

  const templateRead = await call(AGENT_TOOL.READ_AGENT, {
    agentId: templateManager.id,
    includeInstructions: true,
  });

  expect(templateRead.status).toBe(ACTION_RESULT_STATUS.ACCEPTED);
  expect(isRecord(templateRead.agent) ? templateRead.agent.instructions : undefined).toBe(
    MANAGER_TEMPLATE_DRAFT.backend.instructions,
  );

  const chiefOwn = { userId: agents.caller.userId, conversationId: chief.conversationId };
  const chiefSession = sessionId();
  expect(await database.run(claimRuntimeSession(chiefOwn, chiefSession, new Date(NOW)))).toBe(true);

  const asChief = await peerCaller(
    hostOf(),
    { ...chiefOwn, sessionId: chiefSession },
    agentSessions.services,
  );

  const chiefRead = await asChief(AGENT_TOOL.READ_AGENT, {
    agentId: chief.id,
    includeInstructions: true,
  });

  expect(chiefRead.status).toBe(ACTION_RESULT_STATUS.ACCEPTED);
  expect(isRecord(chiefRead.agent) ? chiefRead.agent.instructions : undefined).toBe(
    chiefOfStaffStarterInstructions("Test User"),
  );

  const blankRead = await call(AGENT_TOOL.READ_AGENT, {
    agentId: blankManager.id,
    includeInstructions: true,
  });

  expect(blankRead.status).toBe(ACTION_RESULT_STATUS.ACCEPTED);
  expect(isRecord(blankRead.agent) ? blankRead.agent.instructions : undefined).toBe("");

  const coderRead = await call(AGENT_TOOL.READ_AGENT, {
    agentId: agents.teammates.id,
    includeInstructions: true,
  });

  expect(coderRead.status).toBe(ACTION_RESULT_STATUS.ACCEPTED);
  expect(isRecord(coderRead.agent) && "instructions" in coderRead.agent).toBe(false);

  const standingCall = {
    caller: { kind: AGENT_CALLER.MEMBER, userId: owner, workspaceId, clientId: "test-client" },
  } as const;

  const standingServices = Layer.mergeAll(
    agentSessions.services,
    modelCatalogOf(CATALOG),
    memorySandbox().layer,
  );

  const standingOmitted = await database.run(
    runReadAgentStanding(standingCall, customManager.id).pipe(Effect.provide(standingServices)),
  );

  expect(standingOmitted.status).toBe(ACTION_RESULT_STATUS.ACCEPTED);
  expect(isRecord(standingOmitted.agent) && "instructions" in standingOmitted.agent).toBe(false);

  const standingIncluded = await database.run(
    runReadAgentStanding(standingCall, templateManager.id, true).pipe(
      Effect.provide(standingServices),
    ),
  );

  expect(standingIncluded.status).toBe(ACTION_RESULT_STATUS.ACCEPTED);
  expect(isRecord(standingIncluded.agent) ? standingIncluded.agent.instructions : undefined).toBe(
    MANAGER_TEMPLATE_DRAFT.backend.instructions,
  );
});

test("a request naming a project finds the Manager that owns it and its tasks, and a member may make a Manager as their own New Manager would", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const owner = agents.caller.userId;
  const agentSessions = await fakeCoderSessions(workspaceId);
  const chief = await managerOn(owner, workspaceId, MANAGER_ROLE.CHIEF_OF_STAFF);
  const call = await peerCaller(hostOf(), chief, agentSessions.services);
  const standing = await managerOn(owner, workspaceId);

  const standingId = Option.getOrThrow(
    await database.run(readAgentOfConversation(owner, standing.conversationId)),
  ).id;

  await database.run(fillAgentTitle(owner, standingId, "Lumerize Maker"));

  await database.run(
    Effect.flatMap(memberDb(owner), (db) =>
      updateManagerInstructionsCommitted(
        db,
        standingId,
        "# Builds and fixes the Lumerize app\n\nShip small PRs.",
      ),
    ),
  );

  const found = await call(AGENT_TOOL.LIST_AGENTS, { words: "lumerize", manager: true });

  expect(found.agents).toEqual([
    expect.objectContaining({
      id: standingId,
      title: "Lumerize Maker",
      owns: "Builds and fixes the Lumerize app",
    }),
  ]);

  const owned = await database.run(
    createTask(owner, {
      organizationId: workspaceId,
      name: "Lumerize onboarding",
      repository: RELAY_FULL_NAME,
      managerAgentId: standingId,
    }),
  );

  for (const narrowed of [
    { manager: standingId },
    { manager: ` ${standingId.toUpperCase()} ` },
    { nameContains: "LUMERIZE" },
  ]) {
    const tasks = await call(AGENT_TOOL.LIST_TASKS, narrowed);

    expect(tasks.tasks).toEqual([expect.objectContaining({ id: owned.id })]);
  }

  expect(await call(AGENT_TOOL.LIST_TASKS, { manager: "Lumerize Maker" })).toEqual({
    status: ACTION_RESULT_STATUS.REJECTED,
    reason: AGENT_TOOL_REFUSAL.UNREADABLE_TASKS,
  });

  const lead = await managerOn(owner, workspaceId);

  const leadId = Option.getOrThrow(
    await database.run(readAgentOfConversation(owner, lead.conversationId)),
  ).id;

  await database.run(fillAgentTitle(owner, leadId, "Platform Lead"));
  await database.run(
    Effect.flatMap(memberDb(owner), (db) =>
      updateManagerInstructionsCommitted(db, leadId, "Owns the Orbit service."),
    ),
  );

  const byOwnership = await call(AGENT_TOOL.LIST_AGENTS, { words: "orbit", manager: true });

  expect(byOwnership.agents).toEqual([expect.objectContaining({ id: leadId })]);

  const memberMade = await database.run(
    Effect.gen(function* () {
      const agentSessionsAs = yield* sessionsRouter;

      return yield* runCreateManager(
        {
          caller: {
            kind: AGENT_CALLER.MEMBER,
            userId: owner,
            workspaceId,
            clientId: "test-client",
          },
          agentSessions: agentSessionsAs(owner),
          agentSessionsAs,
          writer: storeWriter({ tools: CODER_TOOL_SET }),
          clientKey: randomUUID(),
        },
        unparsedWire({ name: "Lumerize Fix", model: OPUS, effort: "low" }),
      );
    }).pipe(
      Effect.provide(
        Layer.mergeAll(agentSessions.services, modelCatalogOf(CATALOG), memorySandbox().layer),
      ),
    ),
  );

  expect(memberMade).toEqual(
    expect.objectContaining({
      status: ACTION_RESULT_STATUS.ACCEPTED,
      agent: expect.objectContaining({ title: "Lumerize Fix" }),
    }),
  );
});
