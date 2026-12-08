// @vitest-environment jsdom

import assert from "node:assert/strict";
import { AGENT_STATUS, type AgentSummary } from "@repo/features/agent-wire";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, test } from "vitest";
import { agentsControl, taskAgentsOf } from "../testing/tasks-control.js";
import { type EditAgents, useEditAgents } from "./edit-ref.js";
import type { HeldAgents } from "./use-agents.js";

function agentOn(taskId: string, id: string, title: string): AgentSummary {
  return {
    id,
    taskId,
    model: "anthropic/claude-opus-5.5",
    effort: "high",
    title,
    createdAt: 1,
    status: AGENT_STATUS.RUNNING,
    turnId: null,
  };
}

const INVITES_WRITER = agentOn("task-invites", "agent-invites", "Invite writer");

const SEATS_WRITER = agentOn("task-seats", "agent-seats", "Seat counter");

let root: Root | undefined;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
});

function EditAgentsOf({
  control,
  drawn,
}: {
  control: HeldAgents;
  drawn: (EditAgents | undefined)[];
}): null {
  drawn.push(useEditAgents(control, undefined));

  return null;
}

test("an edit's agents door handed out for one task names that task's agents as they last stood once another task is open", () => {
  root = createRoot(document.createElement("div"));
  const drawn: (EditAgents | undefined)[] = [];
  const renamed = { ...INVITES_WRITER, title: "Invite sender" };

  const invites = (writer: AgentSummary) =>
    taskAgentsOf(agentsControl({ agents: [writer] }), "task-invites");

  const seats = taskAgentsOf(agentsControl({ agents: [SEATS_WRITER] }), "task-seats");

  act(() => root?.render(createElement(EditAgentsOf, { control: invites(INVITES_WRITER), drawn })));
  const opened = drawn.at(-1);
  act(() => root?.render(createElement(EditAgentsOf, { control: invites(renamed), drawn })));
  act(() => root?.render(createElement(EditAgentsOf, { control: seats, drawn })));

  assert.equal(opened?.agentNow(INVITES_WRITER.id), renamed);
});
