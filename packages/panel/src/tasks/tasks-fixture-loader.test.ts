import { signedInAccountId } from "@repo/credentials/snapshot";
import { agentAtWork } from "@repo/features/agent-status";
import { AGENT_KIND, AGENT_STATUS, MANAGER_ROLE, TURN_ENDING } from "@repo/features/agent-wire";
import { billingTokensAnswerSchema } from "@repo/features/billing-wire";
import { FEEDBACK_KIND } from "@repo/features/feedback";
import { LIVE_READ } from "@repo/features/live-wire";
import { TASK_PRIORITY, TASK_STATUS } from "@repo/features/task-wire";
import { ACT_KIND } from "@repo/host/acts";
import { type AppStateSnapshot, OWN_TRANSCRIPT, RUN_PROFILE } from "@repo/host/app-state";
import { initialAppState } from "@repo/host/client";
import { APP_SETTING_SCHEMA, THEME } from "@repo/settings";
import { appSettingsWire, settingsView } from "@repo/settings/testing";
import { MESSAGE_ROLE } from "@repo/wire";
import { QueryClient } from "@tanstack/react-query";
import { Schema } from "effect";
import { expect, it } from "vitest";
import { QUERY_ROOT } from "../query-keys.js";
import { tabTurnOf, WORKING_PHASE } from "./agent-model.js";
import { handFixtureClient, loadedTasksFixture, loadTasksFixture } from "./tasks-fixture-loader.js";

const DEMO = { fixtureMode: true, profile: RUN_PROFILE.DEMO };

function demoState(): AppStateSnapshot {
  const base = initialAppState(
    {
      launch: { profile: RUN_PROFILE.DEMO, captureMode: false, fixtureMode: true },
      runMode: { requiresAccount: false, sendsNetwork: false },
      appVersion: "0.0.0",
      packaged: false,
      platform: "web",
    },
    false,
    [],
  );

  return { ...base, version: 1, window: { fullScreen: false } };
}

function demoTranscript(agentId: string) {
  const state = loadedTasksFixture()?.fixtureAppState(demoState());

  return state?.[LIVE_READ.TRANSCRIPT]?.[agentId]?.[OWN_TRANSCRIPT]?.rows?.messages ?? [];
}

function demoAgent(title: string) {
  return loadedTasksFixture()
    ?.fixtureTasksView(DEMO)
    ?.taskAgents?.find((agent) => agent.title === title);
}

it("lists an agent the fixture archived as archived", async () => {
  await loadTasksFixture();
  const fixture = loadedTasksFixture();

  const agent = fixture
    ?.fixtureTasksView(DEMO)
    ?.taskAgents?.find((each) => each.archivedAt === undefined);

  expect(agent).toBeDefined();

  fixture?.fixtureActAnswer(DEMO, ACT_KIND.AGENTS_ARCHIVE, {
    agentId: agent?.id ?? "",
    archived: true,
  });

  const listed = fixture?.fixtureTasksView(DEMO)?.taskAgents?.find((each) => each.id === agent?.id);

  expect(listed?.archivedAt).toBeDefined();
});

it("lists a task at the status and priority the demo set on it", async () => {
  await loadTasksFixture();
  const fixture = loadedTasksFixture();

  const task = fixture
    ?.fixtureTasksView(DEMO)
    ?.tasks?.find(
      (each) => each.status !== TASK_STATUS.DONE && each.priority !== TASK_PRIORITY.URGENT,
    );

  expect(task).toBeDefined();

  fixture?.fixtureActAnswer(DEMO, ACT_KIND.TASKS_SET_STANDING, {
    taskId: task?.id ?? "",
    status: TASK_STATUS.DONE,
  });

  fixture?.fixtureActAnswer(DEMO, ACT_KIND.TASKS_SET_STANDING, {
    taskId: task?.id ?? "",
    priority: TASK_PRIORITY.URGENT,
  });

  const listed = fixture?.fixtureTasksView(DEMO)?.tasks?.find((each) => each.id === task?.id);

  expect({ status: listed?.status, priority: listed?.priority }).toEqual({
    status: TASK_STATUS.DONE,
    priority: TASK_PRIORITY.URGENT,
  });
});

it("wears the theme the demo chose", async () => {
  await loadTasksFixture();
  const fixture = loadedTasksFixture();
  const client = new QueryClient();
  const state = { ...demoState(), settings: appSettingsWire(settingsView({ theme: THEME.LIGHT })) };
  client.setQueryData([QUERY_ROOT.APP_STATE], state);
  const takeBack = handFixtureClient(client);

  fixture?.fixtureActAnswer(DEMO, ACT_KIND.SETTING_UPDATE, {
    field: APP_SETTING_SCHEMA.theme.field,
    value: THEME.DARK,
  });
  takeBack();

  expect(fixture?.fixtureAppState(state).settings?.stored.theme).toBe(THEME.DARK);
});

it("opens every agent the demo lists, a Manager aside, inside a task on a transcript", async () => {
  await loadTasksFixture();
  const fixture = loadedTasksFixture();

  const state = fixture?.fixtureAppState(demoState());

  const workers = (fixture?.fixtureTasksView(DEMO)?.taskAgents ?? []).filter(
    (agent) => agent.kind !== AGENT_KIND.MANAGER,
  );

  const blank = workers
    .filter(
      (agent) =>
        (state?.[LIVE_READ.TRANSCRIPT]?.[agent.id]?.[OWN_TRANSCRIPT]?.rows?.messages ?? [])
          .length === 0,
    )
    .map((agent) => agent.title);

  const taskless = workers.filter((agent) => agent.taskId == null).map((agent) => agent.title);

  expect(workers.length).toBeGreaterThan(0);
  expect(blank).toEqual([]);
  expect(taskless).toEqual([]);
});

it("gives every workspace the demo lists a Chief of Staff to open on", async () => {
  await loadTasksFixture();
  const view = loadedTasksFixture()?.fixtureTasksView(DEMO);

  const chiefless = (view?.workspaces ?? [])
    .filter(
      (workspace) =>
        !(view?.taskAgents ?? []).some(
          (agent) =>
            agent.workspaceId === workspace.id && agent.managerRole === MANAGER_ROLE.CHIEF_OF_STAFF,
        ),
    )
    .map((workspace) => workspace.name);

  expect(view?.workspaces.length).toBeGreaterThan(1);
  expect(chiefless).toEqual([]);
});

it("refuses in the demo a memory save or a task start, which the demo has nowhere to show", async () => {
  await loadTasksFixture();
  const fixture = loadedTasksFixture();
  const inbox = { fixtureMode: true, profile: RUN_PROFILE.INBOX };
  const memory = { text: "Deploys happen on Tuesdays." };
  const task = { name: "Resend button" };

  expect(fixture?.fixtureActAnswer(inbox, ACT_KIND.MEMORIES_SAVE, memory)).toBeDefined();
  expect(fixture?.fixtureActAnswer(DEMO, ACT_KIND.MEMORIES_SAVE, memory)).toBeUndefined();
  expect(fixture?.fixtureActAnswer(DEMO, ACT_KIND.TASKS_START, task)).toBeUndefined();
});

it("shows every agent the demo has running as working, not still starting", async () => {
  await loadTasksFixture();

  const running = (loadedTasksFixture()?.fixtureTasksView(DEMO)?.taskAgents ?? []).filter(
    (agent) => agent.status === AGENT_STATUS.RUNNING,
  );

  const starting = running
    .filter(
      (agent) =>
        tabTurnOf(agent, { turn: undefined, unanswered: false, rewinding: false }).phase !==
        WORKING_PHASE.WORKING,
    )
    .map((agent) => agent.title);

  expect(running.length).toBeGreaterThan(0);
  expect(starting).toEqual([]);
});

it("stops a running demo worker, which then reads idle and its turn stopped", async () => {
  await loadTasksFixture();
  const agentId = demoAgent("Retry webhook deliveries on 5xx")?.id ?? "";

  loadedTasksFixture()?.fixtureActAnswer(DEMO, ACT_KIND.AGENTS_STOP, { agentId });

  const stopped = demoAgent("Retry webhook deliveries on 5xx");
  const turn = demoTranscript(agentId).findLast((line) => line.role === MESSAGE_ROLE.ASSISTANT);

  expect(agentAtWork(stopped?.status ?? AGENT_STATUS.RUNNING)).toBe(false);
  expect(turn?.ending).toBe(TURN_ENDING.STOPPED);
});

it("keeps a follow-up sent to a demo worker in its transcript", async () => {
  await loadTasksFixture();
  const agentId = demoAgent("Paginate the audit log export")?.id ?? "";
  const text = "Also cap each page at 1,000 rows.";

  loadedTasksFixture()?.fixtureActAnswer(DEMO, ACT_KIND.AGENTS_MESSAGE, {
    agentId,
    text,
    clientKey: "demo-follow-up",
  });

  expect(demoTranscript(agentId)).toContainEqual(
    expect.objectContaining({ role: MESSAGE_ROLE.USER, parts: [{ type: "text", text }] }),
  );
});

it("answers the reads behind the demo's Usage, Providers, profile, and personal Notion screens", async () => {
  await loadTasksFixture();
  const fixture = loadedTasksFixture();

  const base = initialAppState(
    {
      launch: { profile: RUN_PROFILE.DEMO, captureMode: false, fixtureMode: true },
      runMode: { requiresAccount: false, sendsNetwork: false },
      appVersion: "0.0.0",
      packaged: false,
      platform: "web",
    },
    false,
    [],
  );

  const state = fixture?.fixtureAppState({ ...base, version: 1, window: { fullScreen: false } });
  const accountId = signedInAccountId(state?.account) ?? "";

  const tokens = fixture?.fixtureActAnswer(DEMO, ACT_KIND.WORKSPACE_BILLING_TOKENS, {
    workspaceId: "workspace-personal",
    userId: accountId,
  });

  const activity = fixture?.fixtureActAnswer(DEMO, ACT_KIND.WORKSPACE_BILLING_ACTIVITY, {
    workspaceId: "workspace-personal",
  });

  expect(tokens?.answer).toMatchObject({ rows: expect.arrayContaining([expect.anything()]) });
  expect(activity?.answer).toMatchObject({ members: expect.arrayContaining([expect.anything()]) });
  expect(state?.[LIVE_READ.PROVIDER_KEYS][accountId]?.rows?.subscriptions?.length).toBeGreaterThan(
    0,
  );
  expect(state?.[LIVE_READ.INTEGRATION_TOOLS]["notion-2"]?.rows).toMatchObject({
    tools: expect.arrayContaining([expect.anything()]),
  });
});

it("opens every agent the demo's usage breakdown names", async () => {
  await loadTasksFixture();
  const fixture = loadedTasksFixture();

  const tokens = Schema.decodeUnknownSync(billingTokensAnswerSchema)(
    fixture?.fixtureActAnswer(DEMO, ACT_KIND.WORKSPACE_BILLING_TOKENS, {
      workspaceId: "workspace-personal",
    })?.answer,
  );

  const agentIds = tokens.agents.map(({ agentId }) => agentId);

  const opened = agentIds.map(
    (agentId) => fixture?.fixtureActAnswer(DEMO, ACT_KIND.AGENTS_PAGE, { agentId })?.answer,
  );

  expect(agentIds.length).toBeGreaterThan(3);
  expect(opened).toEqual(agentIds.map(() => expect.objectContaining({ agent: expect.anything() })));
});

it("says in the demo that it can't send feedback, where other fixtures report it sent", async () => {
  await loadTasksFixture();
  const fixture = loadedTasksFixture();
  const inbox = { fixtureMode: true, profile: RUN_PROFILE.INBOX };
  const sent = { submission: { kind: FEEDBACK_KIND.FEEDBACK, message: "Love it.", images: [] } };

  expect(fixture?.fixtureActAnswer(inbox, ACT_KIND.FEEDBACK_SEND, sent)).toEqual({
    answer: { delivered: true },
  });
  expect(fixture?.fixtureActAnswer(DEMO, ACT_KIND.FEEDBACK_SEND, sent)).toMatchObject({
    answer: { delivered: false, reason: expect.stringContaining("demo can't send feedback") },
  });
});
