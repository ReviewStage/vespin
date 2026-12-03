// @vitest-environment jsdom

/**
 * manager-open-still.test.ts -- a Manager's chat opened from what a launch
 * before kept holds still as every later read lands: in every frame drawn,
 * each row drawn earlier stands where it stood, saying what it said, in its
 * order, with only rows laid after it, whether the newest page meets the
 * kept chat or stands past it as a gap, and whatever order the Inbox's asks
 * land in; a new message whose ask arrives in the same delivery is drawn
 * with it from its first frame; and a chat, long or within a screen of its
 * top, asks for no older page as it opens, only as the reader turns the
 * wheel up. Synthetic throughout.
 */

import assert from "node:assert/strict";
import { INBOX_SCOPE_KIND, TRANSCRIPT_KIND } from "@repo/features/agent-view";
import {
  AGENT_BRIEF,
  AGENT_KIND,
  AGENT_STATUS,
  type AgentSummary,
  type AgentTranscriptMessage,
  type ListedAgent,
} from "@repo/features/agent-wire";
import {
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_MESSAGE_AUTHOR,
  INBOX_STATUS,
  INBOX_WIRE_VERSION,
  type InboxItem,
} from "@repo/features/inbox-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { MANAGER_CHAT_AUTHOR, type ManagerChatLiveMessage } from "@repo/features/manager-chat-live";
import { IDLE_TASKS_VIEW } from "@repo/features/tasks-view";
import { WORKSPACE_ROLE, type Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import type {
  AppInboxRead,
  AppManagerChat,
  AppManagerChats,
  AppManagerChatThread,
} from "@repo/host/app-state";
import { MESSAGE_ROLE } from "@repo/wire";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { Effect } from "effect";
import { act, createElement, Profiler } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, test, vi } from "vitest";
import { AgentRoutePage } from "../desktop/desktop-agent-page.js";
import { ManagerPagesHeld } from "../desktop/manager-page-held.js";
import { RoutedExitsProvider } from "../places/routed-exits.js";
import { FAKE_ANSWER, fakeActs } from "../testing/app-bridge.js";
import { handState } from "../testing/app-state.js";
import { editorBundleLanded, installEditorLayout } from "../testing/composer.js";
import { settleQueries, testQueryClientNow, withQueryClient } from "../testing/copy-feedback.js";
import { installScrollIntoView } from "../testing/scroll-into-view.js";
import { agentsControl, pushedTranscripts, tasksControl } from "../testing/tasks-control.js";
import { appStateQuery } from "../use-app-state.js";
import { AgentTab } from "./agent-tab.js";

const ACME: Workspace = {
  id: "workspace-acme",
  name: "Acme",
  slug: "acme",
  role: WORKSPACE_ROLE.MEMBER,
  github: null,
};

const READER = { userId: "user-reader", name: "Dana Reyes" };

const TEAMMATE = { userId: "user-teammate", name: "Charles Pan" };

const MANAGER: ListedAgent = {
  id: "5e6f7a8b-9c0d-4e1f-8a2b-3c4d5e6f7a8b",
  taskId: null,
  workspaceId: ACME.id,
  repository: null,
  model: "anthropic/claude-opus-5.5",
  effort: "high",
  title: "Release manager",
  createdAt: 1,
  status: AGENT_STATUS.COMPLETED,
  turnId: null,
  kind: AGENT_KIND.MANAGER,
};

/** The id of the chat's `seq`th message, in the shape a chat message's id takes. */
function idOf(seq: number): string {
  return seq.toString(16).padStart(8, "0");
}

/** The Manager's `seq`th message of its chat. */
function said(seq: number): ManagerChatLiveMessage {
  return {
    id: idOf(seq),
    seq,
    clientKey: `key-${idOf(seq)}`,
    authorKind: MANAGER_CHAT_AUTHOR.AGENT,
    authorUserId: null,
    authorName: MANAGER.title ?? "Release manager",
    text: `Step ${String(seq)}.`,
    attachments: [],
    threadRoot: null,
    broadcast: false,
    turnId: null,
    lineId: null,
    createdAt: seq * 1_000,
    editedAt: null,
  };
}

/** The chat's messages from `newest` down to `oldest`, newest first, as its pages hold them. */
function said_(newest: number, oldest: number): readonly ManagerChatLiveMessage[] {
  return Array.from({ length: newest - oldest + 1 }, (_, at) => said(newest - at));
}

/** An ask the Manager put on its `seq`th message, waiting on a teammate. */
function askOn(seq: number): InboxItem {
  const id = `7b8c9d0e-1f2a-4b3c-8d4e-${idOf(seq).padStart(12, "0")}`;

  return {
    id,
    agentId: MANAGER.id,
    key: idOf(seq),
    revision: 1,
    version: INBOX_WIRE_VERSION,
    title: `Cut release ${String(seq)}?`,
    needsReply: true,
    status: INBOX_STATUS.OPEN,
    waitsOn: TEAMMATE,
    thread: [
      {
        id: `m${id.slice(1)}`,
        author: INBOX_MESSAGE_AUTHOR.AGENT,
        text: "Which one?",
        ask: {
          type: INBOX_ASK.DECIDE,
          options: [{ label: "Yes" }, { label: "No" }],
          status: INBOX_ASK_STATUS.OPEN,
        },
        createdAt: seq * 1_000,
      },
    ],
    postedAt: seq * 1_000,
    updatedAt: seq * 1_000,
  };
}

/** One row of the chat's log as a frame draws it: its key and its words. */
interface DrawnRow {
  readonly key: string;
  readonly words: string;
}

/** A frame as it was drawn: the chat's rows drawn, in order, and the keys of the messages the chat held as it drew them. */
interface Frame {
  readonly rows: readonly DrawnRow[];
  readonly held: ReadonlySet<string>;
}

/** The rows of the chat's log drawn now, in order. */
function drawnRows(container: HTMLElement): readonly DrawnRow[] {
  return [...container.querySelectorAll("[role='log'] [data-row-key]")].map((row) => ({
    key: row.getAttribute("data-row-key") ?? "",
    words: rowWords(row),
  }));
}

/** A row's words, but for its actions, which float over its corner and take no room in it. */
function rowWords(row: Element): string {
  const copy = row.cloneNode(true);

  if (!(copy instanceof Element)) return "";

  for (const actions of copy.querySelectorAll(".ui-channel-message-actions")) actions.remove();

  return copy.textContent ?? "";
}

/** The keys of the messages the chat holds in the document now. */
function heldKeys(): ReadonlySet<string> {
  const chat = documentNow()?.[LIVE_READ.MANAGER_CHAT][MANAGER.id]?.rows;

  return new Set((chat?.messages ?? []).map((message) => message.clientKey));
}

/**
 * Asserts the chat held still across `frames`, each as it was drawn: every
 * row drawn in one stands in the next, saying what it said, in the same
 * order, and every row the next lays before or between them is a message
 * the chat already held, as the log draws more of what it holds, never one
 * a later read brought.
 */
function assertStill(frames: readonly Frame[]): void {
  for (const [at, frame] of frames.entries()) {
    const next = frames[at + 1];

    if (next === undefined) continue;
    const keys = next.rows.map((row) => row.key);

    // Note that a row the log no longer draws, as it leaves the view, still stands in the chat, which draws it again as it comes back.
    for (const row of frame.rows) {
      const stands: DrawnRow | undefined = next.rows.find((each) => each.key === row.key);

      if (stands === undefined) {
        assert.ok(
          next.held.has(row.key) || !frame.held.has(row.key),
          `frame ${String(at + 1)} still holds ${row.key}, which frame ${String(at)} drew`,
        );
      } else {
        assert.deepEqual(
          stands,
          row,
          `frame ${String(at + 1)} draws ${row.key} as frame ${String(at)} drew it`,
        );
      }
    }

    const drawn = new Set(frame.rows.filter((row) => keys.includes(row.key)).map((row) => row.key));

    const last = Math.max(-1, ...[...drawn].map((key) => keys.indexOf(key)));

    assert.deepEqual(
      keys.slice(0, last + 1).filter((key) => drawn.has(key)),
      frame.rows.map((row) => row.key).filter((key) => drawn.has(key)),
      `frame ${String(at + 1)} keeps the order of the rows frame ${String(at)} drew`,
    );

    for (const key of keys.slice(0, last + 1)) {
      assert.ok(
        drawn.has(key) || frame.held.has(key),
        `frame ${String(at + 1)} lays ${key}, which no read held before, among the rows frame ${String(at)} drew`,
      );
    }
  }
}

/** Lays `patch` over the window's document in one write, as the host tells one delivery. */
function lay(patch: (document: NonNullable<ReturnType<typeof documentNow>>) => object): void {
  act(() => {
    testQueryClientNow().setQueryData(appStateQuery.queryKey, (document) =>
      document === undefined
        ? undefined
        : { ...document, ...patch(document), version: document.version + 1 },
    );
  });
}

function documentNow() {
  return testQueryClientNow().getQueryData(appStateQuery.queryKey);
}

/** The Manager's chat as the host holds it, for the document. */
function chatSlice(chat: AppManagerChat, kept = false): AppManagerChats {
  return { [MANAGER.id]: kept ? { rows: chat, kept: true } : { rows: chat } };
}

/** The Manager's asks as the account's Inbox items hold them, for the document. */
function itemsSlice(asks: readonly InboxItem[], kept = false): AppInboxRead {
  const rows = { [INBOX_SCOPE_KIND.TASK]: {}, agents: { [MANAGER.id]: asks } };

  return kept ? { rows, kept: true } : { rows };
}

/** Stubs every box's laid-out heights, which jsdom never lays out: a log `past` px past its top in a view 900 px tall. */
function stand(past: number): void {
  vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(900 + past);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(900);
}

/** A log 4,400 px past its top, as a long chat stands. */
function standLong(): void {
  stand(4_400);
}

const roots: Root[] = [];

/**
 * The Manager's page opened over a document holding `chat` and `asks` as a
 * launch before kept them, each frame its chat draws kept in `frames`, and
 * each older page asked for, by where it was asked before, in `older`.
 */
async function openKept(
  chat: AppManagerChat,
  asks: readonly InboxItem[],
  beside?: { readonly root: string; readonly thread?: AppManagerChatThread | undefined },
) {
  const frames: Frame[] = [];
  const older: number[] = [];
  const threadOlder: number[] = [];

  fakeActs({
    act: (request) => {
      // Note that an older page the service could not read comes back as its answer, as `managerChats.older` answers it.
      if (request.kind === ACT_KIND.AGENTS_MANAGER_CHAT_OLDER) {
        older.push(request.payload.before);

        return Promise.resolve({ status: FAKE_ANSWER.DONE, value: { failure: "unanswered" } });
      }

      if (request.kind === ACT_KIND.AGENTS_MANAGER_CHAT_THREAD_OLDER) {
        threadOlder.push(request.payload.before);

        return Promise.resolve({ status: FAKE_ANSWER.DONE, value: { failure: "unanswered" } });
      }

      return Promise.resolve({ status: FAKE_ANSWER.REFUSED, reason: "Not here." });
    },
  });

  pushedTranscripts(() => [
    { messages: [], cursor: "1:0", status: AGENT_STATUS.COMPLETED, title: null },
  ]);

  handState(
    {},
    {
      tasks: { ...IDLE_TASKS_VIEW, taskAgents: [MANAGER] },
      [LIVE_READ.MANAGER_CHAT]: chatSlice(chat, true),
      [LIVE_READ.INBOX_ITEMS]: itemsSlice(asks, true),
      ...(beside?.thread === undefined
        ? undefined
        : {
            [LIVE_READ.MANAGER_CHAT_THREAD]: {
              [MANAGER.id]: { [beside.root]: { rows: beside.thread, kept: true } },
            },
          }),
    },
  );

  const tasks = tasksControl({
    shown: true,
    workspace: ACME,
    listedAgents: [MANAGER],
    me: READER.userId,
  });

  const held = new ManagerPagesHeld();

  if (beside !== undefined) held.of(MANAGER.id).besideThread.setState(() => beside.root);
  const history = createMemoryHistory({ initialEntries: [`/acme/agent/${MANAGER.id}`] });
  const root = createRootRoute();
  const places = createRoute({ getParentRoute: () => root, id: "places" });
  const workspace = createRoute({ getParentRoute: () => places, path: "/$workspace" });

  const agent = createRoute({
    getParentRoute: () => workspace,
    path: "agent/$agentId",
    component: () => createElement(AgentRoutePage, { tasks, held }),
  });

  const router = createRouter({
    routeTree: root.addChildren([places.addChildren([workspace.addChildren([agent])])]),
    history,
  });

  const container = document.body.appendChild(document.createElement("div"));
  const drawn = createRoot(container);
  roots.push(drawn);

  // Note that each commit is read as it is drawn, so a frame a later commit in the same tick replaces is checked all the same.
  const onRender = () => {
    const rows = drawnRows(container);

    if (rows.length > 0) frames.push({ rows, held: heldKeys() });
  };

  act(() =>
    drawn.render(
      withQueryClient(
        createElement(
          Profiler,
          { id: "manager-page", onRender },
          createElement(RoutedExitsProvider, null, createElement(RouterProvider, { router })),
        ),
      ),
    ),
  );
  await act(async () => {
    for (let tick = 0; tick < 12; tick += 1) await Promise.resolve();
  });
  await settleQueries();

  return { container, frames, older, threadOlder };
}

/** The words of the row drawn for the chat's `seq`th message in `frame`. */
function wordsOf(frame: Frame | undefined, seq: number): string | undefined {
  return frame?.rows.find((row) => row.key === `key-${idOf(seq)}`)?.words;
}

beforeAll(() => Effect.runPromise(editorBundleLanded));

beforeEach(() => {
  installScrollIntoView();
  installEditorLayout();
});

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

test("a kept chat holds still as the newest page meets it, a new message's ask arriving with it, and the Inbox's asks land on its drawn rows in any order", async () => {
  standLong();
  const { frames } = await openKept({ messages: said_(60, 11), before: 11 }, [askOn(58)]);

  assert.match(
    wordsOf(frames[0], 58) ?? "",
    /Waiting on/u,
    "a kept ask is drawn in the chat's first frame",
  );

  // The Inbox answers as the service stands, its items as kept, and a new ask on a message the chat has not drawn yet.
  lay(() => ({ [LIVE_READ.INBOX_ITEMS]: itemsSlice([askOn(58), askOn(62)]) }));
  // The newest page meets the kept chat, two messages on, the ask on the newest already standing.
  lay(() => ({ [LIVE_READ.MANAGER_CHAT]: chatSlice({ messages: said_(62, 13), before: 13 }) }));
  await settleQueries();

  // An ask that lands with the very delivery that brings its message.
  lay(() => ({
    [LIVE_READ.INBOX_ITEMS]: itemsSlice([askOn(58), askOn(62), askOn(63)]),
    [LIVE_READ.MANAGER_CHAT]: chatSlice({ messages: said_(63, 13), before: 13 }),
  }));
  await settleQueries();

  assertStill(frames);
  const first = frames.find((frame) => wordsOf(frame, 63) !== undefined);
  assert.match(
    wordsOf(first, 63) ?? "",
    /Waiting on/u,
    "the new message is drawn with its ask from its first frame",
  );
});

test("a kept chat under a newest page standing past it holds still, the messages between a gap laid after it that reads nothing as it opens", async () => {
  standLong();
  const { frames, older } = await openKept({ messages: said_(60, 11), before: 11 }, []);

  lay(() => ({
    [LIVE_READ.MANAGER_CHAT]: chatSlice({
      messages: [...said_(200, 151), ...said_(60, 11)],
      before: 11,
      gaps: [{ above: 151, below: 60 }],
    }),
  }));
  await settleQueries();

  assertStill(frames);
  const last = frames.at(-1)?.rows.map((row) => row.key) ?? [];
  assert.ok(last.includes(String(60)), "the gap stands among the rows");
  assert.ok(last.indexOf(String(60)) > last.indexOf(`key-${idOf(60)}`), "after the kept rows");
  assert.deepEqual(older, [], "no page is read into the gap, nor above the chat, as it opens");
});

// Note that a Manager's newest page is mostly thread replies, which the log does not draw, so its top-level rows often stand within a screen of its top.
test.each([
  { name: "4,400 px", past: 4_400, wheeled: [] },
  { name: "400 px, within a screen,", past: 400, wheeled: [11] },
])(
  "a chat whose end stands $name past its top asks for no older page as it opens, and reads one as the reader turns the wheel up",
  async ({ past, wheeled }) => {
    stand(past);
    const { container, older } = await openKept({ messages: said_(60, 11), before: 11 }, []);

    assert.deepEqual(older, [], "no page is read above the drawn rows as the chat opens");
    const log = container.querySelector("[role='log']") ?? assert.fail("the log stands");

    await act(async () => {
      log.dispatchEvent(new WheelEvent("wheel", { deltaY: -40 }));

      for (let tick = 0; tick < 6; tick += 1) await Promise.resolve();
    });
    await settleQueries();

    assert.deepEqual(older, wheeled, "the reader's wheel near the top reads the page above");
  },
);

/** Stands the log's scroll at `top` and says so as the browser does, with a `scroll` event. */
function scrollLogTo(log: Element, top: number): void {
  Object.defineProperty(log, "scrollTop", { configurable: true, get: () => top, set: () => {} });
  log.dispatchEvent(new Event("scroll"));
}

/** A touch on the log at `clientY`, as a finger stands on it. Note that jsdom builds no `Touch`, so the event carries its touches as plain points. */
function touchAt(log: Element, kind: string, clientY: number): void {
  const event = new Event(kind, { bubbles: true });
  Object.defineProperty(event, "touches", { value: [{ clientY }] });
  log.dispatchEvent(event);
}

test("a chat the reader pressed in asks for no older page as a row above re-measures and moves the scroll up under them", async () => {
  stand(400);
  const { container, older } = await openKept({ messages: said_(60, 11), before: 11 }, []);
  const log = container.querySelector("[role='log']") ?? assert.fail("the log stands");
  const row = log.querySelector("[data-row-key]") ?? assert.fail("a row stands");

  // The reader presses a row, to select its words or open its thread, and lets go: no scroll of theirs.
  await act(async () => {
    row.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    row.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
  });

  // Note that a row above the view measured shorter moves the scroll up by as much (`VirtualRows`, `anchorTo: "end"`), with no input of the reader's.
  await act(async () => {
    scrollLogTo(log, 300);
    scrollLogTo(log, 260);

    for (let tick = 0; tick < 6; tick += 1) await Promise.resolve();
  });
  await settleQueries();

  assert.deepEqual(
    older,
    [],
    "no page is read above the drawn rows by a scroll the reader did not make",
  );
});

test.each([
  {
    name: "a touch drawn down",
    move: (log: Element) => {
      touchAt(log, "touchstart", 100);
      touchAt(log, "touchmove", 160);
    },
  },
  {
    name: "Page Up",
    move: (log: Element) => {
      log.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "PageUp" }));
    },
  },
  {
    name: "Shift and Space",
    move: (log: Element) => {
      log.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: " ", shiftKey: true }));
    },
  },
])(
  "a chat too short to scroll reads the page above as the reader moves toward its top by $name",
  async ({ move }) => {
    stand(0);
    const { container, older } = await openKept({ messages: said_(60, 11), before: 11 }, []);
    const log = container.querySelector("[role='log']") ?? assert.fail("the log stands");

    assert.deepEqual(older, [], "nothing is read as the chat opens");

    await act(async () => {
      move(log);

      for (let tick = 0; tick < 6; tick += 1) await Promise.resolve();
    });
    await settleQueries();

    assert.deepEqual(older, [11], "the reader reaches the page above without a wheel");
  },
);

test("a chat asks for no older page as a shortcut pressed in it reflows the log and moves the scroll up under the reader", async () => {
  stand(400);
  const { container, older } = await openKept({ messages: said_(60, 11), before: 11 }, []);
  const log = container.querySelector("[role='log']") ?? assert.fail("the log stands");
  const row = log.querySelector("[data-row-key]") ?? assert.fail("a row stands");

  // Note that a key that scrolls nothing, as ⌘\ toggling the sidebar with the caret in the log, widens the log, its rows rewrap shorter, and `VirtualRows` moves the scroll up by as much.
  await act(async () => {
    row.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "\\", metaKey: true }));
    scrollLogTo(log, 300);
    scrollLogTo(log, 260);

    for (let tick = 0; tick < 6; tick += 1) await Promise.resolve();
  });
  await settleQueries();

  assert.deepEqual(older, [], "no page is read above the drawn rows by a key that scrolls nothing");
});

test("a gap the reader's wheel read once asks for no next page as that page lands a while later, with no input of theirs", async () => {
  const { container, older } = await openKept(
    { messages: [...said_(152, 151), ...said_(3, 1)], gaps: [{ above: 151, below: 3 }] },
    [],
  );

  const log = container.querySelector("[role='log']") ?? assert.fail("the log stands");

  await act(async () => {
    log.dispatchEvent(new WheelEvent("wheel", { deltaY: -40 }));

    for (let tick = 0; tick < 6; tick += 1) await Promise.resolve();
  });
  await settleQueries();

  assert.deepEqual(older, [151], "the reader's wheel reads the gap's page");

  // Note that the page lands a second after the reader's wheel, the reader still: the gap stands under the same row (its key is its `below`), now below 101.
  const later = Date.now() + 1_000;
  vi.spyOn(Date, "now").mockReturnValue(later);
  vi.spyOn(performance, "now").mockReturnValue(performance.now() + 1_000);
  lay(() => ({
    [LIVE_READ.MANAGER_CHAT]: chatSlice({
      messages: [...said_(152, 101), ...said_(3, 1)],
      gaps: [{ above: 101, below: 3 }],
    }),
  }));
  await act(async () => {
    for (let tick = 0; tick < 6; tick += 1) await Promise.resolve();
  });
  await settleQueries();

  assert.deepEqual(
    older,
    [151],
    "no next page is read above the drawn rows without the reader's input",
  );
});

test("a gap the reader's wheel read once reads no page after the reader's moment ends, however fast its pages land", async () => {
  let now = 10_000;
  vi.spyOn(performance, "now").mockImplementation(() => now);

  const { container, older } = await openKept(
    { messages: [...said_(152, 151), ...said_(3, 1)], gaps: [{ above: 151, below: 3 }] },
    [],
  );

  const log = container.querySelector("[role='log']") ?? assert.fail("the log stands");

  await act(async () => {
    log.dispatchEvent(new WheelEvent("wheel", { deltaY: -40 }));

    for (let tick = 0; tick < 6; tick += 1) await Promise.resolve();
  });
  await settleQueries();

  // Note that each page lands 400 ms after the last, within the reader's 500 ms but 2 s past their one wheel, the reader still.
  for (const above of [101, 51, 21]) {
    now += 400;
    lay(() => ({
      [LIVE_READ.MANAGER_CHAT]: chatSlice({
        messages: [...said_(152, above), ...said_(3, 1)],
        gaps: [{ above, below: 3 }],
      }),
    }));
    await act(async () => {
      for (let tick = 0; tick < 6; tick += 1) await Promise.resolve();
    });
    await settleQueries();
  }

  assert.ok(
    older.length <= 2,
    `a page landing never extends the reader's moment, so the gap stops reading once it ends: read ${JSON.stringify(older)}`,
  );
});

test("one wheel turn reads one page of a gap, however fast its pages land", async () => {
  vi.spyOn(performance, "now").mockReturnValue(10_000);

  const { container, older } = await openKept(
    { messages: [...said_(152, 151), ...said_(3, 1)], gaps: [{ above: 151, below: 3 }] },
    [],
  );

  const log = container.querySelector("[role='log']") ?? assert.fail("the log stands");

  await act(async () => {
    log.dispatchEvent(new WheelEvent("wheel", { deltaY: -40 }));

    for (let tick = 0; tick < 6; tick += 1) await Promise.resolve();
  });
  await settleQueries();

  // Note that the pages land 0 ms apart, as a read the device answers from what it holds.
  for (const above of [101, 51, 21]) {
    lay(() => ({
      [LIVE_READ.MANAGER_CHAT]: chatSlice({
        messages: [...said_(152, above), ...said_(3, 1)],
        gaps: [{ above, below: 3 }],
      }),
    }));
    await act(async () => {
      for (let tick = 0; tick < 6; tick += 1) await Promise.resolve();
    });
    await settleQueries();
  }

  assert.deepEqual(older, [151], "the reader's one wheel turn reads one page");
});

test("a chat asks for no older page as its own scrolls run on past the reader's moment", async () => {
  let now = 10_000;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  stand(400);
  const { container, older } = await openKept({ messages: said_(60, 11), before: 11 }, []);
  const log = container.querySelector("[role='log']") ?? assert.fail("the log stands");

  // The reader turns the wheel down, away from the top, once.
  await act(async () => {
    log.dispatchEvent(new WheelEvent("wheel", { deltaY: 40 }));
    scrollLogTo(log, 340);
  });

  // Note that the log's own scrolls follow every 400 ms (rows measured, a link brought in), each within 500 ms of the last but 1.2 s past the reader's wheel, the last moving up.
  await act(async () => {
    now += 400;
    scrollLogTo(log, 360);
    now += 400;
    scrollLogTo(log, 380);
    now += 400;
    scrollLogTo(log, 260);

    for (let tick = 0; tick < 6; tick += 1) await Promise.resolve();
  });
  await settleQueries();

  assert.deepEqual(
    older,
    [],
    "no page is read above the drawn rows by scrolls the reader did not make",
  );
});

test.each([
  {
    name: "a wheel turned down, away from the top",
    move: (log: Element) => log.dispatchEvent(new WheelEvent("wheel", { deltaY: 40 })),
  },
  {
    name: "a tap that moves nothing",
    move: (log: Element) => {
      touchAt(log, "touchstart", 300);
      touchAt(log, "touchend", 300);
    },
  },
])(
  "a chat asks for no older page as the log's own scroll moves up just after $name",
  async ({ move }) => {
    stand(400);
    const { container, older } = await openKept({ messages: said_(60, 11), before: 11 }, []);
    const log = container.querySelector("[role='log']") ?? assert.fail("the log stands");

    // Note that a row above the view folding shut (as a tap on Show less does) or measured shorter moves the scroll up by as much, within the reader's 500 ms.
    await act(async () => {
      move(log);
      scrollLogTo(log, 300);
      scrollLogTo(log, 260);

      for (let tick = 0; tick < 6; tick += 1) await Promise.resolve();
    });
    await settleQueries();

    assert.deepEqual(older, [], "no page is read above the drawn rows by a move away from it");
  },
);

test("the message over a gap holds its head as the reader's read closes the gap under it", async () => {
  const { frames } = await openKept(
    { messages: [...said_(12, 11), ...said_(3, 1)], gaps: [{ above: 11, below: 3 }] },
    [],
  );

  const over = wordsOf(frames.at(-1), 11);
  assert.match(
    over ?? "",
    /Release manager/u,
    "the message over the gap opens its run, under the Manager's name",
  );

  // The reader reached the gap and its read closed it.
  lay(() => ({ [LIVE_READ.MANAGER_CHAT]: chatSlice({ messages: said_(12, 1) }) }));
  await settleQueries();

  assert.equal(wordsOf(frames.at(-1), 11), over, "message 11 says what it said");
});

test("a new message whose ask rides on the chat's own read is drawn with it from its first frame, and holds still as the Inbox's read lands the ask a delivery later", async () => {
  standLong();

  const { frames } = await openKept({ messages: said_(60, 11), before: 11, asks: [askOn(58)] }, [
    askOn(58),
  ]);

  // The Manager writes message 61 with an ask on it: the chat's read brings both ...
  lay(() => ({
    [LIVE_READ.MANAGER_CHAT]: chatSlice({
      messages: said_(61, 12),
      before: 12,
      asks: [askOn(58), askOn(61)],
    }),
  }));
  await settleQueries();
  // ... and the Inbox's own read a moment later.
  lay(() => ({ [LIVE_READ.INBOX_ITEMS]: itemsSlice([askOn(58), askOn(61)]) }));
  await settleQueries();

  const first = frames.find((frame) => wordsOf(frame, 61) !== undefined);
  assert.match(
    wordsOf(first, 61) ?? "",
    /Waiting on/u,
    "message 61 is drawn with its ask from its first frame",
  );
  assertStill(frames);
});

test("a gap in a log that does not scroll is read as the reader turns the wheel over it, and offers Try again where the read did not answer", async () => {
  const { container, older } = await openKept(
    { messages: [...said_(152, 151), ...said_(3, 1)], before: 1, gaps: [{ above: 151, below: 3 }] },
    [],
  );

  assert.ok(!older.includes(151), "the gap is not read as the chat opens");
  const log = container.querySelector("[role='log']") ?? assert.fail("the log stands");

  await act(async () => {
    log.dispatchEvent(new WheelEvent("wheel", { deltaY: -40 }));

    for (let tick = 0; tick < 6; tick += 1) await Promise.resolve();
  });
  await settleQueries();

  assert.ok(older.includes(151), "the gap is read below the oldest message over it");
  assert.match(container.textContent ?? "", /Try again/u);
});

test("an agent's log with an older page out leaves the reader's wheel to the gap in view", async () => {
  stand(400);

  const coder: AgentSummary = {
    id: "9d2b7b5a-4e3f-4a9c-9c77-7a5d8b3f4c32",
    taskId: null,
    model: "anthropic/claude-opus-5.5",
    effort: "high",
    title: "Fix the tile",
    createdAt: 1_000,
    status: AGENT_STATUS.COMPLETED,
    turnId: null,
    brief: AGENT_BRIEF.DESCRIPTION,
  };

  const top = "4";
  const gap = { before: "2", below: "turn-2" };
  const older: string[] = [];

  fakeActs({
    act: (request) => {
      if (request.kind !== ACT_KIND.AGENTS_TRANSCRIPT_OLDER) {
        return Promise.resolve({ status: FAKE_ANSWER.REFUSED, reason: "Not here." });
      }

      older.push(request.payload.before);

      // Note that the page above stays out, and the gap's read is not answered.
      return request.payload.before === top
        ? new Promise(() => undefined)
        : Promise.resolve({ status: FAKE_ANSWER.DONE, value: { failure: "unanswered" } });
    },
  });

  const said = (id: string): AgentTranscriptMessage => ({
    id,
    role: MESSAGE_ROLE.ASSISTANT,
    parts: [{ type: "text", text: `Step ${id}.` }],
  });

  const transcripts = pushedTranscripts(() => []);
  const container = document.body.appendChild(document.createElement("div"));
  const drawn = createRoot(container);
  roots.push(drawn);

  await act(async () =>
    drawn.render(
      withQueryClient(
        createElement(AgentTab, {
          agent: coder,
          control: agentsControl({ agents: [coder] }),
          shown: true,
          onOpenSubagent: () => undefined,
          onOpenTarget: () => undefined,
          onHeld: () => undefined,
        }),
      ),
    ),
  );
  const key = { kind: TRANSCRIPT_KIND.AGENT, agentId: coder.id } as const;
  const messages = [said("turn-1"), said("turn-2"), said("turn-3")];

  act(() => transcripts.lay(key, { rows: { messages, pages: 1, before: top, cursor: "2:0" } }));
  await settleQueries();
  const log = container.querySelector("[role='log']") ?? assert.fail("the log stands");

  const wheelUp = async () => {
    await act(async () => {
      log.dispatchEvent(new WheelEvent("wheel", { deltaY: -40 }));

      for (let tick = 0; tick < 6; tick += 1) await Promise.resolve();
    });
    await settleQueries();
  };

  // The reader turns the wheel up: the page above goes out, and stays out.
  await wheelUp();
  // A gap lands in view, a newest page standing past the messages held, and the reader turns the wheel up again.
  act(() =>
    transcripts.lay(key, { rows: { messages, pages: 2, before: top, cursor: "2:0", gaps: [gap] } }),
  );
  await settleQueries();
  await wheelUp();

  assert.deepEqual(
    older,
    [top, gap.before],
    "the second turn reads the gap, not the page already out",
  );
});

/**
 * How many replied in each of the Chief of Staff's 30 newest threads, as his
 * Mac kept them on Dec 3, newest first: counts alone, read from the kept
 * Manager threads, never their words.
 */
const CHIEF_THREAD_REPLIES = [
  1, 37, 9, 4, 1, 3, 2, 8, 5, 8, 0, 0, 5, 8, 16, 9, 41, 47, 2, 2, 12, 0, 1, 6, 30, 7, 11, 98, 23,
  22,
] as const;

/** The words a thread's summary counts `count` replies in, as the chat says them. */
function repliesSaid(count: number): string {
  return count === 1 ? "1 reply" : `${String(count)} replies`;
}

test("a Chief of Staff's chat, read by its own messages, opens on a full screen of them from one page, each thread's summary on its row from the first frame, asking for no older page", async () => {
  standLong();

  // Note that his kept page of 50 messages held none of the chat's own; read by them, a page holds 30, each summarizing its thread.
  const messages = CHIEF_THREAD_REPLIES.map((count, at): ManagerChatLiveMessage => {
    const seq = 400 - at * 10;
    const message = said(seq);

    return count === 0
      ? message
      : {
          ...message,
          thread: {
            count,
            lastAt: seq * 1_000 + 500,
            repliers: [
              {
                kind: MANAGER_CHAT_AUTHOR.PERSON,
                userId: TEAMMATE.userId,
                name: TEAMMATE.name,
                firstAt: seq * 1_000 + 100,
              },
            ],
            asked: [],
          },
        };
  });

  const { frames, older } = await openKept({ messages, before: 110 }, []);
  const first = frames[0] ?? assert.fail("the chat draws");

  // Note that jsdom lays nothing out, so the log draws as many rows as fill its 900 px at their estimate, the page holding every one.
  assert.equal(
    first.held.size,
    CHIEF_THREAD_REPLIES.length,
    "the first frame holds the whole page",
  );
  assert.ok(
    first.rows.length >= 8,
    `the first frame fills the view: ${String(first.rows.length)} rows`,
  );

  for (const row of first.rows) {
    const at = messages.findIndex((message) => message.clientKey === row.key);
    const count = CHIEF_THREAD_REPLIES[at] ?? 0;

    if (count > 0) {
      assert.ok(
        row.words.includes(repliesSaid(count)),
        `${row.key} says its thread's replies first`,
      );
    }
  }

  assert.deepEqual(older, [], "no page is read above the drawn rows as the chat opens");

  // The Manager writes a new message in the chat: it lands under the rows drawn.
  lay(() => ({
    [LIVE_READ.MANAGER_CHAT]: chatSlice({ messages: [said(401), ...messages], before: 110 }),
  }));
  await settleQueries();

  assertStill(frames);
});

test("a thread opened beside the chat, its root older than the chat's pages read, takes its root from the thread's own read and reads no page above the chat's drawn rows", async () => {
  standLong();
  const top = Array.from({ length: 30 }, (_, at) => said(400 - at * 10));
  const root = said(50);
  const replies = [said(52), said(51)].map((reply) => ({ ...reply, threadRoot: root.id }));

  const { container, older } = await openKept({ messages: top, before: 110 }, [], {
    root: root.id,
    thread: { messages: replies, root },
  });

  assert.match(container.textContent ?? "", /Step 50\./u, "the thread's root stands in its pane");
  assert.deepEqual(older, [], "no page of the chat is read above its drawn rows to find the root");
});

test("a thread never opened before, its root older than the chat's pages read, reads no page above the chat's drawn rows while its own read answers", async () => {
  standLong();
  const top = Array.from({ length: 30 }, (_, at) => said(400 - at * 10));
  const root = said(50);
  const replies = [said(52), said(51)].map((reply) => ({ ...reply, threadRoot: root.id }));

  const { container, older } = await openKept({ messages: top, before: 110 }, [], {
    root: root.id,
  });

  // The thread's own read answers a moment later, its root on its oldest page.
  lay(() => ({
    [LIVE_READ.MANAGER_CHAT_THREAD]: {
      [MANAGER.id]: { [root.id]: { rows: { messages: replies, root } } },
    },
  }));
  await settleQueries();

  assert.match(container.textContent ?? "", /Step 50\./u, "the thread's root stands in its pane");
  assert.deepEqual(older, [], "no page of the chat is read above its drawn rows to find the root");
});

test("a long thread opened beside the chat draws its root over its newest replies at once, the replies between a gap read only as the reader turns the wheel", async () => {
  const top = Array.from({ length: 30 }, (_, at) => said(400 - at * 10));
  const root = said(50);
  const replies = [said(99), said(98)].map((reply) => ({ ...reply, threadRoot: root.id }));

  const {
    container,
    frames,
    older,
    threadOlder: asked,
  } = await openKept({ messages: top, before: 110 }, [], {
    root: root.id,
    thread: { messages: replies, before: 98, root },
  });

  assert.match(container.textContent ?? "", /Step 50\./u, "the root stands at once");
  assert.match(container.textContent ?? "", /Step 99\./u, "over the newest replies");
  assert.match(container.textContent ?? "", /Earlier messages/u, "the replies between are a gap");
  assert.deepEqual([older, asked], [[], []], "nothing is read as the thread opens");
  assertStill(frames);

  const logs = [...container.querySelectorAll("[role='log']")];
  const thread = logs.at(-1) ?? assert.fail("the thread's log stands");

  await act(async () => {
    thread.dispatchEvent(new WheelEvent("wheel", { deltaY: -40 }));

    for (let tick = 0; tick < 6; tick += 1) await Promise.resolve();
  });
  await settleQueries();

  assert.deepEqual(asked, [98], "the reader's wheel reads the replies under the newest page held");
});

test("a drawn row's thread summary holds as the reader's threads land a delivery later from what an earlier launch kept, saying fewer replies", async () => {
  standLong();
  const root = said(58);

  const summarized: ManagerChatLiveMessage = {
    ...root,
    thread: {
      count: 38,
      lastAt: 58_900,
      repliers: [
        {
          kind: MANAGER_CHAT_AUTHOR.PERSON,
          userId: TEAMMATE.userId,
          name: TEAMMATE.name,
          firstAt: 58_100,
        },
      ],
      asked: [],
    },
  };

  const messages = said_(60, 31).map((message) => (message.seq === 58 ? summarized : message));
  const { frames } = await openKept({ messages, before: 31 }, []);

  assert.match(
    wordsOf(frames.at(-1), 58) ?? "",
    /38 replies/u,
    "the row says its thread's replies from its first frame",
  );

  // Note that the reader's threads, kept at an earlier moment than the chat, land a delivery later and say 37.
  lay(() => ({
    [LIVE_READ.MANAGER_THREADS]: {
      [READER.userId]: {
        kept: true,
        rows: {
          threads: [
            {
              agentId: MANAGER.id,
              rootId: root.id,
              rootSeq: 58,
              latestSeq: 95,
              replyCount: 37,
              managerTitle: MANAGER.title,
              managerFace: null,
              lastActivityAt: 59_800,
              unread: false,
              readThrough: null,
              markedUnread: false,
              remindAt: null,
              remindThrough: null,
              root: { ...root, agentId: MANAGER.id },
              replies: [],
              askedEarlier: [],
            },
          ],
        },
      },
    },
  }));
  await settleQueries();

  assert.match(
    wordsOf(frames.at(-1), 58) ?? "",
    /38 replies/u,
    "a kept answer never takes a reply off the row",
  );
  assertStill(frames);
});
