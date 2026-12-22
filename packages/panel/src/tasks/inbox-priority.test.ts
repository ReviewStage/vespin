// @vitest-environment jsdom

import {
  AGENT_KIND,
  AGENT_STATUS,
  type ListedAgent,
  MANAGER_ROLE,
} from "@repo/features/agent-wire";
import { inboxRowOf } from "@repo/features/inbox-digest";
import type { InboxAnyHolder, InboxGroup } from "@repo/features/inbox-list-model";
import {
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_MESSAGE_AUTHOR,
  INBOX_PRIORITY_TIER,
  INBOX_STATUS,
  INBOX_WIRE_VERSION,
  type InboxItem,
} from "@repo/features/inbox-wire";
import { LINK_DESTINATION, type LinkDestination, type ReadLink } from "@repo/features/link-grammar";
import { LIVE_READ } from "@repo/features/live-wire";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import { MANAGER_FACE_CHARACTER, MANAGER_FACE_COLOR } from "@repo/features/manager-face";
import type { ManagerThreadMessage, ManagerThreadView } from "@repo/features/manager-threads-live";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { taskListFollowing } from "@repo/host/task-list-following";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test } from "vitest";
import { KEPT } from "../act.js";
import { TaskListCollectionsProvider } from "../task-list-collections.js";
import { fakeActPort } from "../testing/app-bridge.js";
import { writeExperiments } from "../testing/app-state.js";
import { testQueryClientNow, withQueryClient } from "../testing/copy-feedback.js";
import { agentsControl, tasksControl } from "../testing/tasks-control.js";
import { InboxPriority } from "./inbox-priority.js";
import type { InboxReadMarks } from "./use-inbox-read-marks.js";
import { OpenLinkProvider } from "./use-open-link.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const WORKSPACE = {
  id: "workspace-acme",
  name: "Acme",
  slug: "acme",
  role: WORKSPACE_ROLE.MEMBER,
  github: null,
};

const READER = "user-reader";

const CHIEF_ID = "02ef6f9b-df68-4045-997e-a89a9828c95f";

const AGENT_ID = "8c1a6a4f-3d2e-4d8b-8b66-6f4c7a2e3b21";

const TASK_ID = "7b0f5f3e-2c1d-4c7a-9a55-5e3b6f1d2a10";

const FIRST_RANKING = "0b6f3c2e-4d1a-4e8b-9c7f-1a2b3c4d5e01";

const SECOND_RANKING = "0b6f3c2e-4d1a-4e8b-9c7f-1a2b3c4d5e02";

const CHIEF: ListedAgent = {
  id: CHIEF_ID,
  taskId: null,
  workspaceId: WORKSPACE.id,
  repository: null,
  model: "anthropic/claude-opus-5.5",
  effort: "high",
  title: "Chief of Staff",
  kind: AGENT_KIND.MANAGER,
  managerRole: MANAGER_ROLE.CHIEF_OF_STAFF,
  face: { character: MANAGER_FACE_CHARACTER.GHOST, color: MANAGER_FACE_COLOR.BLUE },
  startedBy: { userId: READER, name: "Reader" },
  createdAt: 1,
  status: AGENT_STATUS.COMPLETED,
  turnId: null,
};

const MANAGER_ID = "5d4c3b2a-1f0e-4d9c-8b7a-6f5e4d3c2b10";

const MANAGER_TITLE = "Release manager";

const { managerRole: _chiefRole, ...CHIEF_FIELDS } = CHIEF;

const MANAGER: ListedAgent = { ...CHIEF_FIELDS, id: MANAGER_ID, title: MANAGER_TITLE };

const ROOT_ID = "a1b2c3d4";

const FIRST_ASK_ID = "a1b2c3d5";

const SECOND_ASK_ID = "a1b2c3d6";

const HOLDER: InboxAnyHolder = {
  task: {
    id: TASK_ID,
    workspaceId: WORKSPACE.id,
    name: "Release captures",
    createdAt: 1,
    updatedAt: 2,
    repository: null,
    agents: { total: 1, working: 0, pullRequestTotal: 0 },
  },
};

const NO_MARKS: InboxReadMarks = {
  onMark: () => Promise.resolve(KEPT),
  onMarkUnreadFrom: () => Promise.resolve(KEPT),
  onOpenRead: () => Promise.resolve(KEPT),
  onMarkAll: () => {},
  onMarkEach: () => {},
};

function rankedItem(rankingId: string, rankedAt: number): InboxItem {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    agentId: AGENT_ID,
    key: "release-captures",
    revision: 1,
    version: INBOX_WIRE_VERSION,
    title: "Unblock 0.61.0 release captures",
    needsReply: true,
    status: INBOX_STATUS.OPEN,
    postedAt: rankedAt - 60_000,
    updatedAt: rankedAt,
    priority: {
      rankingId,
      rankedAt,
      position: 0,
      tier: INBOX_PRIORITY_TIER.NOW,
      reason: "Unblocks 0.61.0 release captures",
    },
    thread: [
      {
        id: "22222222-2222-4222-8222-222222222222",
        author: INBOX_MESSAGE_AUTHOR.AGENT,
        text: "Proceed?",
        createdAt: rankedAt - 60_000,
        ask: {
          type: INBOX_ASK.DECIDE,
          options: [{ label: "Yes" }, { label: "No" }],
          status: INBOX_ASK_STATUS.OPEN,
        },
      },
    ],
  };
}

function chatMessage(id: string, seq: number, text: string): ManagerThreadMessage {
  return {
    agentId: MANAGER_ID,
    id,
    seq,
    clientKey: id,
    authorKind: MANAGER_CHAT_AUTHOR.AGENT,
    authorUserId: null,
    authorName: MANAGER_TITLE,
    text,
    attachments: [],
    threadRoot: seq === 1 ? null : ROOT_ID,
    broadcast: false,
    turnId: null,
    lineId: null,
    createdAt: 1_000 * seq,
    editedAt: null,
  };
}

const MANAGER_THREAD: ManagerThreadView = {
  agentId: MANAGER_ID,
  rootId: ROOT_ID,
  rootSeq: 1,
  latestSeq: 3,
  replyCount: 2,
  managerTitle: MANAGER_TITLE,
  managerFace: null,
  lastActivityAt: 3_000,
  unread: true,
  readThrough: null,
  markedUnread: false,
  remindAt: null,
  remindThrough: null,
  root: chatMessage(ROOT_ID, 1, "Invites and the digest are merged and CI is green on main."),
  replies: [
    chatMessage(FIRST_ASK_ID, 2, "Should I cut 0.25.0 now?"),
    chatMessage(SECOND_ASK_ID, 3, "And should the changelog lead with invites?"),
  ],
  askedEarlier: [],
};

function managerAsk(
  messageId: string,
  title: string,
  reason: string,
  position: number,
  rankedAt: number,
): InboxItem {
  return {
    ...rankedItem(FIRST_RANKING, rankedAt),
    id: `33333333-3333-4333-8333-33333333333${String(position)}`,
    agentId: MANAGER_ID,
    key: messageId,
    title,
    priority: {
      rankingId: FIRST_RANKING,
      rankedAt,
      position,
      tier: INBOX_PRIORITY_TIER.NOW,
      reason,
    },
  };
}

function groupsFor(items: readonly InboxItem[]): readonly InboxGroup<InboxAnyHolder>[] {
  return [{ holder: HOLDER, items: items.map(inboxRowOf) }];
}

let root: Root | undefined;
let host: HTMLDivElement | undefined;

beforeEach(() => {
  fakeActPort({ [ACT_KIND.TASKS_LOAD]: () => Promise.resolve() });
});

afterEach(() => {
  act(() => root?.unmount());
  testQueryClientNow().clear();
  host?.remove();
  root = undefined;
  host = undefined;
});

function renderPriority({
  agents,
  opened,
  threads = [],
  failed = false,
}: {
  agents: readonly ListedAgent[];
  opened: LinkDestination[];
  failed?: boolean;
  threads?: readonly ManagerThreadView[];
}) {
  writeExperiments(
    {},
    { [LIVE_READ.MANAGER_THREADS]: { [READER]: { rows: { threads }, kept: true } } },
  );
  const following = taskListFollowing();
  following.write(1, { tasks: [], taskAgents: agents });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);

  const tasks = tasksControl({
    workspace: WORKSPACE,
    me: READER,
    signedIn: true,
    agentsCarried: true,
  });

  const control = agentsControl({ me: READER });

  const tree = (shown: readonly InboxItem[]) =>
    withQueryClient(
      createElement(TaskListCollectionsProvider, {
        collections: following.collections,
        children: createElement(
          OpenLinkProvider,
          { value: (link: ReadLink) => opened.push(link.place) },
          createElement(InboxPriority, {
            tasks,
            agents: control,
            groups: groupsFor(shown),
            whole: new Map(shown.map((each) => [each.id, each])),
            marks: NO_MARKS,
            reading: false,
            failed,
            onRetry: undefined,
            shown: true,
            head: null,
            onViewThread: () => {},
          }),
        ),
      }),
    );

  const page = host;

  return {
    page,
    rerender: async (next: InboxItem | readonly InboxItem[]) => {
      await act(async () => root?.render(tree("id" in next ? [next] : next)));
    },
  };
}

test("Priority Inbox bar and re-ranked banner draw a clickable Chief of Staff chip and omit the order-holds line", async () => {
  const opened: LinkDestination[] = [];
  const rankedAt = Date.now() - 11 * 60_000;
  const first = rankedItem(FIRST_RANKING, rankedAt);
  const { page, rerender } = renderPriority({ agents: [CHIEF], opened });
  await rerender(first);

  expect(page.textContent).not.toContain("Order holds");
  expect(page.textContent).toContain("Ranked by");

  const barChip = page.querySelector<HTMLButtonElement>("[data-actor-ref]");
  expect(barChip?.textContent).toContain("Chief of Staff");

  await act(async () => barChip?.click());
  expect(opened).toEqual([{ kind: LINK_DESTINATION.AGENT, agentId: CHIEF_ID }]);

  const second = rankedItem(SECOND_RANKING, rankedAt + 60_000);
  await rerender(second);

  const alert = page.querySelector('[role="status"], [role="alert"]') ?? page;
  const chips = [...page.querySelectorAll<HTMLButtonElement>("[data-actor-ref]")];
  expect(chips).toHaveLength(2);
  expect(alert.textContent).toContain("Chief of Staff re-ranked");

  await act(async () => chips[1]?.click());
  expect(opened).toEqual([
    { kind: LINK_DESTINATION.AGENT, agentId: CHIEF_ID },
    { kind: LINK_DESTINATION.AGENT, agentId: CHIEF_ID },
  ]);
});

test("Priority Inbox that could not be read says so alone, never that you are caught up", async () => {
  const { page, rerender } = renderPriority({ agents: [], opened: [], failed: true });
  await rerender([]);

  expect(page.querySelectorAll('[role="alert"]')).toHaveLength(1);
  expect(page.textContent).toContain("Couldn't load");
  expect(page.textContent).not.toContain("caught up");
});

test("Priority Inbox falls back to plain Chief of Staff text when no Chief of Staff agent is listed", async () => {
  const opened: LinkDestination[] = [];
  const first = rankedItem(FIRST_RANKING, Date.now() - 11 * 60_000);
  const { page, rerender } = renderPriority({ agents: [], opened });
  await rerender(first);

  expect(page.textContent).toContain("Ranked by Chief of Staff");
  expect(page.textContent).not.toContain("Order holds");
  expect(page.querySelector("[data-actor-ref]")).toBeNull();
});

test("an open Priority card folds and unfolds from its header, unfolds again when a new ask lands on it, and folds where it stood once answered", async () => {
  const rankedAt = 1_800_000_000_000;
  const open = rankedItem(FIRST_RANKING, rankedAt);
  const { page, rerender } = renderPriority({ agents: [CHIEF], opened: [] });
  await rerender(open);

  const hide = page.querySelector<HTMLButtonElement>('[aria-label="Hide thread"]');
  expect(hide?.getAttribute("aria-expanded")).toBe("true");

  await act(async () => hide?.click());
  const show = page.querySelector<HTMLButtonElement>('[aria-label="Show thread"]');
  expect(show?.getAttribute("aria-expanded")).toBe("false");

  await act(async () => show?.click());
  expect(page.querySelector('[aria-label="Hide thread"]')?.getAttribute("aria-expanded")).toBe(
    "true",
  );

  await act(async () =>
    page.querySelector<HTMLButtonElement>('[aria-label="Hide thread"]')?.click(),
  );
  expect(page.querySelector('[aria-label="Show thread"]')).not.toBeNull();

  const reasked: InboxItem = {
    ...open,
    updatedAt: rankedAt + 1,
    thread: [
      ...(open.thread ?? []),
      {
        id: "44444444-4444-4444-8444-444444444444",
        author: INBOX_MESSAGE_AUTHOR.AGENT,
        text: "Proceed with the logo change too?",
        createdAt: rankedAt + 1,
        ask: {
          type: INBOX_ASK.DECIDE,
          options: [{ label: "Yes" }, { label: "No" }],
          status: INBOX_ASK_STATUS.OPEN,
        },
      },
    ],
  };

  await rerender(reasked);
  expect(page.querySelector('[aria-label="Hide thread"]')?.getAttribute("aria-expanded")).toBe(
    "true",
  );

  await rerender({ ...reasked, status: INBOX_STATUS.ANSWERED, settledAt: rankedAt + 2 });

  expect(page.textContent).toContain("Now");
  expect(page.textContent).toContain(open.title);
  expect(page.querySelector('[aria-label="Show thread"]')?.getAttribute("aria-expanded")).toBe(
    "false",
  );

  const handled = [...page.querySelectorAll<HTMLElement>('[role="radio"]')].find((each) =>
    each.textContent?.includes("Handled"),
  );

  await act(async () => handled?.click());

  expect(page.textContent).not.toContain("Now");
  expect(page.textContent).toContain(open.title);
  expect(page.querySelector('[aria-label="Show thread"]')).not.toBeNull();
});

function timesDrawn(page: HTMLElement, words: string): number {
  return (page.textContent ?? "").split(words).length - 1;
}

test("a Manager's ask in Priority draws its whole thread once, root and replies, under the ranked reason", async () => {
  const rankedAt = Date.now() - 11 * 60_000;

  const asks = [
    managerAsk(FIRST_ASK_ID, "Cut the release?", "Unblocks today's release", 0, rankedAt),
    managerAsk(SECOND_ASK_ID, "Lead with invites?", "Shapes the changelog", 1, rankedAt),
  ];

  const { page, rerender } = renderPriority({
    agents: [CHIEF, MANAGER],
    opened: [],
    threads: [MANAGER_THREAD],
  });

  await rerender(asks);

  expect(timesDrawn(page, MANAGER_THREAD.root.text)).toBe(1);
  expect(timesDrawn(page, "Should I cut 0.25.0 now?")).toBe(1);
  expect(timesDrawn(page, "And should the changelog lead with invites?")).toBe(1);
  expect(timesDrawn(page, "Unblocks today's release")).toBe(1);
  expect(page.textContent).not.toContain("Shapes the changelog");
});

test("the Recent and Handled tabs draw a Manager's thread once though two of its asks are listed", async () => {
  const rankedAt = 1_800_000_000_000;

  const asks = [
    managerAsk(FIRST_ASK_ID, "Cut the release?", "Unblocks today's release", 0, rankedAt),
    managerAsk(SECOND_ASK_ID, "Lead with invites?", "Shapes the changelog", 1, rankedAt),
  ];

  const { page, rerender } = renderPriority({
    agents: [CHIEF, MANAGER],
    opened: [],
    threads: [MANAGER_THREAD],
  });

  await rerender(asks);

  const pick = async (label: string) => {
    const radio = [...page.querySelectorAll<HTMLElement>('[role="radio"]')].find((each) =>
      each.textContent?.includes(label),
    );

    await act(async () => radio?.click());
  };

  await pick("Recent");
  expect(timesDrawn(page, MANAGER_THREAD.root.text)).toBe(1);

  await rerender(
    asks.map((each) => ({ ...each, status: INBOX_STATUS.ANSWERED, settledAt: rankedAt + 1 })),
  );

  await pick("Handled");
  expect(timesDrawn(page, "Lead with invites?")).toBe(1);
  expect(page.textContent).not.toContain("Cut the release?");
});
