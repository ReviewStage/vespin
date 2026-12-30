// @vitest-environment jsdom

import assert from "node:assert/strict";
import { AGENT_MACHINE, AGENT_STATUS, type AgentSummary } from "@repo/features/agent-wire";
import { ACT_KIND } from "@repo/host/acts";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, test } from "vitest";
import { fakeActPort } from "../testing/app-bridge.js";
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

const CLOUD_AGENT: AgentSummary = {
  id: HOST_AGENT.id,
  taskId: null,
  model: HOST_AGENT.model,
  effort: HOST_AGENT.effort,
  title: HOST_AGENT.title,
  createdAt: 1,
  status: AGENT_STATUS.COMPLETED,
  turnId: null,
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
  assert.equal(drawnChipLabel(true, CLOUD_AGENT), "Ports");
});

test("a port being shared stays busy when its popover is closed and opened again", async () => {
  let shares = 0;
  fakeActPort({
    [ACT_KIND.AGENTS_PORTS]: () => Promise.resolve({ running: true, ports: [5173] }),
    [ACT_KIND.AGENTS_PORT_SHARED]: () => Promise.resolve({ shared: null }),
    [ACT_KIND.AGENTS_PORT_SHARE]: () => {
      shares += 1;

      return new Promise(() => undefined);
    },
  });
  drawnChipLabel(true, CLOUD_AGENT);

  const button = (words: string) =>
    [...document.body.querySelectorAll<HTMLButtonElement>("button")].find(
      (each) => each.getAttribute("aria-label") === words || each.textContent === words,
    );

  const pressed = (words: string) => act(async () => button(words)?.click());

  await pressed("Ports");
  await pressed("Share");
  await pressed("Ports");
  await act(() => new Promise((resolve) => setTimeout(resolve, 400)));
  assert.equal(button("Share"), undefined);

  await pressed("Ports");
  assert.ok(document.body.querySelector('[aria-busy="true"], [data-busy]'));
  await pressed("Share");
  assert.equal(shares, 1);
});
