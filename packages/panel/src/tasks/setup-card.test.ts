// @vitest-environment jsdom

import { ACCOUNT_PROVIDER, ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { AGENT_PART } from "@repo/features/agent-parts";
import {
  CUSTOM_MCP_AUTH,
  CUSTOM_MCP_STATUS,
  type CustomMcpServersAnswer,
  type CustomMcpStatus,
} from "@repo/features/custom-mcp-wire";
import {
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_MESSAGE_AUTHOR,
  INBOX_REPLY,
  INBOX_STATUS,
  INBOX_WIRE_VERSION,
  type InboxItem,
  type InboxReplyKind,
  SETUP_CARD,
} from "@repo/features/inbox-wire";
import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import { setupItemAsked } from "@repo/features/setup-card-model";
import { SETUP_RESULT } from "@repo/features/tool-call-model";
import { WORKSPACE_SETUP_KEY } from "@repo/features/workspace-setup-wire";
import { ACT_KIND } from "@repo/host/acts";
import { SETTINGS_PAGE } from "@repo/settings";
import { SETTINGS_VIEW, type SettingsLink } from "@repo/settings/settings-views";
import { REPLAY_PRIVATE } from "@repo/ui/session-replay-marks";
import { TOOL_PART_STATE } from "@repo/wire/ui-messages";
import { act, createElement, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { expect, onTestFinished, test, vi } from "vitest";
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

const ASKED: InboxItem = {
  id: "0f0a3c52-4d2b-4a57-9a0e-6d1a2b3c4d5e",
  agentId: "2185d442-8e33-44f1-8765-51e918ffa629",
  key: "a1b2c3d4",
  revision: 1,
  version: INBOX_WIRE_VERSION,
  title: "API_URL",
  needsReply: false,
  status: INBOX_STATUS.OPEN,
  waitsOn: { userId: "user-ada", name: "Ada Lovelace" },
  postedAt: 1,
  updatedAt: 1,
  thread: [
    {
      id: "7a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d",
      author: INBOX_MESSAGE_AUTHOR.AGENT,
      text: "Delete API_URL?",
      ask: {
        type: INBOX_ASK.SETUP,
        card: SETUP_CARD.CONFIRM,
        key: WORKSPACE_SETUP_KEY.VARIABLE_DELETE,
        title: "API_URL",
        change: { from: "set", to: "deleted" },
        status: INBOX_ASK_STATUS.OPEN,
      },
      createdAt: 1,
    },
  ],
};

async function drawnFor(readerId: string) {
  handState({});
  const agents = agentsControl({ agents: [], me: readerId });

  function Card(): ReactNode {
    const inbox = useTaskInbox({
      taskId: undefined,
      agentId: ASKED.agentId,
      shown: false,
      waiting: false,
      readerId,
      agents,
    });

    return createElement(SetupAskCard, {
      item: ASKED,
      found: setupItemAsked(ASKED),
      inbox,
      readerId,
      workspaceId: undefined,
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
    label: container.querySelector(".ui-quiet-words"),
  };
}

test("an open setup card is pressed by its addressee, and names them to anyone else, out of session replay", async () => {
  const addressee = await drawnFor("user-ada");

  expect(addressee.buttons).toEqual(["Remove", "Open in Settings", "Not now"]);
  expect(addressee.label).toBeNull();

  const teammate = await drawnFor("user-grace");

  expect(teammate.buttons).toEqual(["Open in Settings"]);
  expect(teammate.label?.textContent).toBe("For Ada Lovelace");
  expect(teammate.label?.querySelector(`.${REPLAY_PRIVATE}`)?.textContent).toBe("Ada Lovelace");
});

const ADA = { userId: "user-ada", name: "Ada Lovelace" };
const PROPOSAL = { name: "tracker", url: "https://tracker.example.test/mcp" };
const ASK_WORKSPACE = "workspace-of-ask";
const ASK_ID = "7a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d";

function proposed(reply: InboxReplyKind | undefined): InboxItem {
  return {
    ...ASKED,
    title: "Add tracker",
    status: reply === undefined ? INBOX_STATUS.OPEN : INBOX_STATUS.ANSWERED,
    thread: [
      {
        id: ASK_ID,
        author: INBOX_MESSAGE_AUTHOR.AGENT,
        text: "Set up tracker.",
        ask: {
          type: INBOX_ASK.SETUP,
          card: SETUP_CARD.HAND_OFF,
          key: SETTINGS_PAGE.CONNECTED_ACCOUNTS,
          title: "Add tracker",
          subject: PROPOSAL.name,
          facts: [{ label: "Server", words: "https://tracker…" }],
          proposal: PROPOSAL,
          status: reply === undefined ? INBOX_ASK_STATUS.OPEN : INBOX_ASK_STATUS.ANSWERED,
        },
        createdAt: 1,
      },
      ...(reply === undefined
        ? []
        : [
            {
              id: "8b2e3d4c-5f6a-4b7c-9d8e-0f1a2b3c4d5e",
              author: INBOX_MESSAGE_AUTHOR.MEMBER,
              member: ADA,
              text: "",
              answers: { ask: ASK_ID, reply },
              createdAt: 2,
            },
          ]),
    ],
  };
}

function standing(status: CustomMcpStatus): CustomMcpServersAnswer["servers"] {
  return [{ ...PROPOSAL, auth: CUSTOM_MCP_AUTH.OAUTH, status, tools: 8, createdAt: 1 }];
}

async function drawnProposal({
  reply,
  servers = [],
  readerId = ADA.userId,
}: {
  reply?: InboxReplyKind | undefined;
  servers?: CustomMcpServersAnswer["servers"];
  readerId?: string;
}) {
  const read = vi.fn(() => Promise.resolve({ servers }));

  const add = vi.fn(() =>
    Promise.resolve({ added: true as const, servers: standing(CUSTOM_MCP_STATUS.SIGN_IN) }),
  );

  const signIn = vi.fn(() => Promise.resolve({ started: true as const }));

  fakeActPort({
    ...fakeActPortCalls(),
    [ACT_KIND.CUSTOM_MCP_SERVERS_READ]: read,
    [ACT_KIND.CUSTOM_MCP_SERVERS_ADD]: add,
    [ACT_KIND.CUSTOM_MCP_SERVERS_SIGN_IN]: signIn,
  });
  handState(
    {},
    {
      account: {
        status: ACCOUNT_STATUS.SIGNED_IN,
        id: readerId,
        email: "reader@example.com",
        name: "Reader",
        provider: ACCOUNT_PROVIDER.GITHUB,
      },
    },
  );

  const item = proposed(reply);
  const agents = agentsControl({ agents: [], me: readerId });

  function Card(): ReactNode {
    const inbox = useTaskInbox({
      taskId: undefined,
      agentId: item.agentId,
      shown: false,
      waiting: false,
      readerId,
      agents,
    });

    return createElement(SetupAskCard, {
      item,
      found: setupItemAsked(item),
      inbox,
      readerId,
      workspaceId: ASK_WORKSPACE,
    });
  }

  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  onTestFinished(() => {
    act(() => root.unmount());
    container.remove();
  });
  const openSettings = vi.fn();
  await act(async () =>
    root.render(
      withQueryClient(
        createElement(OpenSettingsProvider, { value: openSettings }, createElement(Card)),
      ),
    ),
  );
  await settleQueries();

  const press = async (label: string) => {
    const button = [...document.querySelectorAll("button")].find((each) =>
      (each.getAttribute("aria-label") ?? each.textContent).trim().startsWith(label),
    );

    if (button === undefined) throw new Error(`No ${label} button`);
    act(() => button.click());
    await settleQueries();
  };

  const labels = () =>
    [...container.querySelectorAll("button")].map(
      (button) => button.getAttribute("aria-label") ?? button.textContent,
    );

  return { container, labels, read, add, signIn, openSettings, press };
}

test("a proposed MCP server opens the form filled in with its whole address, and is added to the ask's workspace only on Save", async () => {
  const { container, labels, read, add, signIn, press } = await drawnProposal({});

  expect(labels()).toEqual(["Set up", "Open in Settings", "Not now"]);
  expect(container.textContent).toContain(PROPOSAL.url);
  await press("Set up");

  const fields = [...document.querySelectorAll<HTMLInputElement>("[role=dialog] input")];

  expect(fields.map((field) => field.value)).toEqual(
    expect.arrayContaining(Object.values(PROPOSAL)),
  );
  expect(add).not.toHaveBeenCalled();
  await press("Save");

  expect(read).toHaveBeenCalledWith({ workspaceId: ASK_WORKSPACE }, undefined);
  expect(add).toHaveBeenCalledExactlyOnceWith(
    { ...PROPOSAL, auth: CUSTOM_MCP_AUTH.OAUTH, workspaceId: ASK_WORKSPACE },
    undefined,
  );
  expect(signIn).not.toHaveBeenCalled();
  expect(labels()).toEqual(["Sign in", "Open in Settings", "Not now"]);
});

test.each([
  { status: CUSTOM_MCP_STATUS.SIGN_IN, words: "Waiting for you to sign in" },
  { status: CUSTOM_MCP_STATUS.EXPIRED, words: "Sign-in expired" },
])("an added server at $status signs in only when pressed", async ({ status, words }) => {
  const { container, signIn, press } = await drawnProposal({
    reply: INBOX_REPLY.DONE,
    servers: standing(status),
  });

  expect(container.textContent).toContain(words);
  expect(signIn).not.toHaveBeenCalled();
  await press("Sign in");
  expect(signIn).toHaveBeenCalledExactlyOnceWith(
    { name: PROPOSAL.name, workspaceId: ASK_WORKSPACE },
    undefined,
  );
});

test.each([
  {
    name: "a connected server counts its tools",
    reply: INBOX_REPLY.DONE,
    servers: standing(CUSTOM_MCP_STATUS.CONNECTED),
    words: ["tracker connected", "8 tools"],
    buttons: ["Open in Settings"],
  },
  {
    name: "a dismissed proposal can still be set up",
    reply: INBOX_REPLY.DECLINED,
    servers: [],
    words: ["Not now: tracker", "You dismissed this. Set it up anytime."],
    buttons: ["Set up", "Open in Settings"],
  },
  {
    name: "an answered proposal whose server is not there offers setup again",
    reply: INBOX_REPLY.DONE,
    servers: [],
    words: ["Add tracker", PROPOSAL.url],
    buttons: ["Set up", "Open in Settings"],
  },
  ...[CUSTOM_MCP_STATUS.CONNECTED, CUSTOM_MCP_STATUS.SIGN_IN].map((status) => ({
    name: `a ${status} server of that name at another host is not the proposed one`,
    reply: undefined,
    servers: standing(status).map((each) => ({ ...each, url: "https://other.example.test/mcp" })),
    words: ["Add tracker", PROPOSAL.url],
    buttons: ["Set up", "Open in Settings", "Not now"],
  })),
])("$name", async ({ reply, servers, words, buttons }) => {
  const { container, labels } = await drawnProposal({ reply, servers });

  for (const each of words) expect(container.textContent).toContain(each);
  expect(labels()).toEqual(buttons);
});

test("a teammate's proposal never reads or offers the reader's own server of that name", async () => {
  const { container, labels, read, openSettings, press } = await drawnProposal({
    servers: standing(CUSTOM_MCP_STATUS.SIGN_IN),
    readerId: "user-grace",
  });

  expect(container.textContent).toContain("For Ada Lovelace");
  expect(labels()).not.toContain("Sign in");
  expect(labels()).not.toContain("Set up");
  expect(read).not.toHaveBeenCalled();
  await press("Open in Settings");
  expect(openSettings).toHaveBeenCalledExactlyOnceWith({
    page: SETTINGS_VIEW.CONNECTED_ACCOUNTS,
    workspaceId: ASK_WORKSPACE,
  });
});
