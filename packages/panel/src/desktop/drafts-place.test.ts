// @vitest-environment jsdom

import { ACCOUNT_PROVIDER, ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { INBOX_SCOPE_KIND } from "@repo/features/agent-view";
import {
  AGENT_ATTACHMENT_TYPE,
  AGENT_KIND,
  AGENT_STATUS,
  type ListedAgent,
} from "@repo/features/agent-wire";
import { DRAFTS_SENT_WORDS } from "@repo/features/drafts-sent-model";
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
import { type ViewPointed, WARM_VIEW } from "@repo/host/warm-view";
import { loadMarkdown } from "@repo/ui/markdown-load";
import { createMemoryHistory } from "@tanstack/react-router";
import { act, createElement, useLayoutEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, expect, test } from "vitest";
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
import { windowRouter } from "../testing/window-router.js";
import { forgetToasts } from "../toast.js";
import { DraftsPage } from "./drafts-place.js";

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

const roots: Root[] = [];

beforeAll(async () => {
  await loadMarkdown();
});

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
    readonly sent?: readonly SentRow[];
    readonly managerItems?: readonly InboxItem[];
    readonly inboxItemHome?: (payload: { readonly itemId: string }) => Promise<{
      readonly agentId: string;
      readonly taskId: string | null;
      readonly workspaceId: string;
      readonly messageId?: string;
    }>;
  } = {},
) {
  const acts: AnyAct[] = [];
  const warmed: ViewPointed[] = [];
  const openedLinks: ReadLink[] = [];
  const openedAgents: string[] = [];

  const revealedMessages: {
    readonly place: Parameters<ReturnType<typeof tasksControl>["onRevealMessage"]>[0];
    readonly thread: boolean | undefined;
  }[] = [];

  const openedThreads: { readonly agentId: string; readonly root: string }[] = [];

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
    ...(options.sent !== undefined && {
      [LIVE_READ.SENT]: { [WORKSPACE_ID]: { rows: { messages: options.sent } } },
    }),
    [LIVE_READ.INBOX_ITEMS]: {
      rows: {
        [INBOX_SCOPE_KIND.TASK]: { [TASK_ID]: [WORKER_INBOX_ITEM] },
        agents: {
          [MANAGER_ID]: options.managerItems ?? [
            MANAGER_ASK_ITEM,
            MANAGER_DECIDE_ITEM,
            MANAGER_FORM_ITEM,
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
    [ACT_KIND.VIEW_WARM]: (pointed) => {
      warmed.push(pointed);

      return Promise.resolve();
    },
    ...(options.inboxItemHome === undefined
      ? undefined
      : { [ACT_KIND.AGENTS_INBOX_ITEM_HOME]: options.inboxItemHome }),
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
    onOpenThread: (agentId, root) => {
      openedThreads.push({ agentId, root });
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

  const router = windowRouter(
    createMemoryHistory({ initialEntries: [`/${WORKSPACE.slug}/drafts`] }),
  );

  await act(async () => {
    root.render(
      router.provide(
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
      ),
    );
    await settleQueries();
  });

  await act(async () => {
    for (const message of container.querySelectorAll<HTMLElement>(".ui-channel-message")) {
      message.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    }
  });

  return {
    container,
    router,
    acts,
    openedLinks,
    warmed,
    openedAgents,
    revealedMessages,
    openedThreads,
  };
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

test("Edit on a Manager reply draft opens that Manager's page at its ask's message", async () => {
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
  const { container, openedLinks, openedAgents, openedThreads } = await mountDrafts([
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

  expect(openedAgents).toEqual([]);
  expect(openedThreads).toEqual([{ agentId: MANAGER_ID, root: CHAT_ROOT_ID }]);

  act(() => buttonByLabel(container, "Bug Fixer").click());
  expect(openedThreads).toHaveLength(1);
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

test("Send on an unsendable staged ask form falls back to opening the draft", async () => {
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
        values: [{ label: "Version", value: 42 }],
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
    {
      place: {
        kind: DRAFT_PLACE.INBOX,
        taskId: null,
        agentId: MANAGER_ID,
        itemId: MANAGER_ASK_ITEM.id,
      },
      draft: { text: "", values: [{ label: "Version", value: "   " }], revision: 1 },
    },
    {
      place: {
        kind: DRAFT_PLACE.INBOX,
        taskId: null,
        agentId: MANAGER_ID,
        itemId: MANAGER_FORM_ITEM.id,
      },
      draft: { text: "", choices: ["Ship tonight"], revision: MANAGER_FORM_ITEM.revision - 1 },
    },
  ]);

  expect(container.querySelectorAll(".ui-feed-card")).toHaveLength(2);
  expect(container.textContent).toContain("Drafts2Sent");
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
    sent: [sentRow],
  });

  await act(async () => {
    buttonByLabel(container, "Sent").click();
    await settleQueries();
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

test("Back to Drafts & Sent after leaving from the Sent tab lands on Sent still chosen", async () => {
  const { container, router } = await mountDrafts([], {
    sent: [],
  });

  const chosen = () =>
    container.querySelector(
      `[aria-label='${DRAFTS_SENT_WORDS.TABS}'] [role=radio][aria-checked='true']`,
    )?.textContent;

  await act(async () => {
    buttonByLabel(container, "Sent").click();
    await settleQueries();
  });
  const picked = { chosen: chosen(), entries: router.addresses() };

  await act(async () => {
    router.history.push(`/${WORKSPACE.slug}/agent/${WORKER_ID}`);
    await settleQueries();
  });

  await act(async () => {
    router.history.back();
    await settleQueries();
  });

  expect({ picked, back: chosen() }).toEqual({
    picked: { chosen: "Sent", entries: [`/${WORKSPACE.slug}/drafts?tab=sent`] },
    back: "Sent",
  });
});

test("pointing at the Sent tab asks the host to warm it, leaving takes that back, and rows the host holds draw on the click with no skeleton", async () => {
  const { container, warmed } = await mountDrafts([], { sent: [] });
  const tab = buttonByLabel(container, "Sent");

  act(() => {
    tab.dispatchEvent(new PointerEvent("pointerover", { bubbles: true }));
    tab.dispatchEvent(new PointerEvent("pointerout", { bubbles: true }));
  });

  expect(warmed).toEqual([{ view: { kind: WARM_VIEW.SENT, workspaceId: WORKSPACE_ID } }, {}]);

  act(() => tab.click());

  expect(container.querySelector(".ui-feed-card")).toBeNull();
  expect(container.textContent).toContain(DRAFTS_SENT_WORDS.NO_SENT);
});

test("Sent tab shows a FeedCard/ChannelMessage loading skeleton while reading", async () => {
  const { container } = await mountDrafts([]);

  await act(async () => {
    buttonByLabel(container, "Sent").click();
  });

  expect(container.querySelector(".ui-collection-page-skeleton")).toBeNull();
  expect(container.querySelector(".ui-feed-card")).not.toBeNull();
  expect(container.querySelector(".ui-channel-message")).not.toBeNull();
});

test("picks kept for an ask the inbox no longer lists are not listed, as its box would not open on them", async () => {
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

  expect(container.querySelector(".ui-channel-message-words")).toBeNull();
});

test("an old draft kept under a settled ask holding words already sent there folds into nothing, so Drafts lists none", async () => {
  const sentWords = "When you say plain text, you mean rendered markdown";

  const settled: InboxItem = {
    ...MANAGER_ASK_ITEM,
    id: "item-manager-settled",
    status: INBOX_STATUS.ANSWERED,
    chatThread: ASK_MESSAGE_ID,
    thread: [
      {
        id: "msg-settled-ask",
        author: INBOX_MESSAGE_AUTHOR.AGENT,
        text: "Plain text or rendered?",
        createdAt: 10,
        ask: { type: INBOX_ASK.ANSWER, status: INBOX_ASK_STATUS.ANSWERED },
      },
      {
        id: "msg-settled-reply",
        author: INBOX_MESSAGE_AUTHOR.MEMBER,
        text: sentWords,
        createdAt: 11,
      },
    ],
  };

  const { container } = await mountDrafts(
    [
      {
        place: { kind: DRAFT_PLACE.INBOX, taskId: null, agentId: MANAGER_ID, itemId: settled.id },
        draft: { text: `${sentWords}\n` },
      },
    ],
    { managerItems: [settled] },
  );

  expect(container.textContent).not.toContain(sentWords);
  expect(container.querySelector(".ui-channel-message-words")).toBeNull();
});

test("SentCard renders mention and picture chips, ask answers, attachments, and middot-free empty fallback", async () => {
  const base: Omit<SentRow, "id" | "place" | "text"> = {
    agentId: MANAGER_ID,
    agentTitle: "Bug Fixer",
    taskId: null,
    taskName: null,
    itemId: null,
    itemTitle: null,
    chatId: "c-1",
    threadRoot: null,
    sentAt: 1_700_000_000_000,
  };

  const rows: readonly SentRow[] = [
    {
      ...base,
      id: "sent-mention",
      place: SENT_PLACE.CHAT,
      text: "Align with [@Message from Product](https://vespin.dev/stage/agent/c1899e62-50ab-4d18-b4e3-a25fdf77f3c1/message/80b8de0c)",
    },
    {
      ...base,
      id: "sent-pic",
      place: SENT_PLACE.TRANSCRIPT,
      text: "[Picture 1] edited on iOS",
      files: [{ name: "Picture 1", mediaType: "image/png", pictureId: "pic-1" }],
    },
    {
      ...base,
      id: "sent-ask",
      place: SENT_PLACE.ITEM,
      itemId: "item-1",
      itemTitle: "Approve #14408",
      text: "",
      answers: {
        ask: "00000000-0000-4000-8000-000000000001",
        reply: INBOX_REPLY.CHOSE,
        choices: ["Approve"],
      },
    },
    {
      ...base,
      id: "sent-file",
      place: SENT_PLACE.TRANSCRIPT,
      text: "",
      files: [{ name: "report.pdf", mediaType: "application/pdf" }],
    },
    { ...base, id: "sent-empty", place: SENT_PLACE.CHAT, text: "" },
  ];

  const { container } = await mountDrafts([], {
    sent: rows,
  });

  await act(async () => {
    buttonByLabel(container, "Sent").click();
    await settleQueries();
  });

  const bodies = [...container.querySelectorAll(".ui-channel-message-words")].map(
    (node) => node.textContent ?? "",
  );

  expect(bodies[0]).toContain("Align with Message");
  expect(bodies[0]).not.toContain("Message from Product");
  expect(bodies[0]).not.toContain("https://vespin.dev/stage/agent/");
  expect(bodies[1]).not.toContain("[Picture 1]");
  expect(bodies[1]).toContain("Picture 1");
  expect(bodies[2]).toBe("Approve");
  expect(bodies[3]).toContain("report.pdf");
  expect(bodies[3]).not.toContain("Sent with no text");
  expect(bodies[4]).toBe("Sent with no text");
});

test("clicking a Sent Manager item opens the Manager page and thread instead of the inbox feed", async () => {
  const managerRow: SentRow = {
    id: "sent-manager-item",
    place: SENT_PLACE.ITEM,
    agentId: MANAGER_ID,
    agentTitle: "Bug Fixer",
    taskId: null,
    taskName: null,
    itemId: MANAGER_ASK_ITEM.id,
    itemTitle: MANAGER_ASK_ITEM.title,
    chatId: null,
    threadRoot: ASK_MESSAGE_ID,
    text: "Ship it now",
    sentAt: 1_700_000_000_000,
  };

  const workerRow: SentRow = {
    id: "sent-worker-item",
    place: SENT_PLACE.ITEM,
    agentId: WORKER_ID,
    agentTitle: "Worker",
    taskId: TASK_ID,
    taskName: null,
    itemId: WORKER_INBOX_ITEM.id,
    itemTitle: WORKER_INBOX_ITEM.title,
    chatId: null,
    threadRoot: null,
    text: "Approved for worker",
    sentAt: 1_700_000_000_001,
  };

  const { container, openedLinks, openedAgents, revealedMessages } = await mountDrafts([], {
    sent: [managerRow, workerRow],
  });

  await act(async () => {
    buttonByLabel(container, "Sent").click();
    await settleQueries();
  });

  const managerWords = [...container.querySelectorAll<HTMLElement>("p")].find(
    (paragraph) => paragraph.textContent === "Ship it now",
  );

  expect(managerWords).toBeDefined();
  act(() => managerWords?.click());

  expect(openedAgents).toEqual([MANAGER_ID]);
  expect(revealedMessages).toEqual([
    {
      place: { kind: LINK_DESTINATION.MESSAGE, agentId: MANAGER_ID, messageId: ASK_MESSAGE_ID },
      thread: true,
    },
  ]);
  expect(openedLinks).toEqual([]);

  const workerWords = [...container.querySelectorAll<HTMLElement>("p")].find(
    (paragraph) => paragraph.textContent === "Approved for worker",
  );

  expect(workerWords).toBeDefined();
  act(() => workerWords?.click());

  expect(openedLinks).toHaveLength(1);
  expect(openedLinks[0]?.place).toEqual({
    kind: LINK_DESTINATION.INBOX_ITEM,
    taskId: TASK_ID,
    itemId: WORKER_INBOX_ITEM.id,
  });
});

test("clicking an unloaded Manager inbox draft opens the Manager page at its message, in one step, instead of the inbox feed", async () => {
  const home = Promise.withResolvers<{
    agentId: string;
    taskId: null;
    workspaceId: string;
    messageId: string;
  }>();

  const { container, openedLinks, openedAgents, revealedMessages } = await mountDrafts(
    [
      {
        place: {
          kind: DRAFT_PLACE.INBOX,
          taskId: null,
          agentId: MANAGER_ID,
          itemId: "unloaded-manager-item",
        },
        draft: { text: "Draft for settled Manager ask" },
      },
    ],
    { inboxItemHome: () => home.promise },
  );

  await act(async () => {
    buttonByLabel(container, "Edit").click();
    await settleQueries();
  });

  expect(openedAgents).toEqual([]);

  await act(async () => {
    home.resolve({
      agentId: MANAGER_ID,
      taskId: null,
      workspaceId: WORKSPACE_ID,
      messageId: ASK_MESSAGE_ID,
    });
    await settleQueries();
  });

  expect(openedAgents).toEqual([MANAGER_ID]);
  expect(revealedMessages).toEqual([
    {
      place: { kind: LINK_DESTINATION.MESSAGE, agentId: MANAGER_ID, messageId: ASK_MESSAGE_ID },
    },
  ]);
  expect(openedLinks).toEqual([]);
});
