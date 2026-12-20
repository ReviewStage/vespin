import { ACT_KIND } from "@repo/host/acts";
import { RUN_PROFILE } from "@repo/host/app-state";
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
