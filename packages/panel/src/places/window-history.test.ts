// @vitest-environment jsdom

import assert from "node:assert/strict";
import { AGENT_STATUS, type AgentSummary, type ListedAgent } from "@repo/features/agent-wire";
import type { TaskSummary } from "@repo/features/task-wire";
import { TASK_REGION, TASKS_PAGE } from "@repo/features/tasks-model";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { APP_COMMAND } from "@repo/settings/shortcuts";
import {
  agentTab,
  fileTab,
  inboxThreadTab,
  pageTab,
  STRIP_TAB_KIND,
} from "@repo/ui/tab-strip-model";
import { createMemoryHistory } from "@tanstack/react-router";
import { Predicate } from "effect";
import { act, createElement, useEffect, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, test } from "vitest";
import { type AdminRoute, useAdminRoute } from "../admin/admin-route.js";
import { ADMIN_PAGE, ADMIN_TAB, type AdminView } from "../admin/routing.js";
import { type AgentRoute, useAgentRoute } from "../agent-route.js";
import { runAppCommand } from "../app-commands.js";
import { type AutomationsRoute, useAutomationsRoute } from "../automations-route.js";
import { stepTitle } from "../history-titles.js";
import { type InboxRoute, useInboxRoute } from "../inbox-route.js";
import { useCopyLink } from "../links-at-hand.js";
import { SHELL_ROOM } from "../shell-room.js";
import { type TaskRoute, useTaskRoute } from "../task-route.js";
import { AUTOMATIONS_PAGE, type AutomationsPlace } from "../tasks/automations-place.js";
import { MAIN_TAB, SIDE_PANEL_TAB } from "../tasks/task-tab-model.js";
import { isOverviewTab, type MainTab } from "../tasks/use-main-tabs.js";
import type { SidePanelTab } from "../tasks/use-side-panel.js";
import type { InboxChoice, TasksControl } from "../tasks/use-tasks-tab.js";
import { fakeActPort, fakeAppBridge } from "../testing/app-bridge.js";
import { copyingInto, fakeAppPlatform, QUIET_PANEL } from "../testing/app-platform.js";
import { handHostReads } from "../testing/app-state.js";
import { settleQueries, withQueryClient } from "../testing/copy-feedback.js";
import { DOCUMENT_TASK } from "../testing/document-task.js";
import { standingTaskList } from "../testing/history-rows.js";
import {
  agentsControl,
  listedAgent,
  type TasksControlOverrides,
  taskAgentsOf,
  tasksControl,
} from "../testing/tasks-control.js";
import { standWindowEscape } from "../testing/window-escape.js";
import { type TestWindowRouter, windowRouter } from "../testing/window-router.js";
import { useVersionHistoryRoute, type VersionHistoryRoute } from "../version-history-route.js";
import {
  type BoardRoute,
  type PersonRoute,
  type RoutedViews,
  useBoardRoute,
  useHomeRoute,
  usePersonRoute,
  useRoutedViews,
} from "../workspace-routes.js";
import { type HistoryRows, useHistoryRows } from "./history-rows.js";
import { type BackStep, useBackToOr } from "./narrow-backs.js";
import { PLACE_BINDING, usePlaceBinding } from "./place-binding.js";
import { type LeaveAsk, type PlaceLeave, usePlaceLeave } from "./place-leave.js";
import { useRoutedExits } from "./routed-exits.js";
import type { RoutedPlace } from "./routed-places.js";
import { type ThreadsStep, taskAtOf, taskOfAt } from "./task-step.js";
import {
  type HistoryBehind,
  type RecentStep,
  type RecentSteps,
  type TaskVisits,
  useHistoryMouseButtons,
  useRoutedStanding,
  useWindowHistory,
  type WindowHistory,
} from "./window-history.js";
import {
  MOUSE_BUTTON,
  type StepTitle,
  sameHistoryPage,
  savedStepOf,
  savesStep,
} from "./window-steps.js";

const TASK_ID = "0f6a2c4e-8b1d-4e3f-9a57-1c2b3d4e5f60";
const AUTOMATION_ID = "5d1e7a9c-3b2f-4c6d-8e0a-9f1b2c3d4e5a";

/** The Tasks tab as a window stands it, and the Inbox standing over it, on the item `chosen` names or on its list, where it stands. */
type Standing = TasksControl & {
  /** The tasks the window's task list holds, which its collections stand on. */
  readonly tasks?: readonly TaskSummary[];
  /** The agents the window's task list holds, which its collections stand on. */
  readonly listedAgents?: readonly ListedAgent[];
  readonly inboxStands?: { readonly chosen?: InboxChoice | undefined } | undefined;
};

/** The Tasks tab with Acme read and listed, `overrides` laid over it, as a window past its workspaces' read stands. */
function listedTab({
  inboxStands,
  ...overrides
}: TasksControlOverrides & Pick<Standing, "inboxStands"> = {}): Standing {
  return {
    ...tasksControl({ workspaces: [ACME], workspace: ACME, ...overrides }),
    ...(overrides.tasks === undefined ? undefined : { tasks: overrides.tasks }),
    inboxStands,
  };
}

const roots: Root[] = [];

/** Takes down every window mounted so far, and the commands each offered. */
function unmountAll(): void {
  act(() => {
    for (const root of roots.splice(0)) root.unmount();
  });
  document.body.innerHTML = "";
}

beforeEach(() => fakeAppPlatform(QUIET_PANEL));

afterEach(unmountAll);

/** The window's history over the Tasks tab as `plans` stands, restood by the returned setter, kept in a memory history of its own under the window's router as a window's root mounts one, and its addresses written from the window's own Copy link, as the root wires it. */
function mount(
  initial: Standing,
  held: TestWindowRouter = windowRouter(),
  titled?: (
    tasks: TasksControl,
    place: RoutedPlace | undefined,
    views: RoutedViews,
    rows: HistoryRows,
  ) => StepTitle | undefined,
) {
  let history: (WindowHistory & HistoryBehind & TaskVisits & RecentSteps) | undefined;
  let backToOr: ((to: BackStep, stand: () => void) => void) | undefined;
  let restand: ((tasks: Standing) => void) | undefined;
  let admin: AdminRoute | undefined;
  let board: BoardRoute | undefined;
  let person: PersonRoute | undefined;
  let agentPage: AgentRoute | undefined;
  let automations: AutomationsRoute | undefined;
  let versions: VersionHistoryRoute | undefined;
  let inbox: InboxRoute | undefined;
  let placeLeave: PlaceLeave | undefined;
  let openAutomationsAt: (to?: AutomationsPlace) => void = () => undefined;
  // The Tasks tab as the window stands it or a test is about to stand it, which a routed place is left for.
  let wanted = initial;
  // Leaves the routed place standing for `to`'s place, as the Tasks tab's door does: a navigation to its task's own place, or Home.
  let leaveTo: (to: Standing) => void = () => undefined;
  let taskRoute: TaskRoute | undefined;

  // The window's task-list collections, standing on the tasks and agents the tab stands on, as the window's follow writes them.
  const taskList = standingTaskList({
    tasks: initial.tasks ?? [],
    taskAgents: initial.listedAgents,
  });

  function Probe() {
    const [standing, setTasks] = useState(initial);
    wanted = standing;
    // The window's leave guard, which a test stands a page's ask through.
    placeLeave = usePlaceLeave();
    // The window's routed exits leave for the Tasks tab's place and stay through the leave guard, as the window's root fills them in.
    const exits = useRoutedExits();
    exits.leave = () => leaveTo(wanted);
    exits.stay = placeLeave.stays;
    restand = (tasks) => {
      wanted = tasks;
      taskList.stand({ tasks: tasks.tasks ?? [], taskAgents: tasks.listedAgents });
      setTasks(tasks);
    };

    // The Board and a person's page stand where the router does, as the window's root reads them, and are left for the state's place.
    board = useBoardRoute();
    person = usePersonRoute();
    agentPage = useAgentRoute();
    automations = useAutomationsRoute({
      narrow: false,
    });
    versions = useVersionHistoryRoute({
      narrow: false,
    });
    inbox = useInboxRoute();
    const listedStep = standing.workspaces.find((each) => each.id === standing.workspace?.id)?.slug;

    const inboxAt = (narrowed: string | undefined) =>
      listedStep === undefined ? undefined : { workspace: listedStep, narrowed };

    const openInbox = (narrowed: string | undefined) => {
      const at = inboxAt(narrowed);

      if (at !== undefined) inbox?.onOpen(at);
    };

    // Home stands where the router does, under the workspace listed, as the window's root reads it.
    const home = useHomeRoute({
      listed: () => listedStep,
    });

    // Home stands under the workspace listed, as the Tasks tab turns it.
    useEffect(() => {
      const bound = standing.boundFor !== undefined;

      if (home.open && !bound && listedStep !== undefined && home.standingIn !== listedStep) {
        home.onTurn(listedStep);
      }
    });
    // The task's own place stands where the router does, its task named by its address among those listed, as the Tasks tab reads it.
    const route = useTaskRoute();
    taskRoute = route;
    const taskAt = route.at;
    leaveTo = (to) => {
      const at =
        to.boundFor === undefined
          ? undefined
          : taskAtOf(to.boundFor, to.tasks ?? [], to.workspaces, to.workspace, undefined);

      if (at === undefined) home.onOpen();
      else route.onOpen(at, true, history?.onLeaveStart() ?? false);
    };

    const tasks: TasksControl = {
      ...standing,
      placeLeave,
      atHome: home.open,
      taskView: {
        taskId:
          taskAt === undefined
            ? undefined
            : taskOfAt(taskAt, standing.tasks ?? [], standing.workspaces),
      },
      // As the real one does, binding no task drops the task asked for at once, the host's answer still on its way.
      onUnbindTask: () => {
        standing.onUnbindTask();
        setTasks((held) => ({ ...held, boundFor: undefined }));
      },
      // The Inbox stands where the router does, as the window's root reads it, its way back to its list the router's.
      inboxView: { ...standing.inboxView, onClear: inbox.onClear },
      onShowInbox: ({ taskId }) => openInbox(taskId),
      onAutomationRuns: automations.onRuns,
    };

    // The Automations pages open under the workspace listed, as their own doors do.
    openAutomationsAt = (to = { kind: AUTOMATIONS_PAGE.LIST }) => {
      if (listedStep !== undefined) automations?.onOpen(to, listedStep);
    };

    // Admin stands where the router does, as the window's root reads it.
    admin = useAdminRoute({
      listedSlug: () => tasks.workspaces.find((each) => each.id === tasks.workspace?.id)?.slug,
    });
    const routed = useRoutedStanding();
    const views = useRoutedViews();

    const rows = useHistoryRows();

    const copyLink = useCopyLink(
      tasks,
      undefined,
      true,
      SHELL_ROOM.WIDE,
      admin.open ? admin.view : undefined,
      routed?.place,
    );

    history = useWindowHistory({
      known: true,
      link: copyLink.placed,
      routed,
      automations,
      versionHistory: versions,
      inbox,
      room: SHELL_ROOM.WIDE,
      title: titled?.(tasks, routed?.place, views, rows),
      rows,
      tasks,
    });
    // Home and the task bound follow each other, as the window's root keeps them.
    usePlaceBinding({
      known: true,
      place: routed?.place,
      task: tasks.taskView.taskId,
      page: routed?.place.binding === PLACE_BINDING.TASK ? undefined : routed?.address,
      bound: tasks.boundFor,
      onUnbind: tasks.onUnbindTask,
      onSelect: tasks.onArriveTask,
      onToBound: () => leaveTo(wanted),
      onToUnbound: home.onOpen,
    });
    // The ways back read the window's history, as the window's root hands it its routed exits.
    exits.behind = history.behind;
    useHistoryMouseButtons(history, true);
    backToOr = useBackToOr();

    return null;
  }

  // The Inbox `tasks` says stands, open or not and on the item it names, stood by the router as its own doors stand it.
  const standInbox = (tasks: Standing) => {
    const want = tasks.inboxStands;
    const workspace = tasks.workspaces.find((each) => each.id === tasks.workspace?.id)?.slug;

    if (inbox === undefined) return;

    if (want === undefined) {
      if (inbox.open) inbox.onClose();

      return;
    }

    if (workspace === undefined) return;
    const at = { workspace, narrowed: inbox.narrowed };

    if (want.chosen !== undefined) inbox.onChoose(want.chosen, at);
    else if (!inbox.open || inbox.chosen !== undefined) inbox.onOpen(at);
  };

  // A window opening on the Inbox opens at its address, as a reloaded one does.
  const initialStep = initial.workspaces.find((each) => each.id === initial.workspace?.id)?.slug;

  if (initial.inboxStands !== undefined && initialStep !== undefined) {
    const item = initial.inboxStands.chosen?.itemId;
    held.history.replace(`/${initialStep}/inbox${item === undefined ? "" : `/${item}`}`);
  }

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  act(() => root.render(held.provide(withQueryClient(taskList.provide(createElement(Probe))))));
  act(() => standInbox(initial));

  return {
    history: () => {
      assert.ok(history);

      return history;
    },
    /** Stands the window on `tasks`, its Inbox by the router, as the Inbox's own doors stand it. */
    stand: (tasks: Standing) =>
      act(() => {
        restand?.(tasks);
        standInbox(tasks);
      }),
    /** The Inbox as the router stands it. */
    inbox: () => inbox ?? assert.fail("the Inbox's route stands"),
    /** Stands a page's ask, as a page holding unsaved work does, recording each way out it asks about. */
    standAsk: (asked: (() => void)[]) =>
      act(() => {
        const ask: LeaveAsk = (leave) => void asked.push(leave);
        (placeLeave ?? assert.fail("the leave guard is made")).stand(ask);
      }),
    /** Opens the Board of the workspace at `workspace` by the router, as the Board's own doors do. */
    openBoard: (workspace: string) => act(() => board?.onOpen(workspace)),
    /** Opens an agent's own page by the router, as a door naming an agent the task list does not carry does. */
    openAgentPage: (agentId: string, workspace: string) =>
      act(() => agentPage?.onOpen(agentId, workspace)),
    /** Opens a person's page by the router, as a press on their name does. */
    openPerson: (userId: string, name: string | undefined, workspace: string) =>
      act(() => person?.onOpen(userId, name, workspace)),
    /** Opens an Automations page by the router, as its own doors do. */
    openAutomations: (to?: AutomationsPlace) => act(() => openAutomationsAt(to)),
    /** Stands the own place of the task `task` under `workspace` for a task New task is starting, as its start's door moves the window there and takes that step as its page's. */
    standStart: (workspace: string, task: string) =>
      act(() => {
        taskRoute?.onOpen({ workspace, task });
        history?.onStartStands();
      }),
    /** Opens the version history of the task named `task` under `workspace` by the router, as its doors do. */
    openVersions: (workspace: string, task: string) => act(() => versions?.onOpen(workspace, task)),
    /** Stands the automation's runs alone, or its setup again, as its Runs and its way back do. */
    automationRuns: (runs: boolean) => act(() => automations?.onRuns(runs)),
    /** The name the person's page standing was opened with. */
    personName: () => person?.name,
    /** Leaves the routed place standing for `tasks`, the place a door into the window's state opens, in one move as the door makes it. */
    leaveFor: (tasks: Standing) =>
      act(() => {
        restand?.(tasks);
        leaveTo(tasks);
      }),
    /** Where the router's history stands. */
    at: () => held.history.location.pathname,
    /** Opens an Admin view by the router, as Admin's own doors do. */
    openAdmin: (view: AdminView) => act(() => admin?.onOpen(view)),
    /** Presses a ‹ out of what it opened within a task, back to `to` where it is the step behind, else `stand` (`places/narrow-backs.ts`). */
    backToOr: (to: BackStep, stand: () => void) => act(() => backToOr?.(to, stand)),
    /** The address of every entry the router's history holds, oldest first. */
    addresses: () => held.addresses(),
    /** Moves the history by itself, as a browser's Back and Forward do, never through the window. */
    moveHistory: (delta: number) => act(() => held.history.go(delta)),
  };
}

/** Lets every promise settled so far run its continuations, the window's state among them. */
async function settle(): Promise<void> {
  await act(async () => {
    for (let tick = 0; tick < 12; tick += 1) await Promise.resolve();
  });
}

test("leaving a plan for Home is a step Back returns from", () => {
  const window = mount(
    listedTab({ page: TASKS_PAGE.TASK, activeTaskId: TASK_ID, boundFor: TASK_ID }),
  );

  window.stand(listedTab());
  assert.equal(window.history().canGoBack, true);
});

test("a press of the mouse's Back or Forward button takes one step and cancels the browser's own, so a browser tab takes no second step", () => {
  const window = mount(
    listedTab({ page: TASKS_PAGE.TASK, activeTaskId: TASK_ID, boundFor: TASK_ID }),
  );

  window.stand(listedTab());

  const press = (button: number) => {
    const release = new MouseEvent("mouseup", { button, bubbles: true, cancelable: true });
    act(() => {
      document.body.dispatchEvent(release);
    });

    return release;
  };

  assert.equal(press(MOUSE_BUTTON.BACK).defaultPrevented, true);
  assert.equal(window.history().canGoBack, false, "Back took one step, to the plan");
  assert.equal(press(MOUSE_BUTTON.FORWARD).defaultPrevented, true);
  assert.equal(window.history().canGoForward, false, "Forward took one step, home again");
  assert.equal(press(0).defaultPrevented, false, "any other button keeps its own");
});

test("a step back canceled at the leave ask leaves the history where the window stands, so the next step is the same step", () => {
  const asked: (() => void)[] = [];
  const homes: string[] = [];
  const window = mount(listedTab());
  window.stand(
    listedTab({
      page: TASKS_PAGE.TASK,
      activeTaskId: TASK_ID,
      boundFor: TASK_ID,
      onUnbindTask: () => homes.push("home"),
    }),
  );
  assert.equal(window.history().canGoBack, true);

  window.standAsk(asked);
  act(() => window.history().onBack());
  assert.deepEqual(homes, [], "the step waits on the ask");
  assert.equal(window.history().canGoBack, true, "and the history has not moved");
  assert.equal(window.history().canGoForward, false);

  act(() => asked[0]?.());
  assert.deepEqual(homes, ["home"], "Leave takes the step it asked about");
});

test("a move landing on an entry holding no step at /app stands Home, which lets go of the task and writes its step there", () => {
  const homes: string[] = [];

  // An entry no window wrote, as one the page first loaded on, behind the one the window opens on.
  const held = windowRouter(
    createMemoryHistory({ initialEntries: ["/app", "/app"], initialIndex: 1 }),
  );

  const window = mount(listedTab(), held);
  window.stand(
    listedTab({
      page: TASKS_PAGE.TASK,
      activeTaskId: TASK_ID,
      boundFor: TASK_ID,
      onUnbindTask: () => homes.push("home"),
    }),
  );

  window.moveHistory(-2);
  assert.deepEqual(homes, ["home"], "the plan is let go of on Home");
  assert.equal(held.history.location.href, "/acme", "under the workspace listed");
  assert.ok(savesStep(held.history.location), "Home writes its step there");
});

/** The window on Acme's Inbox, which the router stands, or on the task `onTask` stands, each task left recorded in `left`. */
function inboxOrTask(onTask: boolean, left: string[]): Standing {
  return listedTab({
    ...(onTask && { page: TASKS_PAGE.TASK, activeTaskId: TASK_ID, boundFor: TASK_ID }),
    workspaces: [ACME],
    workspace: ACME,
    onLeaveTask: () => left.push(TASK_ID),
    inboxStands: onTask ? undefined : {},
  });
}

test("Escape on a task opened from the Inbox leaves the task standing, its step back still Back's to take", () => {
  const left: string[] = [];
  const windowEscape = standWindowEscape();
  const window = mount(inboxOrTask(false, left));
  window.stand(inboxOrTask(true, left));

  act(() => {
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  });
  act(() => windowEscape.unmount());

  assert.equal(window.at(), `/acme/task/${TASK_ID}`);
  assert.deepEqual(left, [], "the task is not left");
  assert.equal(window.history().canGoBack, true, "the step back stands");
});

test("a task New task starts over the Inbox takes the step its starting page stood on, the task bound under the Inbox, so Back from it returns to the Inbox", () => {
  const STARTED = "7e8f9a0b-0000-4000-8000-0000000000d5";
  const window = mount(listedTab({ activeTaskId: TASK_ID, boundFor: TASK_ID, inboxStands: {} }));
  window.standStart(ACME.slug, TASK_ID);
  window.stand(listedTab({ page: TASKS_PAGE.TASK, activeTaskId: STARTED, boundFor: STARTED }));
  assert.equal(window.at(), `/acme/task/${STARTED}`);

  act(() => window.history().onBack());

  assert.equal(window.at(), "/acme/inbox");
});

test("a person's page is a step of its own, which Back from a plan opened after it returns to, and another person's is another step", async () => {
  const listed = { workspaces: [ACME], workspace: ACME };
  const window = mount(listedTab(listed));
  window.openPerson("user-charles", undefined, ACME.slug);
  window.openPerson("user-maya", undefined, ACME.slug);
  await settle();
  window.leaveFor(
    listedTab({
      ...listed,
      page: TASKS_PAGE.TASK,
      activeTaskId: TASK_ID,
      boundFor: TASK_ID,
    }),
  );

  act(() => window.history().onBack());
  await settle();
  assert.equal(window.at(), "/acme/person/user-maya");
  act(() => window.history().onBack());
  await settle();
  assert.equal(window.at(), "/acme/person/user-charles");
});

test("an agent's own page, which opens its agent on its task, is a step Back from that task passes over", async () => {
  const listed = { workspaces: [ACME], workspace: ACME };
  const window = mount(listedTab(listed));
  window.openPerson("user-charles", undefined, ACME.slug);
  window.openAgentPage("8c1a6a4f-3d2e-4d8b-8b66-6f4c7a2e3b21", ACME.slug);
  await settle();
  window.leaveFor(
    listedTab({
      ...listed,
      page: TASKS_PAGE.TASK,
      activeTaskId: TASK_ID,
      boundFor: TASK_ID,
    }),
  );

  act(() => window.history().onBack());
  await settle();
  assert.equal(window.at(), "/acme/person/user-charles");
});

test("a person's page opened again with a newer name keeps that name, which Back opens it with", async () => {
  const listed = { workspaces: [ACME], workspace: ACME };
  const window = mount(listedTab(listed));
  window.openPerson("user-lee", "Lee Park", ACME.slug);
  window.openPerson("user-lee", "Lee Chen", ACME.slug);
  await settle();
  window.leaveFor(
    listedTab({
      ...listed,
      page: TASKS_PAGE.TASK,
      activeTaskId: TASK_ID,
      boundFor: TASK_ID,
    }),
  );

  act(() => window.history().onBack());
  await settle();

  assert.equal(window.at(), "/acme/person/user-lee");
  assert.equal(window.personName(), "Lee Chen");
});

test("an automation opened from the Automations list is a step of its own, which Back leaves for the list", async () => {
  const window = mount(listedTab({ workspaces: [ACME], workspace: ACME }));
  window.openAutomations();
  await settle();
  window.openAutomations({ kind: AUTOMATIONS_PAGE.EDIT, automationId: AUTOMATION_ID });
  await settle();

  act(() => window.history().onBack());
  await settle();

  assert.equal(window.at(), "/acme/automations");
});

test("the automation a new automation's page made takes that page's step, so Back from it returns to the list it was opened from", async () => {
  const window = mount(listedTab({ workspaces: [ACME], workspace: ACME }));
  window.openAutomations();
  await settle();
  window.openAutomations({ kind: AUTOMATIONS_PAGE.NEW });
  await settle();
  window.openAutomations({
    kind: AUTOMATIONS_PAGE.EDIT,
    automationId: AUTOMATION_ID,
    created: true,
  });
  await settle();

  act(() => window.history().onBack());
  await settle();
  assert.equal(window.at(), "/acme/automations");
  act(() => window.history().onForward());
  await settle();
  assert.equal(window.at(), `/acme/automation/${AUTOMATION_ID}`);
});

test("on the desktop's width an automation's runs, stood alone by an editor narrower than its split, take its setup's step rather than a step of their own", async () => {
  const window = mount(listedTab({ workspaces: [ACME], workspace: ACME }));
  window.openAutomations({ kind: AUTOMATIONS_PAGE.EDIT, automationId: AUTOMATION_ID });
  await settle();
  const behind = window.history().steps.back.length;

  window.automationRuns(true);
  await settle();

  assert.equal(window.at(), `/acme/automation/${AUTOMATION_ID}/runs`);
  assert.equal(window.history().steps.back.length, behind, "the runs took the setup's step");
});

test("another automation opened over a new automation's page, as a notification opens one, is a visit after it, which Back leaves for the new page", async () => {
  const window = mount(listedTab({ workspaces: [ACME], workspace: ACME }));
  window.openAutomations({ kind: AUTOMATIONS_PAGE.NEW });
  await settle();
  window.openAutomations({ kind: AUTOMATIONS_PAGE.EDIT, automationId: AUTOMATION_ID });
  await settle();

  act(() => window.history().onBack());
  await settle();

  assert.equal(window.at(), "/acme/automations/new");
});

test("the Board is its workspace's tasks, so Back returns to it in that workspace and passes over it once another is listed", async () => {
  const same = mount(listedTab({ workspaces: [ACME, PLATFORM], workspace: ACME }));
  same.openBoard(ACME.slug);
  await settle();
  same.leaveFor(onTask([ACME, PLATFORM]));
  act(() => same.history().onBack());
  await settle();
  assert.equal(same.at(), "/acme/tasks");
  unmountAll();

  const other = mount(listedTab({ workspaces: [ACME, PLATFORM], workspace: ACME }));
  other.openBoard(ACME.slug);
  await settle();
  other.leaveFor(listedTab({ workspaces: [ACME, PLATFORM], workspace: PLATFORM }));
  act(() => other.history().onBack());
  await settle();
  assert.notEqual(other.at(), "/acme/tasks", "the Board of another workspace is no step back");
});

const ACME = {
  id: "workspace-acme",
  name: "Acme",
  slug: "acme",
  role: WORKSPACE_ROLE.MEMBER,
  github: null,
};

const PLATFORM = {
  id: "workspace-platform",
  name: "Platform",
  slug: "platform",
  role: WORKSPACE_ROLE.MEMBER,
  github: null,
};

/** A task drawn in Acme, the workspaces as `workspaces` lists them, numbered `number` in it where given. */
function onTask(workspaces: TasksControl["workspaces"], number?: number): TasksControl {
  const task = { ...DOCUMENT_TASK, workspaceId: ACME.id };

  return tasksControl({
    page: TASKS_PAGE.TASK,
    activeTaskId: DOCUMENT_TASK.id,
    boundFor: DOCUMENT_TASK.id,
    region: {
      kind: TASK_REGION.READY,
      task: number === undefined ? task : { ...task, number },
    },
    workspaces,
    workspace: ACME,
  });
}

test("each step's address is the path of the link ⇧⌘C copies there", async () => {
  const copied: string[] = [];
  fakeAppPlatform({ ...QUIET_PANEL, ...copyingInto(copied) });
  const listed = { workspaces: [ACME], workspace: ACME };

  const places: Standing[] = [
    onTask([ACME], 42),
    listedTab(listed),
    listedTab({ ...listed, inboxStands: {} }),
  ];

  const addresses: string[] = [];

  for (const tasks of places) {
    const window = mount(tasks);
    act(() => runAppCommand(APP_COMMAND.COPY_LINK));
    await settle();
    addresses.push(...window.addresses());
    unmountAll();
  }

  assert.equal(copied.length, places.length);
  assert.equal(copied[0], "https://vespin.dev/acme/task/42");
  assert.deepEqual(
    addresses,
    copied.map((link) => new URL(link).pathname),
  );
});

test("the Board stands at its workspace's /tasks and a person's page at /person/<id> though a task stands under them, as Copy link copies each", async () => {
  const copied: string[] = [];
  fakeAppPlatform({ ...QUIET_PANEL, ...copyingInto(copied) });
  const window = mount(onTask([ACME]));
  window.openBoard(ACME.slug);
  await settle();
  act(() => runAppCommand(APP_COMMAND.COPY_LINK));
  window.openPerson("user-charles", undefined, ACME.slug);
  await settle();
  act(() => runAppCommand(APP_COMMAND.COPY_LINK));
  await settle();

  assert.deepEqual(window.addresses().slice(1), ["/acme/tasks", "/acme/person/user-charles"]);
  assert.deepEqual(copied, [
    "https://vespin.dev/acme/tasks",
    "https://vespin.dev/acme/person/user-charles",
  ]);
});

test("the Admin place stands at its workspace's /admin though a task stands under it, a section at /admin/<section> and an account's page at /admin/user/<id> each as a step, as Copy link copies each", async () => {
  const copied: string[] = [];
  fakeAppPlatform({ ...QUIET_PANEL, ...copyingInto(copied) });
  const task = onTask([ACME]);
  const window = mount(task);
  window.openAdmin({ kind: ADMIN_TAB.DASHBOARD });
  window.openAdmin({ kind: ADMIN_TAB.COST });
  window.openAdmin({ kind: ADMIN_PAGE.ACCOUNT, id: "user-ada" });
  act(() => runAppCommand(APP_COMMAND.COPY_LINK));
  await settle();

  assert.deepEqual(window.addresses(), [
    `/acme/task/${DOCUMENT_TASK.id}`,
    "/acme/admin",
    "/acme/admin/cost",
    "/acme/admin/user/user-ada",
  ]);
  assert.deepEqual(copied, ["https://vespin.dev/acme/admin/user/user-ada"]);
});

test("Copy link copies the Admin view while Admin stands over the Inbox, the place its state still holds under it", async () => {
  const copied: string[] = [];
  fakeAppPlatform({ ...QUIET_PANEL, ...copyingInto(copied) });

  const window = mount(
    listedTab({
      workspaces: [ACME],
      workspace: ACME,
      inboxStands: {},
    }),
  );

  window.openAdmin({ kind: ADMIN_TAB.COST });
  act(() => runAppCommand(APP_COMMAND.COPY_LINK));
  await settle();

  assert.deepEqual(copied, ["https://vespin.dev/acme/admin/cost"]);
});

test("with no workspace listed, a place in a workspace has no link, so it stands at /app as Copy link offers nothing", async () => {
  const copied: string[] = [];
  fakeAppPlatform({ ...QUIET_PANEL, ...copyingInto(copied) });
  const none = { workspaces: [], workspace: undefined };
  const places: Standing[] = [listedTab({ ...none, inboxStands: {} })];
  const addresses: string[] = [];

  for (const tasks of places) {
    const window = mount(tasks);
    act(() => runAppCommand(APP_COMMAND.COPY_LINK));
    await settle();
    addresses.push(...window.addresses());
    unmountAll();
  }

  assert.deepEqual(
    addresses,
    places.map(() => "/app"),
  );
  assert.deepEqual(copied, []);
});

test("a workspace's slug or a task's number read after the visit moves the standing step to its address, without a step of its own", () => {
  for (const [unread, read, from, to] of [
    [
      onTask([]),
      onTask([ACME]),
      `/workspace-acme/task/${DOCUMENT_TASK.id}`,
      `/acme/task/${DOCUMENT_TASK.id}`,
    ],
    [onTask([ACME]), onTask([ACME], 42), `/acme/task/${DOCUMENT_TASK.id}`, "/acme/task/42"],
  ] as const) {
    const window = mount(unread);
    const before = window.addresses();
    window.stand(read);

    assert.deepEqual(before, [from]);
    assert.deepEqual(window.addresses(), [to]);
    assert.equal(window.history().canGoBack, false);
    unmountAll();
  }
});

test("a task pressed while another is drawn stands at its own address until it opens, never written at the address of the task it leaves", async () => {
  const drawn = { ...DOCUMENT_TASK, workspaceId: ACME.id, number: 42 };
  const pressed = { ...drawn, id: TASK_ID, name: "Billing export", number: 43 };

  const open = (task: typeof drawn): Standing => ({
    ...onTask([ACME]),
    activeTaskId: task.id,
    boundFor: task.id,
    region: { kind: TASK_REGION.READY, task },
    tasks: [drawn, pressed],
  });

  const window = mount(open(drawn));
  // The press binds the window to the task asked for at once and stands its own place, the task before it still drawn.
  window.leaveFor({ ...open(drawn), boundFor: pressed.id });
  await settle();
  assert.deepEqual(window.addresses(), ["/acme/task/42", "/acme/task/43"]);

  // The host opens it.
  window.stand(open(pressed));
  await settle();
  assert.deepEqual(window.addresses(), ["/acme/task/42", "/acme/task/43"]);
  assert.equal(window.at(), "/acme/task/43");
});

test("a link loaded before the workspaces are read writes no Home step: its task takes the entry it loaded on, and Back on that one entry stays on the task", () => {
  const loaded = `/acme/task/${DOCUMENT_TASK.id}`;
  const held = windowRouter(createMemoryHistory({ initialEntries: [loaded] }));
  const unbound: string[] = [];

  const window = mount(
    tasksControl({
      workspaces: [],
      workspace: undefined,
      onUnbindTask: () => unbound.push("unbind"),
    }),
    held,
  );

  const waiting = window.addresses();
  window.stand({ ...onTask([ACME]), onUnbindTask: () => unbound.push("unbind") });
  act(() => window.history().onBack());

  assert.deepEqual(waiting, [loaded], "nothing rests on Home while the link waits");
  assert.deepEqual(window.addresses(), [loaded]);
  assert.equal(window.history().canGoBack, false, "Back leaves the tab");
  assert.equal(held.history.location.href, loaded, "Back on the one entry stays on the task");
  assert.deepEqual(unbound, [], "and lets go of nothing");
});

test("a link loaded into a workspace not the reader's stays at its own address, with no step behind it", () => {
  const loaded = `/elsewhere/task/${DOCUMENT_TASK.id}`;

  const window = mount(
    listedTab(),
    windowRouter(createMemoryHistory({ initialEntries: [loaded] })),
  );

  assert.deepEqual(window.addresses(), [loaded]);
  assert.equal(window.history().canGoBack, false);
});

const AGENT_A = agentTab("agent-a");
const AGENT_B = agentTab("agent-b");
const AGENT_C = agentTab("agent-c");

/** The task open on the column's tab and the side panel's tab given, or the panel shut, its strips holding `agents`, the column's agent's card showing `threads` where given, every tab each strip is asked to show recorded in `shown`, the panel shut as `side:shut`, and each card's threads as `threads:<agent>:<item>` or `threads:<agent>:shut`; `opened` counts the things a link opened in the panel. */
function onTabs(input: {
  column: MainTab | undefined;
  side?: SidePanelTab | undefined;
  agents?: readonly (typeof AGENT_A)[];
  threads?: ThreadsStep | undefined;
  shown?: string[];
  opened?: number;
}): TasksControl {
  const base = listedTab();
  const agents = input.agents ?? [AGENT_A, AGENT_B, AGENT_C];
  const { threads } = input;

  return listedTab({
    agentThreads: {
      shown: (_taskId, agentId) =>
        threads?.agentId === agentId ? { itemId: threads.itemId } : undefined,
      onOpen: (_taskId, agentId, itemId) => input.shown?.push(`threads:${agentId}:${itemId}`),
      onClose: (_taskId, agentId) => input.shown?.push(`threads:${agentId}:shut`),
    },
    page: TASKS_PAGE.TASK,
    activeTaskId: TASK_ID,
    boundFor: TASK_ID,
    mainTabs: {
      ...base.mainTabs,
      tabs: agents,
      tab: input.column,
      openAgents: agents.map((tab) => tab.agent),
      onShow: (_taskId, tab) =>
        input.shown?.push(
          `column:${isOverviewTab(tab) ? tab : tab.kind === STRIP_TAB_KIND.AGENT ? tab.agent : tab.draft}`,
        ),
    },
    sidePanel: {
      ...base.sidePanel,
      open: input.side !== undefined,
      stop: TASK_ID,
      tab: input.side ?? SIDE_PANEL_TAB.INBOX,
      opened: input.opened ?? 0,
      onShow: (_taskId, tab) =>
        input.shown?.push(
          `side:${!Predicate.isString(tab) && tab.kind === STRIP_TAB_KIND.FILE ? tab.file : tab}`,
        ),
      onSetOpen: (open) => {
        if (!open) input.shown?.push("side:shut");
      },
    },
  });
}

/** Stands the task on `input`'s column by way of its description, a step of its own, which an agent chosen over it takes in place, as the column's ‹ Agents leaves it with nothing behind. */
function standOverDescription(
  window: ReturnType<typeof mount>,
  input: Parameters<typeof onTabs>[0],
): void {
  window.stand(onTabs({ ...input, column: MAIN_TAB.OVERVIEW }));
  window.stand(onTabs(input));
}

test("an agent's tab chosen for another takes the task's step in place, so Back from the task leaves it in one step", () => {
  const window = mount(listedTab());
  window.stand(onTabs({ column: AGENT_A }));
  window.stand(onTabs({ column: AGENT_B }));
  window.stand(onTabs({ column: AGENT_C }));
  assert.equal(window.addresses().length, 2, "Home, and the task");

  act(() => window.history().onBack());
  assert.equal(window.at(), "/acme");
  assert.equal(window.history().canGoBack, false);
});

test("the description opened over an agent is a step whose ‹ Agents steps back, so Back from the agent leaves the task rather than opening the description again", () => {
  const shown: string[] = [];
  const window = mount(listedTab());
  window.stand(onTabs({ column: AGENT_A, shown }));
  window.stand(onTabs({ column: MAIN_TAB.OVERVIEW, shown }));
  assert.equal(window.addresses().length, 3, "Home, the agent, and the description");

  window.backToOr({ task: { taskId: TASK_ID, column: AGENT_A } }, () => shown.push("in place"));
  assert.deepEqual(shown, ["column:agent-a", "threads:agent-a:shut", "side:shut"]);
  window.stand(onTabs({ column: AGENT_A, shown }));

  act(() => window.history().onBack());
  assert.equal(window.at(), "/acme", "Back leaves the task");
  assert.equal(window.history().canGoBack, false);
});

test("an agent's threads opened over its transcript and each thread chosen in them are steps, so Back to the task from another page stands the agent on the thread it showed", () => {
  const shown: string[] = [];
  const thread = (itemId: string) => ({ agentId: AGENT_A.agent, itemId });
  const window = mount(onTabs({ column: AGENT_A, shown }));
  window.stand(onTabs({ column: AGENT_A, threads: thread("item-1"), shown }));
  window.stand(onTabs({ column: AGENT_A, threads: thread("item-2"), shown }));
  // Note that the panes' doors are the window's wherever it stands, so the Inbox holds the task's as the window does.
  const { mainTabs, sidePanel, agentThreads } = onTabs({ column: AGENT_A, shown });
  window.stand(listedTab({ mainTabs, sidePanel, agentThreads, inboxStands: {} }));
  assert.equal(window.addresses().length, 4, "the transcript, two threads, and the Inbox");

  act(() => window.history().onBack());
  assert.deepEqual(shown, ["column:agent-a", "threads:agent-a:item-2", "side:shut"]);
});

/** Each step named as the window's root names the one it stands on (`stepTitle`). */
const namedAsShown = (
  tasks: TasksControl,
  place: RoutedPlace | undefined,
  views: RoutedViews,
  rows: HistoryRows,
): StepTitle | undefined => stepTitle(place, tasks, rows, views);

/** The task the window lists, under `name`. */
function listedTask(name: string): TaskSummary {
  return {
    id: TASK_ID,
    workspaceId: "workspace",
    name,
    createdAt: 1,
    updatedAt: 2,
    repository: "acme/relay",
  };
}

/** Agent A as the open task's agents read it, under `title`. */
function openAgent(title: string): AgentSummary {
  return {
    id: AGENT_A.agent,
    taskId: TASK_ID,
    model: "anthropic/claude-opus-5.5",
    effort: "high",
    title,
    createdAt: 1,
    status: AGENT_STATUS.COMPLETED,
    turnId: null,
  };
}

test("Back's list names a task and its agent's tab by the names they go by now, and an agent named nowhere now as the window called it there", () => {
  const open = onTabs({ column: AGENT_A });

  const window = mount(
    {
      ...open,
      tasks: [listedTask("Auth refactor")],
      agents: taskAgentsOf(agentsControl({ agents: [openAgent("Token refresh")] })),
    },
    windowRouter(),
    namedAsShown,
  );

  window.stand(
    listedTab({
      tasks: [listedTask("Auth rewrite")],
      listedAgents: [listedAgent(openAgent("Token renewal"))],
    }),
  );
  assert.deepEqual(window.history().steps.back[0]?.title, {
    label: "Auth rewrite",
    detail: "Token renewal",
  });

  // The list followed live no longer holds the agent: its tab keeps the name it had.
  window.stand(listedTab({ tasks: [listedTask("Auth rewrite")] }));
  assert.deepEqual(window.history().steps.back[0]?.title, {
    label: "Auth rewrite",
    detail: "Token refresh",
  });
});

test("a delivery moving a task no step stands on leaves the history's answers as they were, the same objects, while one renaming a step's task names it anew", () => {
  const held = listedTask("Auth refactor");
  const other = { ...listedTask("Billing"), id: "task-billing" };
  const open = onTabs({ column: AGENT_A });
  const window = mount({ ...open, tasks: [held, other] }, windowRouter(), namedAsShown);

  window.stand(listedTab({ tasks: [held, other] }));
  const { steps, away } = window.history();
  assert.equal(steps.back[0]?.title?.label, "Auth refactor");

  window.stand(listedTab({ tasks: [held, { ...other, name: "Billing export" }] }));
  assert.equal(window.history().steps, steps);
  assert.equal(window.history().away, away);

  window.stand(listedTab({ tasks: [{ ...held, name: "Auth rewrite" }, other] }));
  assert.equal(window.history().steps.back[0]?.title?.label, "Auth rewrite");
});

test("Back's list names a renamed agent's tab by its name now beside a page's tab named as the window called it there, whose page is read only while its task is open", () => {
  const page = pageTab("page-notes");
  const open = onTabs({ column: AGENT_A, side: page });

  const window = mount(
    {
      ...open,
      sidePanel: { ...open.sidePanel, strip: [page] },
      tasks: [listedTask("Auth refactor")],
      agents: taskAgentsOf(agentsControl({ agents: [openAgent("Token refresh")] })),
      pages: [{ id: page.page, title: "Notes", version: 1, at: 1 }],
    },
    windowRouter(),
    namedAsShown,
  );

  window.stand(
    listedTab({
      tasks: [listedTask("Auth refactor")],
      listedAgents: [listedAgent(openAgent("Token renewal"))],
    }),
  );
  assert.deepEqual(window.history().steps.back[0]?.title, {
    label: "Auth refactor",
    detail: "Token renewal · Notes",
  });
});

test("Back's list names a person's page by the name the workspace's members give them now, and by the name it was opened with while they are unread", async () => {
  fakeAppBridge({});
  fakeActPort({});
  const reads = handHostReads({});

  const workspace = {
    id: "workspace-acme",
    name: "Acme",
    role: WORKSPACE_ROLE.MEMBER,
    github: null,
  };

  const window = mount(
    listedTab({ workspaces: [workspace], workspace }),
    windowRouter(),
    namedAsShown,
  );

  window.openPerson("user-lee", "Lee Park", workspace.id);
  await settle();
  window.leaveFor(
    listedTab({
      workspaces: [workspace],
      workspace,
      page: TASKS_PAGE.TASK,
      activeTaskId: TASK_ID,
      boundFor: TASK_ID,
      tasks: [listedTask("Auth refactor")],
    }),
  );
  await settle();
  assert.equal(window.history().steps.back[0]?.title?.label, "Lee Park");

  const lee = { userId: "user-lee", name: "Lee Chen", email: "lee@example.com" };
  reads.deliverMembers({
    [workspace.id]: { rows: { members: [{ ...lee, role: WORKSPACE_ROLE.MEMBER }] } },
  });
  await settle();
  // Note that the members are read through Query, which tells its readers on its own queue.
  await settleQueries();
  assert.equal(window.history().steps.back[0]?.title?.label, "Lee Chen");
});

test("a page a link opens in the side panel is one step, which Back undoes, shutting the panel it opened, and Forward opens again", () => {
  const shown: string[] = [];
  const notes = fileTab("docs/notes.md");
  const window = mount(onTabs({ column: AGENT_A, shown }));
  window.stand(onTabs({ column: AGENT_A, side: notes, opened: 1, shown }));
  assert.equal(window.addresses().length, 2);

  act(() => window.history().onBack());
  assert.deepEqual(shown, ["column:agent-a", "threads:agent-a:shut", "side:shut"]);
  act(() => window.history().onForward());
  assert.deepEqual(shown.slice(3), [
    "column:agent-a",
    "threads:agent-a:shut",
    "side:docs/notes.md",
  ]);
});

test("an Inbox item's step holds the panel beside it, so Back from the next item opens it again on what a link opened there, and Back again stands the item shut", () => {
  const OTHER_TASK = "7e8f9a0b-0000-4000-8000-0000000000c3";
  const done: string[] = [];
  const page = pageTab("page-plan");

  const onItem = (taskId: string, itemId: string, side: SidePanelTab | undefined, opened = 0) => {
    const base = listedTab();

    return listedTab({
      workspace: ACME,
      workspaces: [ACME],
      inboxStands: { chosen: { itemId, taskId } },
      sidePanel: {
        ...base.sidePanel,
        open: side !== undefined,
        stop: itemId,
        tab: side,
        opened,
        onShow: (holder, tab) =>
          done.push(
            `side:${holder}:${!Predicate.isString(tab) && tab.kind === STRIP_TAB_KIND.PAGE ? tab.page : tab}`,
          ),
        onSetOpen: (open) => done.push(open ? "side:open" : "side:shut"),
      },
    });
  };

  const window = mount(onItem(TASK_ID, "item-a", undefined));
  window.stand(onItem(TASK_ID, "item-a", page, 1));
  window.stand(onItem(OTHER_TASK, "item-b", undefined, 1));
  assert.equal(
    window.addresses().length,
    3,
    "the item, the page a link opened beside it, the next item",
  );

  act(() => window.history().onBack());
  assert.equal(window.at(), "/acme/inbox/item-a");
  assert.deepEqual(done, [`side:${TASK_ID}:page-plan`]);
  window.stand(onItem(TASK_ID, "item-a", page, 2));
  act(() => window.history().onBack());
  assert.equal(window.at(), "/acme/inbox/item-a");
  assert.deepEqual(done.slice(1), ["side:shut"]);
});

test("a thread View thread opens beside the Inbox feed is a step of its own, which Back closes and Forward opens again on that thread", () => {
  const done: string[] = [];
  const thread = inboxThreadTab("item-1", "agent-a");

  const onFeed = (open: boolean, opened: number) => {
    const base = listedTab();

    return listedTab({
      workspace: ACME,
      workspaces: [ACME],
      inboxStands: {},
      sidePanel: {
        ...base.sidePanel,
        besideFeed: true,
        open,
        tab: open ? thread : undefined,
        opened,
        onChoose: (tab) =>
          done.push(
            `side:${!Predicate.isString(tab) && tab.kind === STRIP_TAB_KIND.INBOX_THREAD ? `${tab.inboxThread}:${tab.agent}` : tab}`,
          ),
        onSetOpen: (to) => done.push(to ? "side:open" : "side:shut"),
      },
    });
  };

  const window = mount(onFeed(false, 0));
  window.stand(onFeed(true, 1));
  assert.deepEqual(window.addresses(), ["/acme/inbox", "/acme/inbox"], "the feed, and its thread");

  act(() => window.history().onBack());
  assert.deepEqual(done, ["side:shut"]);
  window.stand(onFeed(false, 1));
  act(() => window.history().onForward());
  assert.equal(window.at(), "/acme/inbox");
  assert.deepEqual(done.slice(1), ["side:item-1:agent-a"]);
});

test("Back to another task whose panel stood shut leaves the panel to shut as that task arrives, rather than shutting it over the task the window is leaving", () => {
  const OTHER_TASK = "7e8f9a0b-0000-4000-8000-0000000000c4";
  const done: string[] = [];
  const notes = fileTab("docs/notes.md");

  const onTask = (taskId: string, side: SidePanelTab | undefined) => {
    const base = listedTab();

    return listedTab({
      page: TASKS_PAGE.TASK,
      activeTaskId: taskId,
      boundFor: taskId,
      onArriveTask: (id) => done.push(`task:${id}`),
      sidePanel: {
        ...base.sidePanel,
        open: side !== undefined,
        stop: taskId,
        tab: side,
        onSetOpen: (open) => done.push(open ? "side:open" : "side:shut"),
      },
    });
  };

  const window = mount(onTask(OTHER_TASK, undefined));
  window.stand(onTask(TASK_ID, notes));

  act(() => window.history().onBack());
  assert.deepEqual(done, [`task:${OTHER_TASK}`]);
});

test("an Inbox item chosen by a press where the Inbox splits is a step of its own, which Back chooses again", () => {
  const onInbox = (itemId: string) =>
    listedTab({
      workspace: ACME,
      workspaces: [ACME],
      inboxStands: { chosen: { itemId, taskId: TASK_ID } },
    });

  const window = mount(onInbox("item-1"));
  window.stand(onInbox("item-2"));
  window.stand(onInbox("item-3"));
  assert.equal(window.addresses().length, 3);

  act(() => window.history().onBack());
  assert.equal(window.at(), "/acme/inbox/item-2");
  assert.deepEqual(window.inbox().chosen, { itemId: "item-2", taskId: TASK_ID });
});

test("the side panel's tabs a link opens are steps though the task's agents are not read, as a task with none never reads them in a fixture run", () => {
  const shown: string[] = [];

  const unread = (side: SidePanelTab, opened: number) => {
    const tasks = onTabs({ column: undefined, side, shown, opened });

    return { ...tasks, mainTabs: { ...tasks.mainTabs, tabs: [], openAgents: undefined } };
  };

  const window = mount(unread(SIDE_PANEL_TAB.COMMENTS, 0));
  window.stand(unread(fileTab("docs/notes.md"), 1));
  assert.equal(window.addresses().length, 2);

  act(() => window.history().onBack());
  assert.deepEqual(shown, ["side:comments"]);
});

test("a task opened again before its agents are read keeps the column it was last seen with, so a step on an agent's tab since closed is still passed over", () => {
  const shown: string[] = [];
  const window = mount(onTabs({ column: AGENT_A, shown }));
  standOverDescription(window, { column: AGENT_B, shown });
  standOverDescription(window, { column: AGENT_C, shown });
  shown.length = 0;
  // Agent B's tab closed from the strip, then the window goes home.
  window.stand(onTabs({ column: AGENT_C, agents: [AGENT_A, AGENT_C], shown }));
  window.stand(listedTab());
  // The task opened again, its agents on their way.
  const unread = onTabs({ column: undefined, shown });
  window.stand({ ...unread, mainTabs: { ...unread.mainTabs, tabs: [], openAgents: undefined } });

  act(() => window.history().onBack());
  act(() => window.history().onBack());
  act(() => window.history().onBack());
  assert.deepEqual(
    shown,
    [
      "column:agent-c",
      "threads:agent-c:shut",
      "side:shut",
      "column:agent-a",
      "threads:agent-a:shut",
      "side:shut",
    ],
    "home, then C, then A past B",
  );
});

test("the open task deleted, as the host binds none, goes Home by a move of the router's history, which holds Home's step and passes over the deleted task", () => {
  const held = windowRouter();
  const task = listedTask("Auth refactor");
  const window = mount(listedTab({ tasks: [task] }), held);
  window.stand(
    listedTab({
      tasks: [task],
      page: TASKS_PAGE.TASK,
      activeTaskId: TASK_ID,
      boundFor: TASK_ID,
    }),
  );
  assert.equal(window.history().canGoBack, true, "Home stands behind the task");

  // The host binds none, its list no longer holding the task.
  window.stand(listedTab({ tasks: [] }));

  assert.equal(window.at(), "/acme", "the window stands on Home");
  assert.ok(savesStep(held.history.location), "whose entry holds its step");
  assert.equal(window.history().canGoBack, false, "the deleted task is passed over");
  assert.equal(window.history().canGoForward, false);
});

test("a browser's Back onto a step it cannot reach, with none behind it and the step it left unreachable too, takes the window back where it stood, once", () => {
  const shown: string[] = [];
  const held = windowRouter();
  const window = mount(onTabs({ column: AGENT_A, shown }), held);
  standOverDescription(window, { column: AGENT_B, shown });
  shown.length = 0;
  // Both tabs closed from the strip, as the window last saw it, while B still stands.
  window.stand(onTabs({ column: AGENT_B, agents: [AGENT_C], shown }));
  const moves: string[] = [];
  held.history.subscribe(({ action }) => void moves.push(action.type));

  window.moveHistory(-1);

  assert.deepEqual(moves, ["GO", "GO"], "the browser's move, and one back");
  assert.deepEqual(shown, [], "neither closed tab is stood");
  assert.deepEqual(savedStepOf(held.history.location)?.place.task?.column, AGENT_B);
});

test("Back's and Forward's steps are listed the nearest first, each named as the window called it there, passing over a step it cannot reach, and a step listed is gone to at once", () => {
  const shown: string[] = [];

  const titled = (tasks: TasksControl): StepTitle | undefined => {
    const column = tasks.mainTabs.tab;

    return column === undefined ||
      Predicate.isString(column) ||
      column.kind !== STRIP_TAB_KIND.AGENT
      ? { label: "Home" }
      : { label: "Auth refactor", detail: column.agent };
  };

  const window = mount(listedTab(), windowRouter(), titled);
  window.stand(onTabs({ column: AGENT_A, shown }));
  standOverDescription(window, { column: AGENT_B, shown });
  standOverDescription(window, { column: AGENT_C, shown });
  shown.length = 0;

  const listed = window.history().steps.back;
  assert.deepEqual(
    listed.map((step) => step.title),
    [
      { label: "Auth refactor", detail: "agent-b" },
      { label: "Auth refactor", detail: "agent-a" },
      { label: "Home", detail: undefined },
    ],
  );
  const [first, second, third] = listed;
  assert.ok(first !== undefined && second !== undefined && third !== undefined);
  assert.ok(sameHistoryPage(first.page, second.page), "a task's steps are one page's");
  assert.ok(!sameHistoryPage(second.page, third.page));
  assert.deepEqual(window.history().steps.forward, []);

  const toA = listed[1]?.number;
  assert.ok(toA !== undefined);
  act(() => window.history().onGoTo(toA));
  assert.deepEqual(
    shown,
    ["column:agent-a", "threads:agent-a:shut", "side:shut"],
    "the step listed is gone to at once",
  );
  assert.deepEqual(
    window.history().steps.forward.map((step) => step.title?.detail),
    ["agent-b", "agent-c"],
    "and the steps passed lie ahead, the nearest first",
  );

  // Agent B's tab closed: its step is no longer listed.
  window.stand(onTabs({ column: AGENT_A, agents: [AGENT_A, AGENT_C], shown }));
  assert.deepEqual(
    window.history().steps.forward.map((step) => step.title?.detail),
    ["agent-c"],
  );
});

/** Each step named as the window's root names the one it stands on. */
function stepTitleOf(
  tasks: TasksControl,
  place: RoutedPlace | undefined,
  views: RoutedViews,
  rows: HistoryRows,
): StepTitle | undefined {
  return stepTitle(place, tasks, rows, views);
}

test("a task the Inbox is narrowed to is a step linked by it and named by the task, which Back leaves for the Inbox and Forward narrows to again", async () => {
  const workspace = {
    id: "workspace-acme",
    name: "Acme",
    slug: "acme",
    role: WORKSPACE_ROLE.MEMBER,
    github: null,
  };

  const taskId = "a1000001-0000-4000-8000-0000000000b1";

  const onInbox = listedTab({
    workspace,
    workspaces: [workspace],
    tasks: [{ ...DOCUMENT_TASK, id: taskId, name: "Auth refactor" }],
    inboxStands: {},
  });

  const window = mount(onInbox, windowRouter(), stepTitleOf);
  await settle();
  act(() => window.inbox().onOpen({ workspace: "acme", narrowed: taskId }));

  assert.deepEqual(window.addresses(), ["/acme/inbox", `/acme/inbox/task/${taskId}`]);
  act(() => window.history().onBack());
  assert.equal(window.inbox().narrowed, undefined, "Back shows every task's items");
  assert.deepEqual(
    window.history().steps.forward.map((step) => step.title),
    [{ label: "Inbox", detail: "Auth refactor" }],
    "Forward's list names the narrowed Inbox by its task",
  );
  act(() => window.history().onForward());
  assert.equal(window.inbox().narrowed, taskId, "Forward narrows to the task again");
});

test("each surface the window opens is counted once, by its kind and layout alone, and not again while it stands", () => {
  const counted: unknown[] = [];
  fakeAppPlatform({
    ...QUIET_PANEL,
    recordSurfaceEvent: (name, properties) => counted.push([name, properties]),
  });
  const opened = (surface: string) => ["surface:open", { surface, layout: "wide" }];
  const file = fileTab("src/relay.ts");
  const window = mount(onTabs({ column: undefined }));
  assert.deepEqual(counted, [opened("task")]);

  // The same place drawn again, as a render or a state patch does, counts nothing.
  window.stand(onTabs({ column: undefined }));
  assert.equal(counted.length, 1);

  // The column keeps its plan while the side panel opens a file: one more surface, and only that.
  window.stand(onTabs({ column: undefined, side: file }));
  assert.deepEqual(counted.slice(1), [opened("files")]);

  // The column moving to an agent opens it; the file stays open and is not counted again.
  window.stand(onTabs({ column: AGENT_A, side: file }));
  assert.deepEqual(counted.slice(2), [opened("agent")]);

  window.stand(
    listedTab({
      workspace: ACME,
      workspaces: [ACME],
      inboxStands: {},
    }),
  );
  assert.deepEqual(counted.slice(3), [opened("inbox")]);

  // The task's Overview in the column and its Inbox in the side panel are two panes, each counted.
  window.stand(onTabs({ column: undefined, side: SIDE_PANEL_TAB.INBOX }));
  assert.deepEqual(counted.slice(4), [opened("task"), opened("inbox")]);
});

test("a version history opened over another task is counted once, as the history of the task its address names, not again as that task opens under it", () => {
  const counted: unknown[] = [];
  fakeAppPlatform({
    ...QUIET_PANEL,
    recordSurfaceEvent: (name, properties) => counted.push([name, properties]),
  });

  const onTask = (taskId: string) =>
    listedTab({
      workspace: ACME,
      workspaces: [ACME],
      page: TASKS_PAGE.TASK,
      activeTaskId: taskId,
      boundFor: taskId,
    });

  const window = mount(onTask(TASK_ID));
  counted.length = 0;

  window.openVersions(ACME.slug, "task-b");
  window.stand(onTask("task-b"));

  // SAFETY: each counted event is its name and its properties, a surface among them.
  const histories = counted.filter(
    (event) => (event as [string, { surface: string }])[1].surface === "version_history",
  );

  assert.equal(histories.length, 1, JSON.stringify(counted));
});

/** What a step ⌃Tab would step to shows: a task's column and side panel, or a routed place's address. */
function screenOf(step: RecentStep): string {
  const task = step.place.task;

  if (task === undefined) return step.place.address;
  const column = task.column;
  const side = task.side;

  const columnWord =
    column === undefined || Predicate.isString(column) || column.kind !== STRIP_TAB_KIND.AGENT
      ? "none"
      : column.agent;

  const sideWord =
    side === null || side === undefined
      ? "shut"
      : !Predicate.isString(side) && side.kind === STRIP_TAB_KIND.FILE
        ? side.file
        : side;

  return `${columnWord} beside ${sideWord}`;
}

test("⌃Tab's screens are Back's steps, most recent first: a tab chosen in the side panel's strip or an agent's tab chosen for another takes the screen in place, an Inbox item is its own, and a step Back lands on comes first", () => {
  const readme = fileTab("README.md");
  const notes = fileTab("docs/notes.md");
  const onItem = listedTab({ inboxStands: { chosen: { itemId: "item-1", taskId: TASK_ID } } });
  const window = mount(onTabs({ column: AGENT_A, side: readme }));
  window.stand(onTabs({ column: AGENT_A, side: notes }));
  window.stand(onTabs({ column: AGENT_B, side: notes }));
  window.stand(onItem);
  assert.deepEqual(window.history().recent().map(screenOf), [
    "/acme/inbox/item-1",
    "agent-b beside docs/notes.md",
  ]);

  act(() => window.history().onBack());
  const recent = window.history().recent();
  assert.deepEqual(recent.map(screenOf), ["agent-b beside docs/notes.md", "/acme/inbox/item-1"]);
  assert.deepEqual(
    recent.map((step) => step.standing),
    [true, false],
  );
});

test("⌃Tab goes to a screen as a visit after the one standing, standing it as Back stands a step it lands on, so Back returns from it", () => {
  const shown: string[] = [];
  // Note that the panes' doors are the window's wherever it stands, so the Inbox holds the task's as the window does.
  const { mainTabs, sidePanel, agentThreads } = onTabs({ column: AGENT_A, shown });

  const onItem = listedTab({
    mainTabs,
    sidePanel: { ...sidePanel, open: false },
    agentThreads,
    inboxStands: { chosen: { itemId: "item-1", taskId: TASK_ID } },
  });

  const window = mount(onTabs({ column: AGENT_A, shown }));
  standOverDescription(window, { column: AGENT_B, shown });
  window.stand(onItem);
  shown.length = 0;
  const agentA = window.history().recent()[2];
  assert.ok(agentA !== undefined);

  act(() => window.history().onVisitStep(agentA.place));
  assert.deepEqual(shown, ["column:agent-a", "threads:agent-a:shut", "side:shut"]);
  window.stand(onTabs({ column: AGENT_A, shown }));
  assert.equal(window.addresses().length, 4, "one visit after the Inbox item");
  assert.deepEqual(window.history().recent().map(screenOf), [
    "agent-a beside shut",
    "/acme/inbox/item-1",
    "agent-b beside shut",
  ]);

  act(() => window.history().onBack());
  assert.equal(window.at(), "/acme/inbox/item-1");
});
