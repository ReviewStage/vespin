// @vitest-environment jsdom

/**
 * agent-actions.test.ts -- what a Manager's actions offer: a member's Chief of
 * Staff, whose name is fixed and which is never archived or deleted, is
 * offered no Rename, Archive or Permanently delete, in its ⋯ menu or its
 * settings, and its name there reads without a press, while it may still
 * change its face. Synthetic throughout.
 */

import assert from "node:assert/strict";
import {
  AGENT_KIND,
  AGENT_STATUS,
  type AgentSummary,
  MANAGER_ROLE,
} from "@repo/features/agent-wire";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, test } from "vitest";
import { withQueryClient } from "../testing/copy-feedback.js";
import { agentsControl } from "../testing/tasks-control.js";
import type { MenuEntry } from "./action-menu.js";
import { type AgentActions, agentMenuGroups, useAgentActions } from "./agent-actions.js";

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

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.innerHTML = "";
});

/** Every label `groups` draws, a submenu's own label included. */
function labelsOf(groups: readonly (readonly MenuEntry[])[]): string[] {
  return groups.flat().map((entry) => entry.label);
}

/** Draws `agent`'s actions and its settings dialog, and hands back a read of what they offer as last drawn. */
function drawnActions(agent: typeof CHIEF): () => AgentActions {
  let actions: AgentActions | undefined;
  const agents = agentsControl();

  function Probe(): React.JSX.Element {
    actions = useAgentActions(agent, agents, {
      label: agent.title ?? "",
      shown: true,
      terminals: { onOpenTerminal: undefined },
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

test("a Chief of Staff is offered no rename, archive or delete, but may change its face", () => {
  const actions = drawnActions(CHIEF);
  const labels = labelsOf(agentMenuGroups(actions().doors));

  assert.ok(labels.includes("Change face"), labels.join(", "));
  assert.ok(labels.includes("Settings…"), labels.join(", "));

  for (const refused of ["Rename", "Archive", "Permanently delete"]) {
    assert.ok(!labels.includes(refused), `${refused} is offered: ${labels.join(", ")}`);
  }

  assert.equal(actions().rename, undefined);

  const { onSettings } = actions().doors;
  assert.ok(onSettings);
  act(() => onSettings());

  const dialog = document.body.textContent ?? "";
  assert.ok(dialog.includes("Chief of Staff"), dialog);
  assert.ok(!dialog.includes("Permanently delete"), dialog);
  assert.ok(!dialog.includes("Archive"), dialog);
  assert.equal(document.body.querySelector('[aria-description="Rename"]'), null);
});
