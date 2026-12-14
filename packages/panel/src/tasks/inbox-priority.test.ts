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
import { MANAGER_FACE_CHARACTER, MANAGER_FACE_COLOR } from "@repo/features/manager-face";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { taskListFollowing } from "@repo/host/task-list-following";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test } from "vitest";
import { KEPT } from "../act.js";
import { TaskListCollectionsProvider } from "../task-list-collections.js";
import { fakeActPort } from "../testing/app-bridge.js";
import { withQueryClient } from "../testing/copy-feedback.js";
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

function groupsFor(item: InboxItem): readonly InboxGroup<InboxAnyHolder>[] {
  return [{ holder: HOLDER, items: [inboxRowOf(item)] }];
}

let root: Root | undefined;
let host: HTMLDivElement | undefined;

beforeEach(() => {
  fakeActPort({ [ACT_KIND.TASKS_LOAD]: () => Promise.resolve() });
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = undefined;
  host = undefined;
});

function renderPriority({
  agents,
  opened,
}: {
  agents: readonly ListedAgent[];
  opened: LinkDestination[];
}) {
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

  const tree = (shown: InboxItem) =>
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
            whole: new Map([[shown.id, shown]]),
            marks: NO_MARKS,
            reading: false,
            failed: false,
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
    rerender: async (next: InboxItem) => {
      await act(async () => root?.render(tree(next)));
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

test("Priority Inbox falls back to plain Chief of Staff text when no Chief of Staff agent is listed", async () => {
  const opened: LinkDestination[] = [];
  const first = rankedItem(FIRST_RANKING, Date.now() - 11 * 60_000);
  const { page, rerender } = renderPriority({ agents: [], opened });
  await rerender(first);

  expect(page.textContent).toContain("Ranked by Chief of Staff");
  expect(page.textContent).not.toContain("Order holds");
  expect(page.querySelector("[data-actor-ref]")).toBeNull();
});

test("an answered Priority card folds where it stood and the Handled tab lists it", async () => {
  const rankedAt = Date.now() - 11 * 60_000;
  const open = rankedItem(FIRST_RANKING, rankedAt);
  const { page, rerender } = renderPriority({ agents: [CHIEF], opened: [] });
  await rerender(open);

  expect(page.querySelector('[aria-label="Show thread"]')).toBeNull();

  await rerender({ ...open, status: INBOX_STATUS.ANSWERED, settledAt: rankedAt + 1 });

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
