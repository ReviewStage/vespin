import { AGENT_KIND } from "@repo/features/agent-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { ACT_KIND } from "@repo/host/acts";
import { OWN_TRANSCRIPT, RUN_PROFILE } from "@repo/host/app-state";
import { initialAppState } from "@repo/host/client";
import { expect, it } from "vitest";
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

it("opens every agent the demo lists, a Manager aside, on a transcript", async () => {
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

  expect(workers.length).toBeGreaterThan(0);
  expect(blank).toEqual([]);
});
