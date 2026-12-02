/**
 * desktop-inbox.ts -- the window every `desktop-inbox-*.test.ts` stands the Inbox in: its fakes, `mount`, and the helpers more than one of those files reads.
 *
 * Importing it registers the `beforeEach` that answers the Inbox's acts,
 * the windows' holds on the holders' inboxes, and the account's feed of every item from `world`, and the `afterEach` that unmounts what a test
 * drew, as `announcer.ts` registers its own, so each file of the Inbox's
 * tests meets the same window. What one file alone reads stays in that file,
 * beside the assertions it serves.
 */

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
import type { TasksFileParams } from "@repo/features/tasks-view";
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

/** Where the window's Inbox keeps the scope it shows. */
const SHOW_KEY = "app.inboxShow";

/** Where the window's Inbox keeps whom the items it lists are addressed to. */
const WHOSE_KEY = "app.inboxWhose";

/** Where the feed keeps the list its switch last showed (`inbox-feed.tsx`). */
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
  // The sidebar's list counts the task's agent, as the service sums a task's agents up.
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

/** The retry choice the agent asks on its items, two options, the first recommended. */
const RETRY_ASK: InboxAsk = {
  type: INBOX_ASK.DECIDE,
  options: [
    { label: "Retry 3 times over an hour", detail: "Backs off 5, 15, then 40 minutes." },
    { label: "Retry once" },
  ],
  recommended: "Retry 3 times over an hour",
};

/** The id of the agent's message opening the item given, which asks its choice. */
function askIdOf(itemId: string): string {
  return `f${itemId.slice(1)}`;
}

/** An item of the agent's, open, its thread the agent's one message asking a choice, as the service answers one. */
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

/** The account reading the Inbox, who answered the retry question themselves. */
const READER = { userId: "user-reader", name: "Dana Reyes" };

/** The item given answered by the member given, their reply picking `choice` with the words given, at `at`. */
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

/** A page of the billing task's, as a read of its pages lists it. */
const FUNNEL = {
  id: "3c4d5e6f-0000-4000-8000-000000000001",
  title: "Invite funnel",
  version: 2,
  at: 1_000,
};

/**
 * What the Inbox's fakes answer and record, and the hands a test moves the
 * window by, set again before each test. They are one object's fields rather
 * than bindings of their own, because a test file cannot assign a binding it
 * imports.
 */
class InboxWorld {
  root: Root | undefined;
  /** Each task's pages as a read of them answers. */
  taskPages = new Map<string, readonly (typeof FUNNEL)[]>();
  /** The task's agents as the service lists them, archived ones among them. */
  listedAgents: readonly AgentSummary[] = [AGENT];
  /** Each task's inbox as the service answers a read of it from the start. */
  inboxes = new Map<string, readonly InboxItem[]>();
  /** Each agent on no task's items, by the agent, as the account's feed holds them. */
  tasklessInboxes = new Map<string, readonly InboxItem[]>();
  /** Moves main's list of the tasks holding items, as its read of the account would. */
  setHolding: (holding: readonly AppInboxTaskHolding[]) => void = () => undefined;
  /** Moves the account's list of tasks, as an archive on another Mac would. */
  setTasks: (tasks: readonly TaskSummary[]) => void = () => undefined;
  /** Lands the account's first read of its task list, where a test mounted the Inbox before it. */
  setListRead: (read: boolean) => void = () => undefined;
  /** Leaves the Inbox for Home, and comes back to it by Back, as the window's history does. */
  setInboxOpen: (open: boolean) => void = () => undefined;
  /** Chooses an item from outside the list, through the Inbox's route, as a notification's click does. */
  chooseFromOutside: (chosen: InboxChoice) => void = () => undefined;
  /** Narrows the Inbox to one task's items, as its address does (`inbox-route.ts`), or lists every task's again, as visits. */
  narrowTo: (taskId: string | undefined) => void = () => undefined;
  /** Whether the account's feed says it could not answer before it ever had, rather than holding every task's items. */
  feedRefused = false;
  /** Whether the account's feed has not answered yet, as for a moment after a sign-in. */
  feedUnread = false;
  /** The tasks the account's feed leaves out, as it leaves out one whose items all settled past its bound. */
  feedLeavesOut: ReadonlySet<string> = new Set();
  /** Delivers the account's feed to the window as it now stands, as main delivers a move of it; nothing before a mount. */
  deliverFeed: (read: AppHostRead<AppInboxItems>) => void = () => undefined;
  /** Delivers any other of the host's reads to the window, as main delivers a move of them; nothing before a mount. */
  deliverParts: (entries: AppStateDelivery["entries"]) => void = () => undefined;
  /** Delivers the holders' own inboxes to the window as the host holds them, as main delivers a move of them; nothing before a mount. */
  deliverHolders: (held: AppHolderInboxes) => void = () => undefined;
  /** The pages of the account's older items the host reads All, by the cursor each reads past, the first under none; a page none names answers none after it and reads nothing. */
  olderPages = new Map<string, OlderPage>();
  /** The cursor each read of a page of older items read past, in order, the first's empty. */
  olderAsked: string[] = [];
  /** Delivers the older items the host holds to the window, as main delivers a move of them; nothing before a mount. */
  deliverOlder: (read: AppHostRead<AppInboxItems>) => void = () => undefined;
  /** The items the service's search finds by each query, by the task each stands on and those on no task by their agent; a query none names finds nothing. */
  searchFinds = new Map<string, AppInboxItems>();
  /** Each place's search the window asked the host for, in order. */
  searchAsked: AgentInboxSearchParams[] = [];
  /** What each place's search found, as the host holds it. */
  foundAt = new Map<InboxSearchPlace, AppInboxFound>();
  /** Delivers what each place's search found to the window, as main delivers a move of it; nothing before a mount. */
  deliverFound: (found: AppInboxFoundPlaces) => void = () => undefined;
  /** Opens ⌘K's search of the Inbox on `query`, or closes it with none, as the palette asks and stops asking (`use-inbox-search.ts`); nothing before a mount. */
  searchEverything: (query: string | undefined) => void = () => undefined;
  /** Whether a read of a plan's agents is held open, never answering. */
  agentListHeld = false;
  /** How a read of a task from the start answers, where a test holds it in its own hands. */
  startRead: ((taskId: string) => Promise<ReadOutcome> | undefined) | undefined;
  /** The workspace the Inbox lists, and its automations as a read of them answers. */
  listedWorkspace: Workspace | undefined;
  /** Tasks of another workspace than the one listed, which the account's list holds beside its own, as a member of two holds both. */
  otherWorkspaceTasks: readonly TaskSummary[] = [];
  automations: readonly AutomationSummary[] = [];
  /** What the window copied, in order. */
  copied: string[] = [];
  /** The host's held inboxes for the window, each pushed as it is held, as the knobs above say. */
  main = heldInboxes();
  /** The reads of an item's images, each held until the test lands it with a PNG's first bytes. */
  imageReads: (() => void)[] = [];
  /** Every read mark the Inbox sent, in order: `read:<item>`, `unread:<item>`, or `all:<workspace>`. */
  readMarks: string[] = [];
  /** Whether the service refuses a read mark, as one for an item it no longer holds. */
  readMarkRefused = false;
  /** The listed workspace's members, as the host holds them read once the window holds them. */
  members: readonly WorkspaceMember[] = [];
  /** Every read of a file's lines, in order, each answered with as many numbered lines as it asks for. */
  fileReads: TasksFileParams[] = [];
}

/** One page of the account's older items as the host reads it in: its items by task, and the page after it where one stands. */
export interface OlderPage {
  readonly items: Readonly<Record<string, readonly InboxItem[]>>;
  readonly next?: string;
}

const world = new InboxWorld();

/**
 * The page of older items past `before` read in, as the host reads it: its
 * items laid beside those read before on the document, and the page after
 * it answered.
 */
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

/** A place's search as the host answers it: what the words find held for the place and delivered, or the place let go. */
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

/** A read of a task's inbox as the act answers it: done, carrying the view the service answered. */
interface ReadOutcome {
  readonly status: typeof FAKE_ANSWER.DONE;
  readonly value: AgentInboxAnswerView;
}

/** A read's answer as main pushes it: the items, or why there are none. */
function pushedOf(answer: AgentInboxAnswerView) {
  return "failure" in answer ? { failure: answer.failure } : { items: answer.items };
}

/** A followed inbox as the host tells it: its items whole, or why there are none. */
type Pushed = { readonly items: readonly InboxItem[] } | { readonly failure: string };

/**
 * The host's held inboxes for the window: each holder's own read, pushed a
 * moment after the window holds it as the host pushes one, or nothing yet
 * where the knobs hold it, and kept once the window lets go, as the host
 * keeps the holders let go lately; `push` pushes a change of one. Its
 * procedures are spread into the test's `fakeActPort`: the hold, and Try
 * again, which reads the holder anew.
 */
function heldInboxes() {
  let held: AppHolderInboxes = NO_HOLDER_INBOXES;
  /** Every hold the window holds open, as `kind:id`, each once per open stream. */
  const open: string[] = [];
  /** Every hold the window asked for, in order, as `kind:id`. */
  const asked: string[] = [];
  const keyOf = (scope: AgentInboxScope) => `${scope.kind}:${scope.id}`;

  const set = (scope: AgentInboxScope, read: AppHolderInbox) => {
    held = { ...held, [scope.kind]: { ...held[scope.kind], [scope.id]: read } };
    world.deliverHolders(held);
  };

  const push = (scope: AgentInboxScope, pushed: Pushed) => {
    if ("items" in pushed) return set(scope, { rows: pushed.items });

    // Note that a read that stops answering keeps its rows, as the host keeps them.
    if (held[scope.kind][scope.id]?.rows === undefined) set(scope, { failed: true });
  };

  const isFollowed = (scope: AgentInboxScope) => open.includes(keyOf(scope));
  const isHeld = (scope: AgentInboxScope) => held[scope.kind][scope.id] !== undefined;

  /** Reads the holder, which the window holds by its task alone, as the knobs say, pushing what they answer now. */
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
      // Note that the host pushes a holder held again from where its read stands, so one held already is read anew by nothing.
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
      // Note that the host tells nothing of a holder that had failed while it is read again.
      if (held[scope.kind][scope.id]?.failed === true) set(scope, UNREAD);
      read(scope);

      return Promise.resolve();
    },
  };

  return {
    asked,
    push,
    isFollowed,
    /** Whether the host holds the holder's read, for a window that holds it or let it go lately. */
    isHeld,
    /** Every holder the host holds, as scopes. */
    heldScopes: (): AgentInboxScope[] =>
      Object.values(INBOX_SCOPE_KIND).flatMap((kind) =>
        Object.keys(held[kind]).map((id) => ({ kind, id })),
      ),
    /** The holders as the host holds them now, for a mount to hand the window first. */
    now: () => held,
    procedures,
  };
}

/** A task's inbox as main pushes it now: as `startRead` settles it, where it holds one, or as `inboxes` holds it. */
function answerTask(taskId: string): Pushed | undefined {
  const held = world.startRead?.(taskId);

  if (held === undefined) return { items: world.inboxes.get(taskId) ?? [] };
  void held.then((outcome) =>
    world.main.push({ kind: INBOX_SCOPE_KIND.TASK, id: taskId }, pushedOf(outcome.value)),
  );

  return undefined;
}

/**
 * Every held item `drawn` changes, and every held inbox holding one
 * pushed so, as the host draws a write into every inbox it holds the
 * moment it is asked, reading none of them again; none where it leaves an
 * item alone.
 */
function drawnByHost(drawn: (item: InboxItem) => InboxItem | undefined): void {
  for (const [id, items] of world.inboxes) {
    if (!items.some((item) => drawn(item) !== undefined)) continue;
    const next = items.map((item) => drawn(item) ?? item);
    world.inboxes.set(id, next);
    const scope = { kind: INBOX_SCOPE_KIND.TASK, id };

    if (world.main.isHeld(scope)) world.main.push(scope, { items: next });
  }

  // Note that an agent's own items, on no task, are held in the account's feed alone, as a Manager's are.
  for (const [id, items] of world.tasklessInboxes) {
    if (!items.some((item) => drawn(item) !== undefined)) continue;
    world.tasklessInboxes.set(
      id,
      items.map((item) => drawn(item) ?? item),
    );
  }

  deliverFeed();
}

/** Each held item named marked read or unread, as the host draws a mark. */
function marked(itemIds: ReadonlySet<string>, unread: boolean): void {
  drawnByHost((item) => (itemIds.has(item.id) ? { ...item, unread } : undefined));
}

/** The account's feed of every item as the host holds it for the session: every task's that holds one, or refused. */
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

/** The account's feed delivered to the window as it now stands, as main delivers a move of it. */
function deliverFeed(): void {
  world.deliverFeed(feedNow());
}

beforeEach(() => {
  installEditorLayout();
  installScrollIntoView();
  holdFrames();
  window.localStorage.clear();
  // Note that the Inbox opens on All addressed to anyone here, and the feed on All, so the tests of
  // what an item shows meet settled items and a teammate's too; the tests of the scopes and the
  // feed's switch clear it to meet the Inbox as a fresh profile opens it.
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
  world.fileReads = [];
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

      if (request.kind === ACT_KIND.TASKS_FILE) {
        world.fileReads.push(request.payload);
        const { path, firstLine, lastLine } = request.payload;

        const lines = Array.from(
          { length: lastLine - firstLine + 1 },
          (_, at) => `line ${firstLine + at}`,
        );

        return Promise.resolve({
          status: FAKE_ANSWER.DONE,
          value: {
            file: {
              path,
              repository: "acme/relay",
              branch: "main",
              firstLine,
              lineCount: 40,
              lines,
            },
          },
        });
      }

      if (request.kind === ACT_KIND.AGENTS_INBOX_READ_STATE) {
        const { itemId, unread } = request.payload;
        world.readMarks.push(`${unread ? "unread" : "read"}:${itemId}`);

        // Note that the host draws a mark into every inbox it follows as it is asked, and takes it back where the service refused it.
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
  // Note that a window drawn without its toasts still kept the ones it showed, which the next window to draw them would show again.
  forgetToasts();
  document.body.innerHTML = "";
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** The menu item whose words start with `label`, in the menu open now. */
export function menuItem(label: string): HTMLElement {
  const item = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((each) =>
    each.textContent?.startsWith(label),
  );

  assert.ok(item, `the menu offers ${label}`);

  return item;
}
