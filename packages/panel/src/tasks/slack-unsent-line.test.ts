// @vitest-environment jsdom

import { AGENT_KIND, AGENT_STATUS } from "@repo/features/agent-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import {
  MANAGER_CHAT_AUTHOR,
  type ManagerChatLiveMessage,
  SLACK_UNSENT,
} from "@repo/features/manager-chat-live";
import {
  SLACK_MANAGER_APP_FAILURE,
  SLACK_MANAGER_APP_ROW_STATE,
  type SlackManagerAppFailure,
  type SlackManagerAppRowState,
} from "@repo/features/slack-manager-app-wire";
import { ACT_KIND } from "@repo/host/acts";
import { taskListFollowing } from "@repo/host/task-list-following";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { PanelHostData } from "../host-data.js";
import { fakeActPort } from "../testing/app-bridge.js";
import { handState } from "../testing/app-state.js";
import { settleQueries, testQueryClientNow, withQueryClient } from "../testing/copy-feedback.js";
import { listedAgent } from "../testing/tasks-control.js";
import { SlackUnsentLine } from "./slack-unsent-line.js";

const MANAGER = listedAgent({
  id: "81e2a425-6d3f-4a07-92df-9eafb0c1d2e8",
  taskId: null,
  kind: AGENT_KIND.MANAGER,
  model: "anthropic/claude-opus-5.6",
  effort: "medium",
  title: "Release manager",
  createdAt: 1,
  status: AGENT_STATUS.COMPLETED,
  turnId: null,
});

const READER = "user-dana";

const BY_MANAGER: ManagerChatLiveMessage = {
  id: "00000001",
  seq: 1,
  clientKey: "key-00000001",
  authorKind: MANAGER_CHAT_AUTHOR.AGENT,
  authorUserId: null,
  authorName: "Release manager",
  text: "The release is out.",
  attachments: [],
  threadRoot: null,
  broadcast: false,
  turnId: null,
  lineId: null,
  createdAt: 1,
  editedAt: null,
  slackUnsent: SLACK_UNSENT.MANAGER,
};

const BY_READER: ManagerChatLiveMessage = {
  ...BY_MANAGER,
  authorKind: MANAGER_CHAT_AUTHOR.PERSON,
  authorUserId: READER,
  authorName: "Dana",
  slackUnsent: SLACK_UNSENT.MEMBER,
};

let root: Root | undefined;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
});

function mountLine(
  message: ManagerChatLiveMessage,
  {
    app,
    connected,
    saved = true,
    refused,
  }: {
    app: SlackManagerAppRowState;
    connected: boolean;
    saved?: boolean;
    refused?: SlackManagerAppFailure;
  },
) {
  const connect = vi.fn(() => Promise.resolve(undefined));
  const install = vi.fn(() => Promise.resolve(refused === undefined ? {} : { failure: refused }));

  const reads = {
    [ACT_KIND.SLACK_CONFIG_TOKEN_READ]: vi.fn(() => Promise.resolve({ saved })),
    [ACT_KIND.SLACK_MANAGER_APP_LIST]: vi.fn(() =>
      Promise.resolve({
        managers: [{ agentId: MANAGER.id, title: "Release manager", state: app }],
      }),
    ),
    [ACT_KIND.SLACK_MEMBER_TOKEN_READ]: vi.fn(() => Promise.resolve({ connected })),
  };

  fakeActPort({
    ...reads,
    [ACT_KIND.SLACK_MEMBER_TOKEN_CONNECT]: connect,
    [ACT_KIND.SLACK_MANAGER_APP_INSTALL_URL]: install,
    [ACT_KIND.SLACK_CONFIG_TOKEN_SAVE]: () => Promise.resolve({ saved: true }),
  });
  handState(
    {},
    {
      [LIVE_READ.WORKSPACE_INTEGRATIONS]: {
        [MANAGER.workspaceId]: {
          rows: {
            linear: { configured: false, organizations: [] },
            slack: { configured: true, team: { id: "T0ACME", name: "Acme" } },
            sentry: { configured: false, installations: [] },
          },
        },
      },
    },
  );

  const following = taskListFollowing();
  following.write(1, { tasks: [], taskAgents: [MANAGER] });

  const container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
  act(() =>
    root?.render(
      withQueryClient(
        createElement(PanelHostData, {
          client: testQueryClientNow(),
          taskList: following.collections,
          children: createElement(SlackUnsentLine, {
            message,
            manager: { agentId: MANAGER.id, name: "Release manager" },
            readerId: READER,
          }),
        }),
      ),
    ),
  );

  return { container, connect, install };
}

async function pressConnect(container: HTMLElement): Promise<void> {
  const button = await vi.waitFor(() => {
    const found = container.querySelector("button");
    expect(found?.textContent).toContain("Connect");

    return found;
  });

  await act(async () => button?.click());
}

async function type(field: HTMLInputElement | null, words: string): Promise<void> {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(field, words);
    field?.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

const { NONE, INSTALLED } = SLACK_MANAGER_APP_ROW_STATE;

test("Connect under a Manager's message installs its Slack app with no dialog", async () => {
  const { container, install } = mountLine(BY_MANAGER, { app: NONE, connected: true });

  await pressConnect(container);

  expect(container.textContent).toContain("Not sent to Slack");
  await vi.waitFor(() => expect(install).toHaveBeenCalledOnce());
  expect(document.querySelector("dialog, [role=dialog]")).toBeNull();
});

test("Connect asks for missing Slack tokens first, and installs only after them", async () => {
  const { container, install } = mountLine(BY_MANAGER, {
    app: NONE,
    connected: true,
    saved: false,
    refused: SLACK_MANAGER_APP_FAILURE.SLACK_UNANSWERED,
  });

  await settleQueries();
  await pressConnect(container);

  expect(document.querySelector("dialog, [role=dialog]")?.textContent).toContain("Access token");
  expect(install).not.toHaveBeenCalled();

  for (const field of document.querySelectorAll<HTMLInputElement>(
    "[role=dialog] input, dialog input",
  )) {
    await type(field, "xoxe-fixture");
  }

  const save = [...document.querySelectorAll("button")].find(
    (button) => button.textContent === "Save tokens",
  );

  await act(async () => save?.click());
  await vi.waitFor(() => expect(install).toHaveBeenCalledOnce());
  await vi.waitFor(() => expect(container.textContent).toContain("Slack didn't answer"));
  expect(document.querySelector("dialog[open], [role=dialog]")).toBeNull();
});

test("a name Slack refuses can be typed over in the dialog", async () => {
  const { container } = mountLine(BY_MANAGER, {
    app: NONE,
    connected: true,
    refused: SLACK_MANAGER_APP_FAILURE.NAME_REFUSED,
  });

  await pressConnect(container);

  const field = await vi.waitFor(() => {
    const found = document.querySelector<HTMLInputElement>("dialog input, [role=dialog] input");
    expect(found).not.toBeNull();

    return found;
  });

  await type(field, "Rel");

  expect(field?.isConnected).toBe(true);
  expect(field?.value).toBe("Rel");
});

test("a member's unsent reply opens Your Slack from its line", async () => {
  const { container, connect } = mountLine(BY_READER, { app: INSTALLED, connected: false });

  await pressConnect(container);

  expect(connect).toHaveBeenCalledOnce();
});

test.each([
  ["a Manager whose app is installed", BY_MANAGER, { app: INSTALLED, connected: false }],
  ["a member who connected since", BY_READER, { app: NONE, connected: true }],
  [
    "another member's reply",
    { ...BY_READER, authorUserId: "user-sam" },
    { app: NONE, connected: false },
  ],
])("no line stands under %s", async (_, message, standing) => {
  const { container } = mountLine(message, standing);

  await settleQueries();

  expect(container.textContent).toBe("");
});
