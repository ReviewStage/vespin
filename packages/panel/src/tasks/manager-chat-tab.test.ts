// @vitest-environment jsdom

import assert from "node:assert/strict";
import { BOOT_FAILURE, BOOT_PHASE } from "@repo/features/agent-boot";
import { bootFailedWords } from "@repo/features/agent-boot-words";
import {
  AGENT_BRIEF,
  AGENT_KIND,
  AGENT_STATUS,
  type AgentSummary,
} from "@repo/features/agent-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, test, vi } from "vitest";
import { handState } from "../testing/app-state.js";
import { settleQueries, withQueryClient } from "../testing/copy-feedback.js";
import { installScrollIntoView } from "../testing/scroll-into-view.js";
import { agentsControl, pushedTranscripts } from "../testing/tasks-control.js";
import { ManagerChatTab } from "./manager-chat-tab.js";

const MANAGER = "2185d442-8e33-44f1-8765-51e918ffa629";

// A Manager made blank whose first launch failed before it ran a turn, as the service reads it: failed, with no turn.
const FAILED_BOOT: AgentSummary = {
  id: MANAGER,
  taskId: null,
  kind: AGENT_KIND.MANAGER,
  model: "anthropic/claude-opus-5.5",
  effort: "high",
  title: "Chief of Staff",
  createdAt: 1_000,
  status: AGENT_STATUS.FAILED,
  turnId: null,
  brief: AGENT_BRIEF.BLANK,
};

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

async function settle(): Promise<void> {
  await act(async () => {
    for (let tick = 0; tick < 12; tick += 1) await Promise.resolve();
  });
  await settleQueries();
}

test("a Manager whose first launch failed says it by its boot alone, never as an agent that never started", async () => {
  installScrollIntoView();
  handState({}, { [LIVE_READ.MANAGER_CHAT]: { [MANAGER]: { rows: { messages: [] } } } });

  pushedTranscripts(() => [
    {
      messages: [],
      cursor: "0:0",
      status: AGENT_STATUS.FAILED,
      title: null,
      boot: { phase: BOOT_PHASE.FAILED, since: 2_000, failure: BOOT_FAILURE.NO_RESPONSE },
    },
  ]);

  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  roots.push(root);

  await act(async () =>
    root.render(
      withQueryClient(
        createElement(ManagerChatTab, {
          agent: FAILED_BOOT,
          control: agentsControl({ agents: [FAILED_BOOT] }),
          shown: true,
        }),
      ),
    ),
  );
  await settle();

  const text = container.textContent ?? "";
  assert.ok(text.includes(bootFailedWords(BOOT_FAILURE.NO_RESPONSE)), text);
  assert.ok(!text.includes("never started"), text);
});
