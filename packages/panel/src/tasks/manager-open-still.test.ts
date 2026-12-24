// @vitest-environment jsdom

import assert from "node:assert/strict";
import { createRequire } from "node:module";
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
import {
  MANAGER_VIEW,
  MANAGER_VIEW_WORDS,
  type ManagerView,
} from "@repo/features/manager-overview-model";
import type { ManagerThreadView } from "@repo/features/manager-threads-live";
import { IDLE_TASKS_VIEW } from "@repo/features/tasks-view";
import { WORKSPACE_ROLE, type Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import type {
  AppInboxRead,
  AppManagerChat,
  AppManagerChats,
  AppManagerChatThread,
  AppState,
} from "@repo/host/app-state";
import { MESSAGE_ROLE } from "@repo/wire";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
  useParams,
} from "@tanstack/react-router";
import { Effect } from "effect";
import { act, createElement } from "react";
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

function idOf(seq: number): string {
  return seq.toString(16).padStart(8, "0");
}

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

function said_(newest: number, oldest: number): readonly ManagerChatLiveMessage[] {
  return Array.from({ length: newest - oldest + 1 }, (_, at) => said(newest - at));
}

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

interface DrawnRow {
  readonly key: string;
  readonly words: string;
}

interface Frame {
  readonly rows: readonly DrawnRow[];
  readonly held: ReadonlySet<string>;
}

function drawnRows(container: HTMLElement): readonly DrawnRow[] {
  return [...container.querySelectorAll("[role='log'] [data-row-key]")].map((row) => ({
    key: row.getAttribute("data-row-key") ?? "",
    words: rowWords(row),
  }));
}

function rowWords(row: Element): string {
  const copy = row.cloneNode(true);

  if (!(copy instanceof Element)) return "";

  for (const actions of copy.querySelectorAll(".ui-channel-message-actions")) actions.remove();

  return copy.textContent ?? "";
}

function heldKeys(): ReadonlySet<string> {
  const chat = documentNow()?.[LIVE_READ.MANAGER_CHAT][MANAGER.id]?.rows;

  return new Set((chat?.messages ?? []).map((message) => message.clientKey));
}

function assertStill(frames: readonly Frame[]): void {
  for (const [at, frame] of frames.entries()) {
    const next = frames[at + 1];

    if (next === undefined) continue;
    const keys = next.rows.map((row) => row.key);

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

interface ReactScheduler {
  readonly unstable_IdlePriority: number;
  readonly unstable_scheduleCallback: (priority: number, callback: () => void) => void;
}

const reactDomPath = createRequire(import.meta.url).resolve("react-dom");

const reactScheduler: ReactScheduler = createRequire(reactDomPath)("scheduler");

function reactIdle(): Promise<void> {
  return new Promise((idle) => {
    reactScheduler.unstable_scheduleCallback(reactScheduler.unstable_IdlePriority, () => idle());
  });
}

function nextFrame(): Promise<void> {
  return new Promise((next) => {
    requestAnimationFrame(() => next());
  });
}

const PAINT_FRAMES = 3;

const TURNS_A_FRAME = 10;

async function asPainted(update: () => void, drawn = () => true): Promise<void> {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", false);
  update();
  await vi.waitFor(() => assert.ok(drawn(), "the update is drawn"), { timeout: 10_000 });

  for (let frame = 0; frame < PAINT_FRAMES; frame += 1) {
    await nextFrame();

    for (let turn = 0; turn < TURNS_A_FRAME; turn += 1) {
      await new Promise((next) => setTimeout(next));
      await reactIdle();
    }
  }

  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
}

function lay(
  patch: (document: NonNullable<ReturnType<typeof documentNow>>) => object,
): Promise<void> {
  return asPainted(() => {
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

function chatSlice(chat: AppManagerChat, kept = false): AppManagerChats {
  return { [MANAGER.id]: kept ? { rows: chat, kept: true } : { rows: chat } };
}

function itemsSlice(asks: readonly InboxItem[], kept = false): AppInboxRead {
  const rows = { [INBOX_SCOPE_KIND.TASK]: {}, agents: { [MANAGER.id]: asks } };

  return kept ? { rows, kept: true } : { rows };
}

function stand(past: number): void {
  vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(900 + past);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(900);
}

function standLong(): void {
  stand(4_400);
}

const roots: Root[] = [];

const watches: MutationObserver[] = [];

async function openKept(
  chat: AppManagerChat,
  asks: readonly InboxItem[],
  beside?: { readonly root: string; readonly thread?: AppManagerChatThread | undefined },
  opened?: { readonly view: ManagerView; readonly reads: Partial<AppState> },
) {
  const frames: Frame[] = [];
  const older: number[] = [];
  const threadOlder: number[] = [];

  fakeActs({
    act: (request) => {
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
      ...opened?.reads,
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

  if (opened !== undefined) held.of(MANAGER.id).view.setState(() => opened.view);
  const history = createMemoryHistory({ initialEntries: [`/acme/agent/${MANAGER.id}`] });
  const root = createRootRoute();
  const places = createRoute({ getParentRoute: () => root, id: "places" });
  const workspace = createRoute({ getParentRoute: () => places, path: "/$workspace" });

  const agent = createRoute({
    getParentRoute: () => workspace,
    path: "agent/$agentId",
    component: function AgentRouted() {
      const { agentId } = useParams({ from: "/places/$workspace/agent/$agentId" });

      return createElement(AgentRoutePage, { agentId, tasks, held });
    },
  });

  const router = createRouter({
    routeTree: root.addChildren([places.addChildren([workspace.addChildren([agent])])]),
    history,
  });

  const container = document.body.appendChild(document.createElement("div"));
  const drawn = createRoot(container);
  roots.push(drawn);

  const watch = new MutationObserver(() => {
    const rows = drawnRows(container);

    if (rows.length > 0) frames.push({ rows, held: heldKeys() });
  });

  watch.observe(container, { childList: true, characterData: true, subtree: true });
  watches.push(watch);

  await asPainted(
    () =>
      drawn.render(
        withQueryClient(
          createElement(RoutedExitsProvider, null, createElement(RouterProvider, { router })),
        ),
      ),
    () => (opened === undefined ? frames.length > 0 : container.childElementCount > 0),
  );
  await act(async () => {
    for (let tick = 0; tick < 12; tick += 1) await Promise.resolve();
  });
  await settleQueries();

  return { container, frames, older, threadOlder };
}

function wordsOf(frame: Frame | undefined, seq: number): string | undefined {
  return frame?.rows.find((row) => row.key === `key-${idOf(seq)}`)?.words;
}

beforeAll(() => Effect.runPromise(editorBundleLanded));

beforeEach(() => {
  installScrollIntoView();
  installEditorLayout();
});

afterEach(() => {
  for (const watch of watches.splice(0)) watch.disconnect();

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

  await lay(() => ({ [LIVE_READ.INBOX_ITEMS]: itemsSlice([askOn(58), askOn(62)]) }));
  await lay(() => ({
    [LIVE_READ.MANAGER_CHAT]: chatSlice({ messages: said_(62, 13), before: 13 }),
  }));
  await settleQueries();

  await lay(() => ({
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

  await lay(() => ({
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

function scrollLogTo(log: Element, top: number): void {
  log.scrollTop = top;
  log.dispatchEvent(new Event("scroll"));
}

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

  await act(async () => {
    row.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    row.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
  });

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

  const later = Date.now() + 1_000;
  vi.spyOn(Date, "now").mockReturnValue(later);
  vi.spyOn(performance, "now").mockReturnValue(performance.now() + 1_000);
  await lay(() => ({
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

  for (const above of [101, 51, 21]) {
    now += 400;
    await lay(() => ({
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

  for (const above of [101, 51, 21]) {
    await lay(() => ({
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

  await act(async () => {
    log.dispatchEvent(new WheelEvent("wheel", { deltaY: 40 }));
    scrollLogTo(log, 340);
  });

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

  await lay(() => ({ [LIVE_READ.MANAGER_CHAT]: chatSlice({ messages: said_(12, 1) }) }));
  await settleQueries();

  assert.equal(wordsOf(frames.at(-1), 11), over, "message 11 says what it said");
});

test("a new message whose ask rides on the chat's own read is drawn with it from its first frame, and holds still as the Inbox's read lands the ask a delivery later", async () => {
  standLong();

  const { frames } = await openKept({ messages: said_(60, 11), before: 11, asks: [askOn(58)] }, [
    askOn(58),
  ]);

  await lay(() => ({
    [LIVE_READ.MANAGER_CHAT]: chatSlice({
      messages: said_(61, 12),
      before: 12,
      asks: [askOn(58), askOn(61)],
    }),
  }));
  await settleQueries();
  await lay(() => ({ [LIVE_READ.INBOX_ITEMS]: itemsSlice([askOn(58), askOn(61)]) }));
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

  await wheelUp();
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

const CHIEF_THREAD_REPLIES = [
  1, 37, 9, 4, 1, 3, 2, 8, 5, 8, 0, 0, 5, 8, 16, 9, 41, 47, 2, 2, 12, 0, 1, 6, 30, 7, 11, 98, 23,
  22,
] as const;

function repliesSaid(count: number): string {
  return count === 1 ? "1 reply" : `${String(count)} replies`;
}

test("a Chief of Staff's chat, read by its own messages, opens on a full screen of them from one page, each thread's summary on its row from the first frame, asking for no older page", async () => {
  standLong();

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

  await lay(() => ({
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

  await lay(() => ({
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

  await lay(() => ({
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

test.each([MANAGER_VIEW.CHAT_PINS, MANAGER_VIEW.INBOX])(
  "a thread's earlier replies pressed on the %s tab open in the card, on that tab",
  async (view) => {
    const root: ManagerChatLiveMessage = {
      ...said(58),
      pinnedAt: 58_500,
      pinnedByName: READER.name,
      pinnedById: READER.userId,
    };

    const reply: ManagerChatLiveMessage = {
      ...said(70),
      threadRoot: root.id,
      authorKind: MANAGER_CHAT_AUTHOR.PERSON,
      authorUserId: TEAMMATE.userId,
      authorName: TEAMMATE.name,
    };

    const thread: ManagerThreadView = {
      agentId: MANAGER.id,
      rootId: root.id,
      rootSeq: 58,
      latestSeq: 70,
      replyCount: 5,
      managerTitle: MANAGER.title,
      managerFace: null,
      lastActivityAt: 70_000,
      unread: true,
      readThrough: null,
      markedUnread: false,
      remindAt: null,
      remindThrough: null,
      root: { ...root, agentId: MANAGER.id },
      replies: [{ ...reply, agentId: MANAGER.id }],
      askedEarlier: [],
    };

    const { container } = await openKept({ messages: said_(60, 31), before: 31 }, [], undefined, {
      view,
      reads: {
        [LIVE_READ.MANAGER_CHAT_PINS]: {
          [MANAGER.id]: { rows: { threads: [thread] }, kept: true },
        },
        [LIVE_READ.MANAGER_THREADS]: {
          [READER.userId]: { rows: { threads: [thread] }, kept: true },
        },
      },
    });

    const earlier = [...container.querySelectorAll("button")].find((button) =>
      /4 more replies/u.test(button.textContent ?? ""),
    );

    assert.ok(earlier !== undefined, "the card offers the thread's earlier replies");
    act(() => earlier.click());
    await settleQueries();

    assert.match(
      container.querySelector("[role='tab'][aria-selected='true']")?.textContent ?? "",
      new RegExp(MANAGER_VIEW_WORDS[view], "u"),
      "the reader stays on the tab they pressed on",
    );
    assert.ok(
      container.querySelector(".manager-thread-pane") === null,
      "the earlier replies open in the card, not in a pane beside the tab",
    );
  },
);
