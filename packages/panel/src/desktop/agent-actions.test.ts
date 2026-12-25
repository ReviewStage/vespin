// @vitest-environment jsdom

import assert from "node:assert/strict";
import {
  AGENT_KIND,
  AGENT_MACHINE,
  AGENT_STATUS,
  type AgentSummary,
  MANAGER_ROLE,
} from "@repo/features/agent-wire";
import { ACT_KIND } from "@repo/host/acts";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, test } from "vitest";
import { SHORTCUT_SUBJECT, shortcutSubject } from "../shortcut-target.js";
import { fakeActPort } from "../testing/app-bridge.js";
import { withQueryClient } from "../testing/copy-feedback.js";
import { agentsControl } from "../testing/tasks-control.js";
import type { MenuEntry } from "./action-menu.js";
import { type AgentActions, agentMenuGroups, useAgentActions } from "./agent-actions.js";
import { AgentMenuTab } from "./main-tabs.js";
import { prefetchManagerSettings } from "./pages-on-demand.js";
import type { ShownTab } from "./strip-tabs.js";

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

function tabMenuLabels(agent: typeof CHIEF): string[] {
  let tab: ShownTab | undefined;
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  roots.push(root);
  act(() =>
    root.render(
      withQueryClient(
        createElement(AgentMenuTab, {
          agent,
          agents: agentsControl(),
          look: {
            icon: createElement("span"),
            label: agent.title ?? "",
            selected: true,
            onSelect: () => undefined,
          },
          doors: {
            chosen: true,
            subject: shortcutSubject(SHORTCUT_SUBJECT.AGENT, agent.id),
            onClose: undefined,
            onCloseOthers: undefined,
            pin: undefined,
          },
          surfaceOpen: true,
          keys: false,
          terminals: {},
          onShown: (shown) => {
            tab = shown ?? tab;
          },
        }),
      ),
    ),
  );
  assert.ok(tab, "the tab was drawn");

  return labelsOf(tab.groups(document.body));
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

test("a cloud agent's sandbox is reset once confirmed, and a device or archived agent is offered no reset", async () => {
  const reset: string[] = [];
  fakeActPort({
    [ACT_KIND.AGENTS_RESET_SANDBOX]: ({ agentId }) => {
      reset.push(agentId);

      return Promise.resolve({ agent: CHIEF });
    },
  });
  const cloud = drawnActions(CHIEF);
  const { resetSandbox } = cloud().doors;
  assert.ok(resetSandbox);
  act(() => resetSandbox.onSelect());
  assert.deepEqual(reset, []);
  const dialog = document.body.querySelector('[role="alertdialog"], [role="dialog"]');
  assert.ok(dialog);
  assert.ok(dialog.textContent?.includes("The chat is kept"), dialog.textContent ?? "");

  const confirm = [...dialog.querySelectorAll("button")].find(
    (button) => button.textContent === "Reset sandbox",
  );

  assert.ok(confirm);
  await act(async () => confirm.click());
  assert.deepEqual(reset, [CHIEF.id]);

  assert.ok(tabMenuLabels(CHIEF).includes("Reset sandbox"));

  const onDevice = drawnActions({ ...CHIEF, machine: AGENT_MACHINE.DEVICE });
  assert.equal(onDevice().doors.resetSandbox, undefined);
  const archived = drawnActions({ ...CHIEF, archivedAt: 2 });
  assert.equal(archived().doors.resetSandbox, undefined);
});
