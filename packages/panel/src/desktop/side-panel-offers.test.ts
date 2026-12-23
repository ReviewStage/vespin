// @vitest-environment jsdom

import assert from "node:assert/strict";
import { AGENT_MACHINE, AGENT_STATUS, type AgentSummary } from "@repo/features/agent-wire";
import { test } from "vitest";
import { NOTHING_HELD } from "../tasks/agent-ref.js";
import { agentsControl, tasksControl } from "../testing/tasks-control.js";
import { ADD_SECTION, panelOffers } from "./side-panel.js";

const OWNER = "user-owner";

const TASK_ID = "5d6e7f80-9a1b-4c2d-8e3f-4a5b6c7d8e9f";

const HOST_AGENT: AgentSummary = {
  id: "3c4d5e6f-7a8b-4c9d-8e0f-1a2b3c4d5e6f",
  taskId: TASK_ID,
  model: "anthropic/claude-opus-5.5",
  effort: "high",
  title: "Frontend Engineer",
  createdAt: 1,
  status: AGENT_STATUS.COMPLETED,
  turnId: null,
  machine: AGENT_MACHINE.DEVICE,
  mac: { name: "Ada's MacBook Pro" },
  interactiveUnavailable: true,
  startedBy: { userId: OWNER, name: "Ada" },
};

function offersFor(me: string) {
  const agents = agentsControl({ me, agents: [HOST_AGENT] });

  const offers = panelOffers({
    account: me,
    taskId: TASK_ID,
    panel: tasksControl().sidePanel,
    agents,
    pages: [],
    viewedAgent: undefined,
    pullRequests: [],
    cards: {
      agents,
      held: NOTHING_HELD,
      pagePlace: { taskId: TASK_ID },
      shownAgent: undefined,
      onOpenAgent: () => undefined,
      people: new Map(),
    },
  });

  return offers.map((offer) => offer.row).filter((row) => row.section === ADD_SECTION.BROWSER);
}

test("a host agent's Browser and Desktop rows stand disabled, saying neither is on its Mac yet, naming the Mac to its owner alone and masked from replay", () => {
  const standing = (me: string) =>
    offersFor(me).map(({ label, disabled, replayMasked }) => [label, disabled, replayMasked]);

  const owned = "Not available on Ada's MacBook Pro yet";
  const unnamed = "Not available on the agent's machine yet";

  assert.deepEqual(standing(OWNER), [
    ["New browser tab", owned, true],
    ["Desktop", owned, true],
  ]);
  assert.deepEqual(standing("user-teammate"), [
    ["New browser tab", unnamed, true],
    ["Desktop", unnamed, true],
  ]);
});
