// @vitest-environment jsdom

import { MOTION_DELAY_MS } from "@repo/brand";
import { AGENT_KIND, AGENT_STATUS, type ListedAgent } from "@repo/features/agent-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { MANAGER_CHAT_AUTHOR, type ManagerChatLiveMessage } from "@repo/features/manager-chat-live";
import { IDLE_TASKS_VIEW, type ListedTasksView, TASKS_READ } from "@repo/features/tasks-view";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { Effect } from "effect";
import { act } from "react";
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { prefetchAgentPlaces } from "./desktop/pages-on-demand.js";
import { FAKE_ANSWER, fakeActs } from "./testing/app-bridge.js";
import { handState, signedInAs } from "./testing/app-state.js";
import { drawAppWindow, letAppWindowGo, settleWindow } from "./testing/app-window.js";
import { editorBundleLanded, installEditorLayout } from "./testing/composer.js";
import { testQueryClientNow } from "./testing/copy-feedback.js";
import { installScrollIntoView } from "./testing/scroll-into-view.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const ACME = {
  id: "workspace-acme",
  name: "Acme",
  slug: "acme",
  role: WORKSPACE_ROLE.MEMBER,
  github: null,
};

const MANAGER_NAME = "Release manager";

const MANAGER: ListedAgent = {
  id: "5e6f7a8b-9c0d-4e1f-8a2b-3c4d5e6f7a8b",
  taskId: null,
  workspaceId: ACME.id,
  repository: null,
  model: "anthropic/claude-opus-5.5",
  effort: "high",
  title: MANAGER_NAME,
  createdAt: 1_000,
  status: AGENT_STATUS.COMPLETED,
  turnId: null,
  kind: AGENT_KIND.MANAGER,
  startedBy: { userId: "user-reader", name: "Dana Reyes" },
};

const LISTED: ListedTasksView = {
  ...IDLE_TASKS_VIEW,
  listStatus: TASKS_READ.READY,
  listed: true,
  workspaces: [ACME],
  tasks: [],
  taskAgents: [MANAGER],
};

const MESSAGE: ManagerChatLiveMessage = {
  id: "chat-1",
  seq: 1,
  clientKey: "chat-1",
  authorKind: MANAGER_CHAT_AUTHOR.AGENT,
  authorUserId: null,
  authorName: MANAGER_NAME,
  text: "The release is out.",
  attachments: [],
  threadRoot: null,
  broadcast: false,
  turnId: null,
  lineId: null,
  createdAt: 7_000,
  editedAt: null,
};

beforeAll(() => Effect.runPromise(editorBundleLanded));

beforeAll(() => prefetchAgentPlaces());

beforeEach(() => {
  installScrollIntoView();
  installEditorLayout();
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
});

afterEach(() => {
  letAppWindowGo();
  testQueryClientNow().clear();
  delete document.documentElement.dataset.keyboard;
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

test("an agent named in the app window opens its hover card", async () => {
  fakeActs({
    act: () => Promise.resolve({ status: FAKE_ANSWER.REFUSED, reason: "Not here." }),
  });

  const { account } = signedInAs({
    id: "user-reader",
    email: "dana@example.com",
    name: "Dana Reyes",
  });

  handState(
    {},
    {
      account,
      tasks: LISTED,
      [LIVE_READ.MANAGER_CHAT]: { [MANAGER.id]: { rows: { messages: [MESSAGE] }, kept: true } },
    },
  );

  const visit = await drawAppWindow();
  await visit(`/${ACME.slug}/agent/${MANAGER.id}`);

  const named = document.querySelector<HTMLElement>("[data-actor-ref][data-kind='agent']");
  expect(named).not.toBeNull();
  expect(document.querySelector("[data-agent-card]")).toBeNull();

  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  document.documentElement.dataset.keyboard = "true";

  act(() => {
    named?.focus();
    vi.advanceTimersByTime(MOTION_DELAY_MS.CARD_OPEN);
  });
  await settleWindow();

  expect(document.querySelector("[data-agent-card]")?.textContent).toContain(MANAGER_NAME);
});
