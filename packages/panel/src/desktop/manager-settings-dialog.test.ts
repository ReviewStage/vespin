// @vitest-environment jsdom

import assert from "node:assert/strict";
import { AGENT_KIND, AGENT_STATUS, type AgentSummary } from "@repo/features/agent-wire";
import { KeptPane } from "@repo/ui";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, test, vi } from "vitest";
import { FAKE_ANSWER, fakeActs } from "../testing/app-bridge.js";
import { withQueryClient } from "../testing/copy-feedback.js";
import { agentsControl } from "../testing/tasks-control.js";
import { useManagerSettingsDialog } from "./manager-settings-dialog.js";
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
