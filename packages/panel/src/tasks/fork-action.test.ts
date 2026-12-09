// @vitest-environment jsdom

import assert from "node:assert/strict";
import { AGENT_MACHINE, AGENT_STATUS, type AgentSummary } from "@repo/features/agent-wire";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, test } from "vitest";
import { agentForkDoors, ForkMessageAction, ForkProvider } from "./fork-action.js";

const OWNER = "user-owner";

const HOST_AGENT: AgentSummary = {
  id: "3c4d5e6f-7a8b-4c9d-8e0f-1a2b3c4d5e6f",
  taskId: null,
  model: "anthropic/claude-opus-5.5",
  effort: "high",
  title: "Frontend Engineer",
  createdAt: 1,
  status: AGENT_STATUS.COMPLETED,
  turnId: null,
  machine: AGENT_MACHINE.DEVICE,
  mac: { name: "Ada's MacBook Pro" },
  startedBy: { userId: OWNER, name: "Ada" },
  takeoverUnavailable: true,
};

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.innerHTML = "";
});

function doorsFor(me: string) {
  return agentForkDoors({
    agent: HOST_AGENT,
    control: { agents: [HOST_AGENT], archived: [], me },
    onFork: () => undefined,
    onContinue: () => undefined,
    cards: undefined,
    onOpenTarget: undefined,
  });
}

function drawnForkDisabled(): string | null {
  const holder = document.body.appendChild(document.createElement("div"));
  const root = createRoot(holder);
  roots.push(root);
  act(() =>
    root.render(
      createElement(
        ForkProvider,
        { value: doorsFor(OWNER) },
        createElement(ForkMessageAction, { messageId: "message-1", words: "Ship it" }),
      ),
    ),
  );

  return (
    holder.querySelector('[aria-label="Fork to new agent"]')?.getAttribute("aria-disabled") ?? null
  );
}

test("an agent in a VM on its Mac offers no fork or continue, drawing fork unavailable and naming the Mac to its owner alone", () => {
  const own = doorsFor(OWNER);
  const teammate = doorsFor("user-teammate");

  assert.deepEqual(
    [own.onFork, own.onContinue, own.unavailable, teammate.unavailable],
    [
      undefined,
      undefined,
      "Not available on Ada's MacBook Pro yet",
      "Not available on the agent's machine yet",
    ],
  );
  assert.equal(drawnForkDisabled(), "true");
});
