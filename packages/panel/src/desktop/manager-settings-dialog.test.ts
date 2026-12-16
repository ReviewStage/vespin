// @vitest-environment jsdom

import assert from "node:assert/strict";
import {
  AGENT_KIND,
  AGENT_STATUS,
  type AgentPage,
  type AgentSummary,
} from "@repo/features/agent-wire";
import { KeptPane } from "@repo/ui";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, expect, test, vi } from "vitest";
import type { AgentActAnswer } from "../act.js";
import { FAKE_ANSWER, fakeActs } from "../testing/app-bridge.js";
import { withQueryClient } from "../testing/copy-feedback.js";
import { agentsControl } from "../testing/tasks-control.js";
import { ManagerSettingsBody } from "./manager-settings-body.js";
import { useManagerSettingsDialog } from "./manager-settings-dialog.js";
import type { ManagerSettingsPage } from "./manager-settings-page.js";
import { MANAGER_SETTINGS_SECTION } from "./manager-settings-section.js";
import { prefetchManagerSettings } from "./pages-on-demand.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const MANAGER: AgentSummary = {
  id: "5e6f7a8b-9c0d-4e1f-8a2b-3c4d5e6f7a8b",
  taskId: null,
  model: "anthropic/claude-opus-5.5",
  effort: "high",
  title: "Release manager",
  createdAt: 1,
  status: AGENT_STATUS.COMPLETED,
  turnId: null,
  kind: AGENT_KIND.MANAGER,
};

const ACTS = { renamable: false, archive: undefined, archiving: false, deletion: undefined };

const AGENTS = agentsControl();

beforeAll(prefetchManagerSettings);

let root: Root | undefined;

let ask: (() => void) | undefined;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  ask = undefined;
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

function Settings() {
  const settings = useManagerSettingsDialog(MANAGER, AGENTS, ACTS, true);
  ask = settings.ask;

  return settings.dialog;
}

function dialogOpen(): boolean {
  return document.querySelector('[role="dialog"]') !== null;
}

test("a kept Manager's settings close when its page is hidden and stay closed when it is shown again", () => {
  fakeActs({ act: () => Promise.resolve({ status: FAKE_ANSWER.REFUSED, reason: "Not here." }) });
  root = createRoot(document.body.appendChild(document.createElement("div")));

  const draw = (shown: boolean) =>
    act(() =>
      root?.render(
        withQueryClient(createElement(KeptPane, { shown, children: createElement(Settings) })),
      ),
    );

  draw(true);
  act(() => ask?.());
  assert.equal(dialogOpen(), true);

  draw(false);
  draw(true);
  assert.equal(dialogOpen(), false);
});

const MANAGER_PAGE: AgentPage = {
  ...MANAGER,
  automationId: null,
  workspaceId: "workspace-1",
  repository: null,
  instructions: "Follow the release checklist.",
};

function settingsPage(instructions: string): ManagerSettingsPage {
  return {
    agent: { ...MANAGER_PAGE, instructions },
    kept: false,
    confirmFailed: false,
    failed: false,
    cause: undefined,
    retry: () => undefined,
  };
}

function instructionsField(): HTMLTextAreaElement {
  const field = document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Instructions"]');

  if (field === null) throw new Error("Instructions textarea not found");

  return field;
}

function typeInstructions(next: string): void {
  const field = instructionsField();
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
  act(() => {
    setter?.call(field, next);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function buttonNamed(name: string): HTMLButtonElement | undefined {
  return [...document.querySelectorAll<HTMLButtonElement>("button")].find(
    (button) => button.textContent?.trim() === name,
  );
}

const SAVED_AGENT: AgentActAnswer = { agent: MANAGER };

test("Manager instructions hide Save and Cancel at rest and discard edits on Cancel", () => {
  const onInstructions = vi.fn((): Promise<AgentActAnswer> => Promise.resolve(SAVED_AGENT));
  root = createRoot(document.body.appendChild(document.createElement("div")));

  act(() =>
    root?.render(
      withQueryClient(
        createElement(ManagerSettingsBody, {
          agent: MANAGER,
          agents: { ...AGENTS, onInstructions },
          acts: ACTS,
          section: MANAGER_SETTINGS_SECTION.GENERAL,
          onClose: () => undefined,
          page: settingsPage("Follow the release checklist."),
        }),
      ),
    ),
  );

  expect(buttonNamed("Cancel")).toBeUndefined();
  expect(buttonNamed("Save")).toBeUndefined();

  typeInstructions("Follow the release checklist.\nDouble-check CI.");
  expect(buttonNamed("Cancel")).toBeDefined();
  expect(buttonNamed("Save")).toBeDefined();

  act(() => {
    const field = instructionsField();
    field.focus();
    field.blur();
    field.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
  });
  expect(onInstructions).not.toHaveBeenCalled();
  expect(buttonNamed("Save")).toBeDefined();

  act(() => {
    buttonNamed("Cancel")?.click();
  });

  expect(onInstructions).not.toHaveBeenCalled();
  expect(instructionsField().value).toBe("Follow the release checklist.");
  expect(buttonNamed("Cancel")).toBeUndefined();
  expect(buttonNamed("Save")).toBeUndefined();
});

test("Manager instructions commit edits on Save, disable while pending, and hide actions on success", async () => {
  let resolveSave: ((answer: AgentActAnswer) => void) | undefined;

  const onInstructions = vi.fn(
    () =>
      new Promise<AgentActAnswer>((resolve) => {
        resolveSave = resolve;
      }),
  );

  root = createRoot(document.body.appendChild(document.createElement("div")));

  act(() =>
    root?.render(
      withQueryClient(
        createElement(ManagerSettingsBody, {
          agent: MANAGER,
          agents: { ...AGENTS, onInstructions },
          acts: ACTS,
          section: MANAGER_SETTINGS_SECTION.GENERAL,
          onClose: () => undefined,
          page: settingsPage("Follow the release checklist."),
        }),
      ),
    ),
  );

  typeInstructions("  Verify all tests before merging.  ");
  act(() => {
    buttonNamed("Save")?.click();
  });

  expect(onInstructions).toHaveBeenCalledWith(MANAGER.id, "Verify all tests before merging.");
  expect(buttonNamed("Cancel")?.disabled).toBe(true);
  expect(buttonNamed("Saving")?.disabled).toBe(true);

  await act(async () => {
    resolveSave?.(SAVED_AGENT);
    await Promise.resolve();
  });

  expect(instructionsField().value).toBe("Verify all tests before merging.");
  expect(buttonNamed("Cancel")).toBeUndefined();
  expect(buttonNamed("Save")).toBeUndefined();
  expect(buttonNamed("Saving")).toBeUndefined();
});

test("Manager instructions that could not be read say so in General and read again on Try again", () => {
  const retry = vi.fn();
  root = createRoot(document.body.appendChild(document.createElement("div")));

  act(() =>
    root?.render(
      withQueryClient(
        createElement(ManagerSettingsBody, {
          agent: MANAGER,
          agents: AGENTS,
          acts: ACTS,
          section: MANAGER_SETTINGS_SECTION.GENERAL,
          onClose: () => undefined,
          page: {
            agent: undefined,
            kept: false,
            confirmFailed: false,
            failed: true,
            cause: undefined,
            retry,
          },
        }),
      ),
    ),
  );

  expect(document.body.textContent).toContain("The instructions could not be read.");

  act(() => {
    buttonNamed("Try again")?.click();
  });

  expect(retry).toHaveBeenCalled();
});
