// @vitest-environment jsdom

import assert from "node:assert/strict";
import { BOOT_FAILURE, BOOT_PHASE } from "@repo/features/agent-boot";
import {
  AGENT_BRIEF,
  AGENT_KIND,
  AGENT_STATUS,
  type AgentSummary,
} from "@repo/features/agent-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { MANAGER_CHAT_AUTHOR, type ManagerChatLiveMessage } from "@repo/features/manager-chat-live";
import { SYNC_FAMILY } from "@repo/features/sync-families";
import { VERB } from "@repo/features/words";
import { ACT_KIND } from "@repo/host/acts";
import { POOL_INDEX, POOL_KIND } from "@repo/host/pool-rows";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, test, vi } from "vitest";
import { fakeActPortCalls } from "../testing/app-bridge.js";
import { handState } from "../testing/app-state.js";
import { settleQueries, withQueryClient } from "../testing/copy-feedback.js";
import { installScrollIntoView } from "../testing/scroll-into-view.js";
import { agentsControl, pushedTranscripts } from "../testing/tasks-control.js";
import { ManagerChatTab } from "./manager-chat-tab.js";

const MANAGER = "2185d442-8e33-44f1-8765-51e918ffa629";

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

const SAID: ManagerChatLiveMessage = {
  id: "00000002",
  seq: 2,
  clientKey: "key-00000002",
  authorKind: MANAGER_CHAT_AUTHOR.AGENT,
  authorUserId: null,
  authorName: "Chief of Staff",
  text: "Here's your week.",
  attachments: [],
  threadRoot: null,
  broadcast: false,
  turnId: null,
  lineId: null,
  createdAt: 2_000,
  editedAt: null,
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
  assert.ok(text.includes("Couldn't start the machine: it stopped answering."), text);
  assert.ok(!text.includes("never started"), text);
});

test("a Manager's chat whose device read failed says so with a retry rather than loading on", async () => {
  installScrollIntoView();
  handState(
    { [SYNC_FAMILY.MESSAGES.switch]: true },
    {
      syncApplied: [SYNC_FAMILY.MESSAGES.switch],
      [LIVE_READ.POOL_ROWS]: {
        [POOL_KIND.MESSAGE]: { [POOL_INDEX.CHAT]: { [MANAGER]: { failed: true } } },
      },
    },
  );

  pushedTranscripts(() => []);

  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  roots.push(root);
  const manager = { ...FAILED_BOOT, status: AGENT_STATUS.COMPLETED };

  await act(async () =>
    root.render(
      withQueryClient(
        createElement(ManagerChatTab, {
          agent: manager,
          control: agentsControl({ agents: [manager] }),
          shown: true,
        }),
      ),
    ),
  );
  await settle();

  const retry = [...container.querySelectorAll("button")].find((button) =>
    [button.textContent, button.getAttribute("aria-label")].includes(VERB.TRY_AGAIN),
  );

  assert.ok(retry !== undefined, container.innerHTML);

  const reread = vi.spyOn(fakeActPortCalls(), ACT_KIND.POOL_ROWS_RETRY);
  await act(async () => retry.click());
  await settle();

  assert.deepEqual(reread.mock.calls.at(-1)?.[0], {
    kind: POOL_KIND.MESSAGE,
    index: POOL_INDEX.CHAT,
    value: MANAGER,
  });
});

test("a Manager's chat switched on after the host opened its storage reads the chat as the host applied it", async () => {
  installScrollIntoView();
  handState(
    { [SYNC_FAMILY.MESSAGES.switch]: true },
    {
      syncApplied: [],
      [LIVE_READ.MANAGER_CHAT]: { [MANAGER]: { rows: { messages: [SAID] } } },
    },
  );
  pushedTranscripts(() => []);

  const manager: AgentSummary = { ...FAILED_BOOT, status: AGENT_STATUS.RUNNING };
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  roots.push(root);

  await act(async () =>
    root.render(
      withQueryClient(
        createElement(ManagerChatTab, {
          agent: manager,
          control: agentsControl({ agents: [manager] }),
          shown: true,
        }),
      ),
    ),
  );
  await settle();

  const text = container.textContent ?? "";
  assert.ok(text.includes(SAID.text), text);
});
