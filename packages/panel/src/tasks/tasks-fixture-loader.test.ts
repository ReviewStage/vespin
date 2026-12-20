import { AGENT_KIND, AGENT_STATUS, MANAGER_ROLE } from "@repo/features/agent-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { ACT_KIND } from "@repo/host/acts";
import { OWN_TRANSCRIPT, RUN_PROFILE } from "@repo/host/app-state";
import { initialAppState } from "@repo/host/client";
import { expect, it } from "vitest";
import { tabTurnOf, WORKING_PHASE } from "./agent-model.js";
import { loadedTasksFixture, loadTasksFixture } from "./tasks-fixture-loader.js";

const DEMO = { fixtureMode: true, profile: RUN_PROFILE.DEMO };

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

it("opens every agent the demo lists, a Manager aside, inside a task on a transcript", async () => {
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
