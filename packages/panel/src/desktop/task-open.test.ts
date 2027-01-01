// @vitest-environment jsdom

import assert from "node:assert/strict";
import { CLAUDE_CODE_TOOL } from "@repo/features/agent-tools";
import { INBOX_SCOPE_KIND, TRANSCRIPT_KIND } from "@repo/features/agent-view";
import {
  AGENT_DELEGATE_TOOL,
  AGENT_KIND,
  AGENT_STATUS,
  type AgentSummary,
  CHECK_SUMMARY,
  type ListedAgent,
  PULL_REQUEST_STATE,
} from "@repo/features/agent-wire";
import { INBOX_STATUS, INBOX_WIRE_VERSION } from "@repo/features/inbox-wire";
import { LINK_DESTINATION } from "@repo/features/link-grammar";
import { LIVE_READ } from "@repo/features/live-wire";
import { MANAGER_VIEW } from "@repo/features/manager-overview-model";
import { PAGE_OWNER, PAGE_SHOWER } from "@repo/features/page-wire";
import { TASK_PRIORITY, TASK_STATUS, type Task } from "@repo/features/task-wire";
import { TASK_REGION, TASKS_PAGE } from "@repo/features/tasks-model";
import { IDLE_TASKS_VIEW, TASKS_READ, type TasksView } from "@repo/features/tasks-view";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { RUN_PROFILE } from "@repo/host/app-state";
import { POOL_INDEX, POOL_KIND } from "@repo/host/pool-rows";
import { APP_COMMAND } from "@repo/settings/shortcuts";
import { loadMarkdown } from "@repo/ui/markdown-load";
import { agentTab, changesTab, pageTab, STRIP_TAB_KIND } from "@repo/ui/tab-strip-model";
import { MESSAGE_ROLE, type WireRecord } from "@repo/wire";
import { act, createElement, Profiler } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from "vitest";
import { useAgentRoute } from "../agent-route.js";
import { runAppCommand } from "../app-commands.js";
import { useAutomationsRoute } from "../automations-route.js";
import {
  type InboxMailThread,
  type InboxRoute,
  useInboxMailThread,
  useInboxRoute,
} from "../inbox-route.js";
import { useHistoryRows } from "../places/history-rows.js";
import { useLinkReads } from "../places/link-reads.js";
import { usePlaceArrivals } from "../places/place-binding.js";
import { usePlaceLeave } from "../places/place-leave.js";
import { useWindowPlace } from "../places/routed-places.js";
import { useRoutedStanding, useWindowHistory } from "../places/window-history.js";
import { SHELL_ROOM, type ShellRoom } from "../shell-room.js";
import { SHORTCUT_SUBJECT, shortcutSubject, useShortcutTarget } from "../shortcut-target.js";
import { useTaskRoute } from "../task-route.js";
import { withPullRequest } from "../tasks/by-pull-request.js";
import { MAIN_TAB, PULL_REQUEST_VIEW } from "../tasks/task-tab-model.js";
import { loadTasksFixture } from "../tasks/tasks-fixture-loader.js";
import { type SidePanelControl, useSidePanel } from "../tasks/use-side-panel.js";
import { NO_LOOKS } from "../tasks/use-task-looks.js";
import { useTaskWorkspaceOf } from "../tasks/use-task-relation-writes.js";
import { type TasksControl, useTasksTab } from "../tasks/use-tasks-tab.js";
import { fakeActPort, fakeActPortCalls } from "../testing/app-bridge.js";
import { fakeAppPlatform, QUIET_PANEL } from "../testing/app-platform.js";
import { handState, writeExperiments } from "../testing/app-state.js";
import { settle, withQueryClient } from "../testing/copy-feedback.js";
import { installScrollIntoView } from "../testing/scroll-into-view.js";
import {
  agentsControl,
  taskAgentsOf,
  tasksControl,
  tellingTranscripts,
} from "../testing/tasks-control.js";
import { windowRouter } from "../testing/window-router.js";
import { useVersionHistoryRoute } from "../version-history-route.js";
import { useHomeRoute, useUnknownWorkspaceRoute } from "../workspace-routes.js";
import { DesktopTasks } from "./desktop-tasks.js";
import { prefetchAgentPlaces } from "./pages-on-demand.js";

const TASK: Task = {
  id: "7b0f5f3e-2c1d-4c7a-9a55-5e3b6f1d2a10",
  workspaceId: "workspace-personal",
  name: "Teammate invitations",
  createdAt: 1,
  updatedAt: 2,
  repository: null,
  description: { body: "", assumptions: [] },
};

const AGENT: AgentSummary = {
  id: "8c1a6a4f-3d2e-4d8b-8b66-6f4c7a2e3b21",
  taskId: TASK.id,
  model: "anthropic/claude-opus-5.5",
  effort: "high",
  title: "Invite expiry job",
  createdAt: 1,
  status: AGENT_STATUS.COMPLETED,
  turnId: null,
};

const MANAGER_ID = "9d2b7b50-4e3f-4e9c-9c77-7a5d8b3f4c32";

const roots: Root[] = [];

beforeEach(installScrollIntoView);

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.innerHTML = "";
  localStorage.clear();
  sessionStorage.clear();
});

function heldTranscript() {
  const telling = tellingTranscripts();

  return { followed: () => telling.asked.map((transcript) => transcript.agentId) };
}

const ROW = {
  id: TASK.id,
  workspaceId: TASK.workspaceId,
  name: TASK.name,
  createdAt: TASK.createdAt,
  updatedAt: TASK.updatedAt,
  repository: TASK.repository,
  agents: {
    total: 1,
    working: 0,
    pullRequestTotal: 0,
  },
};

function opened(input: { read: boolean; listed: boolean }): TasksControl {
  return tasksControl({
    tasks: [ROW],
    page: TASKS_PAGE.TASK,
    activeTaskId: TASK.id,
    region: input.read ? { kind: TASK_REGION.READY, task: TASK } : { kind: TASK_REGION.READING },
    mainTabs: {
      ...tasksControl().mainTabs,
      tabs: input.listed ? [agentTab(AGENT.id)] : [],
      tab: agentTab(AGENT.id),
      openAgents: input.listed ? [AGENT.id] : undefined,
    },
    agents: taskAgentsOf(
      agentsControl({
        agents: input.listed ? [AGENT] : undefined,
        agentIds: input.listed ? [AGENT.id] : undefined,
      }),
    ),
  });
}

function mount(tasks: TasksControl, room: ShellRoom = SHELL_ROOM.WIDE) {
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  roots.push(root);

  const draw = (next: TasksControl) =>
    act(() =>
      root.render(
        windowRouter().provide(
          withQueryClient(
            createElement(DesktopTasks, {
              looks: NO_LOOKS,
              tasks: next,
              room,
            }),
          ),
        ),
      ),
    );

  draw(tasks);

  return { container, draw };
}

test("a task opened on an agent whose list is still read follows the agent's transcript at once", async () => {
  const held = heldTranscript();

  await prefetchAgentPlaces();
  writeExperiments({});
  mount(opened({ read: true, listed: false }));
  await settle();

  assert.deepEqual(
    held.followed(),
    [AGENT.id],
    "the transcript is followed before the list answers",
  );
});

test("a task whose description was never read and could not be read draws from its listed row, offering Try again in the description's place", async () => {
  handState({}, { tasks: { ...IDLE_TASKS_VIEW, tasks: [ROW] } });
  const failed = opened({ read: false, listed: true });

  const page = mount({
    ...failed,
    region: { kind: TASK_REGION.FAILED },
    mainTabs: { ...failed.mainTabs, tab: MAIN_TAB.OVERVIEW },
  });

  await settle();

  const document = page.container.querySelector(".desktop-document");
  assert.match(document?.textContent ?? "", /Teammate invitations/u, "the title, from the row");
  assert.match(document?.textContent ?? "", /Couldn't load the description\./u);
  assert.ok(
    [...(document?.querySelectorAll("button") ?? [])].some((button) =>
      /Try again/u.test(button.textContent ?? ""),
    ),
    "Try again, in the description's place",
  );
});

function shownNames(container: HTMLElement, name: string): number {
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  let count = 0;

  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    if (node.textContent?.trim() === name && node.parentElement?.closest("[hidden]") === null)
      count += 1;
  }

  return count;
}

test("a task's details in a wide room name the task once, in the document, and an agent's tab keeps the bar naming it", async () => {
  handState({}, { tasks: { ...IDLE_TASKS_VIEW, tasks: [ROW] } });
  const read = opened({ read: true, listed: true });
  const page = mount({ ...read, mainTabs: { ...read.mainTabs, tab: MAIN_TAB.OVERVIEW } });
  await settle();

  expect(shownNames(page.container, TASK.name)).toBe(1);

  page.draw(read);
  await settle();

  expect(shownNames(page.container, TASK.name)).toBeGreaterThan(0);
  expect(page.container.querySelector(".desktop-document")?.closest("[hidden]")).not.toBeNull();
});

test.each([
  ["a wide room", SHELL_ROOM.WIDE, true],
  ["a phone", SHELL_ROOM.NARROW, false],
])(
  "a task's details in %s outline its headings only where there is room beside the words",
  async (_, room, outlined) => {
    await loadMarkdown();
    vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(390);
    const box = new DOMRect();
    vi.spyOn(Element.prototype, "getClientRects").mockReturnValue(
      Object.assign([box], { item: () => box }),
    );
    onTestFinished(() => {
      vi.restoreAllMocks();
    });
    handState({}, { tasks: { ...IDLE_TASKS_VIEW, tasks: [ROW] } });
    const read = opened({ read: true, listed: true });
    const task = { ...TASK, description: { body: "## Context\n\nWhy.", assumptions: [] } };

    const page = mount(
      {
        ...read,
        region: { kind: TASK_REGION.READY, task },
        mainTabs: { ...read.mainTabs, tab: MAIN_TAB.OVERVIEW },
      },
      room,
    );

    await settle();

    expect(
      page.container.querySelector(".description-document-body .ui-markdown-heading"),
    ).not.toBeNull();
    expect(page.container.querySelector(".ui-document-outline") !== null).toBe(outlined);
    expect(page.container.querySelector("[data-outlined]") !== null).toBe(outlined);
  },
);

const PERSONAL = {
  id: "workspace-personal",
  name: "Personal",
  slug: "personal",
  role: WORKSPACE_ROLE.OWNER,
  github: null,
};

const ACME = {
  id: "workspace-acme",
  name: "Acme",
  slug: "acme",
  role: WORKSPACE_ROLE.MEMBER,
  github: null,
};

const ADA = {
  userId: "ada",
  name: "Ada",
  email: "ada@acme.test",
  role: WORKSPACE_ROLE.OWNER,
  joinedAt: 1,
};

const GRACE = {
  userId: "grace",
  name: "Grace",
  email: "grace@acme.test",
  role: WORKSPACE_ROLE.MEMBER,
  joinedAt: 2,
};

test("a phone's head names the pull request, and Back from a pushed Checks goes up to it", async () => {
  const read = opened({ read: true, listed: true });
  const address = { repository: "acme/web", number: 7 };
  let ups = 0;

  const on = (
    view: (typeof PULL_REQUEST_VIEW)[keyof typeof PULL_REQUEST_VIEW],
    file?: string,
  ): TasksControl => ({
    ...read,
    sidePanel: {
      ...read.sidePanel,
      open: true,
      fullScreen: true,
      fullScreenOnly: true,
      tab: changesTab(address),
      changes: [changesTab(address)],
      strip: [changesTab(address)],
      pullRequestViews: withPullRequest(new Map(), address, { view, file }),
      onPullRequestUp: () => {
        ups += 1;
      },
    },
  });

  const page = mount(on(PULL_REQUEST_VIEW.CONVERSATION), SHELL_ROOM.NARROW);
  await settle();
  const title = () => page.container.querySelector(".ui-toolbar-title")?.textContent;

  expect(title()).toBe("acme/web › #7");

  page.draw(on(PULL_REQUEST_VIEW.CHECKS));
  await settle();
  expect(title()).toBe("Checks");

  act(() =>
    page.container.querySelector<HTMLElement>('[aria-label="Back to Pull request"]')?.click(),
  );
  expect(ups).toBe(1);

  page.draw(on(PULL_REQUEST_VIEW.FILES, "src/seats.ts"));
  await settle();
  expect(title()).toBe("seats.ts");
  expect(page.container.querySelector('[aria-label="Back to Files changed"]')).not.toBeNull();
});

const STATUS_KEYS = [APP_COMMAND.SET_STATUS];

function StatusKeyHolder(): null {
  useShortcutTarget(shortcutSubject(SHORTCUT_SUBJECT.TASK, TASK.id), STATUS_KEYS);

  return null;
}

test("a place taking or leaving a task's keys does not redraw its open page, whose menu prints them", async () => {
  const row = { ...ROW, status: TASK_STATUS.TODO, priority: TASK_PRIORITY.NONE };
  handState({}, { tasks: { ...IDLE_TASKS_VIEW, tasks: [row] } });
  const read = opened({ read: true, listed: true });
  let draws = 0;
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  const holder = createRoot(document.createElement("div"));
  roots.push(root, holder);

  act(() =>
    root.render(
      windowRouter().provide(
        withQueryClient(
          createElement(
            Profiler,
            {
              id: "page",
              onRender: () => {
                draws += 1;
              },
            },
            createElement(DesktopTasks, {
              looks: NO_LOOKS,
              tasks: { ...read, mainTabs: { ...read.mainTabs, tab: MAIN_TAB.OVERVIEW } },
              room: SHELL_ROOM.NARROW,
            }),
          ),
        ),
      ),
    ),
  );
  await settle();

  const settled = draws;
  act(() => holder.render(createElement(StatusKeyHolder)));
  act(() => holder.render(null));
  expect(draws).toBe(settled);

  act(() => container.querySelector<HTMLElement>('[aria-label="Task actions"]')?.click());
  await settle();

  const statusItem = [...document.querySelectorAll<HTMLElement>("[role^=menuitem]")].find((each) =>
    each.textContent?.startsWith("Status"),
  );

  assert.ok(statusItem);
  expect(statusItem.querySelector("kbd")).toBeNull();
  act(() => holder.render(createElement(StatusKeyHolder)));
  expect(statusItem.querySelector("kbd")).not.toBeNull();
});

test("the open task's menu offers every member of its workspace as assignee", async () => {
  const row = { ...ROW, status: TASK_STATUS.TODO, priority: TASK_PRIORITY.NONE };

  handState(
    {},
    {
      tasks: { ...IDLE_TASKS_VIEW, tasks: [row] },
      [LIVE_READ.WORKSPACE_MEMBERS]: { [PERSONAL.id]: { rows: { members: [ADA, GRACE] } } },
    },
  );

  const read = opened({ read: true, listed: true });

  const page = mount(
    {
      ...read,
      workspaces: [PERSONAL],
      me: ADA.userId,
      mainTabs: { ...read.mainTabs, tab: MAIN_TAB.OVERVIEW },
    },
    SHELL_ROOM.NARROW,
  );

  await settle();

  act(() => page.container.querySelector<HTMLElement>('[aria-label="Task actions"]')?.click());
  await settle();

  const item = (name: string) =>
    [...document.querySelectorAll<HTMLElement>("[role^=menuitem]")].find((each) =>
      each.textContent?.includes(name),
    );

  act(() => item("Assignee")?.click());
  await settle();

  expect(item(GRACE.name)).toBeDefined();
});

test("on a phone, an agent's title opens its menu, and Details lists its Inbox, task, pull requests and sub-agents", async () => {
  const pullRequest = {
    url: "https://github.com/acme/app/pull/42",
    number: 42,
    title: "Expire invites",
    state: PULL_REQUEST_STATE.OPEN,
    checks: CHECK_SUMMARY.PASSING,
    additions: 1,
    deletions: 0,
    changedFiles: 1,
  };

  const delegated = (toolCallId: string, tool: string, input: WireRecord) => ({
    type: `tool-${tool}`,
    toolCallId,
    state: "output-available",
    input,
    output: "Done.",
  });

  const waiting = {
    id: "1f2e3d4c-5b6a-4978-8675-6a5b4c3d2e1f",
    agentId: AGENT.id,
    key: "a1b2",
    revision: 1,
    version: INBOX_WIRE_VERSION,
    title: "Expire after 7 days?",
    needsReply: true,
    status: INBOX_STATUS.OPEN,
    postedAt: 1_000,
    updatedAt: 1_000,
  };

  handState(
    {},
    {
      tasks: { ...IDLE_TASKS_VIEW, workspaces: [PERSONAL], tasks: [ROW] },
      [LIVE_READ.INBOX_ITEMS]: { rows: { [INBOX_SCOPE_KIND.TASK]: { [TASK.id]: [waiting] } } },
    },
  );

  tellingTranscripts().tell(
    { kind: TRANSCRIPT_KIND.AGENT, agentId: AGENT.id },
    {
      messages: [
        {
          id: "reply",
          seq: 1,
          role: MESSAGE_ROLE.ASSISTANT,
          parts: [
            delegated("own", AGENT_DELEGATE_TOOL, { task: "List every invite caller" }),
            delegated("native", CLAUDE_CODE_TOOL.AGENT, { prompt: "Read the schema" }),
          ],
        },
      ],
      cursor: "1:0",
      status: AGENT_STATUS.COMPLETED,
      title: null,
      caughtUp: true,
    },
  );

  const read = opened({ read: true, listed: true });
  const onChoose = vi.fn();
  const onOpen = vi.fn();
  const onOpenThreads = vi.fn();
  const onCloseThreads = vi.fn();

  const drawn = (threads: { itemId: string } | undefined): TasksControl => ({
    ...read,
    agentThreads: { shown: () => threads, onOpen: onOpenThreads, onClose: onCloseThreads },
    workspaces: [PERSONAL],
    mainTabs: { ...read.mainTabs, onChoose },
    sidePanel: { ...read.sidePanel, onOpen },
    agents: taskAgentsOf(
      agentsControl({
        agents: [AGENT],
        agentIds: [AGENT.id],
        pullRequests: new Map([[AGENT.id, pullRequest]]),
      }),
    ),
  });

  const { container, draw } = mount(drawn(undefined), SHELL_ROOM.NARROW);

  await settle();

  const press = async (element: HTMLElement | null | undefined) => {
    expect(element).toBeTruthy();
    act(() => element?.click());
    await settle();
  };

  const items = () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
  const item = (words: string) => items().find((each) => each.textContent?.includes(words));
  const details = () => container.querySelector<HTMLElement>('[aria-label="Details"]');

  expect(container.querySelector('[aria-label="Agent actions"]')).toBeNull();

  await press(details());

  expect(item("#42 Expire invites")).toBeDefined();
  expect(item("List every invite caller")).toBeDefined();
  expect(item("Read the schema")).toBeUndefined();

  await press(item("List every invite caller"));

  expect(onOpen).toHaveBeenCalledWith(
    expect.objectContaining({ kind: STRIP_TAB_KIND.SUBAGENT, subagent: "own" }),
    undefined,
  );

  await press(details());
  await press(item("Task"));

  expect(onChoose).toHaveBeenCalledWith(MAIN_TAB.OVERVIEW);

  await press(details());

  expect(items()[0]?.textContent).toBe("Inbox1 thread");

  await press(items()[0]);

  expect(onOpenThreads).toHaveBeenCalledWith(TASK.id, AGENT.id, waiting.id);

  draw(drawn({ itemId: waiting.id }));
  await settle();

  expect(container.querySelector("h1")?.textContent).toBe("Inbox");
  expect(details()).toBeNull();

  await press(container.querySelector<HTMLElement>(`[aria-label="Back to ${AGENT.title}"]`));

  expect(onCloseThreads).toHaveBeenCalledWith(TASK.id, AGENT.id);

  draw(drawn(undefined));
  await settle();

  const title = () => container.querySelector<HTMLElement>("h1 button");
  await press(title());
  await press(item("Rename"));

  expect(title()).toBeNull();
  expect(container.querySelector('[aria-label="Agent name"]')?.closest("[hidden]")).toBeNull();
});

const LISTED = {
  ...IDLE_TASKS_VIEW,
  listStatus: TASKS_READ.READY,
  workspaces: [PERSONAL, ACME],
  tasks: [{ ...ROW, id: "alerts", workspaceId: ACME.id, name: "Alerts" }],
};

const BILLING_EXPORT = "1a7b3d5f-9c2e-4f40-8b68-2d3e4f5a6b71";

const IDLE_RUN = { fixtureMode: false, profile: "idle" };

type FollowedSteps = ReturnType<typeof useWindowHistory>;

function FollowedHistory({
  tasks: shown,
  inbox: route,
  room,
  onHistory,
}: {
  tasks: TasksControl;
  inbox: InboxRoute;
  room: ShellRoom;
  onHistory: (history: FollowedSteps) => void;
}) {
  onHistory(
    useWindowHistory({
      known: true,
      link: undefined,
      routed: useRoutedStanding(),
      automations: useAutomationsRoute({ narrow: false }),
      versionHistory: useVersionHistoryRoute({ narrow: false }),
      inbox: route,
      room,
      rows: useHistoryRows(),
      tasks: shown,
    }),
  );

  return null;
}

function mountTab(
  listed: TasksView = LISTED,
  run = IDLE_RUN,
  drawsPage = false,
  followsHistory = false,
  room: ShellRoom = SHELL_ROOM.WIDE,
) {
  let control: TasksControl | undefined;
  let inbox: InboxRoute | undefined;
  let mail: InboxMailThread | undefined;
  let history: FollowedSteps | undefined;
  let tasks = listed;
  const drawn: (string | undefined)[] = [];

  function Probe() {
    const placeLeave = usePlaceLeave();
    const homeView = useHomeRoute({ listed: () => control?.workspace?.slug });

    control = useTasksTab({
      tasks,
      run,
      signedIn: true,
      account: "dev@example.com",
      shown: true,
      onOpenIntegrations: () => undefined,
      onOpenApiKeys: () => undefined,
      onOpenSettings: () => undefined,
      placeLeave,
      room,
      agentView: useAgentRoute(),
      unknownWorkspaceView: useUnknownWorkspaceRoute(),
      homeView,
      taskView: useTaskRoute(),
      place: useWindowPlace().place,
      arrivals: usePlaceArrivals(),
      linkReads: useLinkReads(),
      visitTask: () => false,
      openTask: () => false,
      landIn: () => false,
    }).control;
    inbox = useInboxRoute();
    mail = useInboxMailThread(MANAGER_ID);
    drawn.push(control.activeTaskId);

    return followsHistory
      ? createElement(FollowedHistory, {
          tasks: control,
          inbox,
          room,
          onHistory: (followed) => {
            history = followed;
          },
        })
      : drawsPage
        ? createElement(DesktopTasks, { looks: NO_LOOKS, tasks: control })
        : null;
  }

  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  roots.push(root);
  const router = windowRouter();
  const draw = () => root.render(router.provide(withQueryClient(createElement(Probe))));
  act(draw);

  return {
    router,
    control: () => control ?? assert.fail("the tab stands"),
    inbox: () => inbox ?? assert.fail("the Inbox's route stands"),
    mail: () => mail ?? assert.fail("the Manager's Mail view stands"),
    history: () => history ?? assert.fail("the window's history stands"),
    drawnFrom: (at: number) =>
      drawn.slice(at).filter((taskId, index, all) => index === 0 || all[index - 1] !== taskId),
    draws: () => drawn.length,
    list: (next: TasksView) => {
      tasks = next;
      act(draw);
    },
  };
}

test("a link to a kept Inbox item whose task the list no longer carries opens in the workspace the service names, since the row names none", async () => {
  const itemId = "5d1e2f3a-4b5c-4d6e-8f70-819203a4b5c6";

  const kept = {
    id: itemId,
    agentId: AGENT.id,
    key: "b5c6",
    revision: 1,
    version: INBOX_WIRE_VERSION,
    title: "Retry failed emails?",
    needsReply: true,
    status: INBOX_STATUS.OPEN,
    postedAt: 1_000,
    updatedAt: 1_000,
  };

  handState(
    {},
    {
      tasks: LISTED,
      [LIVE_READ.INBOX_ITEMS]: { rows: { [INBOX_SCOPE_KIND.TASK]: { "aged-out": [kept] } } },
    },
  );

  fakeActPort({
    ...fakeActPortCalls(),
    [ACT_KIND.TASKS_SELECT]: () => Promise.resolve(true),
    [ACT_KIND.AGENTS_INBOX_ITEM_HOME]: () =>
      Promise.resolve({ agentId: AGENT.id, taskId: "aged-out", workspaceId: ACME.id }),
  });

  const tab = mountTab();
  await settle();
  act(() =>
    tab.control().onOpenLink({
      workspace: PERSONAL.slug,
      place: { kind: LINK_DESTINATION.INBOX_ITEM, itemId },
    }),
  );
  await settle();

  assert.deepEqual(tab.inbox().chosen, {
    taskId: "aged-out",
    itemAgentId: AGENT.id,
    itemId,
    opened: true,
  });
  assert.equal(tab.control().workspace?.id, ACME.id);
});

test("a Manager's thread opened from Drafts & sent is one step back, even once the page opens the thread it was asked for", async () => {
  const { tab, manager, openRoot, back } = await mountReleaseManager();
  act(() => tab.router.history.push(`/${PERSONAL.slug}/drafts`));
  await settle();
  const opened = tab.router.addresses().length;

  act(() => tab.control().onOpenThread(manager.id, "7b2d40e8"));
  await settle();
  await openRoot();

  expect(tab.router.addresses().slice(opened)).toEqual([
    expect.stringMatching(new RegExp(`/agent/${manager.id}$`, "u")),
  ]);

  await back();

  expect(tab.router.history.location.pathname).toBe(`/${PERSONAL.slug}/drafts`);
});

async function mountReleaseManager(room: ShellRoom = SHELL_ROOM.WIDE) {
  const manager: ListedAgent = {
    ...AGENT,
    id: MANAGER_ID,
    taskId: null,
    workspaceId: PERSONAL.id,
    repository: null,
    title: "Release manager",
    kind: AGENT_KIND.MANAGER,
  };

  const listed = { ...LISTED, listed: true, taskAgents: [manager] };
  handState({}, { tasks: listed });
  fakeActPort(fakeActPortCalls());
  const uninstall = fakeAppPlatform(QUIET_PANEL);
  onTestFinished(uninstall);
  const tab = mountTab(listed, IDLE_RUN, false, true, room);
  await settle();
  const held = () => tab.control().managerPages.of(manager.id);

  const openReply = async () => {
    act(() =>
      tab.control().onOpenLink({
        workspace: PERSONAL.slug,
        place: { kind: LINK_DESTINATION.MESSAGE, agentId: manager.id, messageId: "c4f1a9e2" },
      }),
    );
    await settle();
  };

  const openRoot = async () => {
    act(() => held().besideThread.setState(() => "7b2d40e8"));
    await settle();
  };

  const back = async () => {
    act(() => tab.history().onBack());
    await settle();
  };

  return { tab, manager, held, openReply, openRoot, back };
}

test("a link to a reply in a Manager's thread is one step back, even once the page opens the thread around it", async () => {
  const { tab, manager, openReply, openRoot, back } = await mountReleaseManager();
  act(() => tab.router.history.push(`/${PERSONAL.slug}/drafts`));
  await settle();
  const opened = tab.router.addresses().length;

  await openReply();
  await openRoot();

  expect(tab.router.addresses().slice(opened)).toEqual([
    expect.stringMatching(new RegExp(`/agent/${manager.id}$`, "u")),
  ]);

  await back();

  expect(tab.router.history.location.pathname).toBe(`/${PERSONAL.slug}/drafts`);
});

test("each item opened in a Manager's Mail view is a step, so going back returns to the item before it", async () => {
  const { tab, manager, held, back } = await mountReleaseManager();
  act(() => tab.router.history.push(`/${PERSONAL.slug}/agent/${manager.id}`));
  await settle();
  act(() => held().view.setState(() => MANAGER_VIEW.INBOX));
  await settle();

  act(() => tab.mail().onThread("first-item", false));
  await settle();
  act(() => tab.mail().onThread("second-item", false));
  await settle();
  await back();

  expect(tab.mail().thread).toBe("first-item");
  expect(held().view.state).toBe(MANAGER_VIEW.INBOX);
});

test("a Manager's address naming a Mail item is one step back, even once its page stands on the Inbox tab", async () => {
  const { tab, manager, held, back } = await mountReleaseManager();
  act(() => tab.router.history.push(`/${PERSONAL.slug}/drafts`));
  await settle();
  const opened = tab.router.addresses().length;
  act(() => tab.router.history.push(`/${PERSONAL.slug}/agent/${manager.id}?thread=first-item`));
  await settle();
  act(() => held().view.setState(() => MANAGER_VIEW.INBOX));
  await settle();

  expect(tab.router.addresses().length).toBe(opened + 1);

  await back();

  expect(tab.router.history.location.pathname).toBe(`/${PERSONAL.slug}/drafts`);
});

test("on a phone, a Manager's view is a page over its chat: back lands on the chat, then on the place before the Manager", async () => {
  const { tab, manager, held, back } = await mountReleaseManager(SHELL_ROOM.NARROW);
  const place = () => tab.router.history.location.pathname;
  const chat = `/${PERSONAL.slug}/agent/${manager.id}`;
  act(() => tab.router.history.push(`/${PERSONAL.slug}/drafts`));
  await settle();
  act(() => tab.router.history.push(chat));
  await settle();
  act(() => held().view.setState(() => MANAGER_VIEW.OVERVIEW));
  await settle();
  await back();

  expect([place(), held().view.state]).toEqual([chat, MANAGER_VIEW.MESSAGES]);

  await back();

  expect(place()).toBe(`/${PERSONAL.slug}/drafts`);
});

test("on a phone, going up from a Manager's view opened with no chat behind it puts the chat in its place", async () => {
  const { tab, manager, held, back } = await mountReleaseManager(SHELL_ROOM.NARROW);
  const address = `/${PERSONAL.slug}/agent/${manager.id}`;
  act(() => tab.router.history.push(`/${PERSONAL.slug}/drafts`));
  await settle();
  act(() => held().view.setState(() => MANAGER_VIEW.OVERVIEW));
  act(() => tab.router.history.push(address));
  await settle();

  act(() =>
    tab
      .history()
      .behind.upTo({ address, manager: { view: MANAGER_VIEW.MESSAGES, threads: undefined } }, () =>
        held().view.setState(() => MANAGER_VIEW.MESSAGES),
      ),
  );
  await settle();

  expect(held().view.state).toBe(MANAGER_VIEW.MESSAGES);

  await back();

  expect(tab.router.history.location.pathname).toBe(`/${PERSONAL.slug}/drafts`);
});

test("switching a Manager's tab while a link's reply is still being found is a step of its own", async () => {
  const { tab, manager, held, openReply } = await mountReleaseManager();
  act(() => tab.router.history.push(`/${PERSONAL.slug}/drafts`));
  await settle();
  const opened = tab.router.addresses().length;
  await openReply();
  act(() => held().view.setState(() => MANAGER_VIEW.OVERVIEW));
  await settle();
  const managerAddress = expect.stringMatching(new RegExp(`/agent/${manager.id}$`, "u"));

  expect(tab.router.addresses().slice(opened)).toEqual([managerAddress, managerAddress]);
});

test("a link's reply found after going back past it leaves the earlier Manager visit it lands on as it was", async () => {
  const { tab, manager, openReply, openRoot } = await mountReleaseManager();
  const visited = tab.router.addresses().length;
  act(() => tab.router.history.push(`/${PERSONAL.slug}/agent/${manager.id}`));
  await settle();
  act(() => tab.router.history.push(`/${PERSONAL.slug}/drafts`));
  await settle();
  await openReply();
  act(() => tab.router.history.go(-2));
  await settle();
  await openRoot();
  const managerAddress = expect.stringMatching(new RegExp(`/agent/${manager.id}$`, "u"));

  expect(tab.router.addresses().slice(visited)).toEqual([managerAddress, managerAddress]);
});

test("switching workspace from a list page keeps the list page it left as a step back", async () => {
  handState({}, { tasks: LISTED });
  fakeActPort(fakeActPortCalls());

  const tab = mountTab();
  await settle();
  act(() => tab.control().onChooseWorkspace(PERSONAL.id));
  await settle();
  act(() => tab.router.history.push(`/${PERSONAL.slug}/automations`));
  await settle();
  act(() => tab.control().onChooseWorkspace(ACME.id));
  await settle();

  assert.deepEqual(tab.router.addresses().slice(-2), [
    `/${PERSONAL.slug}/automations`,
    `/${ACME.slug}/automations`,
  ]);
});

test("a task opened from a list in a wide room lands on its details, not on an agent's tab", async () => {
  const open = { ...LISTED, activeTaskId: "alerts" };
  handState({}, { tasks: open });
  fakeActPort({ ...fakeActPortCalls(), [ACT_KIND.TASKS_SELECT]: () => Promise.resolve(true) });

  const tab = mountTab(open);
  await settle();
  act(() => tab.control().onSelect("alerts"));
  await settle();

  assert.equal(tab.control().mainTabs.tab, MAIN_TAB.OVERVIEW);
});

const BILLING_ROW = { ...ROW, id: BILLING_EXPORT, workspaceId: ACME.id, name: "Billing export" };

const ALERTS_OPEN = { ...LISTED, tasks: [...LISTED.tasks, BILLING_ROW], activeTaskId: "alerts" };

test("a pressed task draws before the service answers its select, and the open task's keys act on it, not on the task left", async () => {
  const settled: string[] = [];
  handState({}, { tasks: ALERTS_OPEN });
  fakeActPort({
    ...fakeActPortCalls(),
    [ACT_KIND.TASKS_SELECT]: () => new Promise<boolean>(() => undefined),
    [ACT_KIND.TASKS_SET_STANDING]: ({ taskId }) => {
      settled.push(taskId);

      return Promise.resolve(true);
    },
  });

  const tab = mountTab(ALERTS_OPEN, IDLE_RUN, true);
  await settle();
  act(() => tab.control().onSelect(BILLING_EXPORT));

  assert.equal(tab.control().activeTaskId, BILLING_EXPORT);
  assert.equal(document.querySelector("h1")?.textContent, BILLING_ROW.name);
  act(() => assert.ok(runAppCommand(APP_COMMAND.MARK_TASK_DONE)));
  await settle();

  assert.deepEqual(settled, [BILLING_EXPORT]);
});

test("a select the service refuses draws the task left again, and no other task between", async () => {
  handState({}, { tasks: ALERTS_OPEN });
  fakeActPort({ ...fakeActPortCalls(), [ACT_KIND.TASKS_SELECT]: () => Promise.resolve(false) });

  const tab = mountTab(ALERTS_OPEN);
  await settle();
  const pressedAt = tab.draws();
  act(() => tab.control().onSelect(BILLING_EXPORT));
  await settle();

  assert.deepEqual(tab.drawnFrom(pressedAt), [BILLING_EXPORT, "alerts"]);
});

test("a second press made before the service answers the first keeps the second task drawn when the first's answer lands", async () => {
  const payroll = { ...ROW, id: "payroll", workspaceId: ACME.id, name: "Payroll" };
  const open = { ...ALERTS_OPEN, tasks: [...ALERTS_OPEN.tasks, payroll] };
  handState({}, { tasks: open });
  fakeActPort({
    ...fakeActPortCalls(),
    [ACT_KIND.TASKS_SELECT]: () => new Promise<boolean>(() => undefined),
  });

  const tab = mountTab(open);
  await settle();
  const pressedAt = tab.draws();
  act(() => tab.control().onSelect(BILLING_EXPORT));
  act(() => tab.control().onSelect(payroll.id));
  tab.list({ ...open, activeTaskId: BILLING_EXPORT });
  await settle();

  assert.deepEqual(tab.drawnFrom(pressedAt), [BILLING_EXPORT, payroll.id]);
});

test("a pressed task the list does not carry names its workspace from its held record before the service answers its select", async () => {
  const held = { ...TASK, id: BILLING_EXPORT, workspaceId: ACME.id };
  let workspaceOf: ((taskId: string) => string | undefined) | undefined;
  handState(
    {},
    {
      tasks: { ...LISTED, activeTaskId: "alerts" },
      [LIVE_READ.HELD_TASK]: { [held.id]: { rows: { task: held } } },
    },
  );

  function Probe() {
    workspaceOf = useTaskWorkspaceOf();

    return null;
  }

  const root = createRoot(document.body.appendChild(document.createElement("div")));
  roots.push(root);
  act(() => root.render(windowRouter().provide(withQueryClient(createElement(Probe)))));
  await settle();

  assert.equal(workspaceOf?.(held.id), ACME.id);
});

test("a link to a Manager's page opened from elsewhere opens the page beside the Manager's chat", async () => {
  const manager = { ...AGENT, id: "9d2b7b50-4e3f-4e9c-9c77-7a5d8b3f4c32", taskId: null };
  const pageId = "2b8d4f6a-0c1e-4d3b-9a5f-7e9c1b3d5f7a";
  handState({}, { tasks: LISTED });

  fakeActPort({
    ...fakeActPortCalls(),
    [ACT_KIND.AGENTS_PAGE]: () =>
      Promise.resolve({
        agent: {
          ...manager,
          automationId: null,
          workspaceId: PERSONAL.id,
          repository: null,
          kind: AGENT_KIND.MANAGER,
        },
      }),
  });

  const tab = mountTab();
  await settle();
  act(() =>
    tab.control().onOpenLink({
      workspace: PERSONAL.slug,
      place: { kind: LINK_DESTINATION.PAGE, agentId: manager.id, pageId },
    }),
  );
  await settle();

  assert.equal(tab.control().sidePanel.open, true);
  assert.deepEqual(tab.control().sidePanel.tab, pageTab(pageId));
});

test("a link to a Manager's page abandoned for another navigation does not open when visiting the Manager later", async () => {
  const manager: ListedAgent = {
    ...AGENT,
    id: MANAGER_ID,
    taskId: null,
    workspaceId: PERSONAL.id,
    repository: null,
    title: "Release manager",
    kind: AGENT_KIND.MANAGER,
  };

  const pageId = "3c9e5a7b-1d2f-4e4c-8b6a-8f0d2c4e6a8b";
  const listed = { ...LISTED, taskAgents: [manager] };
  handState({}, { tasks: listed });
  fakeActPort({ ...fakeActPortCalls(), [ACT_KIND.TASKS_SELECT]: () => Promise.resolve(true) });

  const tab = mountTab(listed);
  await settle();
  act(() => {
    tab.control().onOpenLink({
      workspace: PERSONAL.slug,
      place: { kind: LINK_DESTINATION.PAGE, agentId: manager.id, pageId },
    });
    tab.control().onSelect("alerts");
  });
  await settle();

  act(() => tab.control().agentView.onOpen(manager.id));
  await settle();

  expect(tab.control().sidePanel.open).toBe(false);
  expect(tab.control().sidePanel.tab).not.toEqual(pageTab(pageId));
});

test("a page chosen in a Manager's side panel stands on the Manager", async () => {
  const manager = { ...AGENT, id: "9d2b7b50-4e3f-4e9c-9c77-7a5d8b3f4c32", taskId: null };
  const pageId = "2b8d4f6a-0c1e-4d3b-9a5f-7e9c1b3d5f7a";

  const page = {
    id: pageId,
    title: "Release plan",
    version: 1,
    at: 1,
    shownBy: { kind: PAGE_SHOWER.AGENT, agentId: manager.id },
  };

  handState(
    {},
    {
      tasks: LISTED,
      [LIVE_READ.PAGES]: {
        [PAGE_OWNER.TASK]: {},
        [PAGE_OWNER.AGENT]: { [manager.id]: { rows: [page] } },
      },
    },
  );

  fakeActPort({
    ...fakeActPortCalls(),
    [ACT_KIND.AGENTS_PAGE]: () =>
      Promise.resolve({
        agent: {
          ...manager,
          automationId: null,
          workspaceId: PERSONAL.id,
          repository: null,
          kind: AGENT_KIND.MANAGER,
        },
      }),
  });

  const tab = mountTab();
  await settle();
  act(() => tab.control().agentView.onOpen(manager.id));
  await settle();
  act(() => tab.control().sidePanel.onChoose(pageTab(pageId)));
  await settle();

  assert.deepEqual(
    tab.control().sidePanel.pages.map((each) => each.place),
    [{ agentId: manager.id }],
  );
});

test("a page the device kept for the task can be chosen before the task's pages are read", async () => {
  const pageId = "5d7f9b1c-3e5a-4b7c-9d1e-2f4a6b8c0d3e";
  const listed = { ...LISTED, listed: true, activeTaskId: "alerts" };

  handState(
    {},
    {
      tasks: listed,
      [LIVE_READ.PAGES]: { [PAGE_OWNER.TASK]: {}, [PAGE_OWNER.AGENT]: {} },
      [LIVE_READ.POOL_ROWS]: {
        [POOL_KIND.PAGE]: {
          [POOL_INDEX.TASK]: {
            alerts: {
              rows: [{ id: pageId, title: "Alert funnel", version: 1, at: 1, taskId: "alerts" }],
            },
          },
        },
      },
    },
  );
  fakeActPort({ ...fakeActPortCalls(), [ACT_KIND.TASKS_SELECT]: () => Promise.resolve(true) });

  const tab = mountTab(listed);
  await settle();
  act(() => tab.control().onSelect("alerts"));
  await settle();
  act(() => tab.control().sidePanel.onChoose(pageTab(pageId)));
  await settle();

  assert.deepEqual(tab.control().sidePanel.tab, pageTab(pageId));
});

test("a link to a task's page opened from elsewhere opens the page beside the task, off the details it was left on", async () => {
  const pageId = "4c6e8a0b-2d4f-4a6b-8c0d-1e3f5a7b9c2d";
  const listedAgent = { ...AGENT, taskId: "alerts", workspaceId: ACME.id, repository: null };
  const listed = { ...LISTED, listed: true, taskAgents: [listedAgent] };

  const page = {
    id: pageId,
    title: "Alert funnel",
    version: 1,
    at: 1,
    shownBy: { kind: PAGE_SHOWER.AGENT, agentId: AGENT.id },
  };

  handState(
    {},
    {
      tasks: listed,
      [LIVE_READ.PAGES]: {
        [PAGE_OWNER.TASK]: { alerts: { rows: [page] } },
        [PAGE_OWNER.AGENT]: {},
      },
    },
  );
  fakeActPort({ ...fakeActPortCalls(), [ACT_KIND.TASKS_SELECT]: () => Promise.resolve(true) });

  const tab = mountTab({ ...listed, activeTaskId: "alerts" });
  await settle();
  act(() => tab.control().onSelect("alerts"));
  await settle();
  tab.list(listed);
  await settle();
  act(() =>
    tab.control().onOpenLink({
      workspace: ACME.slug,
      place: { kind: LINK_DESTINATION.PAGE, taskId: "alerts", pageId },
    }),
  );
  await settle();
  tab.list({ ...listed, activeTaskId: "alerts" });
  await settle();

  assert.equal(tab.control().sidePanel.open, true);
  assert.deepEqual(tab.control().sidePanel.tab, pageTab(pageId));
  assert.notEqual(tab.control().mainTabs.tab, MAIN_TAB.OVERVIEW, "the details hide the panel");
});

test("a link to a page its task does not list for the reader says it is not found", async () => {
  const pageId = "6e8a0c2d-4f6b-4c8d-9e0f-2a4c6e8a0b1d";
  const elsewhere = { taskId: "alerts" };
  const tasks = opened({ read: true, listed: true });
  let sidePanel: SidePanelControl | undefined;

  const row = { ...ROW, status: TASK_STATUS.TODO, priority: TASK_PRIORITY.NONE };

  handState(
    {},
    {
      tasks: { ...IDLE_TASKS_VIEW, tasks: [row] },
      [LIVE_READ.PAGES]: { [PAGE_OWNER.TASK]: { alerts: { rows: [] } }, [PAGE_OWNER.AGENT]: {} },
    },
  );

  function Drawn() {
    sidePanel = useSidePanel(undefined, { id: TASK.id, holds: {}, pages: { taskId: TASK.id } });

    return createElement(DesktopTasks, { looks: NO_LOOKS, tasks: { ...tasks, sidePanel } });
  }

  const root = createRoot(document.body.appendChild(document.createElement("div")));
  roots.push(root);
  act(() => root.render(windowRouter().provide(withQueryClient(createElement(Drawn)))));
  await settle();
  act(() => sidePanel?.onOpen(pageTab(pageId), elsewhere));
  await settle();

  expect(document.body.textContent).toContain(
    "This page doesn't exist, or you don't have access to it.",
  );
});

test("a press on a row a staged fixture cannot open stays where it is, rather than opening the fixture's open task", async () => {
  await loadTasksFixture();
  handState({}, { tasks: LISTED });
  fakeActPort({ ...fakeActPortCalls(), [ACT_KIND.TASKS_SELECT]: () => Promise.resolve(true) });

  const tab = mountTab(LISTED, { fixtureMode: true, profile: RUN_PROFILE.TASKS });
  await settle();
  const before = tab.router.addresses();
  act(() => tab.control().onSelect(BILLING_EXPORT));
  await settle();

  assert.deepEqual(tab.router.addresses(), before);
});
