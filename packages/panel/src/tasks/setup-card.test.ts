// @vitest-environment jsdom

import { AGENT_PART } from "@repo/features/agent-parts";
import {
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_MESSAGE_AUTHOR,
  INBOX_STATUS,
  INBOX_WIRE_VERSION,
  type InboxItem,
  type InboxSetupAsk,
  SETUP_CARD,
} from "@repo/features/inbox-wire";
import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import { setupItemAsked } from "@repo/features/setup-card-model";
import { IDLE_TASKS_VIEW } from "@repo/features/tasks-view";
import { SETUP_RESULT } from "@repo/features/tool-call-model";
import { WORKSPACE_SETUP_KEY } from "@repo/features/workspace-setup-wire";
import { WORKSPACE_ROLE, type WorkspaceRole } from "@repo/features/workspace-wire";
import { SETTINGS_VIEW, type SettingsLink } from "@repo/settings/settings-views";
import { REPLAY_PRIVATE } from "@repo/ui/session-replay-marks";
import { TOOL_PART_STATE } from "@repo/wire/ui-messages";
import { act, createElement, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { expect, onTestFinished, test } from "vitest";
import { OpenSettingsProvider } from "../open-settings.js";
import { fakeActPort, fakeActPortCalls } from "../testing/app-bridge.js";
import { handState } from "../testing/app-state.js";
import { settleQueries, withQueryClient } from "../testing/copy-feedback.js";
import { agentsControl } from "../testing/tasks-control.js";
import { SetupAskCard, SetupResultCards } from "./setup-card.js";
import { useTaskInbox } from "./use-task-inbox.js";

test.each([
  [WORKSPACE_SETUP_KEY.SENTRY_DISCONNECT, INTEGRATION_PROVIDER.SENTRY],
  [WORKSPACE_SETUP_KEY.REPOSITORY_PIN, INTEGRATION_PROVIDER.GITHUB],
  [WORKSPACE_SETUP_KEY.APP_REPOSITORY, INTEGRATION_PROVIDER.GITHUB],
  [WORKSPACE_SETUP_KEY.TOKEN_REPOSITORY, INTEGRATION_PROVIDER.GITHUB],
])("a %s card's Settings button opens the %s page", (key, sub) => {
  const opened: SettingsLink[] = [];
  handState({});
  fakeActPort(fakeActPortCalls());

  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  onTestFinished(() => act(() => root.unmount()));

  const part = {
    kind: AGENT_PART.TOOL,
    callId: "call",
    tool: "settings",
    state: TOOL_PART_STATE.OUTPUT_AVAILABLE,
    input: {},
    output: {
      setup: {
        kind: SETUP_RESULT.DONE,
        key,
        title: "acme/storefront",
        change: { from: "before", to: "after" },
      },
    },
    errorText: undefined,
  };

  act(() =>
    root.render(
      withQueryClient(
        createElement(
          OpenSettingsProvider,
          { value: (link: SettingsLink) => opened.push(link) },
          createElement(SetupResultCards, { parts: [part] }),
        ),
      ),
    ),
  );
  act(() => container.querySelector("button")?.click());

  expect(opened).toEqual([{ page: SETTINGS_VIEW.CONNECTED_ACCOUNTS, sub }]);
});

const READER = "user-grace";

const WORKSPACE_ID = "workspace-acme";

function cardItem(ask: Pick<InboxSetupAsk, "key" | "title" | "change">): InboxItem {
  return {
    id: "0f0a3c52-4d2b-4a57-9a0e-6d1a2b3c4d5e",
    agentId: "2185d442-8e33-44f1-8765-51e918ffa629",
    key: "a1b2c3d4",
    revision: 1,
    version: INBOX_WIRE_VERSION,
    title: ask.title,
    needsReply: false,
    status: INBOX_STATUS.OPEN,
    waitsOn: { userId: "user-ada", name: "Ada Lovelace" },
    postedAt: 1,
    updatedAt: 1,
    thread: [
      {
        id: "7a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d",
        author: INBOX_MESSAGE_AUTHOR.AGENT,
        text: ask.title,
        ask: {
          type: INBOX_ASK.SETUP,
          card: SETUP_CARD.CONFIRM,
          status: INBOX_ASK_STATUS.OPEN,
          ...ask,
        },
        createdAt: 1,
      },
    ],
  };
}

const REMOVE_VARIABLE = cardItem({
  key: WORKSPACE_SETUP_KEY.VARIABLE_DELETE,
  title: "API_URL",
  change: { from: "set", to: "deleted" },
});

const REMOVE_SERVER = cardItem({
  key: WORKSPACE_SETUP_KEY.MCP_SERVER_DELETE,
  title: "Docs",
  change: { from: "added", to: "deleted" },
});

async function drawnFor(role: WorkspaceRole, item: InboxItem) {
  handState(
    {},
    {
      tasks: {
        ...IDLE_TASKS_VIEW,
        workspaces: [{ id: WORKSPACE_ID, name: "Acme", role, github: null }],
      },
    },
  );

  const agents = agentsControl({ agents: [], me: READER });

  function Card(): ReactNode {
    const inbox = useTaskInbox({
      taskId: undefined,
      agentId: item.agentId,
      shown: false,
      waiting: false,
      readerId: READER,
      agents,
    });

    return createElement(SetupAskCard, {
      item,
      found: setupItemAsked(item),
      inbox,
      readerId: READER,
      workspaceId: WORKSPACE_ID,
    });
  }

  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  onTestFinished(() => act(() => root.unmount()));
  await act(async () => root.render(withQueryClient(createElement(Card))));
  await settleQueries();

  return {
    buttons: [...container.querySelectorAll("button")].map(
      (button) => button.getAttribute("aria-label") ?? button.textContent,
    ),
    waiting: container.querySelector(".ui-quiet-words"),
  };
}

test("a workspace admin acts on a workspace setup card a teammate was sent, and a member reads who it waits on", async () => {
  const admin = await drawnFor(WORKSPACE_ROLE.ADMIN, REMOVE_VARIABLE);

  expect(admin.buttons).toEqual(["Remove", "Open in Settings", "Not now"]);
  expect(admin.waiting).toBeNull();

  const member = await drawnFor(WORKSPACE_ROLE.MEMBER, REMOVE_VARIABLE);

  expect(member.buttons).toEqual(["Open in Settings"]);
  expect(member.waiting?.textContent).toBe("Waiting on a workspace admin");
});

test("a teammate's personal setup card names them, out of session replay, even to an admin", async () => {
  const { buttons, waiting } = await drawnFor(WORKSPACE_ROLE.ADMIN, REMOVE_SERVER);

  expect(buttons).toEqual(["Open in Settings"]);
  expect(waiting?.textContent).toBe("For Ada Lovelace");
  expect(waiting?.querySelector(`.${REPLAY_PRIVATE}`)?.textContent).toBe("Ada Lovelace");
});
