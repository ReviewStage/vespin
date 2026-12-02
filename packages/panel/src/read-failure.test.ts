// @vitest-environment jsdom

import assert from "node:assert/strict";
import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { AGENT_CALL_FAILURE, INBOX_SCOPE_KIND } from "@repo/features/agent-view";
import { AGENT_STATUS, type ListedAgent } from "@repo/features/agent-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import type { RepositoryChangesAnswerView } from "@repo/features/pull-request-view";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import {
  DESCRIPTION_ACTOR,
  type DescriptionRevisionLine,
  type TaskSummary,
} from "@repo/features/task-wire";
import { TASK_REGION, TASKS_PAGE } from "@repo/features/tasks-model";
import { WORKSPACE_ROLE, type Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { UPDATE_STATUS } from "@repo/settings/update";
import { ErrorState } from "@repo/ui";
import { createMemoryHistory } from "@tanstack/react-router";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, test, vi } from "vitest";
import { ServiceReachedByWindow } from "./connection.js";
import { DesktopInbox } from "./desktop/desktop-inbox.js";
import { DesktopVersionHistory, taskVersionSubject } from "./desktop/desktop-version-history.js";
import { OfflineMark } from "./desktop/offline-mark.js";
import { SIDEBAR_OVERLAY } from "./desktop/sidebar-collapse.js";
import { failureShown } from "./failure-report.js";
import { PANEL_TAB } from "./panel-tabs.js";
import { AgentAuthSection } from "./settings/agent-auth-section.js";
import { WorkspacePage } from "./settings/workspace-page.js";
import { SHELL_ROOM } from "./shell-room.js";
import { HISTORY_READ } from "./tasks/use-description-history.js";
import type { TasksControl } from "./tasks/use-tasks-tab.js";
import {
  answeringChanges,
  fakeActPort,
  fakeActPortCalls,
  fakeAppBridge,
} from "./testing/app-bridge.js";
import { fakeAppPlatform, QUIET_PANEL } from "./testing/app-platform.js";
import { handHostReads, handState, stateWith } from "./testing/app-state.js";
import { ChangesTabReading } from "./testing/changes-tab.js";
import { withQueryClient } from "./testing/copy-feedback.js";
import { THRESHOLD } from "./testing/desktop-inbox.js";
import { drawnSidebar } from "./testing/desktop-sidebar.js";
import { DOCUMENT_TASK } from "./testing/document-task.js";
import { overEveryTask } from "./testing/history-rows.js";
import { installScrollIntoView } from "./testing/scroll-into-view.js";
import { tasksControl } from "./testing/tasks-control.js";
import { windowRouter } from "./testing/window-router.js";

/**
 * A read that did not land says so alike on every surface that reads: the
 * sidebar's tasks, the Inbox's list, a side panel tab, and a Settings
 * page's card each draw one alert, a sentence of the shape "The inbox
 * could not be read.", and one Retry, whose press reads again. Synthetic
 * tasks and keys.
 */

const ignore = () => undefined;
const UNANSWERED = { failure: AGENT_CALL_FAILURE.UNANSWERED } as const;

const TASK: TaskSummary = {
  id: "7b0f5f3e-2c1d-4c7a-9a55-5e3b6f1d2a10",
  workspaceId: "workspace-personal",
  name: "Billing usage alerts",
  createdAt: 1,
  updatedAt: 2,
  repository: "acme/relay",
};

/** The workspace the task and its agent stand in. */
const WORKSPACE: Workspace = {
  id: TASK.workspaceId,
  name: "Personal",
  role: WORKSPACE_ROLE.OWNER,
  github: null,
};

/** An agent at work on the task, which the list held before its read failed. */
const HELD_AGENT: ListedAgent = {
  id: "7b0f5f3e-2c1d-4c7a-9a55-5e3b6f1d2a11",
  taskId: TASK.id,
  workspaceId: TASK.workspaceId,
  repository: TASK.repository,
  model: "anthropic/claude-opus-5.5",
  effort: "high",
  title: "Alert thresholds",
  createdAt: 1,
  status: AGENT_STATUS.RUNNING,
  turnId: null,
};

beforeEach(() => {
  installScrollIntoView();
  fakeAppPlatform(QUIET_PANEL);
  window.localStorage.clear();
  // The window's motion as a Mac with none reduced answers it.
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: () => ({ matches: false, addEventListener: ignore, removeEventListener: ignore }),
  });
  fakeAppBridge({});
  fakeActPort({
    [ACT_KIND.AGENTS_LIST]: () => Promise.resolve({ agents: [] }),
  });
});

const unmounts: (() => void)[] = [];

afterEach(() => {
  for (const unmount of unmounts.splice(0)) act(unmount);
  document.body.innerHTML = "";
});

/** The Inbox's address, where it stands. */
const INBOX_AT = "/personal/inbox";

/** Draws a surface into the page under a window's router and its connection, as the window's stage stands it, standing at `at` where one is named, and lets every read it asked for answer. */
async function mount(surface: React.ReactElement, at?: string): Promise<HTMLElement> {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  unmounts.push(() => root.unmount());

  const router = windowRouter(
    at === undefined ? undefined : createMemoryHistory({ initialEntries: [at] }),
  );

  act(() =>
    root.render(
      router.provide(withQueryClient(createElement(ServiceReachedByWindow, null, surface))),
    ),
  );
  await settle();

  return container;
}

/** Lets every promise settled so far run its continuations. */
async function settle(): Promise<void> {
  await act(async () => {
    for (let tick = 0; tick < 12; tick += 1) await Promise.resolve();
  });
}

/** The surface's one read failure as a reader meets it: its words and its presses. */
function readFailure(page: HTMLElement) {
  const alerts = [...page.querySelectorAll<HTMLElement>('[role="alert"]')];
  assert.equal(alerts.length, 1, "one alert says the read failed");
  const [alert] = alerts;
  assert.ok(alert);
  const presses = [...alert.querySelectorAll<HTMLButtonElement>("button")];
  // The alert's words are what it says with its presses taken out, however it nests them.
  const said = alert.cloneNode(true);
  assert.ok(said instanceof HTMLElement);

  for (const press of said.querySelectorAll("button")) press.remove();
  const words = said.textContent;

  return {
    words,
    presses: presses.map((each) => each.textContent),
    retry: () => act(() => presses[0]?.click()),
  };
}

/** Asserts the failure is said as every other is: one sentence of the shape, one Retry. */
function assertSaidAlike(failure: ReturnType<typeof readFailure>, words: string): void {
  assert.equal(failure.words, words);
  assert.match(failure.words, /^[A-Z][^.]* could not be read\.$/u);
  assert.deepEqual(failure.presses, ["Retry"]);
}

/** The sidebar over `tasks`, expanded, for an account signed in. */
function sidebarOver(tasks: TasksControl): React.ReactElement {
  return drawnSidebar({
    sidebar: {
      collapsed: false,
      compact: false,
      overlay: SIDEBAR_OVERLAY.CLOSED,
      width: 264,
      onToggle: ignore,
      onOverlay: ignore,
      onResize: ignore,
      staged: false,
    },
    tasks,
    tab: PANEL_TAB.TASKS,
    onTabChange: ignore,
    onPressWithin: ignore,
    watched: undefined,
    account: {
      status: ACCOUNT_STATUS.SIGNED_IN,
      email: "dev@example.com",
      name: "Dev",
      provider: "github",
    },
    updates: {
      update: {
        status: UPDATE_STATUS.IDLE,
        currentVersion: "1.0.0",
        installSupported: true,
        upToDate: false,
      },
      build: { packaged: false },
      onCheck: () => Promise.resolve(),
      onInstall: ignore,
      onMoveToApplications: ignore,
      onOpenLatest: ignore,
    },
    onSignOut: () => Promise.resolve(),
  });
}

test("the sidebar's agents that could not be read say so, and Retry reads the list again", async () => {
  let retried = 0;

  const page = await mount(
    sidebarOver(
      tasksControl({
        listFailed: true,
        onRetryList: () => {
          retried += 1;
        },
      }),
    ),
  );

  const failure = readFailure(page);
  assertSaidAlike(failure, "Your agents could not be read.");
  failure.retry();
  assert.equal(retried, 1);
});

test("a signed-in sidebar whose workspace could not be read never names the app in the workspace's place", async () => {
  const page = await mount(sidebarOver(tasksControl({ listFailed: true, workspace: undefined })));
  assertSaidAlike(readFailure(page), "Your agents could not be read.");
  assert.equal(page.textContent?.includes(PRODUCT_NAME), false);
});

test("the sidebar's agents that could not be read again while the app is offline stand with no line over them", async () => {
  handState({}, { network: { online: false, reachable: true } });

  const page = await mount(
    sidebarOver(
      tasksControl({
        listFailed: true,
        tasks: [TASK],
        listedAgents: [HELD_AGENT],
        workspaces: [WORKSPACE],
        workspace: WORKSPACE,
      }),
    ),
  );

  await vi.waitFor(() =>
    assert.ok(page.textContent?.includes(HELD_AGENT.title ?? ""), "the agent held still stands"),
  );
  // Note that the window reads as connected until the document saying it is offline reaches its query.
  await vi.waitFor(() => assert.equal(page.querySelector('[role="alert"]') === null, true));
});

test("the Inbox's list says its feed could not be read as the sidebar does, and Retry lists what the plan holds", async () => {
  // The account's feed could not be read until it is read again, then holds nothing of the plan.
  const { deliverItems: deliver } = handHostReads({
    items: { failed: true },
    inbox: { ...stateWith({}, {}).inbox, tasks: [{ taskId: TASK.id, items: 1, updatedAt: 2 }] },
  });

  fakeActPort({
    ...fakeActPortCalls(),
    [ACT_KIND.AGENTS_INBOX_ITEMS_RETRY]: () => {
      deliver({ rows: { [INBOX_SCOPE_KIND.TASK]: {} } });

      return Promise.resolve(undefined);
    },
  });

  const tasks = tasksControl({ tasks: [TASK] });
  const page = await mount(overEveryTask(tasks, createElement(DesktopInbox, { tasks })), INBOX_AT);

  // Note that the failure, and then the feed read again, stand once they reach the feed's query.
  const failure = await vi.waitFor(() => readFailure(page));
  assertSaidAlike(failure, "The inbox could not be read.");
  failure.retry();
  await settle();
  await vi.waitFor(() =>
    assert.equal(
      page.querySelector('[role="alert"]') === null,
      true,
      "the read landed, so nothing fails",
    ),
  );
});

test("the Inbox's reads failing while the app does not reach the service keep the rows it holds with no line under them, and the Offline mark alone says why", async () => {
  handState({}, { network: { online: true, reachable: false } });
  // The feed held one item before its read again failed for the service not answering, as did the task list's below.
  handHostReads({
    items: { rows: { [INBOX_SCOPE_KIND.TASK]: { [TASK.id]: [THRESHOLD] } }, failed: true },
    inbox: { ...stateWith({}, {}).inbox, tasks: [{ taskId: TASK.id, items: 1, updatedAt: 2 }] },
  });

  // The task list, which the Inbox's failure goes by too, held its task before its read again failed.
  const tasks = tasksControl({ tasks: [TASK], listFailed: true });

  const page = await mount(
    createElement(
      "div",
      null,
      createElement(OfflineMark),
      overEveryTask(tasks, createElement(DesktopInbox, { tasks })),
    ),
    INBOX_AT,
  );

  // Note that the mark and the failed feed reach the window in one document, so once the mark stands the list has drawn the failure too.
  await vi.waitFor(() =>
    assert.ok(page.querySelector('.offline-mark[aria-label="Offline"]'), "the mark says it"),
  );
  await settle();
  assert.ok(page.textContent?.includes(THRESHOLD.title), "the item held still stands");
  assert.equal(page.querySelector('[role="alert"]') === null, true, "no surface says it again");
  assert.doesNotMatch(page.textContent ?? "", /could not be read/u);
});

test("a Start that got no answer while the app does not reach the service still says so beside the Offline mark, since nothing sends it again", async () => {
  handState({}, { network: { online: true, reachable: false } });

  const page = await mount(
    createElement(
      "div",
      null,
      createElement(OfflineMark),
      createElement(ErrorState, {
        failure: failureShown({ surface: FAILURE_SURFACE.AGENT_START, cause: UNANSWERED }),
        children: "The agent could not be started.",
      }),
    ),
  );

  await vi.waitFor(() =>
    assert.ok(page.querySelector('.offline-mark[aria-label="Offline"]'), "the mark says it"),
  );
  await settle();
  assert.equal(
    page.querySelector('[role="alert"]')?.textContent,
    "The agent could not be started.",
  );
});

test("a side panel tab whose read failed says so alike, and Retry reads them again", async () => {
  let reads = 0;

  const readChanges = (): Promise<RepositoryChangesAnswerView> => {
    reads += 1;

    return Promise.resolve(reads === 1 ? UNANSWERED : { pullRequest: null });
  };

  fakeActPort({ ...fakeActPortCalls(), ...answeringChanges(readChanges) });

  const page = await mount(
    createElement(ChangesTabReading, {
      pullRequest: { workspaceId: "workspace-acme", repository: "acme/relay", number: 42 },
      shown: true,
      repository: null,
      tree: { open: false, onToggle: ignore },
    }),
  );

  // Note that the changes land through a query, so the failure is read once it is drawn.
  await vi.waitFor(() => assert.equal(page.querySelector('[role="alert"]') !== null, true));
  const failure = readFailure(page);
  assertSaidAlike(failure, "The changes could not be read.");
  failure.retry();
  await vi.waitFor(() =>
    assert.equal(
      page.querySelector('[role="alert"]') === null,
      true,
      "the read landed, so nothing fails",
    ),
  );
});

test("Settings says a page's failed read alike in its card's place, the keys and the workspaces both, and Retry reads again", async () => {
  // The host's read of the keys failed before it ever answered, and answers on Try again.
  const { deliverKeys } = handHostReads({ keys: { failed: true } });
  fakeActPort({
    ...fakeActPortCalls(),
    [ACT_KIND.PROVIDER_KEYS_RETRY]: () => {
      deliverKeys({ rows: { keys: [] } });

      return Promise.resolve();
    },
  });
  const keys = await mount(createElement(AgentAuthSection, { signedIn: true, onKeys: ignore }));
  // Note that the failure, and then the keys read again, stand once they reach the keys' query.
  const keysFailure = await vi.waitFor(() => readFailure(keys));
  assertSaidAlike(keysFailure, "Your keys could not be read.");
  keysFailure.retry();
  await settle();
  await vi.waitFor(() =>
    assert.equal(
      keys.querySelector('[role="alert"]') === null,
      true,
      "the keys were read, so nothing fails",
    ),
  );

  let retried = 0;

  const workspaces = await mount(
    createElement(WorkspacePage, {
      readerId: undefined,
      control: {
        workspaces: [],
        workspaceId: undefined,
        onLeft: ignore,
        listFailed: true,
        onRetryList: () => {
          retried += 1;
        },
      },
    }),
  );

  const workspacesFailure = readFailure(workspaces);
  assertSaidAlike(workspacesFailure, "Your workspaces could not be read.");
  workspacesFailure.retry();
  assert.equal(retried, 1);
});

/** The Inbox page as the tests draw it: open, nothing chosen. */
test("an Inbox whose task list could not be read says so, never that nothing needs you, and Retry reads the list again", async () => {
  let retried = 0;

  const tasks = tasksControl({
    listFailed: true,
    onRetryList: () => {
      retried += 1;
    },
  });

  const page = await mount(createElement(DesktopInbox, { tasks }), INBOX_AT);
  const failure = readFailure(page);
  assertSaidAlike(failure, "The inbox could not be read.");
  assert.doesNotMatch(page.textContent ?? "", /Nothing needs you/u);
  assert.equal(page.querySelector('[role="status"]') === null, true, "no loading placeholder");
  failure.retry();
  assert.equal(retried, 1);
});

const REVISION: DescriptionRevisionLine = {
  seq: 2,
  lastEdit: {
    actor: DESCRIPTION_ACTOR.DEVELOPER,
    by: { userId: "user-charles", name: "Charles Pan" },
    at: 20,
    duringCall: false,
  },
  startedAt: 20,
  changes: 2,
};

/** The description's version history whose chosen version could not be read, its sections open where `sections` says. */
async function versionNotRead(sections: boolean, onRetryVersion: () => void): Promise<HTMLElement> {
  const base = tasksControl();

  const history = {
    ...base.history,
    open: true,
    list: { kind: HISTORY_READ.READY, revisions: [REVISION], earlier: undefined } as const,
    selected: REVISION.seq,
    viewing: { line: REVISION, current: true, read: { kind: HISTORY_READ.FAILED } } as const,
    spot: sections
      ? { revision: REVISION.seq, opened: { seq: REVISION.seq, heading: undefined } }
      : undefined,
    onRetryVersion,
  };

  const tasks = tasksControl({
    page: TASKS_PAGE.TASK,
    activeTaskId: DOCUMENT_TASK.id,
    region: { kind: TASK_REGION.READY, task: DOCUMENT_TASK },
    history,
  });

  return mount(
    createElement(DesktopVersionHistory, {
      sidebar: {
        collapsed: false,
        compact: false,
        overlay: SIDEBAR_OVERLAY.CLOSED,
        width: 264,
        onToggle: ignore,
        onOverlay: ignore,
        onResize: ignore,
        staged: false,
      },
      room: SHELL_ROOM.WIDE,
      history: {
        canGoBack: false,
        canGoForward: false,
        onBack: ignore,
        onForward: ignore,
        steps: { back: [], forward: [] },
        onGoTo: ignore,
      },
      subject: taskVersionSubject(tasks, undefined),
      account: { status: ACCOUNT_STATUS.SIGNED_IN, email: "dev@example.com", provider: "github" },
      onExit: ignore,
      onRestored: ignore,
    }),
  );
}

/** The Retry in a region's alert, which reads the version again. */
function retryIn(region: Element | null): HTMLButtonElement | undefined {
  const alert = region?.querySelector('[role="alert"]');

  return [...(alert?.querySelectorAll<HTMLButtonElement>("button") ?? [])].find(
    (each) => each.textContent === "Retry",
  );
}

test("a version history whose version could not be read says so on its page and over the sections it opened, each with Retry, and no placeholder", async () => {
  let retried = 0;

  const page = await versionNotRead(true, () => {
    retried += 1;
  });

  const sections = page.querySelector("section[aria-label='Sections changed']");
  const version = page.querySelector(".version-page");
  assert.match(sections?.textContent ?? "", /The sections it changed could not be read\./u);
  assert.match(version?.textContent ?? "", /The version could not be read\./u);
  assert.equal(page.querySelector('[role="status"]') === null, true, "no placeholder stands");
  assert.equal(page.querySelector(".ui-skeleton") === null, true, "no block stands");
  act(() => retryIn(sections)?.click());
  act(() => retryIn(version)?.click());
  assert.equal(retried, 2, "each Retry reads the version again");
});

test("a version history whose version could not be read says so on its page with Retry where no sections are open", async () => {
  let retried = 0;

  const page = await versionNotRead(false, () => {
    retried += 1;
  });

  const version = page.querySelector(".version-page");
  assert.match(version?.textContent ?? "", /The version could not be read\./u);
  assert.equal(page.querySelectorAll('[role="alert"]').length, 1);
  act(() => retryIn(version)?.click());
  assert.equal(retried, 1);
});
