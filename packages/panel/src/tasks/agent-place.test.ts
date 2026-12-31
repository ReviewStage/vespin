// @vitest-environment jsdom

import assert from "node:assert/strict";
import {
  AGENT_KIND,
  AGENT_MACHINE,
  AGENT_STATUS,
  type AgentSummary,
} from "@repo/features/agent-wire";
import { ACT_KIND } from "@repo/host/acts";
import { act, createElement, Fragment, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, test } from "vitest";
import { fakeActPort } from "../testing/app-bridge.js";
import { stateWith } from "../testing/app-state.js";
import { withQueryClient, writeAppState } from "../testing/copy-feedback.js";
import { AgentPlace, placeMenuPanel } from "./agent-place.js";
import { AgentSandboxResetDialog, type SandboxResetDoor } from "./agent-sandbox-reset.js";
import { AttachFilesButton } from "./attach-files-button.js";

const CODER: AgentSummary = {
  id: "7a8b9c0d-1e2f-4a3b-8c4d-5e6f7a8b9c0d",
  taskId: null,
  model: "anthropic/claude-opus-5.5",
  effort: "high",
  title: "Fix the login",
  createdAt: 1,
  status: AGENT_STATUS.COMPLETED,
  turnId: null,
};

const RESET = "Reset sandbox";
const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
});

function pressable(words: string): HTMLElement | undefined {
  return [...document.body.querySelectorAll<HTMLElement>("button, [role=option]")].find((each) =>
    each.textContent?.includes(words),
  );
}

async function press(words: string): Promise<void> {
  const target = pressable(words);
  assert.ok(target, `${words} is drawn`);
  await act(async () => target.click());
}

function draw(agent: AgentSummary): void {
  writeAppState(stateWith({}, {}));
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  roots.push(root);
  act(() => root.render(withQueryClient(createElement(AgentPlace, { agent }))));
}

test("the machine menu of a Manager or a coder resets its cloud sandbox once confirmed", async () => {
  const reset: string[] = [];
  fakeActPort({
    [ACT_KIND.AGENTS_RESET_SANDBOX]: ({ agentId }) => {
      reset.push(agentId);

      return Promise.resolve({ agent: CODER });
    },
  });

  for (const agent of [CODER, { ...CODER, kind: AGENT_KIND.MANAGER }]) {
    draw(agent);
    await press("Cloud");
    await press(RESET);
    assert.deepEqual(reset, []);
    const dialog = document.body.querySelector('[role="alertdialog"]');
    assert.ok(dialog);
    assert.ok(dialog.textContent?.includes("The chat is kept"));

    const confirm = [...dialog.querySelectorAll("button")].find(
      (button) => button.textContent === RESET,
    );

    assert.ok(confirm);
    await act(async () => confirm.click());
    assert.deepEqual(reset.splice(0), [CODER.id]);

    for (const root of roots.splice(0)) act(() => root.unmount());
    document.body.replaceChildren();
  }
});

function InPlus(): React.JSX.Element {
  const door = useRef<SandboxResetDoor>(null);
  const machine = placeMenuPanel(CODER, door);
  assert.ok(machine);

  return createElement(
    Fragment,
    null,
    createElement(AttachFilesButton, { label: "Add", onFiles: () => undefined, more: [machine] }),
    createElement(AgentSandboxResetDialog, { agentId: CODER.id, door }),
  );
}

test("Reset sandbox in the + menu closes the menu and still resets once confirmed", async () => {
  const reset: string[] = [];
  fakeActPort({
    [ACT_KIND.AGENTS_RESET_SANDBOX]: ({ agentId }) => {
      reset.push(agentId);

      return Promise.resolve({ agent: CODER });
    },
  });
  writeAppState(stateWith({}, {}));
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  roots.push(root);
  act(() => root.render(withQueryClient(createElement(InPlus))));

  await act(async () =>
    document.body.querySelector<HTMLElement>('button[aria-label="Add"]')?.click(),
  );

  const machine = [...document.body.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
    (each) => each.textContent?.includes("Machine"),
  );

  assert.ok(machine);
  await act(async () => machine.click());
  await press(RESET);
  assert.equal(pressable("Agent runs in"), undefined);

  const confirm = [
    ...document.body.querySelectorAll<HTMLElement>('[role="alertdialog"] button'),
  ].find((button) => button.textContent === RESET);

  assert.ok(confirm);
  await act(async () => confirm.click());
  assert.deepEqual(reset, [CODER.id]);
});

test("an archived agent's machine menu offers no reset, nor does a device's", async () => {
  fakeActPort({});
  draw({ ...CODER, archivedAt: 2 });
  await press("Cloud");
  assert.equal(pressable(RESET), undefined);

  for (const root of roots.splice(0)) act(() => root.unmount());

  draw({ ...CODER, machine: AGENT_MACHINE.DEVICE, mac: { deviceId: "mac-1", name: "Studio" } });
  assert.ok(document.body.textContent?.includes("Studio"));
  assert.equal(pressable(RESET), undefined);
});
