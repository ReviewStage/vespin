// @vitest-environment jsdom

import assert from "node:assert/strict";
import { INBOX_SCOPE_KIND } from "@repo/features/agent-view";
import { AGENT_STATUS } from "@repo/features/agent-wire";
import {
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_MESSAGE_AUTHOR,
  INBOX_STATUS,
  INBOX_WIRE_VERSION,
  type InboxItem,
} from "@repo/features/inbox-wire";
import { MODEL_PROVIDER } from "@repo/features/models-wire";
import type { TaskSummary } from "@repo/features/task-wire";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { SETTINGS_SECTION, SETTINGS_VIEW, type SettingsLink } from "@repo/settings/settings-views";
import { createMemoryHistory } from "@tanstack/react-router";
import { Effect } from "effect";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, test, vi } from "vitest";
import { OpenSettingsProvider } from "../open-settings.js";
import { SHELL_ROOM, type ShellRoom } from "../shell-room.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";
import { fakeActPort, fakeAppBridge } from "../testing/app-bridge.js";
import { fakeAppPlatform, QUIET_PANEL } from "../testing/app-platform.js";
import {
  handHostReads,
  handMembers,
  handState,
  holdRepositoryLists,
  stateWith,
} from "../testing/app-state.js";
import { composerEditor, editorBundleLanded, installEditorLayout } from "../testing/composer.js";
import { settleQueries, withQueryClient } from "../testing/copy-feedback.js";
import { overEveryTask } from "../testing/history-rows.js";
import { installScrollIntoView } from "../testing/scroll-into-view.js";
import { layScrollerOut } from "../testing/scroller.js";
import {
  listedAgent,
  type TasksControlOverrides,
  tasksControl,
  waitingOf,
  withNewTaskShown,
} from "../testing/tasks-control.js";
import { type TestWindowRouter, windowRouter } from "../testing/window-router.js";
import { DesktopHome } from "./desktop-home.js";

/**
 * Home greets the reader, opens on New task's composer, lists what waits on
 * them in the listed workspace and its tasks worked on latest, and welcomes
 * an account with nothing yet instead. Synthetic accounts.
 */

const NOW = Date.now();
const MINUTE = 60_000;
const ACME = { id: "workspace-acme", name: "Acme", role: WORKSPACE_ROLE.OWNER, github: null };
const DEAN = { userId: "user-dean", name: "Dean Stratakos" };

/** Acme's Home, by the id its address names it by, as it has no slug. */
const HOME_AT = `/${ACME.id}`;

function task(n: number, name: string, ago: number): TaskSummary {
  return {
    id: `11111111-0000-4000-8000-${String(n).padStart(12, "0")}`,
    workspaceId: ACME.id,
    name,
    createdAt: NOW - ago - MINUTE,
    updatedAt: NOW - ago,
    repository: "acme/relay",
    ownerId: DEAN.userId,
    createdBy: DEAN,
  };
}

const RETRIES = task(1, "Relay retries on 502", 12 * MINUTE);
const CACHE = task(2, "Edge cache keys", 3 * MINUTE);
const DASHBOARD = task(3, "Retry budget dashboard", 2 * 24 * 60 * MINUTE);
const TASKS = [RETRIES, CACHE, DASHBOARD];

/** An open item of an agent's on `RETRIES`, asking a choice. */
function item(n: number, title: string, ago: number): InboxItem {
  return {
    id: `a1b2c3d4-0000-4000-8000-${String(n).padStart(12, "0")}`,
    agentId: "00000000-0000-4000-8000-000000000001",
    key: String(n),
    revision: 1,
    version: INBOX_WIRE_VERSION,
    title,
    needsReply: true,
    status: INBOX_STATUS.OPEN,
    thread: [
      {
        id: `e1b2c3d4-0000-4000-8000-${String(n).padStart(12, "0")}`,
        author: INBOX_MESSAGE_AUTHOR.AGENT,
        text: title,
        ask: {
          type: INBOX_ASK.DECIDE,
          options: [{ label: "Yes" }, { label: "No" }],
          status: INBOX_ASK_STATUS.OPEN,
        },
        createdAt: NOW - ago,
      },
    ],
    postedAt: NOW - ago,
    updatedAt: NOW - ago,
  };
}

const RETRY_429 = item(1, "Retry 429s too?", 8 * MINUTE);

/** A Manager of Acme's, an agent on no task, as the list followed live holds it. */
const RELEASE_MANAGER = listedAgent(
  {
    id: "00000000-0000-4000-8000-000000000002",
    taskId: null,
    title: "Release manager",
    model: "anthropic/claude-opus-5.5",
    effort: "high",
    status: AGENT_STATUS.RUNNING,
    createdAt: NOW - 60 * MINUTE,
    turnId: null,
  },
  { workspaceId: ACME.id },
);

/** The Manager's open thread, on no task, newer than `RETRY_429`. */
const CUT_RELEASE: InboxItem = {
  ...item(2, "Cut the release tonight?", 5 * MINUTE),
  agentId: RELEASE_MANAGER.id,
};

let root: Root | undefined;

// Landed before any page renders, as the panel lands it after its first paint.
beforeAll(() => Effect.runPromise(editorBundleLanded));

beforeEach(() => {
  installScrollIntoView();
  installEditorLayout();
  fakeAppPlatform(QUIET_PANEL);
  fakeAppBridge({});
  fakeActPort({});
  handMembers(() => ({
    rows: { members: [{ ...DEAN, email: "dean@example.com", role: WORKSPACE_ROLE.OWNER }] },
  }));
});

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  vi.restoreAllMocks();
  handState({});
  window.localStorage.clear();
  document.body.innerHTML = "";
});

/** Home for Dean over `tasks` in `room`, each place of Settings it opens heard by `onSettings`. */
function home(
  router: TestWindowRouter,
  tasks: TasksControl,
  room: ShellRoom,
  onSettings: (link: SettingsLink) => void,
  homeAsks = 0,
) {
  return withQueryClient(
    router.provide(
      createElement(
        OpenSettingsProvider,
        { value: onSettings },
        overEveryTask(
          tasks,
          withNewTaskShown(
            { homeAsks },
            createElement(DesktopHome, { tasks, room, accountName: DEAN.name, staged: true }),
          ),
        ),
      ),
    ),
  );
}

type Opened = { tasks: string[]; settings: SettingsLink[] };

/** Home over Acme with `items` waiting on `RETRIES` and `managed` on `RELEASE_MANAGER`, read by Dean, with `overrides`, their feed refused where `refused` says; each task and place of Settings it opens recorded, and the window's router, where an item it opens takes it. */
function mount(
  overrides: TasksControlOverrides = {},
  items: readonly InboxItem[] = [RETRY_429],
  room: ShellRoom = SHELL_ROOM.WIDE,
  refused = false,
  managed: readonly InboxItem[] = [],
) {
  const opened: Opened = { tasks: [], settings: [] };
  handHostReads({
    items: refused
      ? { failed: true }
      : {
          rows: {
            [INBOX_SCOPE_KIND.TASK]: items.length === 0 ? {} : { [RETRIES.id]: items },
            ...(managed.length === 0 ? undefined : { agents: { [RELEASE_MANAGER.id]: managed } }),
          },
        },
    inbox: {
      ...stateWith({}, {}).inbox,
      ...(items.length !== 0 && {
        waiting: [{ taskId: RETRIES.id, items: items.map(waitingOf) }],
        tasks: [{ taskId: RETRIES.id, items: items.length, updatedAt: NOW }],
      }),
    },
  });

  const tasks = tasksControl({
    me: DEAN.userId,
    listRead: true,
    workspace: ACME,
    tasks: TASKS,
    onSelect: (taskId) => opened.tasks.push(taskId),
    onResume: (taskId) => opened.tasks.push(taskId),
    ...overrides,
  });

  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  // Note that Home stands at Acme's address, which names it by its id, as it has no slug.
  const router = windowRouter(createMemoryHistory({ initialEntries: [HOME_AT] }));
  act(() => root?.render(home(router, tasks, room, (link) => opened.settings.push(link))));

  return { page: container, opened, tasks, router };
}

/** Lets every promise settled so far run its continuations, and every notification TanStack Query queued reach what it draws. */
async function settle(): Promise<void> {
  const ticks = () =>
    act(async () => {
      for (let tick = 0; tick < 12; tick += 1) await Promise.resolve();
    });

  await ticks();
  await settleQueries(ticks);
}

/** Each section Home draws, by its name, with its rows' names. */
function sections(page: HTMLElement): Record<string, string[]> {
  return Object.fromEntries(
    [...page.querySelectorAll("section.home-section")].map((section) => [
      section.getAttribute("aria-label"),
      [...section.querySelectorAll(".ui-list-row-title, .ui-task-row-press > :first-child")].map(
        (name) => name.textContent,
      ),
    ]),
  );
}

/** The row named `name`'s press. */
function row(page: HTMLElement, name: string): HTMLElement {
  return (
    [...page.querySelectorAll<HTMLElement>("li [data-roving-item]")].find((each) =>
      each.textContent?.includes(name),
    ) ?? assert.fail(`the row ${name} stands`)
  );
}

test("Home greets the reader by first name over New task's composer, the items waiting on them, a Manager's among them, and the tasks worked on latest, newest first", async () => {
  const { page, opened, router } = mount(
    { listedAgents: [RELEASE_MANAGER] },
    [RETRY_429],
    SHELL_ROOM.WIDE,
    false,
    [CUT_RELEASE],
  );

  await settle();

  assert.equal(page.querySelector("h1")?.textContent, "Welcome back, Dean");
  assert.ok(page.querySelector(".home-composer .new-task-composer"), "New task's composer stands");
  // Note that the Inbox's items stand once the account's feed reaches its query.
  await vi.waitFor(() =>
    assert.deepEqual(sections(page), {
      Inbox: [CUT_RELEASE.title, RETRY_429.title],
      Recent: [CACHE.name, RETRIES.name, DASHBOARD.name],
    }),
  );

  act(() => row(page, CACHE.name).click());
  act(() => row(page, RETRY_429.title).click());
  assert.deepEqual(opened.tasks, [CACHE.id]);
  assert.equal(router.history.location.pathname, `${HOME_AT}/inbox/${RETRY_429.id}`);
  act(() => row(page, CUT_RELEASE.title).click());
  assert.equal(router.history.location.pathname, `${HOME_AT}/inbox/${CUT_RELEASE.id}`);
});

/** A task's agents as its row counts them: one, `working` at work, its last settled activity at `activityAt`. */
function withAgents(base: TaskSummary, working: number, activityAt: number): TaskSummary {
  return { ...base, agents: { total: 1, working, failed: 0, activityAt, pullRequestTotal: 0 } };
}

/** The names a row's marks are heard by, its state's among them. */
function marksOf(page: HTMLElement, name: string): string[] {
  return [...(row(page, name).closest("li")?.querySelectorAll("[aria-label]") ?? [])].map(
    (mark) => mark.getAttribute("aria-label") ?? "",
  );
}

test("Recent counts an agent's turn ending as its task's activity, holds six tasks in a wide room, and a turn that moves nothing else changes only its row", async () => {
  // Note that the tasks are made ten, the oldest first, so only the six latest fit.
  const many = Array.from({ length: 10 }, (_, at) =>
    task(at + 1, `Task ${at + 1}`, (at + 1) * MINUTE),
  );

  const { page, router } = mount({ tasks: many }, []);
  await settle();

  const names = () => sections(page).Recent;
  assert.deepEqual(names(), ["Task 1", "Task 2", "Task 3", "Task 4", "Task 5", "Task 6"]);

  const draw = (tasks: TaskSummary[]) =>
    act(() =>
      root?.render(
        home(
          router,
          tasksControl({ me: DEAN.userId, listRead: true, workspace: ACME, tasks }),
          SHELL_ROOM.WIDE,
          () => undefined,
        ),
      ),
    );

  // An agent of the oldest task starts: nothing about its place has moved, but its row says it works.
  const [first, ...rest] = many;
  const last = rest.at(-1) ?? assert.fail("a last task stands");
  draw([withAgents(last, 1, NOW - 10 * MINUTE), first ?? last, ...rest.slice(0, -1)]);
  await settle();
  assert.deepEqual(names(), ["Task 1", "Task 2", "Task 3", "Task 4", "Task 5", "Task 6"]);

  // Its turn ends: it was active a moment ago, so it leads Recent.
  draw([withAgents(last, 0, NOW), first ?? last, ...rest.slice(0, -1)]);
  await settle();
  assert.deepEqual(names(), ["Task 10", "Task 1", "Task 2", "Task 3", "Task 4", "Task 5"]);
});

test("a Recent row says its agents stopped once only its agents moved, Recent holding its place", async () => {
  const { page, router } = mount({ tasks: [withAgents(RETRIES, 1, NOW - 12 * MINUTE), CACHE] }, []);
  await settle();
  assert.ok(marksOf(page, RETRIES.name).includes("Working"));

  act(() =>
    root?.render(
      home(
        router,
        tasksControl({
          me: DEAN.userId,
          listRead: true,
          workspace: ACME,
          tasks: [withAgents(RETRIES, 0, NOW - 12 * MINUTE), CACHE],
        }),
        SHELL_ROOM.WIDE,
        () => undefined,
      ),
    ),
  );
  await settle();

  assert.ok(!marksOf(page, RETRIES.name).includes("Working"));
  assert.deepEqual(sections(page).Recent, [CACHE.name, RETRIES.name]);
});

test("while the task list is read, Home greets the reader over the composer, asks for no repository, and draws the rows it already holds with no wait", async () => {
  const base = tasksControl();

  const newTask = {
    ...base.newTask,
    repositoriesIn: (scope: string | undefined) => ({
      ...base.newTask.repositoriesIn(scope),
      reading: true,
    }),
  };

  const { page } = mount({ listRead: false, newTask });
  await settle();

  assert.equal(page.querySelector("h1")?.textContent, "Welcome back, Dean");
  assert.ok(page.querySelector(".home-composer .new-task-composer"), "New task's composer stands");
  assert.doesNotMatch(page.textContent ?? "", /Choose a repository/u);
  assert.equal(page.querySelector('[role="status"]'), null);
  assert.deepEqual(sections(page), {
    Inbox: ["Retry 429s too?"],
    Recent: ["Edge cache keys", "Relay retries on 502", "Retry budget dashboard"],
  });
});

test("a workspace that reaches no repository says so over Home's composer, telling a member whom to ask and sending one with no token known to be saved to save one", async () => {
  holdRepositoryLists(handHostReads({}).deliverRepositoryLists, () => ({
    repositories: {
      installed: false,
      repositories: [],
      installationUrl: "https://github.com/apps/vespin/installations/new",
    },
  }));
  handMembers(() => ({
    rows: {
      members: [
        { ...DEAN, email: "dean@example.com", role: WORKSPACE_ROLE.MEMBER },
        {
          userId: "user-ada",
          name: "Ada Lovelace",
          email: "ada@example.com",
          role: WORKSPACE_ROLE.OWNER,
        },
      ],
    },
  }));
  const base = tasksControl();

  const newTask = {
    ...base.newTask,
    repositoriesIn: (scope: string | undefined) => ({
      ...base.newTask.repositoriesIn(scope),
      scope: ACME.id,
      manages: false,
    }),
  };

  const { page, opened } = mount({ newTask });
  const notice = () => page.querySelector(".new-task-notices")?.textContent ?? "";

  // Note that the owner is named by their person chip, whose disc's initial stands before the name.
  const chip = () =>
    page.querySelector('.new-task-notices [data-actor-ref][data-kind="person"]')?.textContent;

  await vi.waitFor(() => assert.equal(chip(), "AAda Lovelace"));
  assert.equal(
    notice(),
    "This workspace has no repositories yetAsk AAda Lovelace to connect GitHub, or add one with your own GitHub token.Add with your token",
  );

  // Note that the workspace's Add repository stands only once a token is known to be saved, so a member whose token read is still out saves one first.
  const add = [...page.querySelectorAll<HTMLButtonElement>(".new-task-notices button")].find(
    (each) => each.textContent === "Add with your token",
  );

  await vi.waitFor(() => {
    act(() => add?.click());
    assert.deepEqual(opened.settings.at(-1), {
      page: SETTINGS_VIEW.ACCOUNT,
      section: SETTINGS_SECTION.GITHUB_TOKEN,
    });
  });
});

test("↓ and ↑ walk from the Inbox's rows into Recent's as one list", async () => {
  const { page } = mount();
  // Note that the Inbox's row stands once the account's feed reaches its query, as the first test waits for it.
  const first = await vi.waitFor(() => row(page, RETRY_429.title));
  act(() => first.focus());

  act(() => {
    first.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
  });
  assert.ok(document.activeElement === row(page, CACHE.name), "↓ lands on Recent's first task");
  act(() => {
    document.activeElement?.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }),
    );
  });
  assert.ok(document.activeElement === first, "↑ goes back to the Inbox's item");
});

test("↓ past the last Inbox row drawn goes on to the next item, and ↑ from Recent's first task reaches the Inbox's last", async () => {
  // Note that the window is made two rows tall, so the Inbox draws its first rows alone, as a long Inbox does, and jsdom draws few.
  const view = 2 * 72;
  vi.spyOn(window, "innerHeight", "get").mockReturnValue(view);

  const items = Array.from({ length: 12 }, (_, n) =>
    item(n + 1, `Question ${String.fromCharCode(65 + n)}`, (n + 1) * MINUTE),
  );

  const { page } = mount({}, items);
  const inboxRows = () => [...page.querySelectorAll('ul[aria-label="Inbox"] > li')];
  await vi.waitFor(() => assert.ok(inboxRows().length > 0, "the Inbox's rows stand"));
  const scroller = page.querySelector<HTMLElement>(".ui-detail-page-main");
  assert.ok(scroller, "the page scrolls");
  // Note that jsdom lays nothing out, so the page is given a view and a length for a row brought in to scroll to.
  layScrollerOut(scroller, view, 12 * 74 + 3 * 52);
  const drawn = inboxRows().length;
  assert.ok(drawn < items.length, "the Inbox leaves its last rows undrawn");
  const lastDrawn = row(page, `Question ${String.fromCharCode(64 + drawn)}`);
  act(() => lastDrawn.focus());

  act(() => {
    lastDrawn.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }),
    );
  });
  await vi.waitFor(() =>
    assert.ok(
      document.activeElement === row(page, `Question ${String.fromCharCode(65 + drawn)}`),
      "↓ lands on the item after the last drawn",
    ),
  );

  const cache = row(page, CACHE.name);
  act(() => cache.focus());

  act(() => {
    cache.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true, cancelable: true }),
    );
  });
  await vi.waitFor(() =>
    assert.ok(
      document.activeElement === row(page, "Question L"),
      "↑ from Recent's first task lands on the Inbox's last item",
    ),
  );
});

test("a right-click on an Inbox row opens the Inbox row's own menu, and opens no item", async () => {
  const { page, router } = mount();
  const press = await vi.waitFor(() => row(page, RETRY_429.title));
  act(() => {
    press.dispatchEvent(
      new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 12, clientY: 8 }),
    );
  });

  const words = [
    ...document.querySelectorAll('[role="menu"]:not([data-leaving]) [role="menuitem"]'),
  ].map((entry) => entry.textContent ?? "");

  // Note that the fixture's item is read, so its row offers to mark it unread.
  for (const offered of ["Copy link", "Mark as unread", "Remind me", "Resolve"]) {
    assert.ok(
      words.some((each) => each.startsWith(offered)),
      `the menu offers ${offered}: ${words.join(", ")}`,
    );
  }

  assert.equal(router.history.location.pathname, HOME_AT, "no item opens");
});

test("nothing waiting draws no Inbox section, but an Inbox that could not be read says so, and a list that could not be read says so under Recent, folded or not", async () => {
  // Note that the feed that could not be read comes first, since the test's one client keeps a feed that answered, as the window does.
  const unread = mount({}, [RETRY_429], SHELL_ROOM.WIDE, true);
  await vi.waitFor(() =>
    assert.match(unread.page.textContent ?? "", /Some inbox items could not be read\./u),
  );
  act(() => root?.unmount());

  const quiet = mount({}, []);
  await vi.waitFor(() => assert.deepEqual(Object.keys(sections(quiet.page)), ["Recent"]));
  act(() => root?.unmount());

  const refused = mount({ listRead: false, listFailed: true }, []);
  await settle();
  assert.match(refused.page.textContent ?? "", /Your tasks could not be read\./u);

  const head = refused.page.querySelector<HTMLButtonElement>(
    'section[aria-label="Recent"] button[aria-expanded]',
  );

  act(() => head?.click());
  await vi.waitFor(() => assert.equal(head?.getAttribute("aria-expanded"), "false"));
  await settle();
  assert.match(refused.page.textContent ?? "", /Your tasks could not be read\./u);
  assert.ok(
    [...refused.page.querySelectorAll("button")].some((each) => each.textContent === "Retry"),
    "its Retry stands while Recent is folded",
  );
});

/** A new account, its one model connected, over a workspace that reaches no repository. */
function newAccount(): TasksControlOverrides {
  const base = tasksControl();

  return {
    tasks: [],
    newTask: {
      ...base.newTask,
      workspaceId: ACME.id,
      models: [
        {
          id: "anthropic/claude-opus-5.5",
          name: "Claude Opus 5.5",
          provider: MODEL_PROVIDER.ANTHROPIC,
          efforts: ["high"],
        },
      ],
    },
  };
}

test("a new account is greeted as new on Home itself, over New task's composer", async () => {
  const { page } = mount(newAccount(), []);
  await settle();
  assert.equal(page.querySelector("h1")?.textContent, "Welcome, Dean");
  assert.ok(page.querySelector(".home-composer .new-task-composer"), "New task's composer stands");
});

test("the composer's words take the caret as Home shows, but on a phone, whose places bar a field typed in puts away, they leave it", async () => {
  const wide = mount();
  await settle();
  assert.ok(
    document.activeElement === composerEditor(wide.page),
    "beside the sidebar the words take it",
  );
  act(() => root?.unmount());
  document.body.innerHTML = "";

  const phone = mount({}, [RETRY_429], SHELL_ROOM.NARROW);
  await settle();
  assert.ok(composerEditor(phone.page), "the composer stands");
  assert.ok(document.activeElement !== composerEditor(phone.page), "on a phone they leave it");
});

test("New task pressed while Home stands hands the composer's words the caret, on a phone too", async () => {
  const { page, tasks, router } = mount({}, [RETRY_429], SHELL_ROOM.NARROW);
  await settle();
  assert.ok(document.activeElement !== composerEditor(page));
  act(() => root?.render(home(router, tasks, SHELL_ROOM.NARROW, () => undefined, 1)));
  assert.ok(document.activeElement === composerEditor(page), "the words take the caret");
});
