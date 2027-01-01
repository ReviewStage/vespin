import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { createAgent, readAgent } from "@repo/database/models/agent-store";
import {
  createAutomation,
  deleteAutomationCommitted,
  readAutomation,
} from "@repo/database/models/automation-store";
import { registerDevice } from "@repo/database/models/device-store";
import { recordRepositoryReads } from "@repo/database/models/github-repository-reads";
import { saveGitHubToken } from "@repo/database/models/github-token-store";
import { listMemories, WORKSPACE_MEMORIES } from "@repo/database/models/memory-store";
import { claimRuntimeSession } from "@repo/database/models/recorded-session";
import { writePage } from "@repo/database/models/task-pages";
import { readTask } from "@repo/database/models/task-store";
import { agentTable } from "@repo/database/schemas/agent";
import { memory } from "@repo/database/schemas/memory";
import { task } from "@repo/database/schemas/task";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import {
  createTask,
  DEVICE_LAYOUT,
  openHostedStoreTestDatabase,
  openPrivateManager,
  openPrivateTask,
  openRunningTurn,
} from "@repo/database/testing";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import {
  AGENT_KIND,
  AGENT_MACHINE,
  AGENT_PAYER,
  MANAGER_ROLE,
  type ManagerRole,
} from "@repo/features/agent-wire";
import {
  AUTOMATION_ACTION,
  AUTOMATION_DEFAULT_GUARDS,
  AUTOMATION_TARGET,
  AUTOMATION_TRIGGER,
} from "@repo/features/automation-wire";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { agentPageOwner, PAGE_SHOWER, taskPageOwner } from "@repo/features/page-wire";
import { TASK_PRIORITY, TASK_STATUS } from "@repo/features/task-wire";
import { isWireArray, type WireBoundaryInput } from "@repo/wire";
import { eq } from "drizzle-orm";
import { Effect, Option, Predicate } from "effect";
import { afterAll, expect, test } from "vitest";
import { ACTION_RESULT_STATUS, isRecord, isWireString, type WireRecord } from "../../core.js";
import {
  SERVER_AUTOMATION_CHANGE_ACTION,
  SERVER_AUTOMATION_SOURCE,
  SERVER_EVENT,
} from "../../events/server-events.js";
import { COMMENT_TOOL_REFUSAL } from "../../tasks/comment-tools.js";
import { SHOW_PAGE_REFUSAL } from "../../tasks/page-tool.js";
import {
  AGENT_CHOICE,
  CHOSEN,
  countedWith,
  listedIds,
  NOTE,
  NOW,
  OPUS,
  openCoderAgentTools,
  RELAY_FULL_NAME,
  SOL,
  sessionId,
} from "../../testing/coder-agent-tools-rig.js";
import {
  AGENT_TOOL_REFUSAL,
  READ_PAGE_REFUSAL,
  START_AGENT_REFUSAL,
  UPDATE_TASK_REFUSAL,
} from "../agent-tools.js";
import { PUBLIC_READ_ONLY } from "../answer-reach.js";
import { AUTOMATION_TOOL_REFUSAL } from "../automation-tools.js";
import { NEW_MEMORY } from "../memory-tools.js";
import { CREATE_TASK_REFUSAL, READ_TASK_REFUSAL } from "../task-tools.js";
import { MESSAGE_AGENT_REFUSAL } from "./agent-message.js";
import { DESCRIPTION_EDIT_REFUSAL } from "./description-edit.js";
import type { InboxSandboxDoor } from "./inbox-image.js";

const database = await openHostedStoreTestDatabase();

afterAll(() => database.close());

const {
  hostOf,
  agentOn,
  fakeCoderSessions,
  peerCaller,
  openWorkspaces,
  managerOn,
  openSides,
  idOfAgent,
} = await openCoderAgentTools(database);

const IN_THE_CLOUD = { machine: AGENT_MACHINE.VERCEL } as const;

test("list_automations, save_automation, and delete_automation keep the automations of the caller's workspace as its starter may, under the automations page's own checks and access, once under the call's key, never as a webhook, and reach none of another workspace", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);
  const teammate = await peerCaller(hostOf(), agents.teammates, agentSessions.services);
  const stranger = await peerCaller(hostOf(), agents.strangers, agentSessions.services);
  const weekly = { kind: "schedule", cron: "0 9 * * 1", timezone: "Europe/London" };
  const prompt = `Audit our agents' tool sets. ${"Read every tool's description. ".repeat(20)}`;

  const made = {
    name: " Agent audit ",
    prompt,
    trigger: weekly,
    repositories: [RELAY_FULL_NAME],
    model: OPUS,
    effort: "high",
    scope: "personal",
    archiveSuccessful: false,
    runsOn: { machine: AGENT_MACHINE.VERCEL },
  };

  const automationOf = (answer: WireRecord) =>
    isRecord(answer.automation) ? answer.automation : {};

  const rejected = (reason: string) => ({ status: ACTION_RESULT_STATUS.REJECTED, reason });

  assert.deepEqual(await call(AGENT_TOOL.LIST_AUTOMATIONS, {}), {
    status: ACTION_RESULT_STATUS.ACCEPTED,
    automations: [],
  });
  const created = await call(AGENT_TOOL.SAVE_AUTOMATION, made, "call-make");
  assert.equal(created.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(created));
  const automation = automationOf(created);
  assert.deepEqual(
    [
      automation.name,
      automation.enabled,
      automation.promptChars,
      automation.repositories,
      automation.runsOn,
      automation.runsLandOn,
      automation.scope,
      automation.madeByYourDeveloper,
      Predicate.isString(automation.nextRunAt),
    ],
    [
      "Agent audit",
      true,
      prompt.trim().length,
      [RELAY_FULL_NAME],
      { machine: AGENT_MACHINE.VERCEL },
      "new-agent",
      "personal",
      true,
      true,
    ],
  );
  assert.ok(
    isWireString(automation.prompt) && automation.prompt.length === 301,
    JSON.stringify(automation.prompt),
  );
  assert.ok(isWireString(automation.id));
  const id = automation.id;
  assert.equal(automationOf(await call(AGENT_TOOL.SAVE_AUTOMATION, made, "call-make")).id, id);
  assert.deepEqual(countedWith(agents.caller.userId, SERVER_EVENT.AUTOMATION_CREATE), [
    { trigger_kind: "schedule", source: SERVER_AUTOMATION_SOURCE.AGENT },
  ]);
  const listed = await call(AGENT_TOOL.LIST_AUTOMATIONS, {});
  assert.ok(isWireArray(listed.automations));
  assert.deepEqual(
    listed.automations.map((each) =>
      isRecord(each) && isWireString(each.prompt)
        ? [each.id, each.prompt.length, each.promptChars]
        : [],
    ),
    [[id, 301, prompt.trim().length]],
  );
  const read = await call(AGENT_TOOL.LIST_AUTOMATIONS, { automationId: id });
  assert.deepEqual([automationOf(read).prompt, read.runs], [prompt.trim(), []]);

  const make = (asked: WireRecord, key: string) =>
    call(AGENT_TOOL.SAVE_AUTOMATION, { ...made, ...asked }, key);

  assert.deepEqual(
    await make({ trigger: { kind: "webhook" } }, "webhook"),
    rejected(AUTOMATION_TOOL_REFUSAL.UNREADABLE_CREATE),
  );
  assert.deepEqual(
    await make({ trigger: { ...weekly, cron: "every monday" } }, "cron"),
    rejected(AUTOMATION_TOOL_REFUSAL.CRON),
  );
  assert.deepEqual(
    await make({ trigger: { ...weekly, timezone: "Mars/Olympus" } }, "zone"),
    rejected(AUTOMATION_TOOL_REFUSAL.TIMEZONE),
  );
  const merged = { kind: "github", event: "pull-request-merged" };
  assert.deepEqual(
    await make({ trigger: { ...merged, senders: ["people"] } }, "github-unflagged"),
    rejected(
      `${AUTOMATION_TOOL_REFUSAL.GITHUB_FLAGS_MISSING} forks (pull-request-merged takes senders, forks).`,
    ),
  );
  assert.deepEqual(
    await make(
      { trigger: { ...merged, senders: ["people"], forks: false, drafts: true } },
      "github-draft",
    ),
    rejected(
      `${AUTOMATION_TOOL_REFUSAL.GITHUB_FLAG_EXTRA} drafts only on pull-request-opened, pull-request-labeled, pull-request-updated; leave drafts out of one on pull-request-merged.`,
    ),
  );
  assert.deepEqual(
    await call(
      AGENT_TOOL.SAVE_AUTOMATION,
      { name: made.name, prompt, trigger: weekly, model: OPUS },
      "unnamed",
    ),
    rejected(
      `${AUTOMATION_TOOL_REFUSAL.MISSING_CREATE} repositories, effort, scope, archiveSuccessful, runsOn.`,
    ),
  );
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

  assert.deepEqual(
    await make({ runsOn: { machine: AGENT_MACHINE.DEVICE, deviceId: garage } }, "teammate-device"),
    rejected(
      "Not made: no device of its creator's has that deviceId, and an automation's runs start " +
        `on its creator's own machines. Their devices: "Studio" (deviceId ${studio}). Name one by ` +
        `its name or its deviceId, or run it in the cloud with runsOn {"machine":"vercel"}.`,
    ),
  );

  const onStudio = await make(
    { name: "On the studio", runsOn: { machine: AGENT_MACHINE.DEVICE, device: "studio" } },
    "own-device",
  );

  assert.deepEqual(automationOf(onStudio).runsOn, {
    machine: AGENT_MACHINE.DEVICE,
    deviceId: studio,
  });
  const onStudioId = automationOf(onStudio).id;
  assert.ok(isWireString(onStudioId));
  assert.ok(
    await database.run(
      Effect.flatMap(memberDb(agents.caller.userId), (db) =>
        deleteAutomationCommitted(db, onStudioId),
      ),
    ),
  );
  const unoffered = await make({ model: SOL, effort: "high" }, "unoffered");
  assert.equal(unoffered.status, ACTION_RESULT_STATUS.REJECTED);
  assert.ok(
    isWireString(unoffered.reason) && unoffered.reason.includes(`${OPUS} (`),
    JSON.stringify(unoffered),
  );
  assert.deepEqual(
    await make({ repositories: ["Acme/Elsewhere"] }, "away"),
    rejected(AUTOMATION_TOOL_REFUSAL.NOT_REACHABLE),
  );
  assert.deepEqual(
    await make({ agentId: agents.otherWorkspaces.id }, "elsewhere-agent"),
    rejected(AUTOMATION_TOOL_REFUSAL.NO_AGENT),
  );

  const chief = Option.getOrThrow(
    await database.run(
      createAgent(agents.caller.userId, {
        ...AGENT_CHOICE,
        payer: AGENT_PAYER.API_KEY,
        idempotencyKey: randomUUID(),
        taskId: null,
        workspaceId,
        descriptionSnapshot: null,
        prompt: null,
        runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
        kind: AGENT_KIND.MANAGER,
        managerRole: MANAGER_ROLE.CHIEF_OF_STAFF,
      }),
    ),
  ).agent;

  expect(await make({ agentId: chief.id }, "own-chief")).toEqual(
    rejected(AUTOMATION_TOOL_REFUSAL.NO_AGENT),
  );
  const afterRefusals = await call(AGENT_TOOL.LIST_AUTOMATIONS, {});
  assert.equal(isWireArray(afterRefusals.automations) && afterRefusals.automations.length, 1);

  assert.deepEqual(
    await make({ disabledServers: ["neon", "not-a-server"] }, "unknown-server"),
    rejected(`${AUTOMATION_TOOL_REFUSAL.UNKNOWN_SERVERS} not-a-server.`),
  );
  assert.deepEqual(
    await make({ enabled: false }, "made-paused"),
    rejected(AUTOMATION_TOOL_REFUSAL.ENABLED_CREATE),
  );

  const ran = await call(AGENT_TOOL.RUN_AUTOMATION, { automationId: id }, "call-run");
  assert.equal(ran.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(ran));
  assert.ok(isRecord(ran.run) && isRecord(ran.run.agent), JSON.stringify(ran));
  assert.deepEqual(
    [ran.run.firedBy, ran.run.status, ran.alreadyRan, automationOf(ran).name],
    ["manual", "started", false, "Agent audit"],
  );
  const again = await call(AGENT_TOOL.RUN_AUTOMATION, { automationId: id }, "call-run");
  assert.deepEqual(
    [isRecord(again.run) ? again.run.id : undefined, again.alreadyRan],
    [ran.run.id, true],
  );
  assert.deepEqual(
    await stranger(AGENT_TOOL.RUN_AUTOMATION, { automationId: id }, "stranger-run"),
    rejected(AUTOMATION_TOOL_REFUSAL.NO_AUTOMATION),
  );

  const update = (asked: WireRecord, by = call, key = "call-change") =>
    by(AGENT_TOOL.SAVE_AUTOMATION, { automationId: id, ...asked }, key);

  const paused = automationOf(await update({ enabled: false }));
  assert.deepEqual([paused.enabled, paused.nextRunAt], [false, null]);

  const changed = automationOf(
    await update({
      prompt: "Audit the prompts.",
      model: OPUS,
      effort: "max",
      agentId: agents.teammates.id,
    }),
  );

  assert.deepEqual(
    [
      changed.prompt,
      changed.model,
      changed.effort,
      changed.runsLandOn,
      changed.name,
      changed.trigger,
      changed.repositories,
      changed.scope,
      changed.enabled,
    ],
    [
      "Audit the prompts.",
      OPUS,
      "max",
      { kind: "same-agent", agentId: agents.teammates.id },
      "Agent audit",
      weekly,
      [RELAY_FULL_NAME],
      "personal",
      false,
    ],
  );

  const landingOn = async (agentId: string) => {
    const answer = await call(AGENT_TOOL.LIST_AUTOMATIONS, { agentId });

    return isWireArray(answer.automations)
      ? answer.automations.map((each) => (isRecord(each) ? each.id : undefined))
      : answer;
  };

  assert.deepEqual(
    [await landingOn(agents.teammates.id), await landingOn(agents.caller.id)],
    [[id], []],
  );
  assert.deepEqual(await update({}), rejected(AUTOMATION_TOOL_REFUSAL.UNREADABLE_UPDATE));

  assert.equal(
    (await update({ runsOn: { machine: AGENT_MACHINE.DEVICE, deviceId: garage } }, call, "garage"))
      .reason,
    "Not changed: no device of its creator's has that deviceId, and an automation's runs start " +
      `on its creator's own machines. Their devices: "Studio" (deviceId ${studio}). Name one by ` +
      `its name or its deviceId, or run it in the cloud with runsOn {"machine":"vercel"}.`,
  );
  assert.deepEqual(
    automationOf(
      await update({ runsOn: { machine: AGENT_MACHINE.DEVICE, deviceId: studio } }, call, "studio"),
    ).runsOn,
    { machine: AGENT_MACHINE.DEVICE, deviceId: studio },
  );
  assert.deepEqual(
    automationOf(await update({ runsOn: { machine: AGENT_MACHINE.VERCEL } }, call, "back-to-cloud"))
      .runsOn,
    { machine: AGENT_MACHINE.VERCEL },
  );

  assert.equal(
    automationOf(await update({ scope: "workspace", agentId: null })).scope,
    "workspace",
  );
  assert.equal(
    automationOf(await update({ prompt: "Changed by a teammate." }, teammate, "teammate-change"))
      .prompt,
    "Changed by a teammate.",
  );

  const teammateProbeRunsOn = await update(
    { runsOn: { machine: AGENT_MACHINE.DEVICE, device: "probe" } },
    teammate,
    "teammate-probe-runs-on",
  );

  const teammateSetRunsOn = await update(
    { runsOn: { machine: AGENT_MACHINE.DEVICE, deviceId: studio } },
    teammate,
    "teammate-set-runs-on",
  );

  expect(teammateProbeRunsOn.status).toBe("rejected");
  expect(String(teammateProbeRunsOn.reason)).not.toContain("Studio");
  expect(String(teammateProbeRunsOn.reason)).not.toContain(studio);
  expect(teammateSetRunsOn.status).toBe("rejected");

  const teammateRan = await teammate(
    AGENT_TOOL.RUN_AUTOMATION,
    { automationId: id },
    "teammate-run",
  );

  assert.ok(
    isRecord(teammateRan.run) && isRecord(teammateRan.run.agent),
    JSON.stringify(teammateRan),
  );
  assert.equal(teammateRan.run.status, "started");

  const started = await database.run(
    readAgent(agents.caller.userId, String(teammateRan.run.agent.id)),
  );

  assert.ok(Option.isSome(started) && started.value.userId === agents.caller.userId);
  assert.equal(agentSessions.sent.at(-1)?.account, agents.caller.userId);

  assert.deepEqual((await stranger(AGENT_TOOL.LIST_AUTOMATIONS, {})).automations, []);
  assert.deepEqual(
    await stranger(AGENT_TOOL.LIST_AUTOMATIONS, { automationId: id }),
    rejected(AUTOMATION_TOOL_REFUSAL.NO_AUTOMATION),
  );

  assert.deepEqual(await call(AGENT_TOOL.DELETE_AUTOMATION, { automationId: id }, "delete"), {
    status: ACTION_RESULT_STATUS.ACCEPTED,
    automation: { id, name: "Agent audit" },
  });
  assert.deepEqual((await call(AGENT_TOOL.LIST_AUTOMATIONS, {})).automations, []);
  assert.deepEqual(
    await call(AGENT_TOOL.DELETE_AUTOMATION, { automationId: id }, "delete-again"),
    rejected(AUTOMATION_TOOL_REFUSAL.NO_AUTOMATION),
  );
  const automationChanges = countedWith(agents.caller.userId, SERVER_EVENT.AUTOMATION_CHANGE);
  assert.deepEqual(automationChanges[0], {
    action: SERVER_AUTOMATION_CHANGE_ACTION.EDIT,
    source: SERVER_AUTOMATION_SOURCE.AGENT,
  });
  assert.deepEqual(automationChanges.at(-1), {
    action: SERVER_AUTOMATION_CHANGE_ACTION.DELETE,
    source: SERVER_AUTOMATION_SOURCE.AGENT,
  });
  assert.equal(
    automationChanges.filter((each) => "action" in each && each.action === "delete").length,
    1,
  );
});

test("save_automation making an automation that hands every run to one agent takes no repositories, model, effort, or runsOn, and works in that agent's repository", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);

  const asked = {
    name: "Weekly summary",
    prompt: "Summarize my week.",
    trigger: { kind: "schedule", cron: "0 9 * * 1", timezone: "America/New_York" },
    scope: "personal",
    archiveSuccessful: false,
  };

  const made = await call(
    AGENT_TOOL.SAVE_AUTOMATION,
    { ...asked, agentId: agents.teammates.id },
    "same-agent",
  );

  expect(made).toMatchObject({
    status: ACTION_RESULT_STATUS.ACCEPTED,
    automation: {
      repositories: [RELAY_FULL_NAME],
      model: null,
      effort: null,
      runsOn: null,
      runsLandOn: { kind: "same-agent", agentId: agents.teammates.id },
    },
  });
  expect(
    await call(
      AGENT_TOOL.SAVE_AUTOMATION,
      { ...asked, agentId: agents.teammates.id, model: OPUS },
      "half-choice",
    ),
  ).toEqual({
    status: ACTION_RESULT_STATUS.REJECTED,
    reason: `${AUTOMATION_TOOL_REFUSAL.MISSING_CREATE} effort.`,
  });
  expect(await call(AGENT_TOOL.SAVE_AUTOMATION, asked, "new-agent")).toEqual({
    status: ACTION_RESULT_STATUS.REJECTED,
    reason: `${AUTOMATION_TOOL_REFUSAL.MISSING_CREATE} repositories, model, effort, runsOn.`,
  });
});

function recalledWords(answer: WireRecord): readonly unknown[] {
  assert.equal(answer.status, ACTION_RESULT_STATUS.ACCEPTED);
  assert.ok(isWireArray(answer.memories));

  return answer.memories.map((memory) => (isRecord(memory) ? memory.text : memory));
}

test("a coding agent remembers for its workspace, as its starter's words: a teammate's agent there recalls it, an agent of another workspace recalls nothing, and a call naming a workspace or account is refused", async () => {
  const { workspaceId, elsewhere, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const host = hostOf();
  const fact = "Every hosted route is an oRPC procedure declared in the features contract.";
  const asCaller = await peerCaller(host, agents.caller, agentSessions.services);

  const kept = await asCaller(AGENT_TOOL.SAVE_MEMORY, {
    text: fact,
    replaces: NEW_MEMORY.NEW,
  });

  const placed = await asCaller(AGENT_TOOL.SAVE_MEMORY, {
    text: "Kept elsewhere.",
    replaces: NEW_MEMORY.NEW,
    workspaceId: elsewhere,
    userId: agents.strangers.userId,
  });

  const asTeammate = await peerCaller(host, agents.teammates, agentSessions.services);
  const asOtherWorkspace = await peerCaller(host, agents.otherWorkspaces, agentSessions.services);

  assert.equal(kept.status, ACTION_RESULT_STATUS.ACCEPTED);
  assert.match(String(placed.reason), /takes no `workspaceId`, `userId`; it takes `text`/u);
  assert.deepEqual(
    recalledWords(await asTeammate(AGENT_TOOL.SEARCH_MEMORY, { query: "hosted routes" })),
    [fact],
  );
  assert.deepEqual(
    recalledWords(await asOtherWorkspace(AGENT_TOOL.SEARCH_MEMORY, { query: "hosted routes" })),
    [],
  );
  assert.deepEqual(
    (
      await database.run(
        Effect.flatMap(memberDb(agents.caller.userId), (db) => listMemories(db, workspaceId)),
      )
    ).map((memory) => [memory.text, memory.userId]),
    [[fact, agents.caller.userId]],
  );
  assert.deepEqual(
    await database.run(
      Effect.flatMap(memberDb(agents.otherWorkspaces.userId), (db) => listMemories(db, elsewhere)),
    ),
    [],
  );
});

test("a teammate's agent corrects a memory in place as its own starter's words, and a credential is never kept", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const host = hostOf();
  const asCaller = await peerCaller(host, agents.caller, agentSessions.services);
  const asTeammate = await peerCaller(host, agents.teammates, agentSessions.services);

  const kept = await asCaller(AGENT_TOOL.SAVE_MEMORY, {
    text: "Deploys go out from main.",
    replaces: NEW_MEMORY.NEW,
  });

  assert.ok(isRecord(kept.memory) && isWireString(kept.memory.id));

  const corrected = await asTeammate(AGENT_TOOL.SAVE_MEMORY, {
    text: "Deploys go out from the release branch.",
    replaces: kept.memory.id,
  });

  const refused = await asTeammate(AGENT_TOOL.SAVE_MEMORY, {
    text: `The deploy key is ${["ghp", "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"].join("_")}.`,
    replaces: NEW_MEMORY.NEW,
  });

  assert.equal(corrected.outcome, "corrected");
  assert.equal(refused.status, ACTION_RESULT_STATUS.REJECTED);
  assert.deepEqual(
    (
      await database.run(
        Effect.flatMap(memberDb(agents.caller.userId), (db) => listMemories(db, workspaceId)),
      )
    ).map((memory) => [memory.text, memory.userId]),
    [["Deploys go out from the release branch.", agents.teammates.userId]],
  );
});

function weekAgo(): string {
  return `${new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 16)}+00:00`;
}

async function keepLastMonth(organizationId: string, userId: string, text: string): Promise<void> {
  const then = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  await database.run(
    Effect.gen(function* () {
      const db = yield* Database;
      yield* db
        .insert(memory)
        .values({ organizationId, userId, text, createdAt: then, updatedAt: then });
    }),
  );
}

test("list_memories answers only the memories of the agent's own workspace kept since the time, each with the task it came from", async () => {
  const { workspaceId, elsewhere, plans, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const host = hostOf();
  const asCaller = await peerCaller(host, agents.caller, agentSessions.services);
  const asOtherWorkspace = await peerCaller(host, agents.otherWorkspaces, agentSessions.services);
  await asCaller(AGENT_TOOL.SAVE_MEMORY, {
    text: "Deploys go out from main.",
    replaces: NEW_MEMORY.NEW,
  });
  await keepLastMonth(workspaceId, agents.caller.userId, "Tests run on PGlite.");
  await asOtherWorkspace(AGENT_TOOL.SAVE_MEMORY, {
    text: "Docs build with Astro.",
    replaces: NEW_MEMORY.NEW,
  });

  const listed = await asCaller(AGENT_TOOL.LIST_MEMORIES, {
    since: weekAgo(),
  });

  const reaching = await asCaller(AGENT_TOOL.LIST_MEMORIES, {
    since: weekAgo(),
    workspaceId: elsewhere,
  });

  assert.equal(reaching.status, ACTION_RESULT_STATUS.REJECTED);
  assert.match(String(reaching.reason), /`list_memories` takes no `workspaceId`/u);
  assert.equal(reaching.memories, undefined);
  assert.equal(listed.status, ACTION_RESULT_STATUS.ACCEPTED);
  assert.ok(isWireArray(listed.memories));
  assert.deepEqual(
    listed.memories.map((each) => (isRecord(each) ? [each.text, each.task] : each)),
    [["Deploys go out from main.", { id: plans.invitations, name: "Teammate invitations" }]],
  );
  assert.equal(listed.total, 1);
});

test("forget_memory is refused for a memory in another member's words where the agent's starter does not manage the workspace, and the memory stands", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const host = hostOf();
  const asCaller = await peerCaller(host, agents.caller, agentSessions.services);
  const asTeammate = await peerCaller(host, agents.teammates, agentSessions.services);

  const kept = await asCaller(AGENT_TOOL.SAVE_MEMORY, {
    text: "Deploys go out from main.",
    replaces: NEW_MEMORY.NEW,
  });

  assert.ok(isRecord(kept.memory) && isWireString(kept.memory.id));

  const refused = await asTeammate(AGENT_TOOL.FORGET_MEMORY, { memoryId: kept.memory.id });

  assert.equal(refused.status, ACTION_RESULT_STATUS.REJECTED);
  assert.deepEqual(
    (
      await database.run(
        Effect.flatMap(memberDb(agents.caller.userId), (db) => listMemories(db, workspaceId)),
      )
    ).map((each) => each.text),
    ["Deploys go out from main."],
  );
});

async function openTokenTask(userId: string, workspaceId: string, repository: string) {
  const made = await database.run(
    createTask(userId, {
      organizationId: workspaceId,
      name: `Acquisition talks in ${repository}`,
      repository,
      githubAccess: GITHUB_ACCESS.TOKEN,
    }),
  );

  const agent = await agentOn(userId, made.id);
  await database.run(
    Effect.gen(function* () {
      yield* (yield* Database)
        .update(agentTable)
        .set({ githubAccess: GITHUB_ACCESS.TOKEN, repository })
        .where(eq(agentTable.id, agent.id));
    }),
  );

  return { taskId: made.id, agent };
}

test("list_agents, read_agent, and read_agent_changes never name an agent its starter reached on their own GitHub token to an agent whose transcript every teammate reads, while an agent on that token's repository reads its siblings there", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const alice = agents.caller.userId;
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);
  const hidden = await openTokenTask(alice, workspaceId, "acme/private");
  const noAgent = { status: ACTION_RESULT_STATUS.REJECTED, reason: AGENT_TOOL_REFUSAL.NO_AGENT };

  assert.deepEqual(listedIds(await call(AGENT_TOOL.LIST_AGENTS, {}), "agents"), [
    agents.archived.id,
    agents.teammates.id,
  ]);
  assert.deepEqual(await call(AGENT_TOOL.READ_AGENT, { agentId: hidden.agent.id }), noAgent);
  assert.deepEqual(
    await call(AGENT_TOOL.READ_AGENT_CHANGES, { agentId: hidden.agent.id }),
    noAgent,
  );

  const sibling = await openTokenTask(alice, workspaceId, "Acme/Private");
  const inside = await peerCaller(hostOf(), hidden.agent, agentSessions.services);

  assert.ok(
    listedIds(await inside(AGENT_TOOL.LIST_AGENTS, {}), "agents").includes(sibling.agent.id),
  );
  assert.equal(
    (await inside(AGENT_TOOL.READ_AGENT, { agentId: sibling.agent.id })).status,
    ACTION_RESULT_STATUS.ACCEPTED,
  );

  await database.run(
    Effect.flatMap(Database, (db) =>
      db
        .update(task)
        .set({ githubAccess: GITHUB_ACCESS.TOKEN, repository: "acme/private" })
        .where(eq(task.id, agents.caller.taskId)),
    ),
  );

  const listed = listedIds(await call(AGENT_TOOL.LIST_AGENTS, {}), "agents");
  assert.ok(!listed.includes(hidden.agent.id) && !listed.includes(sibling.agent.id));
});

test("an agent on App access writes no other task worked on a member's own GitHub token, even one its starter can open, and still writes its own and one on the App", async () => {
  const { workspaceId, plans: tasks, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const { userId: alice, taskId: ownTask } = agents.caller;
  const theirs = await openTokenTask(agents.teammates.userId, workspaceId, "acme/private");
  const starters = await openTokenTask(alice, workspaceId, "acme/side");
  const sealed = { keyVersion: 1, sealedDataKey: "sealed-key", sealedToken: "sealed-token" };

  const facts = {
    hint: "ghp_…oken",
    githubUserId: "1",
    githubLogin: "octo-member",
    expiresAt: null,
  };

  const now = new Date("2026-12-01T00:00:00Z");
  const read = [{ repository: "acme/private", readable: true }];
  await database.run(
    Effect.flatMap(memberDb(alice), (db) =>
      Effect.andThen(
        saveGitHubToken(db, sealed, facts, now),
        recordRepositoryReads(db, sealed.sealedToken, read, now),
      ),
    ),
  );
  await database.run(
    Effect.flatMap(Database, (db) =>
      db.update(task).set({ githubAccess: GITHUB_ACCESS.TOKEN }).where(eq(task.id, ownTask)),
    ),
  );

  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);

  const update = (taskId: string) =>
    call(AGENT_TOOL.UPDATE_TASK, { taskId, priority: TASK_PRIORITY.HIGH });

  const priorityOf = async (taskId: string) =>
    Option.getOrThrow(
      await database.run(Effect.flatMap(memberDb(alice), (db) => readTask(db, taskId))),
    ).task.priority;

  const unseen = await update(randomUUID());
  expect(unseen).toEqual({
    status: ACTION_RESULT_STATUS.REJECTED,
    reason: UPDATE_TASK_REFUSAL.NO_TASK,
  });

  for (const { taskId } of [theirs, starters]) {
    expect(await update(taskId)).toEqual(unseen);
    expect(await priorityOf(taskId)).toBe(TASK_PRIORITY.NONE);
  }

  for (const taskId of [tasks.billing, ownTask]) {
    expect((await update(taskId)).status).toBe(ACTION_RESULT_STATUS.ACCEPTED);
    expect(await priorityOf(taskId)).toBe(TASK_PRIORITY.HIGH);
  }
});

test("a Chief of Staff, whose transcript its owner alone reads, lists and reads an agent its owner started on their own GitHub token, which a shared Manager and a teammate's Chief of Staff never name", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const alice = agents.caller.userId;
  const hidden = await openTokenTask(alice, workspaceId, "acme/private");
  const noAgent = { status: ACTION_RESULT_STATUS.REJECTED, reason: AGENT_TOOL_REFUSAL.NO_AGENT };

  const callerOn = async (userId: string, managerRole?: ManagerRole) =>
    peerCaller(hostOf(), await managerOn(userId, workspaceId, managerRole), agentSessions.services);

  const chief = await callerOn(alice, MANAGER_ROLE.CHIEF_OF_STAFF);

  assert.ok(listedIds(await chief(AGENT_TOOL.LIST_AGENTS, {}), "agents").includes(hidden.agent.id));
  assert.equal(
    (await chief(AGENT_TOOL.READ_AGENT, { agentId: hidden.agent.id })).status,
    ACTION_RESULT_STATUS.ACCEPTED,
  );

  for (const blind of [
    await callerOn(alice),
    await callerOn(agents.teammates.userId, MANAGER_ROLE.CHIEF_OF_STAFF),
  ]) {
    assert.ok(
      !listedIds(await blind(AGENT_TOOL.LIST_AGENTS, {}), "agents").includes(hidden.agent.id),
    );
    assert.deepEqual(await blind(AGENT_TOOL.READ_AGENT, { agentId: hidden.agent.id }), noAgent);
  }
});

test("a member's Chief of Staff and its pages are never listed, read, stopped, archived, or changed by their shared Manager or their coding agent, and it reads itself", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const alice = agents.caller.userId;
  const noAgent = { status: ACTION_RESULT_STATUS.REJECTED, reason: AGENT_TOOL_REFUSAL.NO_AGENT };

  const chief = Option.getOrThrow(
    await database.run(
      createAgent(alice, {
        ...AGENT_CHOICE,
        payer: AGENT_PAYER.API_KEY,
        idempotencyKey: randomUUID(),
        taskId: null,
        workspaceId,
        descriptionSnapshot: null,
        prompt: null,
        runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
        kind: AGENT_KIND.MANAGER,
        managerRole: MANAGER_ROLE.CHIEF_OF_STAFF,
      }),
    ),
  ).agent;

  const agentId = chief.id;

  const page = Option.getOrThrow(
    await database.run(
      writePage(
        alice,
        agentPageOwner(agentId),
        { title: "Offer letter", html: "<h1>One</h1>" },
        { kind: PAGE_SHOWER.AGENT, agentId },
      ),
    ),
  );

  for (const deputy of [
    await peerCaller(hostOf(), agents.caller, agentSessions.services),
    await peerCaller(hostOf(), await managerOn(alice, workspaceId), agentSessions.services),
  ]) {
    expect(listedIds(await deputy(AGENT_TOOL.LIST_AGENTS, {}), "agents")).not.toContain(agentId);
    expect(await deputy(AGENT_TOOL.READ_AGENT, { agentId })).toEqual(noAgent);
    expect(await deputy(AGENT_TOOL.READ_AGENT_CHANGES, { agentId })).toEqual(noAgent);
    expect(await deputy(AGENT_TOOL.STOP_AGENT, { agentId })).toEqual(noAgent);
    expect(await deputy(AGENT_TOOL.ARCHIVE_AGENT, { agentId, reason: "Superseded." })).toEqual(
      noAgent,
    );
    expect(await deputy(AGENT_TOOL.UPDATE_AGENT, { agentId, pinned: true })).toEqual(noAgent);
    expect(await deputy(AGENT_TOOL.READ_PAGE, { pageId: page.id, version: "newest" })).toEqual({
      status: ACTION_RESULT_STATUS.REJECTED,
      reason: READ_PAGE_REFUSAL.NO_PAGE,
    });
  }

  const own = { userId: alice, conversationId: chief.conversationId };
  const session = sessionId();
  expect(await database.run(claimRuntimeSession(own, session, new Date(NOW)))).toBe(true);
  const itself = await peerCaller(hostOf(), { ...own, sessionId: session }, agentSessions.services);

  expect((await itself(AGENT_TOOL.READ_AGENT, { agentId })).status).toBe(
    ACTION_RESULT_STATUS.ACCEPTED,
  );
  expect((await itself(AGENT_TOOL.READ_PAGE, { pageId: page.id, version: "newest" })).status).toBe(
    ACTION_RESULT_STATUS.ACCEPTED,
  );
});

test("a private Manager's tasks, agents, and automations are never named to its member's shared Manager or coding agent, while an agent on a private task reads that task and the others on it", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const alice = agents.caller.userId;
  const manager = await database.run(openPrivateManager(alice, workspaceId));
  const raise = await database.run(openPrivateTask(alice, workspaceId, manager.id, "Raise"));
  const inside = await agentOn(alice, raise.id);
  const beside = await agentOn(alice, raise.id);

  const sweep = Option.getOrThrow(
    await database.run(
      Effect.flatMap(memberDb(alice), (db) =>
        createAutomation(db, {
          organizationId: workspaceId,
          repositories: [],
          name: "Runway sweep",
          trigger: {
            kind: AUTOMATION_TRIGGER.SCHEDULE,
            cron: "0 9 * * 1",
            timezone: "Europe/London",
          },
          action: { kind: AUTOMATION_ACTION.AGENT, prompt: "Check the runway." },
          guards: AUTOMATION_DEFAULT_GUARDS,
          nextRunAt: null,
          webhookSecretHash: null,
          target: { kind: AUTOMATION_TARGET.SAME_AGENT, agentId: manager.id },
        }),
      ),
    ),
  );

  const rejected = (reason: string) => ({ status: ACTION_RESULT_STATUS.REJECTED, reason });

  for (const deputy of [
    await peerCaller(hostOf(), agents.caller, agentSessions.services),
    await peerCaller(hostOf(), await managerOn(alice, workspaceId), agentSessions.services),
  ]) {
    const listed = listedIds(await deputy(AGENT_TOOL.LIST_AGENTS, {}), "agents");
    expect(listed).not.toContain(manager.id);
    expect(listed).not.toContain(inside.id);
    expect(listedIds(await deputy(AGENT_TOOL.LIST_TASKS, {}), "tasks")).not.toContain(raise.id);
    expect(await deputy(AGENT_TOOL.LIST_AUTOMATIONS, {})).toEqual({
      status: ACTION_RESULT_STATUS.ACCEPTED,
      automations: [],
    });

    for (const agentId of [manager.id, inside.id]) {
      expect(await deputy(AGENT_TOOL.READ_AGENT, { agentId })).toEqual(
        rejected(AGENT_TOOL_REFUSAL.NO_AGENT),
      );
    }

    expect(await deputy(AGENT_TOOL.READ_TASK, { taskId: raise.id })).toEqual(
      rejected(READ_TASK_REFUSAL.NO_TASK),
    );
    expect(await deputy(AGENT_TOOL.LIST_AUTOMATIONS, { automationId: sweep.id })).toEqual(
      rejected(AUTOMATION_TOOL_REFUSAL.NO_AUTOMATION),
    );
  }

  const insider = await peerCaller(hostOf(), inside, agentSessions.services);

  expect((await insider(AGENT_TOOL.READ_TASK, { taskId: raise.id })).status).toBe(
    ACTION_RESULT_STATUS.ACCEPTED,
  );
  expect((await insider(AGENT_TOOL.READ_AGENT, { agentId: beside.id })).status).toBe(
    ACTION_RESULT_STATUS.ACCEPTED,
  );
});

const showOn = (userId: string, taskId: string, agentId: string) =>
  Effect.map(
    writePage(
      userId,
      taskPageOwner(taskId),
      { title: "Plan", html: "<h1>Plan</h1>" },
      { kind: PAGE_SHOWER.AGENT, agentId },
    ),
    Option.getOrThrow,
  );

test("an agent on a private Manager's side reads the public side and writes none of it, while a public agent finds nothing of the private side to write", async () => {
  const { tasks, agents, alice, manager, raise, inside, caller } = await openSides();
  const openPage = await database.run(showOn(alice, tasks.invitations, agents.caller.id));
  const privatePage = await database.run(showOn(alice, raise.id, inside.id));

  const htmlSandbox: InboxSandboxDoor = () =>
    Promise.resolve({
      checkout: "/work",
      readFile: () => Promise.resolve(new Response("<h1>Taken</h1>").body),
    });

  const writesTo = async (
    call: Awaited<ReturnType<typeof caller>>,
    at: { readonly taskId: string; readonly agentId: string; readonly pageId: string },
  ) => {
    const { taskId, agentId, pageId } = at;

    const start = {
      ...CHOSEN,
      runsOn: IN_THE_CLOUD,
      prompt: "Go.",
    };

    const answers = {
      start: await call(AGENT_TOOL.START_AGENT, { ...start, taskId }, randomUUID()),
      update: await call(AGENT_TOOL.UPDATE_TASK, { taskId, name: "Taken" }),
      describe: await call(AGENT_TOOL.EDIT_DESCRIPTION, {
        taskId,
        notes: [{ kind: "add", section: "Notes", text: "Taken" }],
      }),
      reply: await call(AGENT_TOOL.REPLY_TO_COMMENT, {
        taskId,
        thread: randomUUID(),
        words: "Taken",
      }),
      page: await call(
        AGENT_TOOL.SHOW_PAGE,
        { page: pageId, title: "Taken", path: "taken.html" },
        "call-1",
        htmlSandbox,
      ),
      message: await call(AGENT_TOOL.MESSAGE_AGENT, { agentId, text: NOTE }),
      stop: await call(AGENT_TOOL.STOP_AGENT, { agentId }),
      archive: await call(AGENT_TOOL.ARCHIVE_AGENT, { agentId, reason: "Taken." }),
      retitle: await call(AGENT_TOOL.UPDATE_AGENT, { agentId, title: "Taken" }),
    };

    return Object.fromEntries(
      Object.entries(answers).map(([name, answer]) => [name, answer.reason ?? answer.status]),
    );
  };

  const insider = await caller(inside);

  expect((await insider(AGENT_TOOL.READ_TASK, { taskId: tasks.invitations })).status).toBe(
    ACTION_RESULT_STATUS.ACCEPTED,
  );
  expect((await insider(AGENT_TOOL.READ_AGENT, { agentId: agents.caller.id })).status).toBe(
    ACTION_RESULT_STATUS.ACCEPTED,
  );

  await database.run(openRunningTurn(inside, []));

  expect(
    await writesTo(insider, {
      taskId: tasks.invitations,
      agentId: agents.caller.id,
      pageId: openPage.id,
    }),
  ).toEqual({
    start: PUBLIC_READ_ONLY,
    update: PUBLIC_READ_ONLY,
    describe: PUBLIC_READ_ONLY,
    reply: PUBLIC_READ_ONLY,
    page: PUBLIC_READ_ONLY,
    message: PUBLIC_READ_ONLY,
    stop: PUBLIC_READ_ONLY,
    archive: PUBLIC_READ_ONLY,
    retitle: PUBLIC_READ_ONLY,
  });

  await database.run(openRunningTurn(agents.caller, []));

  for (const agentId of [inside.id, manager.id]) {
    expect(
      await writesTo(await caller(agents.caller), {
        taskId: raise.id,
        agentId,
        pageId: privatePage.id,
      }),
    ).toEqual({
      start: START_AGENT_REFUSAL.NO_SUCH_TASK,
      update: UPDATE_TASK_REFUSAL.NO_TASK,
      describe: DESCRIPTION_EDIT_REFUSAL.NO_TASK,
      reply: COMMENT_TOOL_REFUSAL.NO_TASK,
      page: SHOW_PAGE_REFUSAL.NO_PAGE,
      message: MESSAGE_AGENT_REFUSAL.NO_AGENT,
      stop: AGENT_TOOL_REFUSAL.NO_AGENT,
      archive: AGENT_TOOL_REFUSAL.NO_AGENT,
      retitle: AGENT_TOOL_REFUSAL.NO_AGENT,
    });
  }
});

test("list_tasks answers a private parent task, or one of another workspace, as one that does not exist, and lists a sub-task of it the caller can open as top-level", async () => {
  const { workspaceId, tasks, agents, alice, raise, inside, caller } = await openSides();

  const publicChild = await database.run(
    createTask(alice, { organizationId: workspaceId, name: "Public child" }),
  );

  await database.run(
    Effect.flatMap(Database, (db) =>
      db.update(task).set({ parentTaskId: raise.id }).where(eq(task.id, publicChild.id)),
    ),
  );

  const insider = await caller(inside);
  const outsider = await caller(agents.caller);
  const teammate = await caller(agents.teammates);
  const read = await insider(AGENT_TOOL.READ_TASK, { taskId: raise.id });
  assert.ok(isRecord(read.task) && isWireString(read.task.key), JSON.stringify(read));
  const [prefix] = read.task.key.split("-");

  expect(
    listedIds(await insider(AGENT_TOOL.LIST_TASKS, { parentTaskId: raise.id }), "tasks"),
  ).toEqual([publicChild.id]);

  for (const call of [outsider, teammate]) {
    const missing = await call(AGENT_TOOL.LIST_TASKS, { parentTaskId: randomUUID() });
    expect(missing).toEqual({
      status: ACTION_RESULT_STATUS.REJECTED,
      reason:
        "Not run: no task of your workspace has the id or key parentTaskId names; list_tasks names them.",
    });

    for (const parentTaskId of [raise.id, read.task.key, `${prefix}-99999`, tasks.elsewhere]) {
      expect(await call(AGENT_TOOL.LIST_TASKS, { parentTaskId })).toEqual(missing);
    }

    const top = listedIds(await call(AGENT_TOOL.LIST_TASKS, { parentTaskId: "none" }), "tasks");
    expect(top).toContain(publicChild.id);
    expect(top).not.toContain(raise.id);
  }
});

test("what an agent on a private task makes stays under its private Manager, and a public agent makes nothing there", async () => {
  const { workspaceId, tasks, agents, alice, manager, raise, inside, caller } = await openSides();
  const insider = await caller(inside);

  const make = (
    call: typeof insider,
    input: Readonly<Record<string, WireBoundaryInput>>,
    callId = randomUUID(),
  ) =>
    call(AGENT_TOOL.CREATE_TASK, { name: "Data room", status: TASK_STATUS.TODO, ...input }, callId);

  const made = await make(insider, {});
  const madeId = isRecord(made.task) ? String(made.task.id) : assert.fail(JSON.stringify(made));
  const stored = await database.run(Effect.flatMap(memberDb(alice), (db) => readTask(db, madeId)));
  expect(Option.getOrThrow(stored).privateManagerId).toBe(manager.id);

  const rejected = (reason: string) => ({ status: ACTION_RESULT_STATUS.REJECTED, reason });

  const shared = await managerOn(alice, workspaceId);
  const sharedId = await idOfAgent(shared);

  expect(await make(insider, { manager: sharedId })).toEqual(
    rejected(CREATE_TASK_REFUSAL.PRIVATE_MANAGER),
  );
  expect(await make(insider, { parentTaskId: tasks.invitations })).toEqual(
    rejected(PUBLIC_READ_ONLY),
  );

  const outsider = await caller(agents.caller);
  expect(await make(outsider, { manager: manager.id })).toEqual(
    rejected(CREATE_TASK_REFUSAL.NOT_MANAGER),
  );
  expect(await make(outsider, { parentTaskId: raise.id })).toEqual(
    rejected(CREATE_TASK_REFUSAL.NO_PARENT),
  );

  const schedule = {
    name: "Runway sweep",
    prompt: "Check the runway.",
    trigger: { kind: "schedule", cron: "0 9 * * 1", timezone: "Europe/London" },
    model: OPUS,
    effort: "low",
    scope: "workspace",
    repositories: [],
    archiveSuccessful: true,
    runsOn: IN_THE_CLOUD,
  };

  const saved = await insider(AGENT_TOOL.SAVE_AUTOMATION, schedule);

  const automation = isRecord(saved.automation)
    ? saved.automation
    : assert.fail(JSON.stringify(saved));

  const automationId = String(automation.id);

  const bob = agents.teammates.userId;
  expect(
    Option.isSome(
      await database.run(Effect.flatMap(memberDb(alice), (db) => readAutomation(db, automationId))),
    ),
  ).toBe(true);
  expect(
    Option.isNone(
      await database.run(Effect.flatMap(memberDb(bob), (db) => readAutomation(db, automationId))),
    ),
  ).toBe(true);

  expect(await outsider(AGENT_TOOL.DELETE_AUTOMATION, { automationId })).toEqual(
    rejected(AUTOMATION_TOOL_REFUSAL.NO_AUTOMATION),
  );
  expect(
    await insider(
      AGENT_TOOL.SAVE_AUTOMATION,
      { ...schedule, agentId: agents.caller.id },
      randomUUID(),
    ),
  ).toEqual(rejected(PUBLIC_READ_ONLY));

  const open = await outsider(AGENT_TOOL.SAVE_AUTOMATION, schedule, randomUUID());

  const openId = isRecord(open.automation)
    ? String(open.automation.id)
    : assert.fail(JSON.stringify(open));

  for (const tool of [AGENT_TOOL.DELETE_AUTOMATION, AGENT_TOOL.RUN_AUTOMATION]) {
    expect(await insider(tool, { automationId: openId })).toEqual(rejected(PUBLIC_READ_ONLY));
  }

  await insider(AGENT_TOOL.SAVE_MEMORY, { text: "The lead is Zed.", replaces: NEW_MEMORY.NEW });
  expect(
    await database.run(
      Effect.flatMap(memberDb(agents.caller.userId), (db) =>
        listMemories(db, workspaceId, WORKSPACE_MEMORIES),
      ),
    ),
  ).toEqual([]);
  const recalled = await insider(AGENT_TOOL.SEARCH_MEMORY, { query: "lead" });
  expect(JSON.stringify(recalled)).toContain("The lead is Zed.");
});

test("list_tasks, read_task, read_page, and update_task's blocks never name a task its starter reached on their own GitHub token to an agent whose transcript every teammate reads, nor the agent on it that showed a page elsewhere, while an agent on it reads it and its repository's other tasks", async () => {
  const { workspaceId, plans: tasks, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const alice = agents.caller.userId;
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);
  const hidden = await openTokenTask(alice, workspaceId, "acme/private");
  const elsewhere = await openTokenTask(alice, workspaceId, "acme/elsewhere");

  const shown = Option.getOrThrow(
    await database.run(
      writePage(
        alice,
        taskPageOwner(hidden.taskId),
        { title: "Terms", html: "<p>Offer</p>" },
        { kind: PAGE_SHOWER.AGENT, agentId: hidden.agent.id },
      ),
    ),
  );

  const listed = listedIds(await call(AGENT_TOOL.LIST_TASKS, {}), "tasks");
  assert.ok(listed.includes(tasks.invitations), JSON.stringify(listed));
  assert.ok(!listed.includes(hidden.taskId) && !listed.includes(elsewhere.taskId));
  assert.deepEqual(await call(AGENT_TOOL.READ_TASK, { taskId: hidden.taskId }), {
    status: ACTION_RESULT_STATUS.REJECTED,
    reason: READ_TASK_REFUSAL.NO_TASK,
  });
  assert.deepEqual(await call(AGENT_TOOL.READ_PAGE, { pageId: shown.id, version: "newest" }), {
    status: ACTION_RESULT_STATUS.REJECTED,
    reason: READ_PAGE_REFUSAL.NO_PAGE,
  });

  const blocked = await call(AGENT_TOOL.UPDATE_TASK, {
    taskId: tasks.invitations,
    blockedBy: { add: [hidden.taskId, tasks.billing] },
  });

  assert.ok(isRecord(blocked.task), JSON.stringify(blocked));
  assert.deepEqual(listedIds(blocked.task, "blockedBy"), [tasks.billing]);
  const read = await call(AGENT_TOOL.READ_TASK, { taskId: tasks.invitations });
  assert.ok(isRecord(read.task), JSON.stringify(read));
  assert.deepEqual(listedIds(read.task, "blockedBy"), [tasks.billing]);

  const abroad = Option.getOrThrow(
    await database.run(
      writePage(
        alice,
        taskPageOwner(tasks.invitations),
        { title: "Invites", html: "<p>Invite</p>" },
        { kind: PAGE_SHOWER.AGENT, agentId: hidden.agent.id },
      ),
    ),
  );

  const pagesRead = await call(AGENT_TOOL.READ_TASK, { taskId: tasks.invitations });
  expect(pagesRead.pages).toEqual([
    { id: abroad.id, title: "Invites", newestVersion: 1, shownBy: null },
  ]);

  const sibling = await openTokenTask(alice, workspaceId, "acme/private");
  const inside = await peerCaller(hostOf(), hidden.agent, agentSessions.services);
  const insideListed = listedIds(await inside(AGENT_TOOL.LIST_TASKS, {}), "tasks");

  assert.ok(insideListed.includes(hidden.taskId) && insideListed.includes(sibling.taskId));
  assert.ok(!insideListed.includes(elsewhere.taskId));
  const insideRead = await inside(AGENT_TOOL.READ_TASK, { taskId: hidden.taskId });
  assert.equal(insideRead.status, ACTION_RESULT_STATUS.ACCEPTED);
  expect(insideRead.pages).toMatchObject([{ id: shown.id, shownBy: { agentId: hidden.agent.id } }]);
});
