import {
  AGENT_CALL_FAILURE,
  type AgentInboxAnswerView,
  type AgentInboxScope,
  type AgentListAnswer,
  INBOX_SCOPE_KIND,
} from "@repo/features/agent-view";
import { AGENT_STATUS, type AgentSummary } from "@repo/features/agent-wire";
import type { AutomationSummary } from "@repo/features/automation-wire";
import type { AgentInboxSearchParams, InboxSearchPlace } from "@repo/features/inbox-service-search";
import {
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_IMAGE_TYPE,
  INBOX_MESSAGE_AUTHOR,
  INBOX_REPLY,
  INBOX_STATUS,
  INBOX_WIRE_VERSION,
  type InboxAsk,
  type InboxItem,
} from "@repo/features/inbox-wire";
import { pageFrameUrl } from "@repo/features/page-frame";
import { TASK_TREE_ENTRY, type TaskSummary } from "@repo/features/task-wire";
import type { Workspace, WorkspaceMember } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import type {
  AppHolderInbox,
  AppHolderInboxes,
  AppHostRead,
  AppInboxFound,
  AppInboxFoundPlaces,
  AppInboxItems,
  AppInboxTaskHolding,
  AppStateDelivery,
} from "@repo/host/app-state";
import { NO_HOLDER_INBOXES, UNREAD } from "@repo/host/app-state";
import { AGENT_INBOX_ACT_KIND, type PortActResult } from "@repo/host/contract";
import { holdFrames } from "@repo/ui/testing/frames";
import { act } from "react";
import type { Root } from "react-dom/client";
import { afterEach, assert, beforeEach, vi } from "vitest";
import type { InboxChoice } from "../tasks/use-tasks-tab.js";
import { forgetToasts } from "../toast.js";
import {
  type AnyAct,
  FAKE_ANSWER,
  type FakeActAnswer,
  type FakeActPort,
  fakeActPort,
  fakeActPortCalls,
  fakeActs,
} from "./app-bridge.js";
import { copyingInto, DESKTOP_LINKS, fakeAppPlatform, QUIET_PANEL } from "./app-platform.js";
import { installEditorLayout } from "./composer.js";
import { installScrollIntoView } from "./scroll-into-view.js";

const TASK_ID = "7b0f5f3e-2c1d-4c7a-9a55-5e3b6f1d2a10";

const SHOW_KEY = "app.inboxShow";

const WHOSE_KEY = "app.inboxWhose";

const FEED_LIST_KEY = "app.inboxList";

const AGENT: AgentSummary = {
  id: "8c1a6a4f-3d2e-4d8b-8b66-6f4c7a2e3b21",
  taskId: TASK_ID,
  model: "anthropic/claude-opus-5.5",
  effort: "high",
  title: "Alerts",
  createdAt: 3,
  status: AGENT_STATUS.RUNNING,
  turnId: "9d2b7b5a-4e3f-4e9c-9c77-7a5d8b3f4c99",
};

const BILLING: TaskSummary = {
  id: TASK_ID,
  workspaceId: "workspace-personal",
  name: "Billing usage alerts",
  createdAt: 1,
  updatedAt: 2,
  repository: "acme/relay",
  agents: { total: 1, working: 1, pullRequestTotal: 0 },
};

const INVITES: TaskSummary = {
  id: "9d2b7b5a-4e3f-4e9c-9c77-7a5d8b3f4c32",
  workspaceId: BILLING.workspaceId,
  name: "Invites",
  createdAt: 1,
  updatedAt: 2,
  repository: "acme/relay",
};

const RETRY_ASK: InboxAsk = {
  type: INBOX_ASK.DECIDE,
  options: [
    { label: "Retry 3 times over an hour", detail: "Backs off 5, 15, then 40 minutes." },
    { label: "Retry once" },
  ],
  recommended: "Retry 3 times over an hour",
};

function askIdOf(itemId: string): string {
  return `f${itemId.slice(1)}`;
}

function item(id: string, title: string, updatedAt: number): InboxItem {
  return {
    id,
    agentId: AGENT.id,
    key: id.slice(-4),
    revision: 1,
    version: INBOX_WIRE_VERSION,
    title,
    needsReply: true,
    status: INBOX_STATUS.OPEN,
    thread: [
      {
        id: askIdOf(id),
        author: INBOX_MESSAGE_AUTHOR.AGENT,
        text: "A failed email is retried as the agent sets it up.",
        ask: { ...RETRY_ASK, status: INBOX_ASK_STATUS.OPEN },
        createdAt: 1_000,
      },
    ],
    postedAt: 1_000,
    updatedAt,
  };
}

const THRESHOLD = item("a1b2c3d4-0000-4000-8000-000000000001", "Alert at 80%?", 3_000);

const READER = { userId: "user-reader", name: "Dana Reyes" };

function answeredBy(
  asked: InboxItem,
  member: typeof READER,
  choice: string,
  text: string,
  at: number,
): InboxItem {
  const [asking] = asked.thread ?? [];
  assert.ok(asking?.ask !== undefined, "the item opens with its ask");

  return {
    ...asked,
    status: INBOX_STATUS.ANSWERED,
    settledAt: at,
    answeredBy: member,
    thread: [
      { ...asking, ask: { ...asking.ask, status: INBOX_ASK_STATUS.ANSWERED } },
      {
        id: `d${asked.id.slice(1)}`,
        author: INBOX_MESSAGE_AUTHOR.MEMBER,
        member,
        text,
        answers: { ask: asking.id, reply: INBOX_REPLY.CHOSE, choices: [choice] },
        createdAt: at,
      },
    ],
  };
}

const RETRY: InboxItem = answeredBy(
  item("a1b2c3d4-0000-4000-8000-000000000002", "How is a failed email retried?", 5_000),
  READER,
  "Retry 3 times over an hour",
  "And page on-call if all three fail.",
  5_000,
);

const EXPIRY = item("a1b2c3d4-0000-4000-8000-000000000003", "Expire after 7 days?", 4_000);

const FUNNEL = {
  id: "3c4d5e6f-0000-4000-8000-000000000001",
  title: "Invite funnel",
  version: 2,
  at: 1_000,
};

class InboxWorld {
  root: Root | undefined;
  taskPages = new Map<string, readonly (typeof FUNNEL)[]>();
  listedAgents: readonly AgentSummary[] = [AGENT];
  inboxes = new Map<string, readonly InboxItem[]>();
  tasklessInboxes = new Map<string, readonly InboxItem[]>();
  setHolding: (holding: readonly AppInboxTaskHolding[]) => void = () => undefined;
  setTasks: (tasks: readonly TaskSummary[]) => void = () => undefined;
  setListRead: (read: boolean) => void = () => undefined;
  setInboxOpen: (open: boolean) => void = () => undefined;
  chooseFromOutside: (chosen: InboxChoice) => void = () => undefined;
  narrowTo: (taskId: string | undefined) => void = () => undefined;
  feedRefused = false;
  feedUnread = false;
  feedLeavesOut: ReadonlySet<string> = new Set();
  deliverFeed: (read: AppHostRead<AppInboxItems>) => void = () => undefined;
  deliverParts: (entries: AppStateDelivery["entries"]) => void = () => undefined;
  deliverHolders: (held: AppHolderInboxes) => void = () => undefined;
  olderPages = new Map<string, OlderPage>();
  olderAsked: string[] = [];
  deliverOlder: (read: AppHostRead<AppInboxItems>) => void = () => undefined;
  searchFinds = new Map<string, AppInboxItems>();
  searchAsked: AgentInboxSearchParams[] = [];
  foundAt = new Map<InboxSearchPlace, AppInboxFound>();
  deliverFound: (found: AppInboxFoundPlaces) => void = () => undefined;
  searchEverything: (query: string | undefined) => void = () => undefined;
  agentListHeld = false;
  startRead: ((taskId: string) => Promise<ReadOutcome> | undefined) | undefined;
  listedWorkspace: Workspace | undefined;
  otherWorkspaceTasks: readonly TaskSummary[] = [];
  automations: readonly AutomationSummary[] = [];
  copied: string[] = [];
  main = heldInboxes();
  imageReads: (() => void)[] = [];
  readMarks: string[] = [];
  readMarkRefused = false;
  members: readonly WorkspaceMember[] = [];
}

export interface OlderPage {
  readonly items: Readonly<Record<string, readonly InboxItem[]>>;
  readonly next?: string;
}

const world = new InboxWorld();

function olderPageRead(before: string | undefined): FakeActAnswer {
  world.olderAsked.push(before ?? "");
  const page = world.olderPages.get(before ?? "");

  if (page === undefined) return { status: FAKE_ANSWER.DONE, value: {} };

  const read = new Map<string, readonly InboxItem[]>();

  for (const cursor of new Set(world.olderAsked)) {
    for (const [taskId, items] of Object.entries(world.olderPages.get(cursor)?.items ?? {})) {
      read.set(taskId, [...(read.get(taskId) ?? []), ...items]);
    }
  }

  world.deliverOlder({ rows: { [INBOX_SCOPE_KIND.TASK]: Object.fromEntries(read) } });

  return { status: FAKE_ANSWER.DONE, value: page.next === undefined ? {} : { next: page.next } };
}

function searchRead(params: AgentInboxSearchParams): FakeActAnswer {
  world.searchAsked.push(params);

  if (params.query === undefined) world.foundAt.delete(params.place);
  else {
    const items = world.searchFinds.get(params.query) ?? { [INBOX_SCOPE_KIND.TASK]: {} };
    world.foundAt.set(params.place, { query: params.query, items });
  }

  world.deliverFound(
    Object.fromEntries([...world.foundAt].map(([place, found]) => [place, { rows: found }])),
  );

  return { status: FAKE_ANSWER.DONE, value: {} };
}

interface ReadOutcome {
  readonly status: typeof FAKE_ANSWER.DONE;
  readonly value: AgentInboxAnswerView;
}

function pushedOf(answer: AgentInboxAnswerView) {
  return "failure" in answer ? { failure: answer.failure } : { items: answer.items };
}

type Pushed = { readonly items: readonly InboxItem[] } | { readonly failure: string };

function heldInboxes() {
  let held: AppHolderInboxes = NO_HOLDER_INBOXES;
  const open: string[] = [];
  const asked: string[] = [];
  const keyOf = (scope: AgentInboxScope) => `${scope.kind}:${scope.id}`;

  const set = (scope: AgentInboxScope, read: AppHolderInbox) => {
    held = { ...held, [scope.kind]: { ...held[scope.kind], [scope.id]: read } };
    world.deliverHolders(held);
  };

  const push = (scope: AgentInboxScope, pushed: Pushed) => {
    if ("items" in pushed) return set(scope, { rows: pushed.items });

    if (held[scope.kind][scope.id]?.rows === undefined) set(scope, { failed: true });
  };

  const isFollowed = (scope: AgentInboxScope) => open.includes(keyOf(scope));
  const isHeld = (scope: AgentInboxScope) => held[scope.kind][scope.id] !== undefined;

  const read = (scope: AgentInboxScope) => {
    const pushed = answerTask(scope.id);

    if (pushed !== undefined) push(scope, pushed);
  };

  const procedures: Pick<
    FakeActPort,
    typeof AGENT_INBOX_ACT_KIND.AGENTS_INBOX_FOLLOW | typeof AGENT_INBOX_ACT_KIND.AGENTS_INBOX_RETRY
  > = {
    [AGENT_INBOX_ACT_KIND.AGENTS_INBOX_FOLLOW]: (scope) => {
      asked.push(keyOf(scope));
      open.push(keyOf(scope));
      void Promise.resolve().then(() => {
        if (isFollowed(scope) && !isHeld(scope)) read(scope);
      });
      const ended = Promise.withResolvers<IteratorReturnResult<undefined>>();

      const close = () => {
        const at = open.indexOf(keyOf(scope));

        if (at >= 0) open.splice(at, 1);
        ended.resolve({ done: true, value: undefined });
      };

      const stream: AsyncIteratorObject<never, undefined, unknown> = {
        next: () => ended.promise,
        return: async () => {
          close();

          return { done: true, value: undefined };
        },
        [Symbol.asyncIterator]: () => stream,
        [Symbol.asyncDispose]: async () => {
          close();
        },
      };

      // SAFETY: the window reads oRPC's stream as an async iterator alone, which this is.
      return Promise.resolve(
        stream as PortActResult<typeof AGENT_INBOX_ACT_KIND.AGENTS_INBOX_FOLLOW>,
      );
    },
    [AGENT_INBOX_ACT_KIND.AGENTS_INBOX_RETRY]: (scope) => {
      if (held[scope.kind][scope.id]?.failed === true) set(scope, UNREAD);
      read(scope);

      return Promise.resolve();
    },
  };

  return {
    asked,
    push,
    isFollowed,
    isHeld,
    heldScopes: (): AgentInboxScope[] =>
      Object.values(INBOX_SCOPE_KIND).flatMap((kind) =>
        Object.keys(held[kind]).map((id) => ({ kind, id })),
      ),
    now: () => held,
    procedures,
  };
}

function answerTask(taskId: string): Pushed | undefined {
  const held = world.startRead?.(taskId);

  if (held === undefined) return { items: world.inboxes.get(taskId) ?? [] };
  void held.then((outcome) =>
    world.main.push({ kind: INBOX_SCOPE_KIND.TASK, id: taskId }, pushedOf(outcome.value)),
  );

  return undefined;
}

function drawnByHost(drawn: (item: InboxItem) => InboxItem | undefined): void {
  for (const [id, items] of world.inboxes) {
    if (!items.some((item) => drawn(item) !== undefined)) continue;
    const next = items.map((item) => drawn(item) ?? item);
    world.inboxes.set(id, next);
    const scope = { kind: INBOX_SCOPE_KIND.TASK, id };

    if (world.main.isHeld(scope)) world.main.push(scope, { items: next });
  }

  for (const [id, items] of world.tasklessInboxes) {
    if (!items.some((item) => drawn(item) !== undefined)) continue;
    world.tasklessInboxes.set(
      id,
      items.map((item) => drawn(item) ?? item),
    );
  }

  deliverFeed();
}

function marked(itemIds: ReadonlySet<string>, unread: boolean): void {
  drawnByHost((item) => (itemIds.has(item.id) ? { ...item, unread } : undefined));
}

function feedNow(): AppHostRead<AppInboxItems> {
  if (world.feedUnread) return UNREAD;

  if (world.feedRefused) return { failed: true };

  const holding = Object.fromEntries(
    [...world.inboxes].filter(([id, items]) => items.length > 0 && !world.feedLeavesOut.has(id)),
  );

  const agents = Object.fromEntries(world.tasklessInboxes);

  return {
    rows:
      world.tasklessInboxes.size === 0
        ? { [INBOX_SCOPE_KIND.TASK]: holding }
        : { [INBOX_SCOPE_KIND.TASK]: holding, agents },
  };
}

function deliverFeed(): void {
  world.deliverFeed(feedNow());
}

beforeEach(() => {
  installEditorLayout();
  installScrollIntoView();
  holdFrames();
  window.localStorage.clear();
  window.localStorage.setItem(SHOW_KEY, JSON.stringify("all"));
  window.localStorage.setItem(FEED_LIST_KEY, JSON.stringify("all"));
  window.localStorage.setItem(WHOSE_KEY, JSON.stringify({ kind: "everyone" }));
  world.inboxes = new Map([
    [BILLING.id, [THRESHOLD, RETRY]],
    [INVITES.id, [EXPIRY]],
  ]);
  world.tasklessInboxes = new Map();
  world.startRead = undefined;
  world.taskPages = new Map([[BILLING.id, [FUNNEL]]]);
  world.listedAgents = [AGENT];
  world.feedRefused = false;
  world.feedUnread = false;
  world.feedLeavesOut = new Set();
  world.deliverFeed = () => undefined;
  world.agentListHeld = false;
  world.listedWorkspace = undefined;
  world.otherWorkspaceTasks = [];
  world.automations = [];
  world.copied = [];
  fakeAppPlatform({ ...QUIET_PANEL, ...copyingInto(world.copied), ...DESKTOP_LINKS, pageFrameUrl });
  world.imageReads = [];
  world.readMarks = [];
  world.readMarkRefused = false;
  world.members = [];
  world.main = heldInboxes();
  world.deliverHolders = () => undefined;
  world.olderPages = new Map();
  world.olderAsked = [];
  world.deliverOlder = () => undefined;
  world.searchFinds = new Map();
  world.searchAsked = [];
  world.foundAt = new Map();
  world.deliverFound = () => undefined;
  world.searchEverything = () => undefined;
  fakeActs({
    act: (request: AnyAct): Promise<FakeActAnswer> => {
      if (request.kind === ACT_KIND.AGENTS_INBOX_OLDER_PAGE) {
        return Promise.resolve(olderPageRead(request.payload.before));
      }

      if (request.kind === ACT_KIND.AGENTS_INBOX_SEARCH) {
        return Promise.resolve(searchRead(request.payload));
      }

      if (request.kind === ACT_KIND.AGENTS_INBOX_ITEMS_RETRY) {
        deliverFeed();

        return Promise.resolve({ status: FAKE_ANSWER.DONE, value: undefined });
      }

      const done = (value: AgentListAnswer) => Promise.resolve({ status: FAKE_ANSWER.DONE, value });

      if (request.kind === ACT_KIND.AGENTS_LIST) {
        return world.agentListHeld
          ? Promise.withResolvers<never>().promise
          : done({ agents: world.listedAgents });
      }

      if (request.kind === ACT_KIND.TASKS_TREE) {
        return Promise.resolve({
          status: FAKE_ANSWER.DONE,
          value: {
            folder: {
              path: "",
              repository: "acme/relay",
              branch: "main",
              entries: [{ name: "apps/web/rollout-store.ts", kind: TASK_TREE_ENTRY.FILE }],
              truncated: false,
            },
          },
        });
      }

      if (request.kind === ACT_KIND.AGENTS_INBOX_READ_STATE) {
        const { itemId, unread } = request.payload;
        world.readMarks.push(`${unread ? "unread" : "read"}:${itemId}`);

        if (!world.readMarkRefused) marked(new Set([itemId]), unread);

        return Promise.resolve({
          status: FAKE_ANSWER.DONE,
          value: world.readMarkRefused
            ? { failure: AGENT_CALL_FAILURE.NOT_FOUND }
            : { id: itemId, unread },
        });
      }

      if (request.kind === ACT_KIND.AGENTS_INBOX_READ_ALL) {
        world.readMarks.push(`all:${request.payload.workspaceId ?? "every workspace"}`);
        marked(new Set(request.payload.itemIds), false);

        return Promise.resolve({ status: FAKE_ANSWER.DONE, value: { marked: 2 } });
      }

      if (request.kind === ACT_KIND.AGENTS_INBOX_ATTACHMENT) {
        const read = Promise.withResolvers<FakeActAnswer>();
        world.imageReads.push(() =>
          read.resolve({
            status: FAKE_ANSWER.DONE,
            value: { contentType: INBOX_IMAGE_TYPE.PNG, base64: "iVBORw0KGgo=" },
          }),
        );

        return read.promise;
      }

      return Promise.resolve({ status: FAKE_ANSWER.REFUSED, reason: "Not in this test." });
    },
  });
  fakeActPort({ ...fakeActPortCalls(), ...world.main.procedures });
});

afterEach(() => {
  act(() => world.root?.unmount());
  world.root = undefined;
  forgetToasts();
  document.body.innerHTML = "";
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

export function menuItem(label: string): HTMLElement {
  const item = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((each) =>
    each.textContent?.startsWith(label),
  );

  assert.ok(item, `the menu offers ${label}`);

  return item;
}
