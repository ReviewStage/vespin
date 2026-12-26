// @vitest-environment jsdom

import assert from "node:assert/strict";
import {
  AGENT_KIND,
  AGENT_STATUS,
  type AgentSummary,
  MANAGER_ROLE,
} from "@repo/features/agent-wire";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, test } from "vitest";
import { withQueryClient } from "../testing/copy-feedback.js";
import { agentsControl } from "../testing/tasks-control.js";
import type { MenuEntry } from "./action-menu.js";
import { type AgentActions, agentMenuGroups, useAgentActions } from "./agent-actions.js";
import { prefetchManagerSettings } from "./pages-on-demand.js";

const CHIEF: AgentSummary & { readonly workspaceId: string } = {
  id: "7a8b9c0d-1e2f-4a3b-8c4d-5e6f7a8b9c0d",
  taskId: null,
  workspaceId: "workspace-acme",
  model: "anthropic/claude-opus-5.5",
  effort: "high",
  title: "Chief of Staff",
  createdAt: 1,
  status: AGENT_STATUS.COMPLETED,
  turnId: null,
  kind: AGENT_KIND.MANAGER,
  managerRole: MANAGER_ROLE.CHIEF_OF_STAFF,
};

const roots: Root[] = [];

beforeAll(prefetchManagerSettings);

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.innerHTML = "";
});

function labelsOf(groups: readonly (readonly MenuEntry[])[]): string[] {
  return groups.flat().map((entry) => entry.label);
}

function drawnActions(agent: typeof CHIEF): () => AgentActions {
  let actions: AgentActions | undefined;
  const agents = agentsControl();

  function Probe(): React.JSX.Element {
    actions = useAgentActions(agent, agents, {
      label: agent.title ?? "",
      shown: true,
      terminals: {},
    });

    return actions.dialog;
  }

  const root = createRoot(document.body.appendChild(document.createElement("div")));
  roots.push(root);
  act(() => root.render(withQueryClient(createElement(Probe))));

  return () => {
    assert.ok(actions, "the actions were drawn");

    return actions;
  };
}

test("a Chief of Staff is offered a rename from its menu and its settings, but no archive or delete", () => {
  const actions = drawnActions(CHIEF);
  const labels = labelsOf(agentMenuGroups(actions().doors));

  assert.ok(labels.includes("Change face"), labels.join(", "));
  assert.ok(labels.includes("Settings…"), labels.join(", "));
  assert.ok(labels.includes("Rename"), labels.join(", "));

  for (const refused of ["Archive", "Permanently delete"]) {
    assert.ok(!labels.includes(refused), `${refused} is offered: ${labels.join(", ")}`);
  }

  const { onRename, onSettings } = actions().doors;
  assert.ok(onRename);
  act(() => onRename());
  assert.equal(actions().rename.editing, true);
  act(() => actions().rename.end(undefined));

  assert.ok(onSettings);
  act(() => onSettings());

  const dialog = document.body.textContent ?? "";
  assert.ok(dialog.includes("Chief of Staff"), dialog);
  assert.ok(!dialog.includes("Permanently delete"), dialog);
  assert.ok(!dialog.includes("Archive"), dialog);
  assert.ok(document.body.querySelector('[aria-description="Rename"]'));
});
