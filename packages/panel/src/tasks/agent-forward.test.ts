// @vitest-environment jsdom

import assert from "node:assert/strict";
import { AGENT_MACHINE, AGENT_STATUS, type AgentSummary } from "@repo/features/agent-wire";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, test } from "vitest";
import { withQueryClient } from "../testing/copy-feedback.js";
import { ForwardChip } from "./agent-forward.js";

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
  portsUnavailable: true,
};

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.innerHTML = "";
});

function drawnChipLabel(own: boolean, agent: AgentSummary = HOST_AGENT): string | null {
  const holder = document.body.appendChild(document.createElement("div"));
  const root = createRoot(holder);
  roots.push(root);
  act(() => root.render(withQueryClient(createElement(ForwardChip, { agent, own }))));

  return holder.querySelector('[aria-label^="Ports"]')?.getAttribute("aria-label") ?? null;
}

test("a host agent's ports chip says ports aren't available on its Mac yet, naming the Mac to its owner alone", () => {
  assert.equal(drawnChipLabel(true), "Ports: Not available on Ada's MacBook Pro yet");
  assert.equal(drawnChipLabel(false), "Ports: Not available on the agent's machine yet");
});

test("a cloud agent's ports chip with nothing forwarded or shared is named Ports once", () => {
  const cloud: AgentSummary = {
    id: HOST_AGENT.id,
    taskId: null,
    model: HOST_AGENT.model,
    effort: HOST_AGENT.effort,
    title: HOST_AGENT.title,
    createdAt: 1,
    status: AGENT_STATUS.COMPLETED,
    turnId: null,
    machine: AGENT_MACHINE.VERCEL,
  };

  assert.equal(drawnChipLabel(true, cloud), "Ports");
});
