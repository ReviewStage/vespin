// @vitest-environment jsdom

import { ACCOUNT_PROVIDER, ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { INBOX_SCOPE_KIND } from "@repo/features/agent-view";
import {
  AGENT_ATTACHMENT_TYPE,
  AGENT_KIND,
  AGENT_STATUS,
  type ListedAgent,
} from "@repo/features/agent-wire";
import {
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_FIELD,
  INBOX_MESSAGE_AUTHOR,
  INBOX_REPLY,
  INBOX_STATUS,
  INBOX_WIRE_VERSION,
  type InboxItem,
} from "@repo/features/inbox-wire";
import { LINK_DESTINATION, type ReadLink } from "@repo/features/link-grammar";
import { LIVE_READ } from "@repo/features/live-wire";
import { SENT_PLACE, type SentRow } from "@repo/features/sent-wire";
import { IDLE_TASKS_VIEW } from "@repo/features/tasks-view";
import {
  WORKSPACE_ROLE,
  type Workspace,
  type WorkspaceMember,
} from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { taskListFollowing } from "@repo/host/task-list-following";
import { act, createElement, useLayoutEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test } from "vitest";
import {
  DRAFT_PLACE,
  type Draft,
  type DraftPlace,
  EMPTY_DRAFT,
  useDraftsOwner,
  useDraftWriter,
} from "../composer-drafts.js";
import { SHELL_ROOM } from "../shell-room.js";
import { TaskListCollectionsProvider } from "../task-list-collections.js";
import { OpenLinkProvider } from "../tasks/use-open-link.js";
import { type AnyAct, fakeActPort, fakeActPortCalls } from "../testing/app-bridge.js";
import { handState, writeExperiments } from "../testing/app-state.js";
import { settleQueries, withQueryClient } from "../testing/copy-feedback.js";
import { installScrollIntoView } from "../testing/scroll-into-view.js";
import { tasksControl } from "../testing/tasks-control.js";
import { forgetToasts } from "../toast.js";
import { DraftsPage } from "./drafts-place.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const WORKSPACE_ID = "workspace-acme";
const READER_ID = "user-dean";
const READER_IMAGE = "https://cdn.example.com/dean.png";
const MANAGER_ID = "81e2a425-6d3f-4a07-92df-9eafb0c1d2e8";
const WORKER_ID = "8c1a6a4f-3d2e-4d8b-8b66-6f4c7a2e3b21";
const TASK_ID = "7b0f5f3e-2c1d-4c7a-9a55-5e3b6f1d2a10";
const CHAT_ROOT_ID = "11111111";
const ASK_MESSAGE_ID = "22222222";
const FORM_MESSAGE_ID = "33333333";
const DECIDE_MESSAGE_ID = "44444444";

const WORKSPACE: Workspace = {
  id: WORKSPACE_ID,
  slug: "acme",
  name: "Acme",
  role: WORKSPACE_ROLE.ADMIN,
  github: null,
  memberCount: 1,
};

const MEMBER: WorkspaceMember = {
  userId: READER_ID,
  email: "dean@example.com",
  name: "Dean Stratakos",
  role: WORKSPACE_ROLE.ADMIN,
  pictureUrl: READER_IMAGE,
};

const MANAGER: ListedAgent = {
  id: MANAGER_ID,
  taskId: null,
  workspaceId: WORKSPACE_ID,
  repository: null,
  model: "anthropic/claude-opus-5.5",
  effort: "high",
  title: "Bug Fixer",
  createdAt: 1,
  status: AGENT_STATUS.COMPLETED,
  turnId: null,
  kind: AGENT_KIND.MANAGER,
};

const WORKER: ListedAgent = {
  id: WORKER_ID,
  taskId: TASK_ID,
  workspaceId: WORKSPACE_ID,
  repository: null,
  model: "anthropic/claude-opus-5.5",
  effort: "high",
  title: "Worker",
  createdAt: 2,
  status: AGENT_STATUS.COMPLETED,
  turnId: null,
};

const MANAGER_ASK_ITEM: InboxItem = {
  version: INBOX_WIRE_VERSION,
  id: "item-manager-ask",
  agentId: MANAGER_ID,
  key: ASK_MESSAGE_ID,
  title: "Fix drafts bugs",
  status: INBOX_STATUS.OPEN,
  revision: 1,
  postedAt: 10,
  updatedAt: 10,
  needsReply: true,
  unread: false,
  waitsOn: { userId: READER_ID, name: MEMBER.name },
  thread: [
    {
      id: "msg-ask-1",
      author: INBOX_MESSAGE_AUTHOR.AGENT,
      text: "How should we proceed?",
      createdAt: 10,
      ask: { type: INBOX_ASK.ANSWER, status: INBOX_ASK_STATUS.OPEN },
    },
  ],
};

const MANAGER_DECIDE_ITEM: InboxItem = {
  version: INBOX_WIRE_VERSION,
  id: "item-manager-decide",
  agentId: MANAGER_ID,
  key: DECIDE_MESSAGE_ID,
  title: "Pick a release window",
  status: INBOX_STATUS.OPEN,
  revision: 2,
  postedAt: 11,
  updatedAt: 11,
  needsReply: true,
  unread: false,
  waitsOn: { userId: READER_ID, name: MEMBER.name },
  thread: [
    {
      id: "msg-decide-1",
      author: INBOX_MESSAGE_AUTHOR.AGENT,
      text: "Which window?",
      createdAt: 11,
      ask: {
        type: INBOX_ASK.DECIDE,
        status: INBOX_ASK_STATUS.OPEN,
        options: [{ label: "Ship tonight" }, { label: "Wait for Monday" }],
      },
    },
  ],
};

const MANAGER_FORM_ITEM: InboxItem = {
  version: INBOX_WIRE_VERSION,
  id: "item-manager-form",
  agentId: MANAGER_ID,
  key: FORM_MESSAGE_ID,
  title: "Release details",
  status: INBOX_STATUS.OPEN,
  revision: 3,
  postedAt: 12,
  updatedAt: 12,
  needsReply: true,
  unread: false,
  waitsOn: { userId: READER_ID, name: MEMBER.name },
  thread: [
    {
      id: "msg-form-1",
      author: INBOX_MESSAGE_AUTHOR.AGENT,
      text: "Fill in both fields.",
      createdAt: 12,
      ask: {
        type: INBOX_ASK.ANSWER,
        status: INBOX_ASK_STATUS.OPEN,
        fields: [
          { type: INBOX_FIELD.TEXT, label: "Version", required: true },
          { type: INBOX_FIELD.TEXT, label: "Notes", required: true },
        ],
      },
    },
  ],
};

const WORKER_INBOX_ITEM: InboxItem = {
  version: INBOX_WIRE_VERSION,
  id: "item-worker-ask",
  agentId: WORKER_ID,
  key: "worker-key",
  title: "Worker question",
  status: INBOX_STATUS.OPEN,
  revision: 1,
  postedAt: 13,
  updatedAt: 13,
  needsReply: true,
  unread: false,
  waitsOn: { userId: READER_ID, name: MEMBER.name },
  thread: [
    {
      id: "msg-worker-1",
      author: INBOX_MESSAGE_AUTHOR.AGENT,
      text: "Need input",
      createdAt: 13,
      ask: { type: INBOX_ASK.ANSWER, status: INBOX_ASK_STATUS.OPEN },
    },
  ],
};

const WORKER_DECIDE_ITEM: InboxItem = {
  version: INBOX_WIRE_VERSION,
  id: "item-worker-decide",
  agentId: WORKER_ID,
  key: "worker-decide-key",
  title: "Choose retry strategy",
  status: INBOX_STATUS.OPEN,
  revision: 1,
  postedAt: 14,
  updatedAt: 14,
  needsReply: true,
  unread: false,
  waitsOn: { userId: READER_ID, name: MEMBER.name },
  thread: [
    {
      id: "msg-worker-decide-1",
      author: INBOX_MESSAGE_AUTHOR.AGENT,
      text: "Which backoff should we use?",
      createdAt: 14,
      ask: {
        type: INBOX_ASK.DECIDE,
        status: INBOX_ASK_STATUS.OPEN,
        options: [{ label: "Exponential" }, { label: "Linear" }],
      },
    },
  ],
};

const CLOSED_DECIDE_ITEM: InboxItem = {
  ...MANAGER_DECIDE_ITEM,
  id: "item-closed-decide",
  key: "55555555",
  status: INBOX_STATUS.CLOSED,
  needsReply: false,
};

const roots: Root[] = [];

beforeEach(() => {
  installScrollIntoView();
  window.localStorage.clear();
  forgetToasts();
});

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
  window.localStorage.clear();
  forgetToasts();
});

function SeedDrafts({
  entries,
  children,
}: {
  entries: readonly { readonly place: DraftPlace; readonly draft: Partial<Draft> }[];
  children: React.ReactNode;
}): React.JSX.Element {
  useDraftsOwner({ id: READER_ID, email: MEMBER.email });
  const writer = useDraftWriter();

  useLayoutEffect(() => {
    writer.drop(() => true);

    for (const entry of entries) {
      writer.update(entry.place, () => ({ ...EMPTY_DRAFT, ...entry.draft }));
    }
  }, [entries, writer]);

  return createElement("div", null, children);
}

async function mountDrafts(
  entries: readonly { readonly place: DraftPlace; readonly draft: Partial<Draft> }[],
  options: {
    readonly sentList?: () => Promise<{ readonly messages: readonly SentRow[] }>;
  } = {},
) {
  const acts: AnyAct[] = [];
  const openedLinks: ReadLink[] = [];
  const openedAgents: string[] = [];

  const revealedMessages: {
    readonly place: Parameters<ReturnType<typeof tasksControl>["onRevealMessage"]>[0];
    readonly thread: boolean | undefined;
  }[] = [];

  const patch = {
    account: {
      status: ACCOUNT_STATUS.SIGNED_IN,
      id: READER_ID,
      email: MEMBER.email,
      name: MEMBER.name,
      provider: ACCOUNT_PROVIDER.GOOGLE,
    },
    tasks: {
      ...IDLE_TASKS_VIEW,
      workspaces: [WORKSPACE],
      agents: [MANAGER, WORKER],
    },
    [LIVE_READ.WORKSPACE_MEMBERS]: {
      [WORKSPACE_ID]: {
        rows: { members: [MEMBER], former: [] },
      },
    },
    [LIVE_READ.INBOX_ITEMS]: {
      rows: {
        [INBOX_SCOPE_KIND.TASK]: { [TASK_ID]: [WORKER_INBOX_ITEM, WORKER_DECIDE_ITEM] },
        agents: {
          [MANAGER_ID]: [
            MANAGER_ASK_ITEM,
            MANAGER_DECIDE_ITEM,
            MANAGER_FORM_ITEM,
            CLOSED_DECIDE_ITEM,
          ],
        },
      },
    },
  };

  handState({}, patch);
  writeExperiments({}, patch);

  fakeActPort({
    ...fakeActPortCalls(),
    [ACT_KIND.AGENTS_INBOX_MESSAGE]: (payload) => {
      acts.push({ kind: ACT_KIND.AGENTS_INBOX_MESSAGE, payload });

      return Promise.resolve({ item: MANAGER_ASK_ITEM });
    },
    [ACT_KIND.AGENTS_CHAT_SEND]: (payload) => {
      acts.push({ kind: ACT_KIND.AGENTS_CHAT_SEND, payload });

      return Promise.resolve({ agent: MANAGER, messageId: "55555555" });
    },
    [ACT_KIND.AGENTS_MESSAGE]: (payload) => {
      acts.push({ kind: ACT_KIND.AGENTS_MESSAGE, payload });

      return Promise.resolve({ agent: WORKER });
    },
    ...(options.sentList === undefined ? undefined : { [ACT_KIND.SENT_LIST]: options.sentList }),
  });

  const tasks = tasksControl({
    workspace: WORKSPACE,
    me: READER_ID,
    agentView: {
      agentId: undefined,
      onOpen: (agentId) => {
        openedAgents.push(agentId);
      },
    },
    onRevealMessage: (place, thread) => {
      revealedMessages.push({ place, thread });
    },
  });

  const following = taskListFollowing();
  following.write(1, {
    tasks: [],
    taskAgents: [MANAGER, WORKER],
  });

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);

  await act(async () => {
    root.render(
      withQueryClient(
        createElement(TaskListCollectionsProvider, {
          collections: following.collections,
          children: createElement(
            OpenLinkProvider,
            { value: (link) => openedLinks.push(link) },
            createElement(SeedDrafts, {
              entries,
              children: createElement(DraftsPage, {
                tasks,
                room: SHELL_ROOM.WIDE,
                phoneStart: null,
              }),
            }),
          ),
        }),
      ),
    );
    await settleQueries();
    await new Promise((resolve) => setTimeout(resolve, 40));
  });

  await act(async () => {
    for (const message of container.querySelectorAll<HTMLElement>(".ui-channel-message")) {
      message.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    }

    await new Promise((resolve) => setTimeout(resolve, 80));
  });

  return { container, acts, openedLinks, openedAgents, revealedMessages };
}

function buttonByLabel(root: HTMLElement, label: string): HTMLButtonElement {
  const found = [...root.querySelectorAll<HTMLButtonElement>("button")].find(
    (button) => button.getAttribute("aria-label") === label || button.textContent?.trim() === label,
  );

  if (found === undefined) throw new Error(`Button not found: ${label}`);

  return found;
}

test("DraftsPage renders the signed-in member's profile photo from MemberDirectory", async () => {
  const { container } = await mountDrafts([
    {
      place: {
        kind: DRAFT_PLACE.INBOX,
        taskId: null,
        agentId: MANAGER_ID,
        itemId: MANAGER_ASK_ITEM.id,
      },
      draft: { text: "Make a new agent for this" },
    },
  ]);

  const avatar = container.querySelector<HTMLImageElement>(`img[src="${READER_IMAGE}"]`);
  expect(avatar).not.toBeNull();
});

test("Edit on a Manager reply draft opens that Manager's page with the thread pane open", async () => {
  const { container, openedLinks, openedAgents, revealedMessages } = await mountDrafts([
    {
      place: {
        kind: DRAFT_PLACE.INBOX,
        taskId: null,
        agentId: MANAGER_ID,
        itemId: MANAGER_ASK_ITEM.id,
      },
      draft: { text: "Make a new agent for this" },
    },
  ]);

  act(() => buttonByLabel(container, "Edit").click());

  expect(openedAgents).toEqual([MANAGER_ID]);
  expect(revealedMessages).toEqual([
    {
      place: { kind: LINK_DESTINATION.MESSAGE, agentId: MANAGER_ID, messageId: ASK_MESSAGE_ID },
      thread: true,
    },
  ]);
  expect(openedLinks).toEqual([]);
});

test("Edit on a non-Manager inbox draft still opens the inbox item", async () => {
  const { container, openedLinks, openedAgents } = await mountDrafts([
    {
      place: {
        kind: DRAFT_PLACE.INBOX,
        taskId: TASK_ID,
        agentId: WORKER_ID,
        itemId: WORKER_INBOX_ITEM.id,
      },
      draft: { text: "Reply to worker" },
    },
  ]);

  act(() => buttonByLabel(container, "Edit").click());

  expect(openedAgents).toEqual([]);
  expect(openedLinks).toHaveLength(1);
  expect(openedLinks[0]?.place).toEqual({
    kind: LINK_DESTINATION.INBOX_ITEM,
    taskId: TASK_ID,
    itemId: WORKER_INBOX_ITEM.id,
  });
});

test("clicking the draft row itself runs the same Edit action without catching nested controls", async () => {
  const { container, openedLinks, openedAgents, revealedMessages } = await mountDrafts([
    {
      place: { kind: DRAFT_PLACE.AGENT, taskId: null, agentId: MANAGER_ID, thread: CHAT_ROOT_ID },
      draft: { text: "Follow up in thread" },
    },
  ]);

  const draftWords = [...container.querySelectorAll<HTMLElement>("p")].find(
    (paragraph) => paragraph.textContent === "Follow up in thread",
  );

  expect(draftWords).toBeDefined();
  act(() => draftWords?.click());

  expect(openedAgents).toEqual([MANAGER_ID]);
  expect(revealedMessages).toEqual([
    {
      place: { kind: LINK_DESTINATION.MESSAGE, agentId: MANAGER_ID, messageId: CHAT_ROOT_ID },
      thread: true,
    },
  ]);

  act(() => buttonByLabel(container, "Bug Fixer").click());
  expect(openedAgents).toHaveLength(1);
  expect(openedLinks).toHaveLength(1);
  expect(openedLinks[0]?.place).toEqual({ kind: LINK_DESTINATION.AGENT, agentId: MANAGER_ID });
});

test("Send on a plain-text Manager reply draft sends immediately with ask answers", async () => {
  const { container, acts, openedAgents } = await mountDrafts([
    {
      place: {
        kind: DRAFT_PLACE.INBOX,
        taskId: null,
        agentId: MANAGER_ID,
        itemId: MANAGER_ASK_ITEM.id,
      },
      draft: { text: "Make a new agent for this", revision: 1 },
    },
  ]);

  await act(async () => {
    buttonByLabel(container, "Send message").click();
  });

  expect(openedAgents).toEqual([]);
  expect(acts).toHaveLength(1);
  expect(acts[0]?.kind).toBe(ACT_KIND.AGENTS_INBOX_MESSAGE);

  if (acts[0]?.kind === ACT_KIND.AGENTS_INBOX_MESSAGE) {
    expect(acts[0].payload.itemId).toBe(MANAGER_ASK_ITEM.id);
    expect(acts[0].payload.text).toBe("Make a new agent for this");
    expect(acts[0].payload.answers).toEqual({
      ask: "msg-ask-1",
      reply: INBOX_REPLY.ANSWERED,
    });
  }
});

test("Send on a complete staged ask answer (holdsPicks) sends immediately", async () => {
  const { container, acts, openedAgents } = await mountDrafts([
    {
      place: {
        kind: DRAFT_PLACE.INBOX,
        taskId: null,
        agentId: MANAGER_ID,
        itemId: MANAGER_DECIDE_ITEM.id,
      },
      draft: { text: "", choices: ["Ship tonight"], revision: 2 },
    },
  ]);

  await act(async () => {
    buttonByLabel(container, "Send message").click();
  });

  expect(openedAgents).toEqual([]);
  expect(acts).toHaveLength(1);
  expect(acts[0]?.kind).toBe(ACT_KIND.AGENTS_INBOX_MESSAGE);

  if (acts[0]?.kind === ACT_KIND.AGENTS_INBOX_MESSAGE) {
    expect(acts[0].payload.itemId).toBe(MANAGER_DECIDE_ITEM.id);
    expect(acts[0].payload.answers).toEqual({
      ask: "msg-decide-1",
      reply: INBOX_REPLY.CHOSE,
      choices: ["Ship tonight"],
    });
  }
});

test("Send on a draft with attachments sends immediately", async () => {
  const attachment = {
    name: "notes.txt",
    mediaType: AGENT_ATTACHMENT_TYPE.TEXT,
    data: "aGVsbG8=",
  } as const;

  const { container, acts, openedAgents } = await mountDrafts([
    {
      place: { kind: DRAFT_PLACE.AGENT, taskId: null, agentId: MANAGER_ID, thread: CHAT_ROOT_ID },
      draft: { text: "See attached", attachments: [attachment] },
    },
  ]);

  await act(async () => {
    buttonByLabel(container, "Send message").click();
  });

  expect(openedAgents).toEqual([]);
  expect(acts).toHaveLength(1);
  expect(acts[0]?.kind).toBe(ACT_KIND.AGENTS_CHAT_SEND);

  if (acts[0]?.kind === ACT_KIND.AGENTS_CHAT_SEND) {
    expect(acts[0].payload.agentId).toBe(MANAGER_ID);
    expect(acts[0].payload.threadRoot).toBe(CHAT_ROOT_ID);
    expect(acts[0].payload.text).toBe("See attached");
    expect(acts[0].payload.attachments).toEqual([attachment]);
  }
});

test("Send on an incomplete required ask form falls back to opening the draft", async () => {
  const { container, acts, openedAgents, revealedMessages } = await mountDrafts([
    {
      place: {
        kind: DRAFT_PLACE.INBOX,
        taskId: null,
        agentId: MANAGER_ID,
        itemId: MANAGER_FORM_ITEM.id,
      },
      draft: {
        text: "",
        values: [{ label: "Version", value: "   " }],
        revision: 3,
      },
    },
  ]);

  await act(async () => {
    buttonByLabel(container, "Send message").click();
  });

  expect(acts).toEqual([]);
  expect(openedAgents).toEqual([MANAGER_ID]);
  expect(revealedMessages).toEqual([
    {
      place: { kind: LINK_DESTINATION.MESSAGE, agentId: MANAGER_ID, messageId: FORM_MESSAGE_ID },
      thread: true,
    },
  ]);
});

test("draft with staged ask picks or attachments renders them and hides empty drafts", async () => {
  const attachment = {
    name: "notes.txt",
    mediaType: AGENT_ATTACHMENT_TYPE.TEXT,
    data: "aGVsbG8=",
  } as const;

  const { container } = await mountDrafts([
    {
      place: {
        kind: DRAFT_PLACE.INBOX,
        taskId: null,
        agentId: MANAGER_ID,
        itemId: MANAGER_DECIDE_ITEM.id,
      },
      draft: { text: "", choices: ["Ship tonight"], revision: 2 },
    },
    {
      place: { kind: DRAFT_PLACE.AGENT, taskId: null, agentId: MANAGER_ID, thread: CHAT_ROOT_ID },
      draft: { text: "", attachments: [attachment] },
    },
    {
      place: { kind: DRAFT_PLACE.AGENT, taskId: TASK_ID, agentId: WORKER_ID },
      draft: { text: "   " },
    },
  ]);

  expect(container.querySelectorAll(".ui-feed-card")).toHaveLength(2);
  expect(container.textContent).toContain("Ship tonight");
  expect(container.textContent).toContain("notes.txt");
});

test("DraftCard shows the real inbox item title and renders markdown instead of raw text", async () => {
  const { container } = await mountDrafts([
    {
      place: {
        kind: DRAFT_PLACE.INBOX,
        taskId: null,
        agentId: MANAGER_ID,
        itemId: MANAGER_ASK_ITEM.id,
      },
      draft: { text: "Ship **0.25.0** tonight" },
    },
  ]);

  expect(container.textContent).toContain(MANAGER_ASK_ITEM.title);
  expect(container.querySelector("strong")?.textContent).toBe("0.25.0");
});

test("SentCard renders markdown and clicking a non-threaded sent card opens it", async () => {
  const sentRow: SentRow = {
    id: "sent-1",
    place: SENT_PLACE.TRANSCRIPT,
    agentId: WORKER_ID,
    agentTitle: "Worker",
    taskId: TASK_ID,
    taskName: null,
    threadRoot: null,
    chatId: null,
    itemId: null,
    itemTitle: null,
    text: "Deployed **v0.25.0** cleanly",
    sentAt: 1_700_000_000_000,
  };

  const { container, openedLinks } = await mountDrafts([], {
    sentList: () => Promise.resolve({ messages: [sentRow] }),
  });

  await act(async () => {
    buttonByLabel(container, "Sent").click();
    await settleQueries();
    await new Promise((resolve) => setTimeout(resolve, 40));
  });

  const bold = container.querySelector("strong");
  expect(bold?.textContent).toBe("v0.25.0");

  act(() => bold?.click());
  expect(openedLinks).toHaveLength(1);
  expect(openedLinks[0]?.place).toEqual({
    kind: LINK_DESTINATION.MESSAGE,
    taskId: TASK_ID,
    agentId: WORKER_ID,
    messageId: "sent-1",
  });
});

test("Sent tab shows a FeedCard/ChannelMessage loading skeleton while reading", async () => {
  const { container } = await mountDrafts([], {
    sentList: () => new Promise(() => {}),
  });

  await act(async () => {
    buttonByLabel(container, "Sent").click();
  });

  expect(container.querySelector(".ui-collection-page-skeleton")).toBeNull();
  expect(container.querySelector(".ui-feed-card")).not.toBeNull();
  expect(container.querySelector(".ui-channel-message")).not.toBeNull();
});

test("staged picks fallback without a loaded inbox item renders cleanly without a leading middot", async () => {
  const { container } = await mountDrafts([
    {
      place: {
        kind: DRAFT_PLACE.INBOX,
        taskId: null,
        agentId: MANAGER_ID,
        itemId: "unloaded-item-id",
      },
      draft: { text: "", choices: ["Ship tonight"], revision: 1 },
    },
  ]);

  const words = container.querySelector(".ui-channel-message-words");
  expect(words?.textContent).toBe("Ship tonight");
});

test("interactive AskControls render inline for DRAFT_PLACE.INBOX asks, omit duplicate HeldControls, update picks without onEdit, and send updated picks", async () => {
  const { container, acts, openedAgents, revealedMessages, openedLinks } = await mountDrafts([
    {
      place: {
        kind: DRAFT_PLACE.INBOX,
        taskId: null,
        agentId: MANAGER_ID,
        itemId: MANAGER_DECIDE_ITEM.id,
      },
      draft: { text: "", choices: ["Ship tonight"], revision: 2 },
    },
  ]);

  expect(container.querySelectorAll("[data-inbox-draft-ask]")).toHaveLength(1);
  expect(container.textContent).toContain("Which window?");

  const shipButtons = [...container.querySelectorAll<HTMLButtonElement>("button")].filter(
    (button) => button.textContent?.trim() === "Ship tonight",
  );

  expect(shipButtons).toHaveLength(1);
  expect(shipButtons[0]?.getAttribute("aria-pressed")).toBe("true");

  act(() => buttonByLabel(container, "Wait for Monday").click());

  expect(openedAgents).toEqual([]);
  expect(revealedMessages).toEqual([]);
  expect(openedLinks).toEqual([]);
  expect(buttonByLabel(container, "Wait for Monday").getAttribute("aria-pressed")).toBe("true");

  await act(async () => {
    buttonByLabel(container, "Send message").click();
  });

  expect(acts).toHaveLength(1);
  expect(acts[0]?.kind).toBe(ACT_KIND.AGENTS_INBOX_MESSAGE);

  if (acts[0]?.kind === ACT_KIND.AGENTS_INBOX_MESSAGE) {
    expect(acts[0].payload.itemId).toBe(MANAGER_DECIDE_ITEM.id);
    expect(acts[0].payload.answers).toEqual({
      ask: "msg-decide-1",
      reply: INBOX_REPLY.CHOSE,
      choices: ["Wait for Monday"],
    });
  }
});

test("text-only draft on an open ask renders interactive AskControls inline", async () => {
  const { container, openedAgents } = await mountDrafts([
    {
      place: {
        kind: DRAFT_PLACE.INBOX,
        taskId: null,
        agentId: MANAGER_ID,
        itemId: MANAGER_DECIDE_ITEM.id,
      },
      draft: { text: "Either works for me" },
    },
  ]);

  expect(container.querySelectorAll("[data-inbox-draft-ask]")).toHaveLength(1);
  expect(container.textContent).toContain("Which window?");
  expect(container.textContent).toContain("Either works for me");

  act(() => buttonByLabel(container, "Ship tonight").click());

  expect(openedAgents).toEqual([]);
  expect(buttonByLabel(container, "Ship tonight").getAttribute("aria-pressed")).toBe("true");
});

test("Manager DRAFT_PLACE.AGENT thread draft matched to an open ask renders interactive AskControls and sends ask answers", async () => {
  const { container, acts, openedAgents, revealedMessages } = await mountDrafts([
    {
      place: {
        kind: DRAFT_PLACE.AGENT,
        taskId: null,
        agentId: MANAGER_ID,
        thread: DECIDE_MESSAGE_ID,
      },
      draft: { text: "Let's decide in drafts" },
    },
  ]);

  expect(container.querySelectorAll("[data-inbox-draft-ask]")).toHaveLength(1);
  expect(container.textContent).toContain("Which window?");

  act(() => buttonByLabel(container, "Wait for Monday").click());

  expect(openedAgents).toEqual([]);
  expect(revealedMessages).toEqual([]);
  expect(buttonByLabel(container, "Wait for Monday").getAttribute("aria-pressed")).toBe("true");

  await act(async () => {
    buttonByLabel(container, "Send message").click();
  });

  expect(acts).toHaveLength(1);
  expect(acts[0]?.kind).toBe(ACT_KIND.AGENTS_INBOX_MESSAGE);

  if (acts[0]?.kind === ACT_KIND.AGENTS_INBOX_MESSAGE) {
    expect(acts[0].payload.itemId).toBe(MANAGER_DECIDE_ITEM.id);
    expect(acts[0].payload.text).toBe("Let's decide in drafts");
    expect(acts[0].payload.answers).toEqual({
      ask: "msg-decide-1",
      reply: INBOX_REPLY.CHOSE,
      choices: ["Wait for Monday"],
    });
  }
});

test("non-Manager coding-agent inbox draft shows asking message context above interactive AskControls", async () => {
  const { container, openedLinks } = await mountDrafts([
    {
      place: {
        kind: DRAFT_PLACE.INBOX,
        taskId: TASK_ID,
        agentId: WORKER_ID,
        itemId: WORKER_DECIDE_ITEM.id,
      },
      draft: { text: "Prefer exponential" },
    },
  ]);

  expect(container.textContent).toContain("Which backoff should we use?");
  expect(container.querySelectorAll("[data-inbox-draft-ask]")).toHaveLength(1);

  act(() => buttonByLabel(container, "Exponential").click());

  expect(openedLinks).toEqual([]);
  expect(buttonByLabel(container, "Exponential").getAttribute("aria-pressed")).toBe("true");
});

test("closed ask does not render interactive AskControls and keeps draft text", async () => {
  const { container } = await mountDrafts([
    {
      place: {
        kind: DRAFT_PLACE.INBOX,
        taskId: null,
        agentId: MANAGER_ID,
        itemId: CLOSED_DECIDE_ITEM.id,
      },
      draft: { text: "Late follow-up", choices: ["Ship tonight"], revision: 2 },
    },
  ]);

  expect(container.querySelectorAll("[data-inbox-draft-ask]")).toHaveLength(0);
  expect(container.textContent).toContain("Late follow-up");
});
