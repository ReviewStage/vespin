// @vitest-environment jsdom

import {
  AGENT_KIND,
  AGENT_STATUS,
  type AgentPage,
  type AgentSummary,
  MANAGER_ROLE,
} from "@repo/features/agent-wire";
import { ACT_KIND } from "@repo/host/acts";
import { ACTION_RESULT_STATUS } from "@repo/wire";
import { Store } from "@tanstack/react-store";
import type { TiptapEditorHTMLElement } from "@tiptap/core";
import { Effect } from "effect";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { assert, beforeAll, expect, onTestFinished, test, vi } from "vitest";
import type { AgentActAnswer } from "../act.js";
import { EDITOR_ROOT_SELECTOR } from "../description-editor/contract.js";
import type { AgentsControl } from "../tasks/use-agents.js";
import { FAKE_ANSWER, fakeActs } from "../testing/app-bridge.js";
import { editorBundleLanded, installEditorLayout } from "../testing/composer.js";
import { withQueryClient } from "../testing/copy-feedback.js";
import { agentsControl } from "../testing/tasks-control.js";
import { ManagerSidebarSettings } from "./manager-sidebar-settings.js";
import { prefetchManagerSettings } from "./pages-on-demand.js";

const MANAGER: AgentSummary = {
  id: "5e6f7a8b-9c0d-4e1f-8a2b-3c4d5e6f7a8b",
  taskId: null,
  model: "anthropic/claude-opus-5.6",
  effort: "high",
  title: "Release manager",
  createdAt: 1,
  status: AGENT_STATUS.COMPLETED,
  turnId: null,
  kind: AGENT_KIND.MANAGER,
};

const PAGE: AgentPage = {
  ...MANAGER,
  automationId: null,
  workspaceId: "workspace-1",
  repository: null,
  instructions: "Follow the release checklist.",
};

beforeAll(async () => {
  installEditorLayout();
  await Promise.all([prefetchManagerSettings(), Effect.runPromise(editorBundleLanded)]);
});

async function drawTab(
  input: {
    agent?: AgentSummary;
    agents?: Partial<AgentsControl>;
    draft?: Store<string | undefined>;
  } = {},
) {
  const { agent = MANAGER, draft = new Store<string | undefined>(undefined) } = input;
  fakeActs({
    act: ({ kind }) =>
      Promise.resolve(
        kind === ACT_KIND.AGENTS_PAGE
          ? { status: FAKE_ANSWER.DONE, value: { agent: PAGE } }
          : { status: FAKE_ANSWER.REFUSED, reason: "Not in this test." },
      ),
  });
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  let mounted = true;

  const leave = () => {
    if (mounted) act(() => root.unmount());
    mounted = false;
    container.remove();
  };

  onTestFinished(leave);
  await act(async () =>
    root.render(
      withQueryClient(
        createElement(ManagerSidebarSettings, {
          agent,
          agents: { ...agentsControl(), ...input.agents },
          shown: true,
          instructionsDraft: draft,
        }),
      ),
    ),
  );

  const button = (name: string) =>
    [...container.querySelectorAll<HTMLButtonElement>("button")].find(
      (each) => each.textContent?.trim() === name,
    );

  const press = async (name: string) => {
    const found = button(name);
    assert.ok(found, `no button ${name}`);
    await act(async () => found.click());
  };

  const field = await vi.waitFor(() => {
    const found = container.querySelector<TiptapEditorHTMLElement>(
      `${EDITOR_ROOT_SELECTOR}[aria-label="Instructions"]`,
    );

    assert.ok(found?.editor, "the instructions are not drawn");

    return { words: () => found.textContent, editor: found.editor };
  });

  const type = (next: string) => {
    const { view, state } = field.editor;
    act(() => view.dispatch(state.tr.insertText(next, 1, state.doc.content.size - 1)));
  };

  const folds = () =>
    [...container.querySelectorAll("h2 button[aria-expanded]")].map((each) => each.textContent);

  return { container, button, press, field, type, folds, leave };
}

test("draws the manager's settings in the tab itself, with no dialog and no second Automations", async () => {
  const { container, button, field, folds } = await drawTab();

  expect(document.querySelector('[role="dialog"]')).toBeNull();
  expect(button("Release manager")).toBeDefined();
  expect(container.textContent).toContain("Model");
  expect(field.words()).toBe("Follow the release checklist.");
  expect(folds()).toEqual(["Sharing", "Memory", "Connections", "Cloud environment", "Usage"]);
});

test("a Chief of Staff's tab leaves out what only a shared manager has", async () => {
  const { folds, button } = await drawTab({
    agent: { ...MANAGER, managerRole: MANAGER_ROLE.CHIEF_OF_STAFF },
  });

  expect(folds()).toEqual(["Memory", "Usage"]);
  expect(button("Archive")).toBeUndefined();
  expect(button("Delete")).toBeUndefined();
});

test("instructions save from the tab", async () => {
  const onInstructions = vi.fn((): Promise<AgentActAnswer> => Promise.resolve({ agent: MANAGER }));

  const { type, press, button } = await drawTab({ agents: { onInstructions } });

  type("Check CI twice.");
  await press("Save");

  expect(onInstructions).toHaveBeenCalledExactlyOnceWith(MANAGER.id, "Check CI twice.");
  expect(button("Save")).toBeUndefined();
});

test("instructions typed but not saved are still there after the tab is left and opened again", async () => {
  const draft = new Store<string | undefined>(undefined);
  const first = await drawTab({ draft });
  first.type("Check CI twice.");
  first.leave();

  const again = await drawTab({ draft });
  expect(again.field.words()).toBe("Check CI twice.");

  await again.press("Cancel");
  expect(again.field.words()).toBe("Follow the release checklist.");
});

test("Archive archives the manager, and Delete asks first", async () => {
  const onArchive = vi.fn(() => Promise.resolve({ status: ACTION_RESULT_STATUS.ACCEPTED }));
  const { press } = await drawTab({ agents: { onArchive } });

  await press("Archive");
  expect(onArchive).toHaveBeenCalledExactlyOnceWith(MANAGER.id, true);

  await press("Delete");
  expect(document.querySelector('[role="alertdialog"], [role="dialog"]')).not.toBeNull();
});
