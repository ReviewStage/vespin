import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { readAgentMessageReactions } from "@repo/database/models/agent-message-reactions";
import { latestTurnsOfReached, readAgent } from "@repo/database/models/agent-store";
import { registerDevice, saveCommandDeviceSettings } from "@repo/database/models/device-store";
import { writeManagerChatMessage } from "@repo/database/models/manager-chat-messages";
import { reactManagerChat } from "@repo/database/models/manager-chat-reactions";
import { readLinkedAgentLine } from "@repo/database/models/message-previews";
import { readMessageQuote } from "@repo/database/models/message-quotes";
import { readRunsOnPick } from "@repo/database/models/runs-on-pick";
import { type ConversationTarget, storeWriter } from "@repo/database/models/writer";
import { userPin } from "@repo/database/schemas";
import { agentTable } from "@repo/database/schemas/agent";
import { device } from "@repo/database/schemas/device";
import { messages } from "@repo/database/schemas/storage";
import { task } from "@repo/database/schemas/task";
import { CONVERSATION_RUNTIME, MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import {
  createTask,
  DEVICE_LAYOUT,
  joinWorkspace,
  leaveWorkspace,
  openHostedStoreTestDatabase,
  openPrivateManager,
  openWorkspace,
  takeChatLine,
} from "@repo/database/testing";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import {
  AGENT_BOUNDS,
  AGENT_MACHINE,
  AGENT_RUNTIME,
  AGENT_STATUS,
  CONTEXT_WINDOW,
  LISTED_AGENT_STATUS,
  MANAGER_ROLE,
} from "@repo/features/agent-wire";
import { DEVICE_CAPABILITY } from "@repo/features/device-agent-wire";
import { FEATURE_FLAG } from "@repo/features/feature-flags";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { MACHINE_COMMAND_MODE } from "@repo/features/machine-command-wire";
import { MANAGER_CHAT_AUTHOR, type ManagerChatAuthor } from "@repo/features/manager-chat-live";
import { MANAGER_FACE_CHARACTER, MANAGER_FACE_COLOR } from "@repo/features/manager-face";
import { agentName } from "@repo/features/model-label";
import { MODEL_PROVIDER, PERSISTENT_EFFORT } from "@repo/features/models-wire";
import { memorySandbox } from "@repo/sandbox/testing";
import {
  isWireArray,
  MESSAGE_CHANNEL,
  SANDBOX_PROVIDER,
  unparsedWire,
  valueFromJsonText,
  type WireBoundaryInput,
} from "@repo/wire";
import { pngBytes } from "@repo/wire/testing";
import { USAGE_LIMIT_AGENT } from "@repo/wire/ui-messages";
import { desc, eq, sql } from "drizzle-orm";
import { Effect, Layer, Option, Predicate } from "effect";
import { afterAll, expect, test } from "vitest";
import {
  ACTION_RESULT_STATUS,
  AssistantMessageBuilder,
  isRecord,
  isWireString,
  MESSAGE_ROLE,
  RUN_EVENT,
  RUN_STATUS,
  RUN_TURN_ORIGIN,
  sessionKey,
  TOOL_CALL_SETTLEMENT,
  TURN_ORIGIN,
  TURN_STATUS,
  TURN_TRIGGER,
  type WireRecord,
} from "../../core.js";
import { modelCatalogOf, type OfferedModel } from "../../providers/model-catalog.js";
import { keepPictureNote } from "../../storage/attachment-keeps.js";
import { SIZED_PNG } from "../../testing/agents-app-support.js";
import {
  AGENT_CHOICE,
  blobs,
  CATALOG,
  type CallingAgent,
  CHOSEN,
  listedIds,
  MODE,
  NOTE,
  NOW,
  OPUS,
  openCoderAgentTools,
  RELAY_FULL_NAME,
  SOL,
  STACKED_BRANCH,
  type StartedAgent,
  sentWords,
  sessionId,
  UNREACHED,
} from "../../testing/coder-agent-tools-rig.js";
import { movedOntoHostVm } from "../../testing/host-vm-agent.js";
import { posthogServing } from "../../testing/posthog-flags.js";
import {
  AGENT_TOOL_BOUNDS,
  AGENT_TOOL_REFUSAL,
  ARCHIVE_AGENT_REFUSAL,
  START_AGENT_REFUSAL,
  STOP_AGENT_REFUSAL,
  UPDATE_AGENT_REFUSAL,
} from "../agent-tools.js";
import { agentLinePreviewOf } from "../message-quotes.js";
import { AGENT_LIST_FILTER_REFUSAL } from "../workspace-agents.js";
import { MESSAGE_AGENT_REFUSAL } from "./agent-message.js";
import { REACT_TO_AGENT_REFUSAL } from "./agent-react.js";
import { CODER_REFUSAL } from "./bounds.js";
import { FORWARD_REFUSAL } from "./forwarded-messages.js";
import { sessionsRouter } from "./runtime-sessions.js";
import { type SteerLine, steerAgent } from "./steer.js";
import { CODER_TOOL_SET } from "./tool-set.js";

const database = await openHostedStoreTestDatabase();

afterAll(() => database.close());

const {
  writer,
  hostOf,
  agentOn,
  claimed,
  fakeCoderSessions,
  peerCaller,
  heardBy,
  turnOn,
  openWorkspaces,
  managerOn,
  storedStart,
  idOfAgent,
  directMessage,
} = await openCoderAgentTools(database);

const OPUS_FAST = "anthropic/claude-opus-5.5-fast";

const COMPOSER = "cursor/composer-2.5";

const ASTRA = "openai/gpt-6.3-astra";

const turnForwarding = posthogServing(FEATURE_FLAG.MESSAGE_FORWARDING);

async function agentUnderId(userId: string, taskId: string, id: string): Promise<StartedAgent> {
  const defaultTo = (value: string) =>
    database.run(
      Database.use((db) =>
        db.execute(sql.raw(`alter table agent alter column id set default ${value}`)),
      ),
    );

  await defaultTo(`'${id}'::uuid`);

  try {
    return await agentOn(userId, taskId);
  } finally {
    await defaultTo("gen_random_uuid()");
  }
}

async function answeredTurnOn(
  agent: ConversationTarget,
  answer: AssistantMessageBuilder,
): Promise<void> {
  const target = { userId: agent.userId, conversationId: agent.conversationId };
  const turnId = randomUUID();
  const turn = { conversationId: sessionKey(target.conversationId), turnId };
  await database.run(
    Effect.gen(function* () {
      yield* writer.enqueueTurn(target, {
        turnId,
        origin: TURN_ORIGIN.TYPED,
        runtimeTurnId: "turn_0",
      });
      yield* writer.consume(target, {
        ...turn,
        kind: RUN_EVENT.TURN_STARTED,
        sequence: 1,
        origin: RUN_TURN_ORIGIN.TYPED,
        trigger: TURN_TRIGGER.ASK,
        at: NOW,
      });
      yield* writer.consume(target, {
        ...turn,
        kind: RUN_EVENT.MESSAGE_COMPLETED,
        sequence: 2,
        message: answer.finish(randomUUID()),
      });
      yield* writer.consume(target, {
        ...turn,
        kind: RUN_EVENT.TURN_ENDED,
        sequence: 3,
        status: RUN_STATUS.SUCCEEDED,
        responseIds: [],
        at: NOW,
      });
    }),
  );
}

function tailOf(read: WireRecord): readonly WireRecord[] {
  assert.ok(isWireArray(read.transcript), JSON.stringify(read));

  return read.transcript.map((entry) =>
    isRecord(entry) ? entry : assert.fail(JSON.stringify(entry)),
  );
}

function tailTexts(read: WireRecord): readonly unknown[] {
  return tailOf(read).map((entry) => entry.text);
}

function tailMessageIds(read: WireRecord): readonly string[] {
  return tailOf(read).map((entry) =>
    isWireString(entry.messageId) ? entry.messageId : assert.fail(JSON.stringify(entry)),
  );
}

test("list_agents names every other agent of the caller's workspace, on any task and by any member, each with its task, archived ones marked, and none of another workspace's; it narrows to one task by its id and refuses the retired thisTask", async () => {
  const { workspaceId, plans: tasks, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);

  const reading = {
    title: OPUS,
    model: OPUS,
    modelName: "Opus 5.5",
    effort: "high",
    isPrivate: false,
    lastActivityAt: null,
  };

  const archived = {
    ...reading,
    id: agents.archived.id,
    status: AGENT_STATUS.STARTING,
    repository: RELAY_FULL_NAME,
    branch: null,
    task: { id: tasks.invitations, name: "Teammate invitations" },
    onYourTask: true,
    archived: true,
  };

  const teammates = {
    ...reading,
    id: agents.teammates.id,
    status: AGENT_STATUS.STARTING,
    repository: RELAY_FULL_NAME,
    branch: null,
    task: { id: tasks.billing, name: "Billing" },
    onYourTask: false,
    archived: false,
  };

  const listed = await call(AGENT_TOOL.LIST_AGENTS, {});
  assert.equal(listed.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(listed));
  assert.deepEqual(listed.agents, [archived, teammates]);
  assert.deepEqual((await call(AGENT_TOOL.LIST_AGENTS, { include: ["activity", "face"] })).agents, [
    { ...archived, activity: null },
    { ...teammates, activity: null },
  ]);
  assert.deepEqual((await call(AGENT_TOOL.LIST_AGENTS, { taskId: tasks.billing })).agents, [
    teammates,
  ]);
  assert.deepEqual(await call(AGENT_TOOL.LIST_AGENTS, { thisTask: true }), {
    status: ACTION_RESULT_STATUS.REJECTED,
    reason: AGENT_LIST_FILTER_REFUSAL.THIS_TASK_KEY,
  });
  assert.equal(agentSessions.sent.length, 0, "a list sends nothing");
});

test("read_agent reads a teammate's agent on another task of the caller's workspace, with a page of its whole transcript, a member's line under their name, read back from its end or on from its start a place at a time, as many entries as asked and as fit its budget, and reads no agent of another workspace", async () => {
  const { workspaceId, plans: tasks, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);

  const report = Array.from(
    { length: 10 },
    () => "The invitations backfill stalls on rows whose inviter left the workspace.",
  ).join(" ");

  const answer = new AssistantMessageBuilder();
  answer.stepStart();
  answer.toolCall(
    { callId: "call-bash", name: AGENT_TOOL.BASH, argumentsJson: "{}" },
    unparsedWire({ command: "pnpm test" }),
  );
  answer.toolResult("call-bash", {
    state: TOOL_CALL_SETTLEMENT.OUTPUT_AVAILABLE,
    output: unparsedWire({ exitCode: 1 }),
  });
  answer.stepStart();
  answer.text(report);
  await answeredTurnOn(agents.teammates, answer);

  const read = await call(AGENT_TOOL.READ_AGENT, { agentId: agents.teammates.id });
  assert.equal(read.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(read));
  assert.ok(isRecord(read.agent));
  assert.equal(read.agent.id, agents.teammates.id);
  assert.deepEqual(read.agent.task, { id: tasks.billing, name: "Billing" });
  assert.deepEqual(tailTexts(read), ["Ran: pnpm test", `Said: ${report}`]);
  assert.deepEqual(
    tailTexts(await call(AGENT_TOOL.READ_AGENT, { agentId: agents.teammates.id, entries: 1 })),
    [`Said: ${report}`],
  );
  const [firstTurn] = tailMessageIds(read);
  assert.ok(firstTurn !== undefined);
  assert.deepEqual(tailMessageIds(read), [firstTurn, firstTurn]);

  for (const turn of [2, 3, 4]) {
    const later = new AssistantMessageBuilder();
    later.stepStart();
    later.text(`Turn ${turn} done.`);
    await answeredTurnOn(agents.teammates, later);
  }

  const longer = await call(AGENT_TOOL.READ_AGENT, { agentId: agents.teammates.id, entries: 5 });
  assert.deepEqual(tailTexts(longer), [
    "Ran: pnpm test",
    `Said: ${report}`,
    "Said: Turn 2 done.",
    "Said: Turn 3 done.",
    "Said: Turn 4 done.",
  ]);
  assert.equal(
    new Set(tailMessageIds(longer)).size,
    4,
    "each turn's journal is a message of its own",
  );

  await database.run(
    writer.writeAwaitingLine(
      { userId: agents.teammates.userId, conversationId: agents.teammates.conversationId },
      {
        text: "Why does it stall?",
        clientKey: randomUUID(),
        sender: { kind: MESSAGE_SENDER.MEMBER, userId: agents.teammates.userId },
      },
      Effect.succeed(true),
    ),
  );
  const agentId = agents.teammates.id;
  const newest = await call(AGENT_TOOL.READ_AGENT, { agentId, entries: 2 });
  assert.deepEqual(tailTexts(newest), ["Said: Turn 4 done.", "Test User: Why does it stall?"]);
  assert.equal(tailOf(newest)[1]?.messageId, undefined, "a line is no message a fork is cut at");
  assert.equal(newest.newer, undefined, "the newest page reaches the newest entry");
  const back = await call(AGENT_TOOL.READ_AGENT, { agentId, before: newest.older, entries: 2 });
  assert.deepEqual(tailTexts(back), ["Said: Turn 2 done.", "Said: Turn 3 done."]);
  const first = await call(AGENT_TOOL.READ_AGENT, { agentId, from: "start", entries: 2 });
  assert.deepEqual(tailTexts(first), ["Ran: pnpm test", `Said: ${report}`]);
  assert.equal(first.older, undefined, "the first page opens the transcript");
  const rest = await call(AGENT_TOOL.READ_AGENT, { agentId, after: first.newer });
  assert.deepEqual(tailTexts(rest), [
    "Said: Turn 2 done.",
    "Said: Turn 3 done.",
    "Said: Turn 4 done.",
    "Test User: Why does it stall?",
  ]);
  assert.equal(rest.newer, undefined);

  const long = new AssistantMessageBuilder();

  for (const each of ["1", "2", "3", "4", "5"]) {
    long.stepStart();
    long.text(each.repeat(AGENT_TOOL_BOUNDS.AGENT_ENTRY_CHARS));
  }

  await answeredTurnOn(agents.teammates, long);
  const full = await call(AGENT_TOOL.READ_AGENT, { agentId });
  const texts = tailTexts(full).map((text) => (Predicate.isString(text) ? text : assert.fail()));
  assert.deepEqual(
    texts.map((text) => [text.slice(0, "Said: 2".length), text.length, text.at(-1)]),
    ["2", "3", "4", "5"].map((each) => [`Said: ${each}`, AGENT_TOOL_BOUNDS.AGENT_ENTRY_CHARS, "…"]),
  );
  assert.ok(full.older !== undefined, "the entry that did not fit is the next page's");

  await database.run(
    Database.use((db) =>
      db.insert(messages).values({
        userId: agents.teammates.userId,
        conversationId: agents.teammates.conversationId,
        seq: 1_000_000,
        clientId: randomUUID(),
        role: MESSAGE_ROLE.USER,
        // SAFETY: a text part with no text is the row a read cannot decode, which is the point.
        parts: [{ type: "text" }] as never,
        createdAt: new Date(NOW),
        placedAt: new Date(NOW),
      }),
    ),
  );
  assert.deepEqual(await call(AGENT_TOOL.READ_AGENT, { agentId }), {
    status: ACTION_RESULT_STATUS.REJECTED,
    reason: AGENT_TOOL_REFUSAL.UNREADABLE_TRANSCRIPT,
  });

  for (const other of [agents.otherWorkspaces, agents.strangers]) {
    assert.deepEqual(await call(AGENT_TOOL.READ_AGENT, { agentId: other.id }), {
      status: ACTION_RESULT_STATUS.REJECTED,
      reason: AGENT_TOOL_REFUSAL.NO_AGENT,
    });
  }

  assert.equal(agentSessions.sent.length, 0, "a read sends nothing");
});

test("list_agents and read_agent say an agent whose turn its usage limit holds is paused, and until when, rather than running, and list_agents narrows to the statuses asked", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);
  const { teammates } = agents;
  const target = { userId: teammates.userId, conversationId: teammates.conversationId };
  const resetsAt = Date.parse("2027-01-15T14:00:00.000Z");
  const held = "Claude usage limit reached; resumes at 2027-01-15T14:00:00.000Z";

  const turnId = await turnOn(teammates, false);
  await database.run(
    Effect.gen(function* () {
      yield* writer.consume(target, {
        conversationId: sessionKey(target.conversationId),
        turnId,
        kind: RUN_EVENT.USAGE_LIMIT_REACHED,
        sequence: 2,
        notice: { agent: USAGE_LIMIT_AGENT.CLAUDE, resetsAt },
      });
      yield* writer.holdTurn(target, { turnId, until: new Date(resetsAt) });
    }),
  );

  const listed = await call(AGENT_TOOL.LIST_AGENTS, {});
  assert.ok(isWireArray(listed.agents), JSON.stringify(listed));
  const reading = listed.agents.find((agent) => isRecord(agent) && agent.id === teammates.id);
  assert.ok(isRecord(reading), JSON.stringify(listed));
  assert.equal(reading.status, LISTED_AGENT_STATUS.PAUSED);
  assert.equal(reading.waiting, held);

  const byStatus = (status: readonly string[]) => call(AGENT_TOOL.LIST_AGENTS, { status });
  assert.deepEqual(listedIds(await byStatus([LISTED_AGENT_STATUS.PAUSED]), "agents"), [
    teammates.id,
  ]);
  assert.deepEqual(listedIds(await byStatus([AGENT_STATUS.RUNNING]), "agents"), []);
  assert.deepEqual(
    listedIds(await byStatus([AGENT_STATUS.STARTING, AGENT_STATUS.FAILED]), "agents"),
    [agents.archived.id],
  );
  assert.deepEqual(listedIds(await byStatus([AGENT_STATUS.COMPLETED]), "agents"), []);
  assert.deepEqual(await byStatus(["idle"]), {
    status: ACTION_RESULT_STATUS.REJECTED,
    reason: AGENT_LIST_FILTER_REFUSAL.UNREADABLE,
  });

  const read = await call(AGENT_TOOL.READ_AGENT, { agentId: teammates.id });
  assert.ok(isRecord(read.agent), JSON.stringify(read));
  assert.equal(read.agent.status, LISTED_AGENT_STATUS.PAUSED);
  assert.equal(read.agent.waiting, held);
  assert.deepEqual(tailTexts(read), [held]);
});

test("list_agents and read_agent redact a credential in the activity line a command carried", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);
  const jwt = `eyJ${"a".repeat(20)}.${"b".repeat(20)}.${"c".repeat(20)}`;
  const github = `ghp_${"f".repeat(36)}`;

  const answer = new AssistantMessageBuilder();
  answer.stepStart();
  answer.toolCall(
    { callId: "call-curl", name: AGENT_TOOL.BASH, argumentsJson: "{}" },
    unparsedWire({
      command: `curl -H "Authorization: Bearer ${jwt}" -H "X-Api ${github}" https://api.test/user`,
    }),
  );
  answer.toolResult("call-curl", {
    state: TOOL_CALL_SETTLEMENT.OUTPUT_AVAILABLE,
    output: unparsedWire({ exitCode: 0 }),
  });
  await answeredTurnOn(agents.teammates, answer);

  const redacted =
    'Ran: curl -H "Authorization: [redacted] -H "X-Api [redacted]" https://api.test/user';

  const listed = await call(AGENT_TOOL.LIST_AGENTS, { include: ["activity"] });
  assert.ok(isWireArray(listed.agents), JSON.stringify(listed));

  const reading = listed.agents.find(
    (agent) => isRecord(agent) && agent.id === agents.teammates.id,
  );

  assert.ok(isRecord(reading), JSON.stringify(listed));
  expect(reading.activity).toBe(redacted);

  const read = await call(AGENT_TOOL.READ_AGENT, { agentId: agents.teammates.id });
  assert.ok(isRecord(read.agent), JSON.stringify(read));
  expect(read.agent.activity).toBe(redacted);
});

test("read_agent says a command run on the Mac as one line cut to 160 characters, a credential the cut falls in redacted there and in its activity", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);
  const opening = `echo ${"go ".repeat(47)}`;
  const command = `${opening}\n${"f".repeat(40)}\n${"QUJD".repeat(5_000)}`;

  const answer = new AssistantMessageBuilder();
  answer.stepStart();
  answer.toolCall(
    { callId: "call-mac", name: AGENT_TOOL.RUN_ON_MAC, argumentsJson: "{}" },
    unparsedWire({ command }),
  );
  answer.toolResult("call-mac", {
    state: TOOL_CALL_SETTLEMENT.OUTPUT_AVAILABLE,
    output: unparsedWire({ exitCode: 0 }),
  });
  await answeredTurnOn(agents.teammates, answer);

  const read = await call(AGENT_TOOL.READ_AGENT, { agentId: agents.teammates.id });
  assert.ok(isRecord(read.agent), JSON.stringify(read));
  expect(tailTexts(read)).toEqual([`Ran: ${opening}[redacted] [r…`]);
  expect(read.agent.activity).toMatch(/^Ran: echo (?:go )+\[reda/u);
  expect(read.agent.activity).not.toContain("fff");
});

test("start_agent naming another member's Mac starts the agent there as that Mac's owner's, keeping no pick of either member's, whatever its terminal commands mode, and is refused by the Mac of someone who cannot see the task", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const owner = agents.teammates.userId;
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);
  const deviceId = randomUUID();

  const billing = await database.run(
    Effect.gen(function* () {
      yield* registerDevice(owner, {
        id: deviceId,
        name: "Studio",
        ...DEVICE_LAYOUT,
        capabilities: [DEVICE_CAPABILITY.GITHUB_SIGN_IN],
      });

      return yield* createTask(owner, {
        organizationId: workspaceId,
        name: "Metered billing",
        repository: RELAY_FULL_NAME,
      });
    }),
  );

  const start = (callId: string) =>
    call(
      AGENT_TOOL.START_AGENT,
      {
        ...CHOSEN,
        taskId: billing.id,
        prompt: "Bill by seat.",
        runsOn: { machine: AGENT_MACHINE.DEVICE, deviceId },
      },
      callId,
    );

  await database.run(
    Effect.flatMap(memberDb(owner), (db) =>
      saveCommandDeviceSettings(db, deviceId, {
        commandMode: MACHINE_COMMAND_MODE.NEVER,
        alwaysAllowedApps: [],
      }),
    ),
  );
  const onTheirMac = await storedStart(owner, await start("call-never"));

  assert.deepEqual(
    [onTheirMac.userId, onTheirMac.machine, onTheirMac.deviceId],
    [owner, AGENT_MACHINE.DEVICE, deviceId],
  );
  assert.ok(Option.isNone(await database.run(readRunsOnPick(owner))));
  assert.ok(Option.isNone(await database.run(readRunsOnPick(agents.caller.userId))));

  const outsider = await database.createUser();
  const outsidersMac = randomUUID();
  await database.run(
    Effect.gen(function* () {
      yield* joinWorkspace(yield* openWorkspace(outsider), agents.caller.userId);
      yield* registerDevice(outsider, {
        id: outsidersMac,
        name: "Attic",
        ...DEVICE_LAYOUT,
        capabilities: [DEVICE_CAPABILITY.GITHUB_SIGN_IN],
      });
    }),
  );

  const unseen = await call(
    AGENT_TOOL.START_AGENT,
    {
      ...CHOSEN,
      taskId: billing.id,
      prompt: "Bill by seat.",
      runsOn: { machine: AGENT_MACHINE.DEVICE, deviceId: outsidersMac },
    },
    "call-unseen",
  );

  assert.equal(unseen.status, ACTION_RESULT_STATUS.REJECTED);
  assert.match(
    String(unseen.reason),
    /^Not started: it would run on Attic, and .* cannot see where the agent would work/u,
  );
});

test("start_agent naming a device by its name runs on the caller's member's own device of that name, any case, refuses a name that matches more than one of theirs, and runs on a teammate's Mac named by its owner as that teammate's", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);
  const studio = randomUUID();
  const garage = randomUUID();
  const [laptop, oldLaptop] = [randomUUID(), randomUUID()];

  const billing = await database.run(
    Effect.gen(function* () {
      yield* registerDevice(agents.teammates.userId, {
        id: garage,
        name: "Garage",
        ...DEVICE_LAYOUT,
        capabilities: [DEVICE_CAPABILITY.GITHUB_SIGN_IN],
      });

      for (const [id, name] of [
        [studio, "Studio"],
        [laptop, "Laptop"],
        [oldLaptop, "laptop"],
      ] as const) {
        yield* registerDevice(agents.caller.userId, {
          id,
          name,
          ...DEVICE_LAYOUT,
          capabilities: [DEVICE_CAPABILITY.GITHUB_SIGN_IN],
        });
      }

      const db = yield* Database;

      for (const [id, ago] of [
        [laptop, 3_600_000],
        [oldLaptop, 86_400_000],
      ] as const) {
        yield* db
          .update(device)
          .set({ lastSeenAt: new Date(Date.now() - ago) })
          .where(eq(device.id, id));
      }

      return yield* createTask(agents.caller.userId, {
        organizationId: workspaceId,
        name: "Metered billing",
        repository: RELAY_FULL_NAME,
      });
    }),
  );

  const start = (name: string, callId: string) =>
    call(
      AGENT_TOOL.START_AGENT,
      {
        ...CHOSEN,
        taskId: billing.id,
        prompt: "Bill by seat.",
        runsOn: { machine: AGENT_MACHINE.DEVICE, device: name },
      },
      callId,
    );

  const listed =
    `Their devices: "Studio" (deviceId ${studio}, online); "Laptop" (deviceId ${laptop}, away); ` +
    `"laptop" (deviceId ${oldLaptop}, away). Name one by its name or its deviceId, or start it in ` +
    'the cloud with runsOn {"machine":"vercel"}.';

  assert.deepEqual(await start("Laptop", "call-ambiguous"), {
    status: ACTION_RESULT_STATUS.REJECTED,
    reason: `Not started: 2 devices are named "Laptop", so name the one you mean by its owner's name, as "Ada's MacBook Pro", or its deviceId. ${listed}`,
  });
  assert.equal(agentSessions.sent.length, 0, "nothing was started");

  const started = await start(" studio ", "call-studio");
  assert.equal(started.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(started));
  assert.ok(isRecord(started.agent) && isWireString(started.agent.id), JSON.stringify(started));

  const stored = Option.getOrThrow(
    await database.run(readAgent(agents.caller.userId, started.agent.id)),
  );

  assert.deepEqual([stored.machine, stored.deviceId], [AGENT_MACHINE.DEVICE, studio]);

  const theirs = await storedStart(
    agents.teammates.userId,
    await start("test's garage", "call-theirs"),
  );

  assert.deepEqual([theirs.userId, theirs.deviceId], [agents.teammates.userId, garage]);
});

test("list_machines lists the cloud, the starter's own devices, and a teammate's Mac by its owner to start on, and only machines the agent's Mac tools may reach, the teammate's not among them", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);
  const [studio, garage] = [randomUUID(), randomUUID()];

  await database.run(
    Effect.gen(function* () {
      yield* registerDevice(agents.caller.userId, { id: studio, name: "Studio", ...DEVICE_LAYOUT });
      yield* registerDevice(agents.teammates.userId, {
        id: garage,
        name: "Garage",
        ...DEVICE_LAYOUT,
      });
    }),
  );

  const listed = await call(AGENT_TOOL.LIST_MACHINES, {});

  assert.equal(listed.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(listed));
  assert.deepEqual(listed.runsOn, [
    { runsOn: { machine: AGENT_MACHINE.VERCEL }, name: "Cloud", online: true },
    {
      runsOn: { machine: AGENT_MACHINE.DEVICE, deviceId: studio },
      id: studio,
      name: "Studio",
      kind: "mac",
      online: true,
    },
    {
      runsOn: { machine: AGENT_MACHINE.DEVICE, deviceId: garage },
      id: garage,
      name: "Test's Garage",
      kind: "mac",
      owner: { userId: agents.teammates.userId, name: "Test User" },
      online: true,
    },
  ]);
  assert.ok(isWireArray(listed.macTools), JSON.stringify(listed));
  assert.deepEqual(
    listed.macTools.map((machine) => (isRecord(machine) ? machine.id : undefined)),
    [studio],
  );
});

test("an agent is neither told of nor started by name on the Mac of someone who shares only another workspace with its starter", async () => {
  const { workspaceId, plans: tasks, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);
  const [studio, garage, attic] = [randomUUID(), randomUUID(), randomUUID()];

  await database.run(
    Effect.gen(function* () {
      for (const [userId, id, name] of [
        [agents.caller.userId, studio, "Studio"],
        [agents.teammates.userId, garage, "Garage"],
        [agents.otherWorkspaces.userId, attic, "Attic"],
      ] as const) {
        yield* registerDevice(userId, { id, name, ...DEVICE_LAYOUT });
      }
    }),
  );

  const listed = await call(AGENT_TOOL.LIST_MACHINES, {});

  assert.ok(isWireArray(listed.runsOn), JSON.stringify(listed));
  assert.deepEqual(
    listed.runsOn.map((place) => (isRecord(place) ? place.id : undefined)),
    [undefined, studio, garage],
  );

  const runsOn = { machine: AGENT_MACHINE.DEVICE, device: "Test's Attic" };

  const refusal = {
    status: ACTION_RESULT_STATUS.REJECTED,
    reason:
      `Not started: no device of the member's or their teammates' is named "Test's Attic". Their devices: "Studio" (deviceId ${studio}, online). ` +
      `Teammates' Macs: "Test's Garage" (deviceId ${garage}). Name one by its name or its deviceId, or start it in the cloud with runsOn {"machine":"vercel"}.`,
  };

  const started = await call(
    AGENT_TOOL.START_AGENT,
    {
      ...CHOSEN,
      taskId: tasks.invitations,
      prompt: "Bill by seat.",
      runsOn,
    },
    "call-attic",
  );

  assert.deepEqual(started, refusal);

  const manager = await managerOn(agents.caller.userId, workspaceId);
  const managerCall = await peerCaller(hostOf(), manager, agentSessions.services);

  assert.deepEqual(
    await managerCall(
      AGENT_TOOL.CREATE_MANAGER,
      { name: "Release manager", model: OPUS, effort: "low", runsOn },
      "make-manager-attic",
    ),
    refusal,
  );
  assert.equal(agentSessions.sent.length, 0, "nothing was started");
});

test("message_agent refuses an id's start that opens several agents' ids, naming each, and counts none of another workspace's", async () => {
  const { workspaceId, plans: tasks, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);
  const head = randomUUID().slice(0, 8);
  const bob = agents.teammates.userId;
  const first = await agentUnderId(bob, tasks.billing, `${head}-0000-4000-8000-000000000001`);
  const second = await agentUnderId(bob, tasks.billing, `${head}-0000-4000-8000-000000000002`);
  const carol = agents.otherWorkspaces.userId;
  await agentUnderId(carol, tasks.elsewhere, `${head}-0000-4000-8000-000000000003`);

  const refused = await call(AGENT_TOOL.MESSAGE_AGENT, { agentId: head, text: NOTE });

  assert.equal(refused.status, ACTION_RESULT_STATUS.REJECTED);
  const reason = String(refused.reason);
  assert.ok(reason.includes(first.id) && reason.includes(second.id), reason);
  assert.ok(!reason.includes(`${head}-0000-4000-8000-000000000003`), reason);
  assert.equal(agentSessions.sent.length, 0, "a refusal sends nothing");
});

async function saidTurnOn(agent: StartedAgent, words: string): Promise<void> {
  const answer = new AssistantMessageBuilder();
  answer.stepStart();
  answer.text(words);
  await answeredTurnOn(agent, answer);
}

test("start_agent from another agent refuses, in words the model acts on and starting nothing, an agent of no workspace of the caller's, a message none of the source's, a prompt, a branch, or a new task beside it, the caller continuing itself, a source still working, no task named, a task other than the source's, a source in a VM on its Mac, and an archived task", async () => {
  const { workspaceId, plans: tasks, agents } = await openWorkspaces();
  const { caller, teammates } = agents;
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), caller, agentSessions.services);

  const refused = async (input: WireRecord, reason: string) =>
    assert.deepEqual(
      await call(AGENT_TOOL.START_AGENT, { ...MODE, ...input }, `call-${randomUUID()}`),
      {
        status: ACTION_RESULT_STATUS.REJECTED,
        reason,
      },
    );

  const R = START_AGENT_REFUSAL;
  await saidTurnOn(caller, "Done with the expiry.");

  for (const other of [agents.otherWorkspaces, agents.strangers]) {
    await refused(
      { taskId: other.taskId, from: { agentId: other.id, mode: "continue" } },
      R.NO_SOURCE,
    );
  }

  const theirs = { taskId: teammates.taskId, from: { agentId: teammates.id, mode: "continue" } };
  await refused(
    { taskId: tasks.billing, from: { agentId: randomUUID(), mode: "continue" } },
    R.NO_SOURCE,
  );
  const elsewhere = { agentId: teammates.id, mode: "fork", messageId: randomUUID() };
  await refused({ taskId: teammates.taskId, from: elsewhere }, R.NO_MESSAGE);
  await refused({ taskId: teammates.taskId, from: { agentId: teammates.id } }, R.FROM_UNREADABLE);
  const forkNowhere = { agentId: teammates.id, mode: "fork" };
  await refused({ taskId: teammates.taskId, from: forkNowhere }, R.FROM_UNREADABLE);
  await refused({ ...theirs, prompt: "Do it again." }, R.FROM_WITH_PROMPT);
  await refused({ ...theirs, branch: STACKED_BRANCH }, R.FROM_WITH_PROMPT);
  await refused(
    { taskId: caller.taskId, from: { agentId: caller.id, mode: "continue" } },
    R.SELF_CONTINUE,
  );
  await refused(theirs, R.SOURCE_RUNNING);
  await turnOn(teammates, false);
  await refused(theirs, R.SOURCE_RUNNING);
  await saidTurnOn(teammates, "Stopped for the day.");
  await refused({ from: { agentId: teammates.id, mode: "continue" } }, R.NO_TASK);
  await refused({ prompt: "Do it again." }, R.NO_TASK);
  await refused(
    { from: { agentId: teammates.id, mode: "continue" }, taskId: tasks.invitations },
    R.SOURCE_OTHER_TASK,
  );
  await database.run(movedOntoHostVm(teammates.userId, teammates.id, "Studio Mac"));
  await refused(theirs, R.SOURCE_IN_HOST_VM);
  await refused({ ...theirs, from: elsewhere }, R.SOURCE_IN_HOST_VM);
  assert.equal(agentSessions.sent.length, 0, "no refusal opens a session");
});

test("an agent on a host VM is offered list_ports, share_port, and the browser, and each answers that it isn't on the Mac it runs on yet, before its sandbox is reached", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);

  await database.run(
    Effect.flatMap(Database, (db) =>
      db
        .update(agentTable)
        .set({ machine: AGENT_MACHINE.DEVICE, sandboxProvider: SANDBOX_PROVIDER.HOST })
        .where(eq(agentTable.id, agents.caller.id)),
    ),
  );

  assert.deepEqual(
    [
      await call(AGENT_TOOL.LIST_PORTS, {}, "call-list"),
      await call(AGENT_TOOL.SHARE_PORT, { port: 3000 }, "call-share"),
      await call(AGENT_TOOL.BROWSER, { actions: [{ action: "list" }] }, "call-browser"),
    ],
    [
      {
        status: ACTION_RESULT_STATUS.REJECTED,
        reason:
          "Not listed: ports and preview links aren't available yet on the Mac you run on, so no port can be shared from it.",
      },
      {
        status: ACTION_RESULT_STATUS.REJECTED,
        reason:
          "Not shared: ports and preview links aren't available yet on the Mac you run on, so no link can open on it.",
      },
      {
        status: "not-run",
        reason: "Not run: the browser isn't available yet on the Mac you run on.",
      },
    ],
  );
});

test("an agent whose starter has left the workspace reaches no other agent", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const host = hostOf();
  const call = await peerCaller(host, agents.teammates, agentSessions.services);
  await database.run(leaveWorkspace(workspaceId, agents.teammates.userId));

  assert.deepEqual(await call(AGENT_TOOL.LIST_AGENTS, {}), {
    status: ACTION_RESULT_STATUS.REJECTED,
    reason: CODER_REFUSAL.NO_AGENT,
  });
  assert.deepEqual(await call(AGENT_TOOL.READ_AGENT, { agentId: agents.caller.id }), {
    status: ACTION_RESULT_STATUS.REJECTED,
    reason: CODER_REFUSAL.NO_AGENT,
  });
  assert.equal(agentSessions.sent.length, 0);
});

test("an agent whose starter no longer sees its task keeps its own tools: it reads itself and messages an agent its starter still sees, changes nothing of itself, and another agent of that starter reads it no longer", async () => {
  const { workspaceId, plans: tasks, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const host = hostOf();
  const onBilling = await agentOn(agents.caller.userId, tasks.billing);
  await database.run(
    Effect.flatMap(Database, (db) =>
      db.update(task).set({ githubAccess: GITHUB_ACCESS.TOKEN }).where(eq(task.id, tasks.billing)),
    ),
  );

  const readAs = async (caller: StartedAgent) =>
    (await peerCaller(host, caller, agentSessions.services))(AGENT_TOOL.READ_AGENT, {
      agentId: onBilling.id,
    });

  const itself = await readAs(onBilling);
  assert.equal(itself.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(itself));
  assert.deepEqual(await readAs(agents.caller), {
    status: ACTION_RESULT_STATUS.REJECTED,
    reason: AGENT_TOOL_REFUSAL.NO_AGENT,
  });
  const sent = await directMessage(host, onBilling, agents.caller, agentSessions.services);
  assert.equal(sent.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(sent));
  const stored = () => database.run(readAgent(onBilling.userId, onBilling.id));
  const standing = await stored();

  const offered: readonly OfferedModel[] = [
    ...CATALOG,
    { id: SOL, name: "GPT-6.1 Sol", provider: MODEL_PROVIDER.OPENAI, efforts: ["low", "high"] },
  ];

  const own = await peerCaller(host, onBilling, agentSessions.services, modelCatalogOf(offered));

  assert.deepEqual(
    await own(AGENT_TOOL.UPDATE_AGENT, {
      agentId: onBilling.id,
      title: "Renamed",
      model: SOL,
      effort: "low",
    }),
    { status: ACTION_RESULT_STATUS.REJECTED, reason: AGENT_TOOL_REFUSAL.NO_AGENT },
  );
  assert.deepEqual(await stored(), standing);
});

test("archive_agent stops the turn of an agent still working before it archives it, and archives neither the caller itself, an agent of another workspace its starter is also in, nor a stranger's", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);
  await turnOn(agents.teammates, false);

  const archive = (agentId: string, input: Readonly<Record<string, WireBoundaryInput>> = {}) =>
    call(AGENT_TOOL.ARCHIVE_AGENT, { agentId, reason: "Superseded.", ...input });

  const rejected = (reason: string) => ({ status: ACTION_RESULT_STATUS.REJECTED, reason });

  const archived = await archive(agents.teammates.id);
  assert.equal(archived.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(archived));
  assert.equal(
    agentSessions.sent.filter((sent) => sent.path.endsWith("/cancel")).length,
    1,
    "its turn was stopped",
  );

  const teammates = Option.getOrThrow(
    await database.run(readAgent(agents.teammates.userId, agents.teammates.id)),
  );

  assert.ok(teammates.archivedAt !== null);
  assert.deepEqual(await archive(agents.caller.id), rejected(ARCHIVE_AGENT_REFUSAL.SELF));
  assert.deepEqual(await archive(agents.otherWorkspaces.id), rejected(AGENT_TOOL_REFUSAL.NO_AGENT));
  assert.deepEqual(await archive(agents.strangers.id), rejected(AGENT_TOOL_REFUSAL.NO_AGENT));
  assert.deepEqual(
    await call(AGENT_TOOL.UNARCHIVE_AGENT, { agentId: agents.strangers.id }),
    rejected(AGENT_TOOL_REFUSAL.NO_AGENT),
  );

  for (const input of [{ reason: "r".repeat(AGENT_BOUNDS.MAX_ARCHIVE_REASON_CHARS + 1) }, {}]) {
    assert.deepEqual(
      await call(AGENT_TOOL.ARCHIVE_AGENT, { agentId: agents.caller.id, ...input }),
      rejected(ARCHIVE_AGENT_REFUSAL.UNREADABLE),
    );
  }

  for (const agent of [agents.caller, agents.otherWorkspaces, agents.strangers]) {
    const read = Option.getOrThrow(await database.run(readAgent(agent.userId, agent.id)));
    assert.equal(read.archivedAt, null, agent.id);
  }
});

test("archive_agent archives an agent still starting, with no turn to stop", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);
  const { id: agentId, userId } = agents.teammates;

  const archived = await call(AGENT_TOOL.ARCHIVE_AGENT, { agentId, reason: "Stuck starting." });

  assert.equal(archived.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(archived));
  assert.ok(Option.getOrThrow(await database.run(readAgent(userId, agentId))).archivedAt !== null);
});

test("message_agent hands another agent of the workspace the words under the sender's mention link, closing on how to answer it by its id, and refuses the sender's own id and another workspace's agent", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const host = hostOf();

  const sent = await directMessage(host, agents.caller, agents.teammates, agentSessions.services);

  assert.equal(sent.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(sent));
  expect(sent).not.toHaveProperty("note");
  const body = agentSessions.sent.at(-1)?.body;
  assert.equal(sentWords(body), NOTE);
  const heard = await heardBy(agents.teammates, body);

  assert.match(
    heard,
    new RegExp(
      `<event kind="agent" agent-id="${agents.caller.id}" sender="\\[@[^\\]]+\\]\\(https://vespin\\.dev/[^)]+/agent/${agents.caller.id}\\)">`,
      "u",
    ),
  );
  expect(heard).toContain(`<message>${NOTE}</message>`);

  const [line] = await database.run(
    Database.use((db) =>
      db
        .select({ metadata: messages.metadata })
        .from(messages)
        .where(eq(messages.conversationId, agents.teammates.conversationId))
        .orderBy(desc(messages.seq))
        .limit(1),
    ),
  );

  const metadata = line?.metadata;
  assert.ok(
    metadata !== undefined && metadata !== null && "channel" in metadata,
    "a line is written",
  );
  assert.deepEqual(metadata, { channel: MESSAGE_CHANNEL.AGENT_MESSAGE });
  assert.deepEqual(
    await directMessage(host, agents.caller, agents.caller, agentSessions.services, "call-2"),
    {
      status: ACTION_RESULT_STATUS.REJECTED,
      reason: MESSAGE_AGENT_REFUSAL.SELF,
    },
  );

  const sentBefore = agentSessions.sent.length;

  for (const other of [agents.otherWorkspaces, agents.strangers]) {
    assert.deepEqual(
      await directMessage(host, agents.caller, other, agentSessions.services, other.id),
      { status: ACTION_RESULT_STATUS.REJECTED, reason: MESSAGE_AGENT_REFUSAL.NO_AGENT },
    );
  }

  assert.equal(agentSessions.sent.length, sentBefore);
});

test("message_agent forwards a message its sender can read, hands its receiver the original's words, and keeps a copy of a public Manager's message alone", async () => {
  const { workspaceId, elsewhere, agents } = await openWorkspaces();
  const owner = agents.caller.userId;
  const agentSessions = await fakeCoderSessions(workspaceId);
  const caller = (agent: CallingAgent) => peerCaller(hostOf(), agent, agentSessions.services);
  const said = "Look over what changed today.";
  const chatId = "a1a1a1a1";

  const saidIn = async (manager: CallingAgent) => {
    const agentId = await idOfAgent(manager);
    await database.run(
      takeChatLine({ ...manager, id: agentId }, { member: manager.userId, chatId, turnId: null }),
    );

    return { agentId, link: `https://vespin.dev/acme/agent/${agentId}/message/${chatId}` };
  };

  const chief = await managerOn(owner, workspaceId, MANAGER_ROLE.CHIEF_OF_STAFF);
  const secret = await database.run(openPrivateManager(owner, workspaceId));
  const open = await saidIn(await managerOn(owner, workspaceId));
  const chiefs = await saidIn(chief);
  const privates = await saidIn({ ...secret, sessionId: sessionId() });
  const others = await saidIn(await managerOn(agents.otherWorkspaces.userId, elsewhere));
  const asCoder = await caller(agents.caller);
  const receiver = agents.teammates;
  const lastBody = () => agentSessions.sent.at(-1)?.body ?? "";

  const copyOf = (messageId: WireRecord[string] | undefined, agentId: string, reader: string) =>
    database.run(
      readMessageQuote(reader, {
        holder: { agentId: receiver.id, messageId: String(messageId) },
        linked: { agentId, messageId: chatId },
      }),
    );

  expect(
    await asCoder(
      AGENT_TOOL.MESSAGE_AGENT,
      { agentId: receiver.id, text: NOTE, forward: [open.link] },
      "off",
    ),
  ).toEqual({ status: ACTION_RESULT_STATUS.REJECTED, reason: FORWARD_REFUSAL.OFF });
  expect(agentSessions.sent).toHaveLength(0);
  turnForwarding(owner, true);

  const sent = await asCoder(
    AGENT_TOOL.MESSAGE_AGENT,
    { agentId: receiver.id, text: NOTE, forward: [open.link, open.link] },
    "forward",
  );

  expect(sent.status, JSON.stringify(sent)).toBe(ACTION_RESULT_STATUS.ACCEPTED);
  expect(sentWords(lastBody())).toMatch(
    new RegExp(
      `^${NOTE}\\n\\n\\[@Forwarded message\\]\\(https://[^\\s)]+/agent/${open.agentId}/message/${chatId}\\)$`,
      "u",
    ),
  );
  expect(await heardBy(receiver, lastBody())).toMatch(
    new RegExp(
      `The message \`${chatId}\`, from Ada Lovelace in [^\\n]+'s chat, sent \\d{4}-[\\d:T.-]+Z:\\n\\n> ${said}`,
      "u",
    ),
  );
  expect(Option.map(await copyOf(sent.messageId, open.agentId, owner), ({ text }) => text)).toEqual(
    Option.some(said),
  );
  expect(await copyOf(sent.messageId, open.agentId, agents.strangers.userId)).toEqual(
    Option.none(),
  );

  const handed = agentSessions.sent.length;

  for (const forward of [[chiefs.link], [privates.link], [others.link], [open.link, chatId]]) {
    expect(
      await asCoder(
        AGENT_TOOL.MESSAGE_AGENT,
        { agentId: receiver.id, text: NOTE, forward },
        randomUUID(),
      ),
    ).toEqual({
      status: ACTION_RESULT_STATUS.REJECTED,
      reason: FORWARD_REFUSAL.UNREAD(forward.at(-1) ?? ""),
    });
  }

  expect(
    await asCoder(
      AGENT_TOOL.MESSAGE_AGENT,
      { agentId: receiver.id, text: NOTE, forward: Array.from({ length: 4 }, () => open.link) },
      "four",
    ),
  ).toEqual({ status: ACTION_RESULT_STATUS.REJECTED, reason: FORWARD_REFUSAL.MALFORMED });
  expect(agentSessions.sent.length).toBe(handed);

  const asChief = await caller(chief);

  for (const [forward, agentId] of [
    [chatId, chiefs.agentId],
    [privates.link, privates.agentId],
  ] as const) {
    const passed = await asChief(
      AGENT_TOOL.MESSAGE_AGENT,
      { agentId: receiver.id, text: NOTE, forward: [forward] },
      randomUUID(),
    );

    expect(passed.status, JSON.stringify(passed)).toBe(ACTION_RESULT_STATUS.ACCEPTED);
    const heard = await heardBy(receiver, lastBody());
    expect(heard).toContain(`The message \`${chatId}\`: not one you can read.`);
    expect(heard).not.toContain(said);
    expect(await copyOf(passed.messageId, agentId, owner)).toEqual(Option.none());
  }
});

test("a linked message's words are handed over only where the sender's own words link it, never a Slack guest's", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const owner = agents.caller.userId;
  const manager = await managerOn(owner, workspaceId);
  const agentId = await idOfAgent(manager);
  const chatId = "a1a1a1a1";

  await database.run(
    takeChatLine({ ...manager, id: agentId }, { member: owner, chatId, turnId: null }),
  );

  const agentSessions = await fakeCoderSessions(workspaceId);
  const receiver = Option.getOrThrow(await database.run(readAgent(owner, agents.caller.id)));
  const text = `See https://vespin.dev/acme/agent/${agentId}/message/${chatId}`;
  const member = { kind: MESSAGE_SENDER.MEMBER, userId: owner } as const;

  const handsWords = async (line: Pick<SteerLine, "sender" | "serverWords">) => {
    await database.run(
      Effect.gen(function* () {
        const sessions = (yield* sessionsRouter)(owner);

        yield* steerAgent(sessions, storeWriter({ tools: CODER_TOOL_SET }), owner, receiver, {
          text,
          clientKey: randomUUID(),
          ...line,
        });
      }).pipe(
        Effect.provide(Layer.mergeAll(agentSessions.services, UNREACHED, memorySandbox().layer)),
      ),
    );

    const body = agentSessions.sent.at(-1)?.body ?? "";
    expect(body).toContain(text);

    return (await heardBy(agents.caller, body)).includes("Look over what changed today.");
  };

  expect([
    await handsWords({ sender: member }),
    await handsWords({ sender: member, serverWords: "What do you think?" }),
    await handsWords({ sender: { kind: MESSAGE_SENDER.SLACK, name: "Hunter" }, serverWords: text }),
  ]).toEqual([true, false, false]);
});

test("react_to_agent puts the receiver's reaction on the message message_agent answered for, in the sender's transcript, waking no one", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const host = hostOf();
  const sent = await directMessage(host, agents.caller, agents.teammates, agentSessions.services);
  const handed = agentSessions.sent.length;
  const react = await peerCaller(host, agents.teammates, agentSessions.services);

  assert.deepEqual(
    await react(AGENT_TOOL.REACT_TO_AGENT, { agentId: agents.caller.id, name: "thumbsup" }),
    { status: ACTION_RESULT_STATUS.ACCEPTED, messageId: sent.messageId },
  );
  assert.equal(agentSessions.sent.length, handed);

  const given = await database.run(
    readAgentMessageReactions(agents.caller.userId, agents.caller.id),
  );

  assert.deepEqual(
    given.map((each) => [each.lineId, each.emoji, each.reactorAgentId]),
    [[sent.messageId, "👍", agents.teammates.id]],
  );

  const reacted = Option.getOrThrow(
    await database.run(
      readLinkedAgentLine(agents.teammates.userId, {
        agentId: agents.teammates.id,
        messageId: String(sent.messageId),
      }),
    ),
  );

  const receiver = Option.getOrThrow(
    await database.run(readAgent(agents.teammates.userId, agents.teammates.id)),
  );

  const wrote = new AssistantMessageBuilder();
  wrote.stepStart();
  wrote.toolCall(
    { callId: "call-1", name: AGENT_TOOL.MESSAGE_AGENT, argumentsJson: "{}" },
    unparsedWire({ agentId: agents.teammates.id, text: NOTE }),
  );
  wrote.toolResult("call-1", {
    state: TOOL_CALL_SETTLEMENT.OUTPUT_AVAILABLE,
    output: unparsedWire({ status: ACTION_RESULT_STATUS.ACCEPTED, messageId: sent.messageId }),
  });
  wrote.stepStart();
  wrote.text("Sent.");
  await answeredTurnOn(agents.caller, wrote);

  const shown = [{ name: "thumbsup", count: 1, users: [agentName(receiver)] }];
  const senders = await react(AGENT_TOOL.READ_AGENT, { agentId: agents.caller.id });
  const receivers = await react(AGENT_TOOL.READ_AGENT, { agentId: agents.teammates.id });

  assert.deepEqual(
    tailOf(senders).map((entry) => entry.reactions),
    [shown, undefined],
  );
  assert.deepEqual(tailOf(receivers).at(-1)?.reactions, shown);

  const preview = agentLinePreviewOf(receiver, reacted);

  assert.deepEqual([preview.text, preview.authorAgentId], [NOTE, agents.caller.id]);
  assert.deepEqual(
    await react(AGENT_TOOL.REACT_TO_AGENT, { agentId: agents.otherWorkspaces.id, name: "eyes" }),
    { status: ACTION_RESULT_STATUS.REJECTED, reason: REACT_TO_AGENT_REFUSAL.NO_MESSAGE },
  );
});

test("read_agent shows the reactions in a Manager's chat on the call that sent the message and the line that asked", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const owner = agents.caller.userId;
  const manager = await managerOn(owner, workspaceId);
  const agentId = await idOfAgent(manager);
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.teammates, agentSessions.services);

  await database.run(
    writer.writeAwaitingLine(
      manager,
      {
        text: "Is it out?",
        clientKey: randomUUID(),
        sender: { kind: MESSAGE_SENDER.MEMBER, userId: owner },
      },
      Effect.succeed(true),
    ),
  );

  const [asked] = tailOf(await call(AGENT_TOOL.READ_AGENT, { agentId }));
  assert.ok(asked !== undefined && isWireString(asked.lineId));
  assert.equal("reactions" in asked, false);
  const { lineId } = asked;

  const chatted = async (chatId: string, authorKind: ManagerChatAuthor, line: string | null) => {
    const byMember = authorKind === MANAGER_CHAT_AUTHOR.PERSON;

    await database.run(
      Effect.flatMap(memberDb(owner), (db) =>
        writeManagerChatMessage(db, {
          agentId,
          id: chatId,
          clientKey: randomUUID(),
          authorKind,
          authorUserId: byMember ? owner : null,
          authorName: "Test User",
          text: "Is it out?",
          attachments: [],
          inReplyTo: null,
          broadcast: false,
          turnId: null,
          lineId: line,
          now: new Date(NOW),
        }),
      ),
    );
    await database.run(
      reactManagerChat(owner, {
        agentId,
        messageId: chatId,
        by: byMember ? MANAGER_CHAT_AUTHOR.AGENT : MANAGER_CHAT_AUTHOR.PERSON,
        kind: "eyes",
        emoji: "👀",
        reacted: true,
        now: new Date(NOW),
      }),
    );
  };

  await chatted("b2b2b2b2", MANAGER_CHAT_AUTHOR.PERSON, lineId);
  await chatted("c3c3c3c3", MANAGER_CHAT_AUTHOR.AGENT, null);

  const answer = new AssistantMessageBuilder();
  answer.stepStart();
  answer.toolCall(
    { callId: "call-send", name: AGENT_TOOL.SEND_TO_USER, argumentsJson: "{}" },
    unparsedWire({ text: "It is." }),
  );
  answer.toolResult("call-send", {
    state: TOOL_CALL_SETTLEMENT.OUTPUT_AVAILABLE,
    output: unparsedWire({ status: ACTION_RESULT_STATUS.ACCEPTED, message_id: "c3c3c3c3" }),
  });
  await answeredTurnOn(manager, answer);

  const read = await call(AGENT_TOOL.READ_AGENT, { agentId });

  const stored = Option.getOrThrow(await database.run(readAgent(owner, agentId)));

  assert.deepEqual(
    tailOf(read).map((entry) => entry.reactions),
    [
      [{ name: "eyes", count: 1, users: [agentName(stored)] }],
      [{ name: "eyes", count: 1, users: ["Test User"] }],
    ],
  );
});

async function keptPicture(agent: StartedAgent, bytes: Uint8Array = SIZED_PNG): Promise<string> {
  const note = await database.run(
    keepPictureNote({ userId: agent.userId, conversationId: agent.conversationId }, bytes).pipe(
      Effect.provide(blobs.layer),
    ),
  );

  assert.ok("picture" in note, JSON.stringify(note));

  return note.picture.id;
}

async function shownPicture(agent: StartedAgent): Promise<string> {
  const id = await keptPicture(agent);

  await database.run(
    Database.use((db) =>
      db.insert(messages).values({
        userId: agent.userId,
        conversationId: agent.conversationId,
        seq: 1_000_001,
        clientId: randomUUID(),
        role: MESSAGE_ROLE.ASSISTANT,
        // SAFETY: the part is the stored vocabulary's, spelled as the relay writes a tool's call.
        parts: [
          {
            type: `tool-${AGENT_TOOL.SHOW_MEDIA}`,
            toolCallId: "call-shown",
            state: "output-available",
            input: { images: [{ path: "shots/form.png", caption: "The form" }] },
            output: { status: ACTION_RESULT_STATUS.ACCEPTED, pictures: [{ id }] },
          },
        ] as never,
        createdAt: new Date(NOW),
        placedAt: new Date(NOW),
      }),
    ),
  );

  return id;
}

function handedImageCount(body: string | undefined): number {
  const parsed = valueFromJsonText(body ?? "");
  const message = isRecord(parsed) ? parsed.message : undefined;
  assert.ok(isWireArray(message), JSON.stringify(message));
  const data = `data:image/png;base64,${Buffer.from(SIZED_PNG).toString("base64")}`;

  return message.filter((part) => isRecord(part) && part.type === "file" && part.data === data)
    .length;
}

test("message_agent hands on a picture of the sender's own conversation, or one a teammate's agent showed with show_media, and refuses one another agent only kept or a stranger's agent showed", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);
  const own = await keptPicture(agents.caller);
  const shown = await shownPicture(agents.teammates);
  const theirs = await keptPicture(agents.teammates, pngBytes(4, 3));
  const strangers = await shownPicture(agents.strangers);

  const sent = await call(AGENT_TOOL.MESSAGE_AGENT, {
    agentId: agents.teammates.id,
    text: NOTE,
    images: [own, shown],
  });

  assert.equal(sent.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(sent));
  assert.equal(handedImageCount(agentSessions.sent.at(-1)?.body), 2);

  const sentBefore = agentSessions.sent.length;

  for (const [index, refusedId] of [theirs, strangers].entries()) {
    const refused = await call(
      AGENT_TOOL.MESSAGE_AGENT,
      { agentId: agents.teammates.id, text: NOTE, images: [refusedId] },
      `call-refused-${index}`,
    );

    assert.equal(refused.status, ACTION_RESULT_STATUS.REJECTED, JSON.stringify(refused));
  }

  const cutShort = await call(
    AGENT_TOOL.MESSAGE_AGENT,
    { agentId: agents.teammates.id, text: NOTE, images: [shown.slice(0, 8)] },
    "call-cut-short",
  );

  expect(cutShort).toEqual({
    status: ACTION_RESULT_STATUS.REJECTED,
    reason: expect.stringContaining("each the whole 36-character id, never a prefix."),
  });
  assert.equal(agentSessions.sent.length, sentBefore);
});

test("an agent whose starter has left the workspace archives no agent of it", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);
  await turnOn(agents.teammates, true);
  await database.run(leaveWorkspace(workspaceId, agents.caller.userId));

  assert.deepEqual(
    await call(AGENT_TOOL.ARCHIVE_AGENT, { agentId: agents.teammates.id, reason: "Merged." }),
    {
      status: ACTION_RESULT_STATUS.REJECTED,
      reason: CODER_REFUSAL.NO_AGENT,
    },
  );
  const read = await database.run(readAgent(agents.teammates.userId, agents.teammates.id));
  assert.equal(Option.getOrThrow(read).archivedAt, null);
});

test("stop_agent answers an idle agent as it stands and changes nothing, ends the start of one still starting, and stops neither the caller itself, an agent of another workspace its starter is also in, nor a stranger's", async () => {
  const { workspaceId, plans: tasks, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);
  const stop = (agentId: string) => call(AGENT_TOOL.STOP_AGENT, { agentId });
  const rejected = (reason: string) => ({ status: ACTION_RESULT_STATUS.REJECTED, reason });
  await turnOn(agents.teammates, true);

  assert.deepEqual(await stop(agents.teammates.id), {
    status: ACTION_RESULT_STATUS.ACCEPTED,
    agent: {
      id: agents.teammates.id,
      title: OPUS,
      task: { id: tasks.billing, name: "Billing" },
      onYourTask: false,
      status: AGENT_STATUS.COMPLETED,
    },
    stopped: false,
  });
  const starting = await agentOn(agents.teammates.userId, tasks.billing);
  const startingStop = await stop(starting.id);
  assert.equal(startingStop.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(startingStop));
  assert.equal(startingStop.stopped, true);
  assert.deepEqual(await stop(agents.caller.id), rejected(STOP_AGENT_REFUSAL.SELF));

  for (const agent of [agents.otherWorkspaces, agents.strangers]) {
    await turnOn(agent, false);
    assert.deepEqual(await stop(agent.id), rejected(AGENT_TOOL_REFUSAL.NO_AGENT), agent.id);
  }

  assert.deepEqual(
    await call(AGENT_TOOL.STOP_AGENT, { agentId: "not-an-id" }),
    rejected(STOP_AGENT_REFUSAL.UNREADABLE),
  );
  assert.deepEqual(
    agentSessions.sent.filter((sent) => sent.path.endsWith("/cancel")),
    [],
    "nothing was canceled",
  );
});

test("update_agent renames a teammate's agent on the retired runtime, moves it to a model the catalog offers as the catalog reads the choice, and switches its servers, pins an agent on a task, refuses a model the catalog refuses with nothing written, changes no agent of another workspace, and changes a Manager's face but refuses a coder one", async () => {
  const { workspaceId, plans: tasks, agents } = await openWorkspaces();
  const { caller, otherWorkspaces } = agents;
  const teammates = await retiredAgentOn(agents.teammates.userId, tasks.billing);
  const agentSessions = await fakeCoderSessions(workspaceId);

  const offered: readonly OfferedModel[] = [
    ...CATALOG,
    { id: SOL, name: "GPT-6.1 Sol", provider: MODEL_PROVIDER.OPENAI, efforts: ["low", "high"] },
  ];

  const call = await peerCaller(hostOf(), caller, agentSessions.services, modelCatalogOf(offered));

  const stored = async () =>
    Option.getOrThrow(await database.run(readAgent(teammates.userId, teammates.id)));

  const changed = await call(AGENT_TOOL.UPDATE_AGENT, {
    agentId: teammates.id,
    title: " Billing export ",
    model: SOL,
    effort: "low",
    disabledServers: ["notion"],
  });

  assert.equal(changed.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(changed));
  assert.ok(isRecord(changed.agent));
  assert.deepEqual(
    [changed.agent.title, changed.agent.model, changed.agent.modelName, changed.agent.effort],
    ["Billing export", SOL, "GPT-6.1 Sol", "low"],
  );
  const after = await stored();
  assert.deepEqual(
    [after.title, after.model, after.effort, after.contextWindow, after.disabledServers],
    ["Billing export", SOL, "low", "long", ["notion"]],
  );

  const pinnedBy = async (agentId: string) =>
    (
      await database.run(
        Database.use((db) =>
          db.select({ userId: userPin.userId }).from(userPin).where(eq(userPin.targetId, agentId)),
        ),
      )
    ).map((row) => row.userId);

  const onTask = await call(AGENT_TOOL.UPDATE_AGENT, { agentId: teammates.id, pinned: true });
  assert.equal(onTask.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(onTask));
  assert.deepEqual(await pinnedBy(teammates.id), [caller.userId]);

  const refused = await call(AGENT_TOOL.UPDATE_AGENT, {
    agentId: teammates.id,
    title: "Not this",
    model: OPUS_FAST,
    effort: "high",
  });

  assert.equal(refused.status, ACTION_RESULT_STATUS.REJECTED);
  assert.ok(
    String(refused.reason).startsWith("Not changed: no offered model is"),
    String(refused.reason),
  );
  assert.ok(String(refused.reason).includes(`${SOL} (low, high)`), String(refused.reason));
  assert.equal((await stored()).title, "Billing export");

  const cleared = await call(AGENT_TOOL.UPDATE_AGENT, { agentId: teammates.id, title: "" });
  assert.equal(isRecord(cleared.agent) && cleared.agent.title, SOL);
  assert.equal((await stored()).title, null);

  for (const input of [
    {},
    { agentId: teammates.id },
    { agentId: teammates.id, model: SOL },
    { agentId: teammates.id, contextWindow: "long" },
    { agentId: "not-an-id", title: "x" },
  ]) {
    assert.deepEqual(await call(AGENT_TOOL.UPDATE_AGENT, input), {
      status: ACTION_RESULT_STATUS.REJECTED,
      reason: UPDATE_AGENT_REFUSAL.UNREADABLE,
    });
  }

  assert.deepEqual(
    await call(AGENT_TOOL.UPDATE_AGENT, { agentId: otherWorkspaces.id, title: "x" }),
    {
      status: ACTION_RESULT_STATUS.REJECTED,
      reason: AGENT_TOOL_REFUSAL.NO_AGENT,
    },
  );

  const theirs = Option.getOrThrow(
    await database.run(readAgent(otherWorkspaces.userId, otherWorkspaces.id)),
  );

  assert.equal(theirs.title, null);

  const manager = await managerOn(teammates.userId, workspaceId);

  const face = {
    character: MANAGER_FACE_CHARACTER.CAT,
    color: MANAGER_FACE_COLOR.TEAL,
    emoji: "🚀",
  };

  const [managerRow] = await database.run(
    Database.use((db) =>
      db
        .select({ id: agentTable.id })
        .from(agentTable)
        .where(eq(agentTable.conversationId, manager.conversationId)),
    ),
  );

  assert.ok(managerRow !== undefined);
  const faced = await call(AGENT_TOOL.UPDATE_AGENT, { agentId: managerRow.id, face });
  assert.equal(faced.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(faced));
  const managerAfter = await database.run(readAgent(teammates.userId, managerRow.id));
  assert.deepEqual(Option.getOrThrow(managerAfter).face, face);

  assert.deepEqual(
    await call(AGENT_TOOL.UPDATE_AGENT, { agentId: teammates.id, title: "Not this", face }),
    { status: ACTION_RESULT_STATUS.REJECTED, reason: UPDATE_AGENT_REFUSAL.NOT_A_MANAGER },
  );
  assert.equal((await stored()).title, null);
});

test("update_agent moves an agent onto persistent effort where its model offers it", async () => {
  const { workspaceId, plans: tasks, agents } = await openWorkspaces();
  const teammates = await retiredAgentOn(agents.teammates.userId, tasks.billing);
  const agentSessions = await fakeCoderSessions(workspaceId);

  const offered: readonly OfferedModel[] = [
    ...CATALOG,
    {
      id: ASTRA,
      name: "GPT-6.3 Astra",
      provider: MODEL_PROVIDER.OPENAI,
      efforts: ["low", "high", PERSISTENT_EFFORT.EFFORT],
      defaultEffort: "low",
    },
  ];

  const call = await peerCaller(
    hostOf(),
    agents.caller,
    agentSessions.services,
    modelCatalogOf(offered),
  );

  const asked = { agentId: teammates.id, model: ASTRA, effort: PERSISTENT_EFFORT.EFFORT };

  const changed = await call(AGENT_TOOL.UPDATE_AGENT, asked);

  expect(changed.status).toBe(ACTION_RESULT_STATUS.ACCEPTED);

  const stored = Option.getOrThrow(await database.run(readAgent(teammates.userId, teammates.id)));

  expect([stored.model, stored.effort]).toEqual([ASTRA, PERSISTENT_EFFORT.EFFORT]);
});

test.each([
  { name: "leaving agentId out", named: false },
  { name: "naming its own agentId", named: true },
])(
  "an agent $name moves itself mid-turn to another context window of its model, its turn left running",
  async ({ named }) => {
    const { workspaceId, plans: tasks, agents } = await openWorkspaces();
    const agentSessions = await fakeCoderSessions(workspaceId);

    const self = await claimed(agents.caller.userId, {
      ...AGENT_CHOICE,
      model: COMPOSER,
      idempotencyKey: randomUUID(),
      taskId: tasks.invitations,
      descriptionSnapshot: "# Teammate invitations",
      prompt: null,
      runtime: CONVERSATION_RUNTIME.CURSOR,
    });

    await turnOn(self, false);

    const offered: readonly OfferedModel[] = [
      {
        id: COMPOSER,
        name: "Composer 2.5",
        provider: MODEL_PROVIDER.CURSOR,
        efforts: ["low", "high"],
        contextWindows: { standardTokens: 200_000, longTokens: 1_000_000 },
      },
    ];

    const call = await peerCaller(hostOf(), self, agentSessions.services, modelCatalogOf(offered));

    const changed = await call(AGENT_TOOL.UPDATE_AGENT, {
      ...(named ? { agentId: self.id } : undefined),
      model: COMPOSER,
      effort: "low",
      contextWindow: CONTEXT_WINDOW.STANDARD,
    });

    expect(changed).toMatchObject({
      status: ACTION_RESULT_STATUS.ACCEPTED,
      agent: { id: self.id, effort: "low", contextWindow: CONTEXT_WINDOW.STANDARD },
    });
    expect(changed).not.toHaveProperty("note");

    const stored = Option.getOrThrow(await database.run(readAgent(self.userId, self.id)));
    expect([stored.effort, stored.contextWindow]).toEqual(["low", CONTEXT_WINDOW.STANDARD]);

    const turn = (await database.run(latestTurnsOfReached([self.conversationId]))).get(
      self.conversationId,
    );

    expect([turn?.status, turn?.settledAt]).toEqual([TURN_STATUS.RUNNING, null]);
    expect(agentSessions.sent).toEqual([]);
  },
);

async function retiredAgentOn(userId: string, taskId: string): Promise<StartedAgent> {
  return claimed(userId, {
    ...AGENT_CHOICE,
    idempotencyKey: randomUUID(),
    taskId,
    descriptionSnapshot: "# Billing",
    prompt: null,
    runtime: AGENT_RUNTIME.RETIRED,
    payer: undefined,
  });
}
