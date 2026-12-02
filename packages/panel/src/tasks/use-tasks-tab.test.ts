// @vitest-environment jsdom

import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { AGENT_CALL_FAILURE, INBOX_SCOPE_KIND } from "@repo/features/agent-view";
import {
  AGENT_STATUS,
  type AgentSummary,
  CHECK_SUMMARY,
  PULL_REQUEST_STATE,
} from "@repo/features/agent-wire";
import { FAILURE_REASON, type Failure } from "@repo/features/failure-remedy";
import { INBOX_STATUS, INBOX_WIRE_VERSION } from "@repo/features/inbox-wire";
import {
  LINK_DESTINATION,
  type LinkDestination,
  PULL_REQUEST_THREAD_VIEW,
  type PullRequestThreadView,
  type ReadLink,
} from "@repo/features/link-grammar";
import { APP_HOME_LINK, LINK_ORIGIN } from "@repo/features/link-home";
import { LIVE_READ } from "@repo/features/live-wire";
import { MENTION_KIND } from "@repo/features/mention-link";
import { PAGE_OWNER } from "@repo/features/page-wire";
import { type TaskSections, taskSectionWriteSchema } from "@repo/features/task-section-wire";
import { applySectionWrite } from "@repo/features/task-section-writes";
import { sectionTaskIds } from "@repo/features/task-sections-model";
import {
  DESCRIPTION_ACTOR,
  TASK_CREATE_RELATION_KIND,
  TASK_STATUS,
  type Task,
  type TaskSummary,
} from "@repo/features/task-wire";
import { TASK_REGION, TASKS_PAGE } from "@repo/features/tasks-model";
import {
  IDLE_TASKS_VIEW,
  type ListedTasksView,
  TASK_CALL_FAILURE,
  TASKS_READ,
  type TaskListParts,
} from "@repo/features/tasks-view";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import {
  type AppHeldTasks,
  type AppInboxTask,
  type AppInboxTaskHolding,
  type AppStateSnapshot,
  RUN_PROFILE,
} from "@repo/host/app-state";
import type { PortActKind, PortActResult } from "@repo/host/contract";
import { FIXTURE_IDS } from "@repo/host/fixture-stage";
import { NO_EXPERIMENTS } from "@repo/settings";
import type { SettingsLink } from "@repo/settings/settings-views";
import { appSettingsWire, settingsView } from "@repo/settings/testing";
import {
  agentTab,
  changesTab,
  draftTab,
  fileTab,
  pageTab,
  STRIP_TAB_KIND,
  subagentTab,
  threadTab,
} from "@repo/ui/tab-strip-model";
import { serveEffectsOn } from "@repo/ui/testing/effect-services";
import { createMemoryHistory } from "@tanstack/react-router";
import { Clock, Context, Duration, Effect, Option, Predicate, Schema } from "effect";
import { TestClock } from "effect/testing";
import { act, createElement, Fragment, useRef, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, test, vi } from "vitest";
import { useAdminView } from "../admin/admin-route.js";
import { ADMIN_PAGE, ADMIN_TAB, type AdminView } from "../admin/routing.js";
import { useAgentRoute } from "../agent-route.js";
import { type AutomationsRoute, useAutomationsRoute } from "../automations-route.js";
import { useHomeNewTask } from "../desktop/desktop-welcome.js";
import { type InboxRoute, type InboxView, useInboxRoute, useInboxView } from "../inbox-route.js";
import { useCopyLink } from "../links-at-hand.js";
import { heldTaskQuery } from "../live-reads.js";
import {
  installPanelSpanRecorder,
  PANEL_SPAN,
  PANEL_SPAN_ATTRIBUTE,
  type PanelSpan,
} from "../panel-spans.js";
import { useHistoryRows } from "../places/history-rows.js";
import { useLinkDestinationLandings } from "../places/link-landings.js";
import { useLinkReads } from "../places/link-reads.js";
import { PLACE_BINDING, usePlaceArrivals, usePlaceBinding } from "../places/place-binding.js";
import { type LeaveAsk, usePlaceLeave } from "../places/place-leave.js";
import { ADDRESS, addressOf } from "../places/pressed-address.js";
import {
  type AdminDoor,
  type AutomationsDoor,
  type BoardDoor,
  type InboxDoor,
  useAdminDoor,
  useAutomationsDoor,
  useBoardDoor,
  useInboxDoor,
} from "../places/routed-doors.js";
import { useRoutedExits } from "../places/routed-exits.js";
import { ROUTED_PLACE, useWindowPlace } from "../places/routed-places.js";
import {
  type HistoryBehind,
  type TaskVisits,
  useRoutedStanding,
  useWindowHistory,
  type WindowHistory,
} from "../places/window-history.js";
import { SHELL_ROOM, type ShellRoom } from "../shell-room.js";
import { NAMED_ORDER, useNamedTasks } from "../task-list-collections.js";
import { useTaskRoute } from "../task-route.js";
import {
  FAKE_ANSWER,
  type FakeActPort,
  fakeActPort,
  fakeActPortCalls,
  fakeActs,
  fakeAppBridge,
  fakeAppBridgeCalls,
} from "../testing/app-bridge.js";
import { fakeAppPlatform, QUIET_PANEL } from "../testing/app-platform.js";
import {
  handDocument,
  handHostReads,
  handState,
  holdPages,
  holdRepositoryLists,
  readExperiments,
  stateWith,
  stateWithCaseWorkspaces,
  type WrittenTasksView,
  writeListedTasks,
} from "../testing/app-state.js";
import {
  settleQueries,
  testQueryClientNow,
  withQueryClient,
  writeAppState,
} from "../testing/copy-feedback.js";
import { standingTaskList } from "../testing/history-rows.js";
import { installScrollIntoView } from "../testing/scroll-into-view.js";
import { listedAgent } from "../testing/tasks-control.js";
import { newestToastAction, newestToastSays } from "../testing/toast.js";
import { windowRouter } from "../testing/window-router.js";
import { ToastHost } from "../toast.js";
import { appStateQuery } from "../use-app-state.js";
import { useVersionHistoryRoute, type VersionHistoryRoute } from "../version-history-route.js";
import {
  type RoutedViews,
  useHomeRoute,
  useRoutedViews,
  useUnknownWorkspaceRoute,
} from "../workspace-routes.js";
import { FIXTURE_AGENT_ID } from "./agent-fixture.js";
import { AUTOMATIONS_PAGE } from "./automations-place.js";
import { ofPullRequest } from "./by-pull-request.js";
import { REVISION_SOURCE } from "./description-history-model.js";
import { NEW_TASK_PURPOSE } from "./new-task-purpose.js";
import { CHIP_PLACE, RepositoryChip } from "./repository-chip.js";
import { MAIN_TAB, PULL_REQUEST_VIEW, SIDE_PANEL_TAB } from "./task-tab-model.js";
import { loadedTasksFixture, loadTasksFixture } from "./tasks-fixture-loader.js";
import { HISTORY_READ } from "./use-description-history.js";
import { useListedInbox } from "./use-inbox-slices.js";
import type { NewTaskShown } from "./use-new-task.js";
import { type TasksControl, useTasksTab } from "./use-tasks-tab.js";

beforeAll(() => readExperiments(NO_EXPERIMENTS));

// Note that each case starts with the document listing the case's workspaces, whatever an earlier case handed.
beforeEach(() => handDocument(stateWithCaseWorkspaces(NO_EXPERIMENTS, {})));

const TASK: Task = {
  id: "7b0f5f3e-2c1d-4c7a-9a55-5e3b6f1d2a10",
  workspaceId: "workspace-personal",
  name: "Teammate invitations",
  createdAt: 1,
  updatedAt: 2,
  repository: null,
  description: { body: "# Teammate invitations", assumptions: [] },
};

const AGENT_ID = "8c1a6a4f-3d2e-4d8b-8b66-6f4c7a2e3b21";

/** The pull request the agent's row names, by its repository and number. */
const RELAY_42 = { repository: "acme/relay", number: 42 } as const;

/** The pull request the agent opened, as the list carries it beside the agent's row. */
const AGENT_PULL_REQUEST = {
  agentId: AGENT_ID,
  taskId: TASK.id,
  pullRequest: {
    number: 42,
    title: "Expire invitations",
    url: "https://github.com/acme/relay/pull/42",
    state: PULL_REQUEST_STATE.OPEN,
    checks: CHECK_SUMMARY.PASSING,
    additions: 4,
    deletions: 1,
    changedFiles: 1,
  },
};

const OPEN: WrittenTasksView = {
  tasks: [],
  listStatus: TASKS_READ.READY,
  workspaces: [],
  activeTaskId: TASK.id,
  agentPullRequests: [AGENT_PULL_REQUEST],
};

/** The open task's view with its own workspace listed, whose choices a task its list holds none of stands by. */
const LISTING: WrittenTasksView = {
  ...OPEN,
  workspaces: [
    { id: TASK.workspaceId, name: "Personal", role: WORKSPACE_ROLE.OWNER, github: null },
  ],
};

/** The descriptions the host holds for the window as a test's tab opens on them: the open task's, unless a test names others. */
const HELD_DESCRIPTIONS: AppHeldTasks = { [TASK.id]: { rows: { task: TASK } } };

/**
 * Lays `descriptions` over whatever document the window was handed, as the host
 * holds them for it (`LIVE_READ.HELD_TASK`), for a surface that reads
 * the document from here on.
 */
/** Main's read of the inbox on `document`, holding what the standing says waits and which tasks hold items. */
function inboxRead(document: AppStateSnapshot, standing: Standing): AppStateSnapshot["inbox"] {
  return { ...document.inbox, waiting: standing.inboxWaiting, tasks: standing.inboxTasks };
}

function handDescriptions(descriptions: AppHeldTasks): void {
  const handed = fakeAppBridgeCalls().requestAppState;
  fakeAppBridge({
    ...fakeAppBridgeCalls(),
    requestAppState: async () => ({
      ...(handed === undefined ? stateWith({}, {}) : await handed()),
      [LIVE_READ.HELD_TASK]: descriptions,
    }),
  });
}

/** The shown act's payload, read back as the act's own schema admits it. */
const readShown = Schema.decodeUnknownOption(
  Schema.Struct({
    agentId: Schema.NullOr(Schema.String),
  }),
);

interface Standing {
  shown: boolean;
  tasks: WrittenTasksView;
  profile: string;
  fixtureMode: boolean;
  unseenAgents: readonly string[];
  /** What main's read of the inbox says waits on the developer, laid on the document. */
  inboxWaiting: readonly AppInboxTask[];
  /** Every task main's read of the inbox says holds an item, laid on the document. */
  inboxTasks: readonly AppInboxTaskHolding[];
  /** Whether an account is signed in to the window. */
  signedIn: boolean;
  /** The signed-in account's email. */
  account: string;
  /** The room the panel's stage gives. */
  room: ShellRoom;
  /** Whether the window's history stands over the tab, as the panel's root keeps it. */
  history: boolean;
  /** The descriptions the host holds for the window as the tab mounts (`LIVE_READ.HELD_TASK`). */
  descriptions: AppHeldTasks;
  /** Whether Admin stands over the tab, as the router stands it (`admin-route.ts`). */
  admin?: boolean;
  /** The address the window's page was loaded at, holding no step; `/app` where none is named. */
  loadedAt?: string;
  /** Whether Home's own composer is drawn while Home stands, its words heeding New task as Home's do (`useHomeNewTask`). */
  homeComposer?: boolean;
  /** Whether the window's task list has yet to answer as the tab mounts, as at launch, until the test stands it. */
  listUnanswered?: boolean;
}

/** Home's own composer as New task reaches it: words that take the caret at each press while it stands. */
function HomeComposerWords({ asks }: { asks: number }): React.JSX.Element {
  const box = useRef<HTMLDivElement>(null);
  useHomeNewTask(box, asks);

  return createElement(
    "div",
    { ref: box },
    createElement("div", { className: "ProseMirror home-words", tabIndex: -1 }),
  );
}

/**
 * Mounts the hook alone over what the panel would hand it, and the descriptions the
 * host holds on the window's document, keeping every act it told, in order;
 * `answers` answers the acts it names, an act-port kind among them. A press is answered and kept as an asked act is, and stays
 * quiet, unless `press` hands the window's own press door, which goes out on
 * the act port the test installed.
 */
/** The kinds the tab and its agents send on mutations or read through Query rather than their `acts`. */
const SENT_ON_MUTATIONS: readonly PortActKind[] = [
  ACT_KIND.AGENTS_START,
  ACT_KIND.AGENTS_STOP,
  ACT_KIND.AGENTS_REWIND,
  ACT_KIND.AGENTS_CLEAR,
  ACT_KIND.AGENTS_MESSAGE,
  ACT_KIND.AGENTS_CHOOSE,
  ACT_KIND.AGENTS_SERVERS,
  ACT_KIND.AGENTS_RENAME,
  ACT_KIND.AGENTS_ARCHIVE,
  ACT_KIND.AGENTS_DELETE,
  ACT_KIND.CHAPTERS_REPOSITORY_GENERATE,
  ACT_KIND.AGENTS_INBOX_ANSWER,
  ACT_KIND.AGENTS_INBOX_MESSAGE,
  ACT_KIND.AGENTS_INBOX_START,
  ACT_KIND.TASKS_SELECT,
  ACT_KIND.TASKS_CLOSE,
  ACT_KIND.TASKS_DELETE,
  ACT_KIND.TASKS_RENAME,
  ACT_KIND.TASKS_PIN,
  ACT_KIND.TASKS_PIN_REPOSITORY,
  ACT_KIND.AGENTS_PIN,
  ACT_KIND.TASKS_WRITE_SECTION,
  ACT_KIND.TASKS_SET_STANDING,
  ACT_KIND.WORKSPACE_CREATE,
  ACT_KIND.WORKSPACE_PHOTO_SET,
  ACT_KIND.WORKSPACE_INVITE,
  ACT_KIND.TASKS_SET_REPOSITORY,
  ACT_KIND.TASKS_BLOCK,
  ACT_KIND.TASKS_SET_PARENT,
  ACT_KIND.TASKS_CHANGE_RELATION,
  ACT_KIND.TASKS_MOVE,
  ACT_KIND.TASKS_EDIT,
  ACT_KIND.TASKS_RESTORE,
  ACT_KIND.TASKS_START,
  ACT_KIND.TASKS_REFRESH,
  // The reads asked through fetchQuery reach the act port too.
  ACT_KIND.TASKS_FIND,
  ACT_KIND.AGENTS_PAGE,
  ACT_KIND.AGENTS_INBOX_ITEM_HOME,
  ACT_KIND.TASKS_REVISIONS,
];

/** The Board's doors in the window last mounted, as a surface holds them. */
let boardDoor: BoardDoor | undefined;

/** Admin's doors in the window last mounted, as a surface holds them. */
let adminDoor: AdminDoor | undefined;

/** The Automations pages' doors in the window last mounted, as a surface holds them. */
let automationsDoor: AutomationsDoor | undefined;

/** The Board, a person's page, and the Automations pages as the router of the window last mounted stands them. */
let views: RoutedViews | undefined;

/** Admin's view as the router of the window last mounted stands it, none while it does not stand. */
let adminStanding: AdminView | undefined;

/** The Inbox's doors in the window last mounted, as a surface holds them. */
let inboxDoor: InboxDoor | undefined;

/** The Inbox as a surface of the window last mounted reads it. */
let inboxStanding: InboxView | undefined;

/** The listed workspace's share of main's inbox read, as a surface of the window last mounted reads it. */
let listedInbox: ReturnType<typeof useListedInbox> | undefined;

/** The Inbox's route in the window last mounted, whose close only the window's own leave calls now. */
let inboxRoute: InboxRoute | undefined;

/** The Inbox's doors in the window last mounted. */
function inboxDoorNow(): InboxDoor {
  return inboxDoor ?? assert.fail("the Inbox's doors stand");
}

/** The Inbox as a surface of the window last mounted reads it now. */
function inboxNow(): InboxView {
  return inboxStanding ?? assert.fail("the Inbox's route stands");
}

/** The task list the window lists from as a test stands it: main's, or a fixture run's synthetic one, as the window's follow writes it (`selectListedTasks`). */
function listedOf(standing: Standing): ListedTasksView {
  const run = { fixtureMode: standing.fixtureMode, profile: standing.profile };

  return (
    loadedTasksFixture()?.fixtureTasksView(run) ?? {
      ...standing.tasks,
      tasks: standing.tasks.tasks ?? [],
    }
  );
}

function mount(
  initial: Partial<Standing> = {},
  answers: { [Kind in PortActKind]?: (...args: unknown[]) => Promise<PortActResult<Kind>> } = {},
) {
  const told: PortActKind[] = [];
  /** The coding-agent acts, kept apart: they are the agents' own and no task press tells them. */
  const agentActs: PortActKind[] = [];
  /** Which agent's tab main was told is shown, each time it was told. */
  const shownAgents: (string | null)[] = [];
  /** Each time the tab opened Admin through its own door, by the view it named, none for its Overview. */
  /** Each asked act's payload, unread until a test reads it as the act's schema would. */
  const payloads: { readonly kind: PortActKind; readonly payload: unknown }[] = [];
  const links: SettingsLink[] = [];

  const record = (kind: PortActKind) => {
    if (!kind.startsWith("agents.")) told.push(kind);
    else agentActs.push(kind);
  };

  let control: TasksControl | undefined;
  let newTaskShown: NewTaskShown | undefined;
  let listedNow: readonly TaskSummary[] = [];
  let everyNow: readonly TaskSummary[] = [];
  let restand: ((next: Standing) => void) | undefined;

  let standing: Standing = {
    shown: false,
    tasks: IDLE_TASKS_VIEW,
    profile: RUN_PROFILE.IDLE,
    fixtureMode: false,
    unseenAgents: [],
    inboxWaiting: [],
    inboxTasks: [],
    signedIn: true,
    account: "dev@example.com",
    room: SHELL_ROOM.WIDE,
    history: false,
    descriptions: HELD_DESCRIPTIONS,
    ...initial,
  };

  handDescriptions(standing.descriptions);
  let windowHistory: (WindowHistory & TaskVisits & HistoryBehind) | undefined;

  if (standing.history) {
    fakeAppPlatform(QUIET_PANEL);
  }

  /** The window's history over the tab, as the panel's root keeps it, on the room the tab stands in. */
  function WindowHistoryProbe({
    tasks,
    room,
    automations,
    versionHistory,
    inbox,
  }: {
    tasks: TasksControl;
    room: ShellRoom;
    automations: AutomationsRoute;
    versionHistory: VersionHistoryRoute;
    inbox: InboxRoute;
  }) {
    // The step's address is the link the window's Copy link places it at, as the window's root hands it.
    const placed = useCopyLink(tasks, undefined, true, room).placed;
    // The routed place standing is the router's, as the window's root reads it.
    const routed = useRoutedStanding();
    windowHistory = useWindowHistory({
      known: true,
      link: placed,
      routed,
      automations,
      versionHistory,
      inbox,
      room,
      rows: useHistoryRows(),
      tasks,
    });
    // The ways back read the history, as the window's root hands it its routed exits.
    useRoutedExits().behind = windowHistory.behind;

    return null;
  }

  /** An act-port kind's answer as the test gives it, recorded, or a rejection where it gives none. */
  function portAnswer<Kind extends PortActKind>(
    kind: Kind,
    ...args: unknown[]
  ): Promise<PortActResult<Kind>> {
    record(kind);
    payloads.push({ kind, payload: args[0] });
    const answer = answers[kind];

    if (answer !== undefined) return answer(...args);

    return Promise.reject(new Error("Not answered in this test."));
  }

  // Note that the writes sent on mutations reach the act port, which answers them as the test's `acts` would.
  fakeActPort({
    ...fakeActPortCalls(),
    // SAFETY: each kind is answered by its own procedure's answer, the dispatch on the kind the one erasure.
    ...(Object.fromEntries(
      SENT_ON_MUTATIONS.map((kind) => [
        kind,
        <Payload>(payload: Payload) => portAnswer(kind, payload),
      ]),
    ) as Partial<FakeActPort>),
    // The one told payload the tests read, parsed as the boundary would, and answered as an asked one is.
    [ACT_KIND.AGENTS_SHOWN]: (payload) => {
      const shown = Option.getOrUndefined(readShown(payload));

      if (shown !== undefined) shownAgents.push(shown.agentId);

      return portAnswer(ACT_KIND.AGENTS_SHOWN, payload);
    },
  });
  /** Opens a link the router landed on, through the tab as it stands. */
  const openLanded = (link: ReadLink) => control?.onOpenLink(link);

  function Probe() {
    const [held, setHeld] = useState(standing);
    // The window's routed exits leave by the tab's own door and stay through the leave guard, as the window's root's do.
    const exits = useRoutedExits();
    exits.leave = () => control?.onLeaveRouted();
    const placeLeave = usePlaceLeave();
    exits.stay = placeLeave.stays;
    const automationsView = useAutomationsRoute({ narrow: held.room === SHELL_ROOM.NARROW });
    const versionHistoryView = useVersionHistoryRoute({ narrow: held.room === SHELL_ROOM.NARROW });
    const inboxView = useInboxRoute();
    inboxRoute = inboxView;

    // Home is the listed workspace's, as the window's root opens it.
    const homeView = useHomeRoute({
      listed: () => control?.workspace?.slug ?? control?.workspace?.id,
    });

    restand = setHeld;
    const here = useWindowPlace();
    const taskView = useTaskRoute();
    ({ control, newTaskShown } = useTasksTab({
      tasks: held.tasks,
      run: { fixtureMode: held.fixtureMode, profile: held.profile },
      signedIn: held.signedIn,
      account: held.signedIn ? held.account : undefined,
      shown: held.shown,
      unseenAgents: held.unseenAgents,
      onOpenIntegrations: () => undefined,
      onOpenApiKeys: () => undefined,
      onOpenSettings: (link) => links.push(link),
      placeLeave,
      room: held.room,
      agentView: useAgentRoute(),
      unknownWorkspaceView: useUnknownWorkspaceRoute(),
      homeView,
      taskView,
      place: here.place,
      arrivals: usePlaceArrivals(),
      linkReads: useLinkReads(),
      // A link's step is written by the window's history beside the tab, where one stands, else the task's place opens by its own door.
      visitTask: (at, step) => windowHistory?.onVisitTask(at, step) ?? false,
      openTask: (at, taskId) => windowHistory?.onOpenTask(at, taskId) ?? false,
      startStands: () => windowHistory?.onStartStands(),
      leaveStart: () => windowHistory?.onLeaveStart() ?? false,
    }));
    // What the sidebar lists, the listed workspace's tasks, and every task, as the window's surfaces read them.
    listedNow = useNamedTasks(control.typedNames, NAMED_ORDER.PINNED_FIRST, control.workspace?.id);
    everyNow = useNamedTasks(control.typedNames, NAMED_ORDER.PINNED_FIRST);
    // The routed places' doors, and how they stand, as the window's surfaces hold them.
    boardDoor = useBoardDoor(control);
    adminDoor = useAdminDoor(control);
    automationsDoor = useAutomationsDoor(control);
    inboxDoor = useInboxDoor(control);
    inboxStanding = useInboxView(control);
    listedInbox = useListedInbox(control);
    views = useRoutedViews();
    const adminView = useAdminView();
    adminStanding = here.place === ROUTED_PLACE.ADMIN ? adminView : undefined;
    // A link place the router lands on is read by its route and opened as its link is, as the window's root has it.
    useLinkDestinationLandings(openLanded);
    // The place standing and the task bound follow each other, as the window's root keeps them.
    const tasks = control;
    usePlaceBinding({
      known: true,
      place: here.place,
      task: tasks.taskView.taskId,
      page: here.place?.binding === PLACE_BINDING.TASK ? undefined : here.href,
      bound: tasks.boundFor,
      onUnbind: tasks.onUnbindTask,
      onSelect: tasks.onArriveTask,
      onToBound: () => placeLeave.pass(tasks.onLeaveRouted),
      onToUnbound: homeView.onOpen,
    });

    return createElement(
      Fragment,
      null,
      held.history
        ? createElement(WindowHistoryProbe, {
            tasks: control,
            room: held.room,
            automations: automationsView,
            versionHistory: versionHistoryView,
            inbox: inboxView,
          })
        : null,
      held.homeComposer === true && control.atHome
        ? createElement(HomeComposerWords, { asks: newTaskShown.homeAsks })
        : null,
    );
  }

  const container = document.createElement("div");
  document.body.append(container);
  // The window's toast stands beside the tab, as the app draws it.
  const surface = createElement(Fragment, null, createElement(Probe), createElement(ToastHost));

  // The window's task-list collections, standing on the tasks the tab lists, as the window's follow writes them.
  const taskList = standingTaskList(
    standing.listUnanswered === true ? undefined : listedOf(standing),
  );

  const root = createRoot(container);
  roots.push(root);

  // Note that Admin standing is the router's, which stands at its address rather than Home's.
  const held = windowRouter(
    createMemoryHistory({
      initialEntries: [standing.loadedAt ?? (standing.admin === true ? "/acme/admin" : "/app")],
    }),
  );

  // Every address the router's history stood at, in order, each write and move among them.
  const passed: string[] = [];
  held.history.subscribe(({ location }) => passed.push(location.href));
  // The test's Query client is handed the document here, the case's workspaces listed, rather than one an earlier test handed.
  act(() => {
    writeAppState(
      stateWithCaseWorkspaces(NO_EXPERIMENTS, { inbox: inboxRead(stateWith({}, {}), standing) }),
    );
    root.render(held.provide(withQueryClient(taskList.provide(surface))));
  });

  return {
    /** Where the router's history stands. */
    at: () => held.history.location.pathname,
    /** How many entries the router's history holds. */
    entries: () => held.history.length,
    /** Every address the router's history stood at since the tab was mounted, in order. */
    passed,
    told,
    agentActs,
    shownAgents,
    payloads,
    /** Every Settings link the tab followed, in order. */
    links,
    control: () => {
      assert.ok(control);

      return control;
    },
    /** What of New task moves, as the window provides it apart from the tab (`NewTaskShownContext`). */
    newTaskShown: () => {
      assert.ok(newTaskShown);

      return newTaskShown;
    },
    /** The ids of the tasks the sidebar lists, the listed workspace's, pinned first. */
    listed: () => listedNow.map((task) => task.id),
    /** The names of the tasks the sidebar lists. */
    listedNames: () => listedNow.map((task) => task.name),
    /** The ids of every task the window's list holds, pinned first, as the palette and the Inbox find a task among them. */
    every: () => everyNow.map((task) => task.id),
    /** The router arriving at `address`, as a browser's own move lands it. */
    arrive: (address: string) => act(() => held.history.push(address)),
    /** The router taking `address` in the step's place, as a door that replaces moves it. */
    replace: (address: string) => act(() => held.history.replace(address)),
    /** The window's history, where the tab was mounted with one. */
    history: () => windowHistory ?? assert.fail("the window's history stands"),
    stand: (patch: Partial<Standing>) => {
      standing = { ...standing, ...patch };
      act(() => {
        taskList.stand(listedOf(standing));
        const client = testQueryClientNow();
        const held = client.getQueryData(appStateQuery.queryKey) ?? stateWith({}, {});
        client.setQueryData(appStateQuery.queryKey, {
          ...held,
          inbox: inboxRead(held, standing),
        });
        restand?.(standing);
      });
    },
  };
}

/**
 * Every root a test mounted. Note that each is unmounted inside `act` before
 * its page is cleared, because a root left standing keeps React's scheduler
 * working after the file ends, and its next tick, landing after the
 * environment is torn down, throws `window is not defined` outside any test.
 */
const roots: Root[] = [];

/** Takes down every tab mounted so far and clears the page: the window closed, as a quit or the test's end leaves it. */
function closeWindow(): void {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.innerHTML = "";
}

afterEach(() => {
  closeWindow();
  window.localStorage.clear();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

/** Lets the clipboard's answer, and the redraw it causes, land with no time passing. */
const landed = Effect.promise(settle);

/** Advances the clock the toast's hold waits on, then lets what fell due land. */
const _advance = (millis: number) =>
  Effect.andThen(TestClock.adjust(Duration.millis(millis)), landed);

/** The newest toast's Undo. */
function _undoButton(): HTMLButtonElement {
  const undo = newestToastAction();
  assert.ok(undo, "no Undo on the toast");
  assert.equal(undo.textContent, "Undo");

  return undo;
}

/** One revision as the history lists it, written by a teammate. */
function revisionLine(seq: number) {
  return {
    seq,
    lastEdit: {
      actor: DESCRIPTION_ACTOR.DEVELOPER,
      by: { userId: "user-charles", name: "Charles Pan" },
      at: 10 * seq,
      duringCall: false,
    },
    startedAt: 10 * seq,
    changes: 2,
  };
}

const _FIRST_VERSION = { body: "# Teammate invitations\n\n## Goal", assumptions: [] };

/** A task other than the open one, which the host opens in its place. */
const OTHER_TASK_ID = "0c9a3f1e-6b2d-4e8f-a1c7-3d5e7f9a1b2c";

/** A task's row of the list, started at `createdAt`, with whatever pin it is given. */
function _row(id: string, createdAt: number, marks: { pinnedAt?: number } = {}) {
  return {
    id,
    workspaceId: "workspace-personal",
    name: id,
    createdAt,
    updatedAt: createdAt,
    repository: null,
    ...marks,
  };
}

/** A task's row of the list, started at `createdAt`, with whatever pin it is given. */
function row(id: string, createdAt: number, marks: { pinnedAt?: number } = {}) {
  return {
    id,
    workspaceId: "workspace-personal",
    name: id,
    createdAt,
    updatedAt: createdAt,
    repository: null,
    ...marks,
  };
}

const PERSONAL = {
  id: "workspace-personal",
  name: "Personal",
  slug: "personal",
  role: WORKSPACE_ROLE.OWNER,
  github: null,
};

const ACME = {
  id: "workspace-acme",
  name: "acme",
  slug: "acme",
  role: WORKSPACE_ROLE.MEMBER,
  github: null,
};

/** The account's tasks across its two workspaces: two of its own, and one of the team's. */
const TWO_WORKSPACES: ListedTasksView = {
  ...IDLE_TASKS_VIEW,
  listStatus: TASKS_READ.READY,
  workspaces: [PERSONAL, ACME],
  tasks: [row("notes", 4), { ...row("alerts", 3), workspaceId: ACME.id }, row("billing", 2)],
};

/** A start's or a repository read's payload, read back as the acts' own schemas admit it. */
const readWorkspaceNamed = Schema.decodeUnknownOption(
  Schema.Struct({ workspaceId: Schema.optionalKey(Schema.String) }),
);

/** A section write's payload, read back for the writes it sent. */
const readSectionWrites = Schema.decodeUnknownOption(
  Schema.Struct({ writes: Schema.Array(taskSectionWriteSchema) }),
);

/** The workspace each act of `kind` the tab asked named, none where it named none. */
function namedIn(
  payloads: readonly { readonly kind: PortActKind; readonly payload: unknown }[],
  kind: PortActKind,
): (string | undefined)[] {
  return payloads.flatMap((asked) =>
    asked.kind === kind
      ? [Option.getOrUndefined(readWorkspaceNamed(asked.payload))?.workspaceId]
      : [],
  );
}

/** The workspace each start the tab asked for named. */
const startedIn = (payloads: Parameters<typeof namedIn>[0]) =>
  namedIn(payloads, ACT_KIND.TASKS_START);

const UNSTARTED = {
  [ACT_KIND.TASKS_START]: () => Promise.resolve({ failure: TASK_CALL_FAILURE.UNANSWERED }),
};

const PLATFORM = {
  id: "workspace-platform",
  name: "Platform",
  slug: "platform",
  role: WORKSPACE_ROLE.OWNER,
  github: null,
};

test("New plan opens its dialog over the open plan, which stays open; a second press leaves it as it stands, only a plan that starts closes it, and leaving the tab puts it away", async () => {
  const answers = [
    { failure: TASK_CALL_FAILURE.REPOSITORY_NOT_REACHABLE },
    { taskId: OTHER_TASK_ID },
  ] as const;

  let start = 0;

  const tab = mount(
    { shown: true, tasks: OPEN },
    { [ACT_KIND.TASKS_START]: () => Promise.resolve(answers[start++] ?? answers[1]) },
  );

  act(() => tab.control().newTask.onOpen());
  act(() => tab.control().newTask.onClose());
  assert.equal(tab.newTaskShown().open, false, "Cancel puts the dialog away");
  act(() => tab.control().newTask.onOpenIn("acme/web"));
  assert.equal(tab.newTaskShown().open, true);
  assert.deepEqual(tab.newTaskShown().preset, { repository: "acme/web" });
  assert.equal(tab.control().page, TASKS_PAGE.TASK, "the plan behind the dialog stays open");
  assert.ok(!tab.told.includes(ACT_KIND.TASKS_CLOSE), "nothing left the plan");
  act(() => tab.control().newTask.onOpen());
  assert.deepEqual(
    tab.newTaskShown().preset,
    { repository: "acme/web" },
    "a press while the dialog stands leaves it as it is",
  );

  let note: Failure | undefined;
  await act(async () => {
    note = await tab
      .control()
      .newTask.start("Dark mode", "acme/web", tab.control().newTask.workspaceId);
  });
  assert.ok(note, "a refusal says why");
  assert.equal(tab.newTaskShown().open, true, "a refusal keeps the dialog");
  await act(async () => {
    note = await tab
      .control()
      .newTask.start("Dark mode", "acme/web", tab.control().newTask.workspaceId);
  });
  assert.equal(note, undefined);
  assert.equal(tab.newTaskShown().open, false, "a plan started closes the dialog");

  act(() => tab.control().newTask.onOpen());
  tab.stand({ shown: false });
  tab.stand({ shown: true });
  assert.equal(tab.newTaskShown().open, false, "Settings taking the window put the dialog away");
});

test("a task started from a section's New task is filed on top of that section", async () => {
  const launch = "0a1b2c3d-0000-4000-8000-000000000001";

  const sections: TaskSections = {
    sections: [{ id: launch, workspaceId: TASK.workspaceId, title: "Launch", createdAt: 1 }],
    entries: [{ taskId: TASK.id, sectionId: launch, addedAt: 2 }],
    agentEntries: [],
  };

  // Note that the sections are read off main's document, as the sidebar reads them.
  writeListedTasks({ taskSections: sections });

  const tab = mount(
    { shown: true, tasks: listRead([listed()]) },
    {
      [ACT_KIND.TASKS_START]: () => Promise.resolve({ taskId: OTHER_TASK_ID }),
      [ACT_KIND.TASKS_WRITE_SECTION]: () => Promise.resolve(true),
    },
  );

  act(() => tab.control().newTask.onOpenInSection(launch));
  const { sectionId } = tab.newTaskShown().preset ?? {};
  await act(async () => {
    await tab.control().newTask.start("Launch email", null, TASK.workspaceId, { sectionId });
  });
  await settle();

  const written = tab.payloads.flatMap((asked) =>
    asked.kind === ACT_KIND.TASKS_WRITE_SECTION
      ? Option.getOrThrow(readSectionWrites(asked.payload)).writes
      : [],
  );

  assert.deepEqual(
    sectionTaskIds(
      written.reduce((state, write) => applySectionWrite(state, write, 3), sections),
      launch,
    ),
    [OTHER_TASK_ID, TASK.id],
  );
});

test("New task on Home opens no dialog over Home's own composer, asking it for the caret instead, and opens the dialog over a page standing in Home's place", () => {
  // Note that the Inbox stands under a workspace's address, so the window lists one.
  const home = mount({
    shown: true,
    tasks: { ...listRead([]), workspaces: TWO_WORKSPACES.workspaces },
  });

  act(() => home.control().newTask.onOpen());
  assert.equal(home.newTaskShown().open, false, "no dialog over Home");
  assert.equal(home.newTaskShown().homeAsks, 1, "Home's composer is asked for the caret");

  act(() => inboxDoorNow().open());
  act(() => home.control().newTask.onOpen());
  assert.equal(home.newTaskShown().open, true, "the Inbox gets the dialog");
  assert.equal(home.newTaskShown().homeAsks, 1);
});

test("New task pressed on Settings, which it leaves for Home, asks Home's own composer for the caret rather than opening the dialog over it", () => {
  const settings = mount({
    shown: false,
    loadedAt: "/app/settings",
    tasks: { ...listRead([]), workspaces: TWO_WORKSPACES.workspaces },
    homeComposer: true,
  });

  // Note that the chord brings the Tasks tab forward, which lands on Home, and then presses New task as Settings drew it.
  const { onOpen } = settings.control().newTask;
  act(() => {
    settings.arrive("/app");
    settings.stand({ shown: true });
    onOpen();
  });
  assert.equal(settings.newTaskShown().open, false, "no dialog over Home");
  // Note that Home's composer is first drawn by the press itself, and its first draw takes no caret on a phone.
  assert.equal(
    document.activeElement,
    document.querySelector(".home-words"),
    "Home's composer takes the caret",
  );
});

test("an agent's start pressed on Home's own composer and refused opens no dialog over Home, handing the composer the card it pressed with and why, which a page opened since lets go", async () => {
  const tab = mount(
    { shown: true, tasks: { ...listRead([]), workspaces: TWO_WORKSPACES.workspaces } },
    {
      [ACT_KIND.TASKS_START]: () =>
        Promise.resolve({ failure: TASK_CALL_FAILURE.REPOSITORY_NOT_REACHABLE }),
    },
  );

  const { idempotencyKey: key, ...agent } = handedStart();
  const ask = { repository: "acme/api", workspaceId: undefined, relations: [], agent };
  const card = { relations: [], repository: "acme/api", choice: undefined, words: agent.prompt };
  await act(async () => {
    await tab.control().newTask.start("", "acme/api", undefined, {
      handed: { idempotencyKey: key, ...agent },
      card: { ...card, press: { key, ask } },
    });
  });
  const refused = tab.newTaskShown().homeRefused?.refused;

  const refusedOnHome = {
    dialog: tab.newTaskShown().open,
    words: refused?.card.words,
    repository: refused?.card.repository,
    says: refused?.note.text.length !== 0,
  };

  // A start from the dialog over Home, refused in turn, lets its page go to the refusal it stood over.
  act(() => tab.control().newTask.onOpenIn("acme/web"));
  const second = handedStart();
  await act(async () => {
    await tab.control().newTask.start("", "acme/web", undefined, {
      handed: second,
      card: {
        ...card,
        repository: "acme/web",
        press: { key: second.idempotencyKey, ask: { ...ask, repository: "acme/web" } },
      },
    });
  });
  const keptUnder = tab.newTaskShown().homeRefused?.refused.card.repository;
  act(() => inboxDoorNow().open());
  act(() => tab.control().onGoHome());

  assert.deepEqual(refusedOnHome, {
    dialog: false,
    words: "Sweep the tests.",
    repository: "acme/api",
    says: true,
  });
  assert.equal(keptUnder, "acme/api", "a dialog's refused start leaves Home's refusal standing");
  assert.equal(
    tab.newTaskShown().homeRefused,
    undefined,
    "Home opened again after the Inbox opens on its draft alone",
  );
});

/** A start's payload, read back for whether it asked to open nothing. */
const readQuiet = Schema.decodeUnknownOption(
  Schema.Struct({ quiet: Schema.optionalKey(Schema.Boolean) }),
);

test("with Open a task once it starts off, New task starts the task and its agent without opening them, and its toast's Open opens the agent's tab, asking first while a page stands unsaved work", async () => {
  handState(
    {},
    {
      settings: appSettingsWire(settingsView({ openNewTask: false, experiments: NO_EXPERIMENTS })),
    },
  );
  const agent = { ...RUNNING_AGENT, taskId: OTHER_TASK_ID };

  const tab = mount(
    { shown: true, tasks: OPEN, room: SHELL_ROOM.NARROW },
    {
      [ACT_KIND.TASKS_START]: () =>
        Promise.resolve({ taskId: OTHER_TASK_ID, agentStart: { agent } }),
      [ACT_KIND.TASKS_SELECT]: () => Promise.resolve(true),
    },
  );

  await settle();

  act(() => tab.control().newTask.onOpen());
  await act(async () => {
    await tab.control().newTask.start("", null, tab.control().newTask.workspaceId, {
      handed: {
        idempotencyKey: "start-1",
        prompt: "Dark mode",
        attachments: [],
        choice: undefined,
        disabledServers: [],
      },
    });
  });

  const started = {
    quiet: tab.payloads
      .filter((asked) => asked.kind === ACT_KIND.TASKS_START)
      .map((asked) => Option.getOrUndefined(readQuiet(asked.payload))?.quiet),
    dialog: tab.newTaskShown().open,
    says: newestToastSays(),
  };

  const asked: (() => void)[] = [];
  act(() => {
    tab.control().placeLeave.stand((leave) => asked.push(leave));
  });
  act(() => (newestToastAction() ?? assert.fail("the toast offers Open")).click());
  await settle();
  const whileAsked = opensAsked(tab.payloads);
  act(() => asked[0]?.());
  tab.stand({ tasks: { ...OPEN, activeTaskId: OTHER_TASK_ID } });
  await settle();

  assert.deepEqual(started, { quiet: [true], dialog: false, says: "Task startedOpen" });
  assert.deepEqual(whileAsked, [], "Open asks first while a page stands unsaved work");
  assert.deepEqual(opensAsked(tab.payloads), [OTHER_TASK_ID]);
  assert.deepEqual(
    { tab: tab.control().mainTabs.tab, panel: panelOf(tab).open },
    { tab: agentTab(AGENT_ID), panel: false },
    "the task opens on its agent alone, no plan laid over it in a narrow room",
  );
  handState(NO_EXPERIMENTS);
});

/** A line of a file of the task's repository, as a place names it to open. */
const FILE_REF = { path: "src/invite.ts", startLine: 1, endLine: 1 };

/** The File tab that line opens in. */
const FILE = fileTab(FILE_REF.path);

/** The panel as the developer sees it: shown or not, and on which tab. */
function panelOf(tab: ReturnType<typeof mount>) {
  const { open, tab: shown } = tab.control().sidePanel;

  return { open, tab: shown };
}

/** The agent's Pull request tab, a tab of the side panel that stands again on its task. */
const PULLS = changesTab(RELAY_42);

const RUNNING_AGENT: AgentSummary = {
  id: AGENT_ID,
  taskId: TASK.id,
  model: "anthropic/claude-opus-5.5",
  effort: "high",
  title: null,
  createdAt: 3,
  status: AGENT_STATUS.RUNNING,
  turnId: "9d2b7b5a-4e3f-4e9c-9c77-7a5d8b3f4c32",
};

/** Lets every promise settled so far run its continuations, and every notification TanStack Query queued reach what it draws. */
async function settle(): Promise<void> {
  const ticks = () =>
    act(async () => {
      for (let tick = 0; tick < 8; tick += 1) await Promise.resolve();
    });

  await ticks();
  await settleQueries(ticks);
}

test("⇧⌘T opens the tabs closed again, the latest first, each in its strip at its place and a file's on the lines it showed, until none is left", async () => {
  const tab = mount({ shown: true, tasks: withAgents([RUNNING_AGENT]) });
  await settle();
  const panel = () => tab.control().sidePanel;
  const column = () => tab.control().mainTabs;
  const file = fileTab(FILE_REF.path);
  act(() => panel().onChoose(PULLS));
  act(() => panel().onOpenFile(FILE_REF));
  const strip = [PULLS, file];
  assert.deepEqual(panel().strip, strip);
  assert.deepEqual(column().tabs, [MAIN_TAB.OVERVIEW, agentTab(AGENT_ID)]);
  assert.equal(tab.control().onReopenClosedTab, undefined, "nothing closed, nothing to reopen");

  act(() => panel().onClose(PULLS));
  act(() => column().onClose(agentTab(AGENT_ID)));
  act(() => panel().onClose(file));
  assert.deepEqual(panel().strip, []);
  assert.deepEqual(column().tabs, [MAIN_TAB.OVERVIEW], "no draft opens in the agent's place");

  act(() => tab.control().onReopenClosedTab?.());
  assert.deepEqual(panel().strip, [file]);
  assert.deepEqual(panel().tab, file);
  assert.deepEqual(
    panel().files.map((each) => [each.path, each.range]),
    [[FILE_REF.path, { startLine: 1, endLine: 1 }]],
    "the file's tab lights the lines it lit",
  );

  act(() => tab.control().onReopenClosedTab?.());
  assert.deepEqual(column().tabs, [MAIN_TAB.OVERVIEW, agentTab(AGENT_ID)]);
  assert.deepEqual(column().tab, agentTab(AGENT_ID));

  act(() => tab.control().onReopenClosedTab?.());
  assert.deepEqual(panel().strip, strip);
  assert.deepEqual(panelOf(tab), { open: true, tab: PULLS });
  assert.equal(tab.control().onReopenClosedTab, undefined);
});

test("⇧⌘T passes over a closed tab opened again another way since, and opens the one closed before it", async () => {
  const tab = mount({ shown: true, tasks: withAgents([RUNNING_AGENT]) });
  await settle();
  const panel = () => tab.control().sidePanel;
  const column = () => tab.control().mainTabs;
  const agent = agentTab(AGENT_ID);
  act(() => panel().onChoose(PULLS));
  act(() => panel().onClose(PULLS));
  act(() => column().onClose(agent));
  // The column's "+" opens the agent's tab again, which leaves the stack alone.
  act(() => column().onChoose(agent));

  act(() => tab.control().onReopenClosedTab?.());
  assert.deepEqual(panel().strip, [PULLS], "the tab closed before the agent's opens");
  assert.deepEqual(column().tab, agent, "and the agent's tab stays as it stands");
  assert.equal(tab.control().onReopenClosedTab, undefined, "nothing closed is left to open");
});

test("⇧⌘T asks first while a page stands unsaved work, and reopens once the developer leaves", async () => {
  const tab = mount({ shown: true, tasks: withAgents([RUNNING_AGENT]) });
  await settle();
  const panel = () => tab.control().sidePanel;
  act(() => panel().onChoose(PULLS));
  act(() => panel().onClose(PULLS));
  const asked: (() => void)[] = [];
  act(() => {
    tab.control().placeLeave.stand((leave) => asked.push(leave));
  });

  act(() => tab.control().onReopenClosedTab?.());
  assert.deepEqual(panel().strip, [], "nothing reopens while the ask stands");
  act(() => asked[0]?.());
  assert.deepEqual(panel().strip, [PULLS]);
});

test("a task none of whose tabs was viewed shows its agents' last tab, opens across a launch on its details where it was left on them, and shows the tab viewed before its last agent's once that closes", async () => {
  const listed = withAgents([RUNNING_AGENT]);
  const tab = mount({ shown: true, tasks: listed });
  await settle();
  const column = () => tab.control().mainTabs;
  const agent = agentTab(AGENT_ID);
  assert.deepEqual(column().tabs, [MAIN_TAB.OVERVIEW, agent], "the details lead the order");
  assert.deepEqual(column().tab, agent, "a task never shown on a tab shows its agent");
  assert.equal(tab.control().agents.draft, undefined, "and opens no draft beside it");
  assert.equal(panelOf(tab).open, false, "the task opens no side panel beside it");

  act(() => column().onClose(MAIN_TAB.OVERVIEW));
  assert.deepEqual(column().tabs, [MAIN_TAB.OVERVIEW, agent], "the details never close");

  act(() => column().onChoose(MAIN_TAB.OVERVIEW));
  assert.deepEqual(column().returnTab, agent, "the details go back to the agent");

  const launched = mount({ shown: true, tasks: listed });
  await settle();
  const again = () => launched.control().mainTabs;
  assert.equal(
    again().tab,
    MAIN_TAB.OVERVIEW,
    "a launch opens the task as it was left, on its details",
  );

  act(() => again().onChoose(agent));
  act(() => again().onClose(agent));
  assert.deepEqual(again().tabs, [MAIN_TAB.OVERVIEW]);
  assert.equal(again().tab, MAIN_TAB.OVERVIEW, "the tab viewed before it is shown");
});

test("a task last viewed on an agent's tab shows nothing until its agents are read, then that agent's tab, never its details or a draft in the meantime", async () => {
  window.localStorage.setItem(
    "app.mainTabs",
    JSON.stringify({ closedAgents: [], tasks: { [TASK.id]: { recent: [{ agent: AGENT_ID }] } } }),
  );
  const listed = { ...OPEN, tasks: [row(TASK.id, 1)] };
  const tab = mount({ shown: true, tasks: listed });
  await settle();
  assert.equal(tab.control().agents.agentIds, undefined, "the agents are still being read");
  assert.equal(tab.control().mainTabs.tab, undefined, "nothing stands in the agent's place");

  tab.stand({ tasks: { ...listed, taskAgents: [listedAgent(RUNNING_AGENT)], listed: true } });
  await settle();
  assert.deepEqual(tab.control().mainTabs.tab, agentTab(AGENT_ID), "the agent once they are read");
});

test("a column whose last agent is archived opens a new agent's draft in its place", async () => {
  const archived = { ...RUNNING_AGENT, archivedAt: 5 };

  const tab = mount(
    { shown: true, tasks: withAgents([RUNNING_AGENT]) },
    { [ACT_KIND.AGENTS_ARCHIVE]: () => Promise.resolve({ agent: archived }) },
  );

  await settle();
  const column = () => tab.control().mainTabs;
  act(() => column().onChoose(agentTab(AGENT_ID)));
  assert.deepEqual(column().tab, agentTab(AGENT_ID));

  // The host draws the archive on the list as it is asked.
  tab.stand({ tasks: withAgents([archived]) });
  await act(() => tab.control().agents.onArchive(AGENT_ID, true));
  await settle();
  const shown = column().tab;
  assert.ok(
    shown !== undefined && !Predicate.isString(shown) && shown.kind === STRIP_TAB_KIND.DRAFT,
    "a draft, as a task with no agent opens on",
  );
  assert.deepEqual(column().tabs, [MAIN_TAB.OVERVIEW, shown]);
});

test("the open task marked done leaves for Home, on any of its tabs, and one opened already done is read where it stands", async () => {
  const done = { ...listed(), status: TASK_STATUS.DONE };

  const settled = mount(
    { shown: true, tasks: { ...OPEN, tasks: [done] } },
    { [ACT_KIND.TASKS_CLOSE]: () => Promise.resolve() },
  );

  await settle();
  assert.ok(!settled.told.includes(ACT_KIND.TASKS_CLOSE), "a task opened done stays open");

  const unread = mount(
    { shown: true, tasks: { ...OPEN, listStatus: TASKS_READ.READING } },
    { [ACT_KIND.TASKS_CLOSE]: () => Promise.resolve() },
  );

  await settle();
  unread.stand({ tasks: { ...OPEN, tasks: [done] } });
  await settle();
  assert.ok(!unread.told.includes(ACT_KIND.TASKS_CLOSE), "nor one first read done");

  const tab = mount(
    { shown: true, tasks: { ...OPEN, tasks: [listed()] } },
    { [ACT_KIND.TASKS_CLOSE]: () => Promise.resolve() },
  );

  await settle();
  act(() => tab.control().mainTabs.onChoose(MAIN_TAB.OVERVIEW));
  tab.stand({ tasks: { ...OPEN, tasks: [done] } });
  await vi.waitFor(() => assert.ok(tab.told.includes(ACT_KIND.TASKS_CLOSE), "the task is left"));
});

test("a tab closed on another plan opens that plan again, and the tab on it once the host has it open", async () => {
  const tab = mount(
    { shown: true, tasks: OPEN },
    { [ACT_KIND.TASKS_SELECT]: () => Promise.resolve(true) },
  );

  act(() => tab.control().sidePanel.onOpenFile(FILE_REF));
  act(() => tab.control().sidePanel.onClose(FILE));
  tab.stand({ tasks: { ...OPEN, activeTaskId: OTHER_TASK_ID } });

  act(() => tab.control().onReopenClosedTab?.());
  // Note that a write reaches the act port a few steps after its press, as its mutation sends it.
  await vi.waitFor(() => assert.equal(tab.told.at(-1), ACT_KIND.TASKS_SELECT));
  assert.equal(tab.control().boundFor, TASK.id);

  tab.stand({ tasks: OPEN });
  assert.deepEqual(panelOf(tab), { open: true, tab: FILE });
});

it.effect(
  "a task's description is read once the pointer rests on its row, never for a row it only crosses, and from its press, before the host opens it",
  () =>
    Effect.gen(function* () {
      const clock = yield* Clock.Clock;
      serveClock(clock);

      const tab = mount(
        { shown: true, tasks: LISTING },
        { [ACT_KIND.TASKS_SELECT]: () => Promise.resolve(true) },
      );

      yield* landed;

      // Whether the window holds the task's description, which the host reads for as long as it is held.
      const held = (taskId: string) =>
        testQueryClientNow()
          .getQueryCache()
          .find({ queryKey: heldTaskQuery(taskId).queryKey })
          ?.isActive() === true;

      const crossed = "7e2f3a4b-5c6d-4e7f-8a9b-0c1d2e3f4a5b";
      const swept = "3b9c0d1e-2f3a-4b4c-9d5e-6f7a8b9c0d1e";
      const rested = "5d1e2f3a-4b5c-4d6e-8f7a-9b0c1d2e3f4a";

      act(() => tab.control().onPointTask(crossed));
      yield* passing("50 millis");
      act(() => tab.control().onPointTask(undefined));
      yield* passing("200 millis");
      assert.equal(held(crossed), false, "a row the pointer left before resting is never read");
      // Note that the sweep across the rows takes longer than the rest, so the rest runs from the row the pointer stops on.
      act(() => tab.control().onPointTask(crossed));
      yield* passing("50 millis");
      act(() => tab.control().onPointTask(swept));
      yield* passing("50 millis");
      act(() => tab.control().onPointTask(rested));
      yield* passing("50 millis");
      assert.equal(held(rested), false, "nothing is read before the pointer rests");
      yield* passing("100 millis");
      assert.equal(
        held(crossed) || held(swept),
        false,
        "a row the pointer only crossed is never read",
      );
      assert.equal(held(rested), true, "the task the pointer rests on is read ahead of a press");

      // Note that the host is never made to open it, so only the press holds it.
      act(() => tab.control().onSelect(OTHER_TASK_ID));
      yield* landed;
      assert.equal(tab.control().activeTaskId, TASK.id);
      assert.equal(held(OTHER_TASK_ID), true, "the task pressed is read before the host opens it");
    }),
);

test("in a narrow room a task opened from a list lands on its plan, its Overview with the side panel shut over it whichever tab it last showed, and on the desktop's width it opens with the panel as it was left there", () => {
  for (const room of [SHELL_ROOM.NARROW, SHELL_ROOM.WIDE]) {
    window.localStorage.clear();

    const tab = mount(
      { shown: true, tasks: OPEN, room },
      { [ACT_KIND.TASKS_SELECT]: () => Promise.resolve(true) },
    );

    act(() => tab.control().sidePanel.onChoose(PULLS));
    tab.stand({ tasks: { ...OPEN, activeTaskId: OTHER_TASK_ID } });

    act(() => tab.control().onSelect(TASK.id));
    tab.stand({ tasks: OPEN });

    if (room === SHELL_ROOM.NARROW) {
      assert.equal(tab.control().sidePanel.open, false, "narrow shuts the panel");
      assert.equal(tab.control().mainTabs.tab, MAIN_TAB.OVERVIEW, "over the task's Overview");
    } else {
      assert.equal(tab.control().sidePanel.open, true, "the panel stands as it was left there");
    }
  }
});

test("a task opened from a list, gone back to from the sidebar, or named by a chip opens on the agent waiting on the developer, past the one at work, until a tab viewed on it is opened again as it was left", () => {
  const WAITING = "1b2c3d4e-5f60-4718-8293-a4b5c6d7e8f9";
  // One agent at work and one resting, the resting one's thread waiting on the developer, as the list followed live holds them.
  const waitingRow = { ...row(TASK.id, 1), agents: { total: 2, working: 1, pullRequestTotal: 0 } };

  const followed = [
    { id: AGENT_ID, status: AGENT_STATUS.RUNNING, createdAt: 2 },
    { id: WAITING, status: AGENT_STATUS.COMPLETED, createdAt: 1 },
  ].map((agent) =>
    listedAgent({
      ...agent,
      taskId: TASK.id,
      title: null,
      model: RUNNING_AGENT.model,
      effort: RUNNING_AGENT.effort,
      turnId: null,
    }),
  );

  const elsewhere = (tasks: TaskListParts["tasks"]) => ({
    ...OPEN,
    tasks,
    taskAgents: followed,
    listed: true,
    activeTaskId: OTHER_TASK_ID,
  });

  const tab = mount(
    {
      shown: true,
      tasks: elsewhere([waitingRow]),
      inboxWaiting: [
        {
          taskId: TASK.id,
          items: [{ id: "item", agentId: WAITING, title: "Which retry budget?", postedAt: 1 }],
        },
      ],
    },
    { [ACT_KIND.TASKS_SELECT]: () => Promise.resolve(true) },
  );

  act(() => tab.control().onSelect(TASK.id));
  tab.stand({ tasks: { ...OPEN, tasks: [waitingRow], taskAgents: followed, listed: true } });
  assert.deepEqual(tab.control().mainTabs.tab, agentTab(WAITING), "from a list, the agent waiting");

  tab.stand({ tasks: elsewhere([waitingRow]) });
  act(() => tab.control().onShowMention({ kind: MENTION_KIND.TASK, taskId: TASK.id }));
  tab.stand({ tasks: { ...OPEN, tasks: [waitingRow], taskAgents: followed, listed: true } });
  assert.deepEqual(tab.control().mainTabs.tab, agentTab(WAITING), "from a chip, the agent waiting");

  tab.stand({ tasks: elsewhere([waitingRow]) });
  act(() => tab.control().onResume(TASK.id));
  tab.stand({ tasks: { ...OPEN, tasks: [waitingRow], taskAgents: followed, listed: true } });
  assert.deepEqual(
    tab.control().mainTabs.tab,
    agentTab(WAITING),
    "from the sidebar, the agent waiting",
  );

  act(() => tab.control().mainTabs.onChoose(agentTab(AGENT_ID)));
  tab.stand({ tasks: elsewhere([waitingRow]) });
  act(() => tab.control().onResume(TASK.id));
  tab.stand({ tasks: { ...OPEN, tasks: [waitingRow], taskAgents: followed, listed: true } });
  assert.deepEqual(
    tab.control().mainTabs.tab,
    agentTab(AGENT_ID),
    "gone back to, the tab last viewed there, though an agent waits",
  );

  act(() => tab.control().mainTabs.onChoose(MAIN_TAB.OVERVIEW));
  tab.stand({ tasks: elsewhere([waitingRow]) });
  act(() => tab.control().onResume(TASK.id));
  tab.stand({ tasks: { ...OPEN, tasks: [waitingRow], taskAgents: followed, listed: true } });
  assert.equal(
    tab.control().mainTabs.tab,
    MAIN_TAB.OVERVIEW,
    "its details too, where it was left on them",
  );
});

test("in a narrow room Back to a task opens it as it stood, its panel open on the tab it showed, where a task opened from a list lands on its plan", async () => {
  const tab = mount(
    { shown: true, tasks: LISTING, room: SHELL_ROOM.NARROW, history: true },
    { [ACT_KIND.TASKS_SELECT]: () => Promise.resolve(true) },
  );

  const panel = () => tab.control().sidePanel;
  act(() => panel().onOpenFile(FILE_REF));
  assert.deepEqual(panel().strip, [FILE]);

  act(() => tab.control().onSelect(OTHER_TASK_ID));
  tab.stand({ tasks: { ...LISTING, activeTaskId: OTHER_TASK_ID } });
  await settle();
  assert.equal(panel().open, false, "the task opened from a list lands on its plan");
  assert.equal(tab.control().mainTabs.tab, MAIN_TAB.OVERVIEW);

  act(() => tab.history().onBack());
  assert.equal(tab.control().boundFor, TASK.id);
  tab.stand({ tasks: LISTING });
  await settle();
  assert.deepEqual(panelOf(tab), { open: true, tab: FILE });
});

test("in a narrow room whose panel shows a worker of the open task, a door to the open task moves nothing", async () => {
  const tab = mount(
    {
      shown: true,
      tasks: { ...withAgents([RUNNING_AGENT]), workspaces: LISTING.workspaces },
      room: SHELL_ROOM.NARROW,
      history: true,
    },
    { [ACT_KIND.TASKS_SELECT]: () => Promise.resolve(true) },
  );

  await settle();
  act(() =>
    tab.control().sidePanel.onShow(TASK.id, subagentTab("toolu_1", { agent: AGENT_ID, task: "" })),
  );
  await settle();
  const before = { at: tab.at(), entries: tab.entries() };

  act(() => tab.control().onStandTask());
  await settle();

  assert.match(before.at, /\/worker\/toolu_1$/u);
  assert.deepEqual({ at: tab.at(), entries: tab.entries() }, before);
});

test("in a narrow room a task with no page behind it leaves for Home, not the Board, and Back opens it again", async () => {
  const tab = mount(
    { shown: true, tasks: LISTING, room: SHELL_ROOM.NARROW, history: true },
    {
      [ACT_KIND.TASKS_SELECT]: () => Promise.resolve(true),
      [ACT_KIND.TASKS_CLOSE]: () => Promise.resolve(undefined),
    },
  );

  await settle();
  const away = tab.history().away;

  act(() => tab.history().onLeave());
  // Note that the host lets go of the task once Home's arrival asks it to, so the navigation lands first.
  await settle();
  tab.stand({ tasks: listRead([listed()]) });
  await settle();

  const left = {
    closed: tab.told.includes(ACT_KIND.TASKS_CLOSE),
    board: views?.board,
  };

  act(() => tab.history().onBack());

  assert.equal(away, undefined, "no page stands behind the task");
  assert.deepEqual(left, { closed: true, board: false });
  assert.equal(tab.control().boundFor, TASK.id, "Back opens the task again");
});

test("in a narrow room a Vespin link to another task's panel item opens that item, not the plan a task opened from a list lands on", async () => {
  const tab = mount(
    { shown: true, tasks: { ...OPEN, activeTaskId: OTHER_TASK_ID }, room: SHELL_ROOM.NARROW },
    {
      [ACT_KIND.TASKS_SELECT]: () => Promise.resolve(true),
    },
  );

  act(() =>
    tab
      .control()
      .onOpenLink(linkAt(`${LINK_ORIGIN}/acme/task/${TASK.id}/agent/${AGENT_ID}/changes`)),
  );
  tab.stand({ tasks: OPEN });
  await settle();
  assert.deepEqual(panelOf(tab), { open: true, tab: PULLS });
});

test('Show panel on a plan whose strip holds no tab opens the tab last closed there, else asks for the "+" at the toggle, as a first launch does with no tab standing', async () => {
  const tab = mount({ shown: true, tasks: withAgents([RUNNING_AGENT]) });
  await settle();
  const panel = () => tab.control().sidePanel;
  act(() => panel().onChoose(PULLS));
  act(() => panel().onClose(PULLS));
  assert.deepEqual(panelOf(tab), { open: false, tab: undefined });

  act(() => panel().onToggle());
  assert.deepEqual(panelOf(tab), { open: true, tab: PULLS }, "as ⇧⌘T opens it");
  assert.deepEqual(panel().strip, [PULLS]);

  window.localStorage.clear();
  const fresh = mount({ shown: true, tasks: OPEN });
  assert.deepEqual(fresh.control().sidePanel.strip, [], "the plan stands in the column");
  assert.equal(fresh.control().sidePanel.open, false);
  act(() => fresh.control().sidePanel.onToggle());
  assert.deepEqual(panelOf(fresh), { open: false, tab: undefined }, "never shown empty");
  assert.equal(fresh.control().sidePanel.toggleAsked, true, 'the "+" is asked at the toggle');
});

test("Show panel beside the Inbox, its item's plan's strip holding no tab, asks for the \"+\" at the toggle rather than showing the panel empty, though another plan stands open behind it", () => {
  const tab = mount({ shown: true, tasks: { ...TWO_WORKSPACES, activeTaskId: "billing" } });
  act(() => inboxDoorNow().open());
  act(() => inboxDoorNow().choose({ taskId: "notes", itemId: "notes-item-0" }));
  assert.deepEqual(tab.control().sidePanel.strip, []);

  act(() => tab.control().sidePanel.onToggle());
  assert.deepEqual(panelOf(tab), { open: false, tab: undefined });
  assert.equal(tab.control().sidePanel.toggleAsked, true);
});

test("a Vespin link naming a task by its number opens the task the service finds by its workspace and number, and one it finds none for opens as an id naming none", async () => {
  const tab = mount(
    { shown: true, tasks: OPEN },
    {
      // SAFETY: a find's payload names the number it finds.
      [ACT_KIND.TASKS_FIND]: (payload) =>
        Promise.resolve(
          (payload as { number: number }).number === 42
            ? { taskId: OTHER_TASK_ID }
            : { failure: TASK_CALL_FAILURE.UNANSWERED },
        ),
      [ACT_KIND.TASKS_SELECT]: () => Promise.resolve(true),
    },
  );

  const open = (taskId: string) =>
    act(() =>
      tab
        .control()
        .onOpenLink({ workspace: "acme", place: { kind: LINK_DESTINATION.TASK, taskId } }),
    );

  open("42");
  await settle();
  open("43");
  await settle();

  assert.deepEqual(
    tab.payloads
      .filter((asked) => asked.kind === ACT_KIND.TASKS_FIND)
      .map((asked) => asked.payload),
    [
      { workspace: "acme", number: 42 },
      { workspace: "acme", number: 43 },
    ],
  );
  assert.deepEqual(opensAsked(tab.payloads), [OTHER_TASK_ID, "43"]);
});

/** The workspace the listing names, by its id, as its address step is written where it has no slug. */
const LISTED_STEP = TASK.workspaceId;

/** A link as the window is handed it, by its address, in any spelling a link or a mention was written in. */
function linkAt(href: string): ReadLink {
  const address = addressOf(href, undefined);
  assert.equal(address.kind, ADDRESS.PLACE, href);

  return address.link;
}

/** What a link place opened: the section and the comment thread the task's page is asked for, the side panel, and the agent's page standing. */
function linkOpened(tab: ReturnType<typeof mount>) {
  const control = tab.control();

  return {
    section: control.sectionReveal?.reveal.anchor,
    comment: control.commentReveal?.thread,
    panel: panelOf(tab),
    agent: control.agentView.agentId,
  };
}

/** Holds the page `page-1` for every panel that asks, through the window's act port, as its tab on the page stands only once it is held. */
function holdPageOne(): void {
  fakeActs({
    act: () => Promise.resolve({ status: FAKE_ANSWER.REFUSED, reason: "Not in this test." }),
  });
  holdPages(handHostReads({}).deliverPages, () => ({
    rows: [{ id: "page-1", title: "Invite funnel", version: 1, at: 1 }],
  }));
}

/** Mounts the window on the open task, numbered 7 in its listed workspace, and opens `href` as a link in it; `pages` holds the page a link names. */
async function openedBy(href: string, pages: boolean) {
  if (pages) holdPageOne();
  const numbered = { ...TASK, number: 7 };

  const tab = mount({
    shown: true,
    tasks: { ...withAgents([RUNNING_AGENT]), tasks: [numbered], workspaces: LISTING.workspaces },
    descriptions: { [TASK.id]: { rows: { task: numbered } } },
  });

  await settle();
  act(() => tab.control().onOpenLink(linkAt(href)));
  await settle();

  return linkOpened(tab);
}

test.each([
  ["a section's link", `${LINK_ORIGIN}/${LISTED_STEP}/task/${TASK.id}#rollout`, "rollout"],
  [
    "a section's link written under /plan/",
    `${LINK_ORIGIN}/${LISTED_STEP}/plan/${TASK.id}#Rollout`,
    "rollout",
  ],
  [
    "a section's link by the task's key",
    `${LINK_ORIGIN}/${LISTED_STEP}/task/VSP-7#rollout`,
    "rollout",
  ],
  [
    "a section's link in the app's own scheme",
    `${APP_HOME_LINK}${LISTED_STEP}/plan/${TASK.id}#rollout`,
    "rollout",
  ],
  [
    "a section's mention written before links were settled",
    `luke://plan/${TASK.id}#rollout`,
    "rollout",
  ],
])(
  "%s opens the open task's section, matched on the route tree",
  async (_spelling, href, anchor) => {
    assert.equal((await openedBy(href, false)).section, anchor);
  },
);

test.each([
  ["a comment thread's link", `${LINK_ORIGIN}/${LISTED_STEP}/task/${TASK.id}?comment=thread-1`],
  [
    "a comment thread's link written under /plan/",
    `${LINK_ORIGIN}/${LISTED_STEP}/plan/${TASK.id}?comment=thread-1`,
  ],
  [
    "a comment thread's link by the task's key",
    `${LINK_ORIGIN}/${LISTED_STEP}/task/VSP-7?comment=thread-1`,
  ],
])(
  "%s asks the open task's page for the thread, matched on the route tree",
  async (_spelling, href) => {
    assert.equal((await openedBy(href, false)).comment, "thread-1");
  },
);

test.each([
  ["a page's link", `${LINK_ORIGIN}/${LISTED_STEP}/task/${TASK.id}/page/page-1`],
  [
    "a page's link written under /plan/",
    `${LINK_ORIGIN}/${LISTED_STEP}/plan/${TASK.id}/page/page-1`,
  ],
  ["a page's link by the task's key", `${LINK_ORIGIN}/${LISTED_STEP}/task/VSP-7/page/page-1`],
  [
    "an older link to a page an agent showed on itself, by the agent, which now stands on its task",
    `${LINK_ORIGIN}/${LISTED_STEP}/agent/${AGENT_ID}/page/page-1`,
  ],
])("%s opens the side panel on the page, matched on the route tree", async (_spelling, href) => {
  const opened = await openedBy(href, true);
  assert.deepEqual(
    { panel: opened.panel, agent: opened.agent },
    { panel: { open: true, tab: pageTab("page-1") }, agent: undefined },
  );
});

test("a link to another task's section opens that task and asks its page to show the section, each ask its own", async () => {
  const tab = mount(
    { shown: true, tasks: LISTING, history: true },
    { [ACT_KIND.TASKS_SELECT]: () => Promise.resolve(true) },
  );

  await settle();
  const link = linkAt(`${LINK_ORIGIN}/${LISTED_STEP}/task/${OTHER_TASK_ID}#rollout`);

  act(() => tab.control().onOpenLink(link));
  const first = tab.control().sectionReveal;
  act(() => tab.control().onOpenLink(link));

  await vi.waitFor(() => assert.equal(tab.told.at(-1), ACT_KIND.TASKS_SELECT));
  assert.equal(tab.control().boundFor, OTHER_TASK_ID);
  assert.deepEqual(first, { taskId: OTHER_TASK_ID, reveal: { anchor: "rollout", ask: 1 } });
  assert.deepEqual(tab.control().sectionReveal, {
    taskId: OTHER_TASK_ID,
    reveal: { anchor: "rollout", ask: 2 },
  });
});

test("a link to a comment thread asks its task's page for the thread, each ask its own, let go once taken, so a later visit opens nothing", async () => {
  const tab = mount({ shown: true, tasks: LISTING, history: true });
  await settle();

  const link = (threadId: string) =>
    linkAt(`${LINK_ORIGIN}/${LISTED_STEP}/task/${TASK.id}?comment=${threadId}`);

  act(() => tab.control().onOpenLink(link("thread-1")));
  const first = tab.control().commentReveal;
  act(() => tab.control().onOpenLink(link("thread-2")));
  act(() => tab.control().onCommentRevealed(1));
  const stale = tab.control().commentReveal;
  act(() => tab.control().onCommentRevealed(2));
  const taken = tab.control().commentReveal;
  act(() => tab.control().onOpenLink(link("thread-3")));

  assert.deepEqual(first, { taskId: TASK.id, thread: "thread-1", ask: 1 });
  assert.equal(stale?.ask, 2, "letting go an older ask leaves the newer one standing");
  assert.equal(taken, undefined);
  assert.equal(tab.control().commentReveal?.ask, 3, "an ask after one let go is still its own");
});

test("in a narrow room a link to another task's page goes straight to the page's address, and no other address stands as the task opens", async () => {
  holdPageOne();

  const tab = mount(
    { shown: true, tasks: LISTING, room: SHELL_ROOM.NARROW, history: true },
    { [ACT_KIND.TASKS_SELECT]: () => Promise.resolve(true) },
  );

  await settle();
  const from = tab.passed.length;
  const address = `/${LISTED_STEP}/task/${OTHER_TASK_ID}/page/page-1`;

  act(() => tab.control().onOpenLink(linkAt(`${LINK_ORIGIN}${address}`)));
  tab.stand({ tasks: { ...LISTING, activeTaskId: OTHER_TASK_ID } });
  await settle();

  assert.deepEqual(
    [...new Set(tab.passed.slice(from))],
    [address],
    "no other address stood between",
  );
  assert.deepEqual(panelOf(tab), { open: true, tab: pageTab("page-1") });
});

test("a page loaded at a section's own address lands on its route, which opens the section, and its step then takes the task's address in place", async () => {
  const task = `/${LISTED_STEP}/task/${TASK.id}`;
  const tab = mount({ shown: true, tasks: LISTING, history: true, loadedAt: `${task}#rollout` });
  const entries = tab.entries();
  await settle();

  assert.deepEqual(tab.control().sectionReveal, {
    taskId: TASK.id,
    reveal: { anchor: "rollout", ask: 1 },
  });
  assert.equal(tab.at(), task);
  assert.equal(tab.entries(), entries, "the step takes the loaded entry in place");
});

test("a Vespin link keyed by the agent alone opens on the agent's task, and on the agent's page where the agent cannot be read", async () => {
  const ELSEWHERE = "5e3b6f1d-2a10-4c7a-9a55-7b0f5f3e2c1d";
  const UNREAD = "6d4e2c1b-9a8f-4e7d-b6c5-3a2f1e0d9c8b";
  const SLOW = "1a9b8c7d-6e5f-4a3b-9c2d-1e0f9a8b7c6d";
  const LISTED = "3f2e1d0c-9b8a-4f7e-8d6c-5b4a39281706";
  let answerSlow: () => void = () => undefined;

  const read = (agentId: string) => ({
    agent: {
      ...RUNNING_AGENT,
      id: String(agentId),
      taskId: OTHER_TASK_ID,
      automationId: null,
      workspaceId: "acme",
      repository: null,
    },
  });

  const tab = mount(
    {
      shown: true,
      // Note that the window holds the account's workspaces before any link opens, which a task's own address names.
      tasks: {
        ...withAgents([RUNNING_AGENT, { ...RUNNING_AGENT, id: LISTED, taskId: OTHER_TASK_ID }]),
        workspaces: [ACME],
      },
    },
    {
      [ACT_KIND.AGENTS_PAGE]: (payload) => {
        // SAFETY: a page read's payload names the agent it reads.
        const { agentId } = payload as { agentId: string };

        // Note that the service never answers for the agent the list followed live carries, which opens without it.
        if (agentId === LISTED) return new Promise(() => undefined);

        if (agentId === SLOW) {
          return new Promise((resolve) => {
            answerSlow = () => resolve(read(ELSEWHERE));
          });
        }

        return agentId === UNREAD
          ? Promise.reject(new Error("Unread."))
          : Promise.resolve(read(agentId));
      },
      [ACT_KIND.TASKS_SELECT]: () => Promise.resolve(true),
    },
  );

  await settle();

  const open = (path: string) =>
    act(() => tab.control().onOpenLink(linkAt(`${LINK_ORIGIN}/acme${path}`)));

  open(`/agent/${AGENT_ID}`);
  assert.equal(tab.control().agentView.agentId, undefined, "the open task's agent opens on it");
  assert.deepEqual(tab.control().mainTabs.tab, agentTab(AGENT_ID));

  open(`/agent/${UNREAD}/changes`);
  await settle();
  assert.equal(tab.control().agentView.agentId, UNREAD, "an agent not read stands on its page");
  assert.notDeepEqual(panelOf(tab).tab, PULLS, "and opens no tab of a panel it may not hold");

  open(`/agent/${ELSEWHERE}`);
  await settle();
  assert.equal(tab.control().agentView.agentId, undefined);
  assert.equal(tab.told.at(-1), ACT_KIND.TASKS_SELECT, "an agent on another task opens that task");

  const beforeListed = tab.told.length;
  open(`/agent/${LISTED}`);
  await settle();
  assert.equal(
    tab.told.slice(beforeListed).at(-1),
    ACT_KIND.TASKS_SELECT,
    "an agent the list carries on another task opens that task without the service",
  );

  // A link opened at once, to the open task's own agent, wins over an earlier read answering late.
  open(`/agent/${SLOW}`);
  open(`/agent/${AGENT_ID}`);
  // Note that the open task's own place, arrived on while another task is still asked for, asks for the open task.
  await settle();
  const told = tab.told.length;
  answerSlow();
  await settle();
  assert.deepEqual(tab.control().mainTabs.tab, agentTab(AGENT_ID));
  assert.equal(tab.told.length, told, "the late read opens no other task");
});

test("a Vespin link to an agent's worker opens the worker's own tab in the task's side panel beside its agent's, and one to its Changes their tab", async () => {
  const tab = mount({ shown: true, tasks: withAgents([RUNNING_AGENT]) });
  await settle();

  const agent = `${LINK_ORIGIN}/acme/task/${TASK.id}/agent/${AGENT_ID}`;

  act(() => tab.control().onOpenLink(linkAt(`${agent}/worker/toolu_1`)));
  const worker = panelOf(tab);
  const column = tab.control().mainTabs.tab;
  act(() => tab.control().onOpenLink(linkAt(`${agent}/changes`)));

  assert.deepEqual(worker, {
    open: true,
    tab: subagentTab("toolu_1", { agent: AGENT_ID, task: "" }),
  });
  assert.deepEqual(
    column,
    agentTab(AGENT_ID),
    "the worker's agent's tab opens with it, which draws the worker",
  );
  assert.deepEqual(panelOf(tab), { open: true, tab: PULLS });
});

test("a link an earlier version wrote to an agent's Pull request tab opens the one tab of the pull request the agent's row names, whichever of the agents sharing it the link names", async () => {
  const EARLIER = { ...RUNNING_AGENT, id: "5e3b6f1d-2a10-4c7a-9a55-7b0f5f3e2c1d", createdAt: 2 };

  const shared = {
    number: 41,
    title: "Teammate invitations",
    url: "https://github.com/acme/relay/pull/41",
    state: PULL_REQUEST_STATE.OPEN,
    checks: CHECK_SUMMARY.PASSING,
    additions: 12,
    deletions: 3,
    changedFiles: 2,
  };

  // Both agents' rows keep the pull request they share, which the list carries beside them.
  const tab = mount({
    shown: true,
    tasks: {
      ...withAgents([EARLIER, RUNNING_AGENT]),
      agentPullRequests: [EARLIER, RUNNING_AGENT].map((agent) => ({
        agentId: agent.id,
        taskId: TASK.id,
        pullRequest: shared,
      })),
    },
  });

  await settle();

  const open = (agentId: string) =>
    act(() =>
      tab
        .control()
        .onOpenLink(linkAt(`${LINK_ORIGIN}/acme/task/${TASK.id}/agent/${agentId}/changes`)),
    );

  open(EARLIER.id);
  open(AGENT_ID);

  const sharedTab = changesTab({ repository: "acme/relay", number: 41 });
  assert.deepEqual(panelOf(tab), { open: true, tab: sharedTab });
  assert.deepEqual(tab.control().sidePanel.changes, [sharedTab]);
});

test("a link an earlier version wrote to an agent's Pull request tab, opened before the task list first answers, waits for it and opens the pull request the agent's row names", async () => {
  const pullRequest = {
    number: 41,
    title: "Teammate invitations",
    url: "https://github.com/acme/relay/pull/41",
    state: PULL_REQUEST_STATE.OPEN,
    checks: CHECK_SUMMARY.PASSING,
    additions: 12,
    deletions: 3,
    changedFiles: 2,
  };

  const tab = mount({ shown: true, listUnanswered: true, tasks: withAgents([RUNNING_AGENT]) });
  await settle();

  act(() =>
    tab
      .control()
      .onOpenLink(linkAt(`${LINK_ORIGIN}/acme/task/${TASK.id}/agent/${AGENT_ID}/changes`)),
  );
  tab.stand({
    tasks: {
      ...withAgents([RUNNING_AGENT]),
      agentPullRequests: [{ agentId: AGENT_ID, taskId: TASK.id, pullRequest }],
    },
  });
  await settle();

  const opened = changesTab({ repository: "acme/relay", number: 41 });
  assert.deepEqual(panelOf(tab), { open: true, tab: opened });
});

test("a Vespin link to an agent's message opens the agent and asks its tab to bring the message into view, each ask its own, let go once answered", async () => {
  const tab = mount({ shown: true, tasks: withAgents([RUNNING_AGENT]) });
  await settle();
  const link = linkAt(`${LINK_ORIGIN}/acme/task/${TASK.id}/agent/${AGENT_ID}/message/msg-7`);

  act(() => tab.control().onOpenLink(link));
  const first = tab.control().messageReveal;
  act(() => tab.control().onOpenLink(link));
  act(() => tab.control().onMessageRevealed(2));

  assert.deepEqual(tab.control().mainTabs.tab, agentTab(AGENT_ID));
  assert.deepEqual(first, { agentId: AGENT_ID, messageId: "msg-7", ask: 1 });
  assert.equal(tab.control().messageReveal, undefined);
});

test("a Vespin link to a review thread opens the tab of the pull request its agent's row names on the view it names and asks the tab to bring the thread into view, each ask its own, let go once taken", async () => {
  const tab = mount({ shown: true, tasks: withAgents([RUNNING_AGENT]) });
  await settle();

  const link = (view: PullRequestThreadView) =>
    linkAt(`${LINK_ORIGIN}/acme/task/${TASK.id}/agent/${AGENT_ID}/changes/${view}/thread/PRRT_1`);

  act(() => tab.control().onOpenLink(link(PULL_REQUEST_THREAD_VIEW.FILES)));
  const first = tab.control().threadReveal;
  const files = ofPullRequest(tab.control().sidePanel.pullRequestViews, RELAY_42);
  act(() => tab.control().onOpenLink(link(PULL_REQUEST_THREAD_VIEW.CONVERSATION)));
  const second = tab.control().threadReveal;

  const conversation = ofPullRequest(tab.control().sidePanel.pullRequestViews, RELAY_42);

  act(() => tab.control().onThreadRevealed(1));
  const stale = tab.control().threadReveal;
  act(() => tab.control().onThreadRevealed(2));

  assert.deepEqual(panelOf(tab), { open: true, tab: PULLS });
  assert.deepEqual(first, {
    pullRequest: RELAY_42,
    threadId: "PRRT_1",
    view: PULL_REQUEST_THREAD_VIEW.FILES,
    ask: 1,
  });
  assert.equal(files, PULL_REQUEST_VIEW.FILES);
  assert.equal(second?.ask, 2);
  assert.equal(conversation, PULL_REQUEST_VIEW.CONVERSATION);
  assert.equal(stale?.ask, 2, "letting go an older ask leaves the newer one standing");
  assert.equal(tab.control().threadReveal, undefined);
});

/** What an agent's link place opened on the open task: the column's tab, the side panel, and the message and review thread its tabs are asked for; and whether the Inbox stands. */
async function agentOpenedBy(href: string) {
  const numbered = { ...TASK, number: 7 };

  const tab = mount({
    shown: true,
    tasks: { ...withAgents([RUNNING_AGENT]), tasks: [numbered], workspaces: LISTING.workspaces },
    descriptions: { [TASK.id]: { rows: { task: numbered } } },
  });

  await settle();
  act(() => tab.control().onOpenLink(linkAt(href)));
  await settle();
  const control = tab.control();

  return {
    column: control.mainTabs.tab,
    panel: panelOf(tab),
    message: control.messageReveal?.messageId,
    thread: control.threadReveal?.threadId,
    inbox: inboxNow().open,
  };
}

const AGENT_AT = `${LINK_ORIGIN}/${LISTED_STEP}/agent/${AGENT_ID}`;
const ON_TASK = `${LINK_ORIGIN}/${LISTED_STEP}/task/${TASK.id}/agent/${AGENT_ID}`;
const ON_PLAN = `${LINK_ORIGIN}/${LISTED_STEP}/plan/${TASK.id}/agent/${AGENT_ID}`;
const BY_KEY = `${LINK_ORIGIN}/${LISTED_STEP}/task/VSP-7/agent/${AGENT_ID}`;
const AGENT_COLUMN = { column: agentTab(AGENT_ID), message: undefined, inbox: false };

const WORKER_PANEL = {
  column: agentTab(AGENT_ID),
  panel: { open: true, tab: subagentTab("toolu_1", { agent: AGENT_ID, task: "" }) },
};

const CHANGES_PANEL = { panel: { open: true, tab: PULLS }, thread: undefined };
const THREAD_PANEL = { panel: { open: true, tab: PULLS }, thread: "PRRT_1" };

test.each([
  ["an agent's link", AGENT_AT, AGENT_COLUMN],
  ["an agent's link under its task", ON_TASK, AGENT_COLUMN],
  ["an agent's link under /plan/", ON_PLAN, AGENT_COLUMN],
  ["an agent's link by its task's key", BY_KEY, AGENT_COLUMN],
  [
    "an agent's link in the app's own scheme",
    `${APP_HOME_LINK}${LISTED_STEP}/agent/${AGENT_ID}`,
    AGENT_COLUMN,
  ],
  ["a message's link", `${AGENT_AT}/message/msg-7`, { ...AGENT_COLUMN, message: "msg-7" }],
  [
    "a message's link under its task",
    `${ON_TASK}/message/msg-7`,
    { ...AGENT_COLUMN, message: "msg-7" },
  ],
  [
    "a message's link under /plan/",
    `${ON_PLAN}/message/msg-7`,
    { ...AGENT_COLUMN, message: "msg-7" },
  ],
  ["a worker's link", `${AGENT_AT}/worker/toolu_1`, WORKER_PANEL],
  ["a worker's link under its task", `${ON_TASK}/worker/toolu_1`, WORKER_PANEL],
  ["a worker's link by its task's key", `${BY_KEY}/worker/toolu_1`, WORKER_PANEL],
  ["a Changes link", `${AGENT_AT}/changes`, CHANGES_PANEL],
  ["a Changes link under its task", `${ON_TASK}/changes`, CHANGES_PANEL],
  ["a Changes link under /plan/ with a trailing slash", `${ON_PLAN}/changes/`, CHANGES_PANEL],
  ["a review thread's link", `${AGENT_AT}/changes/files/thread/PRRT_1`, THREAD_PANEL],
  [
    "a review thread's link under its task",
    `${ON_TASK}/changes/conversation/thread/PRRT_1`,
    THREAD_PANEL,
  ],
  ["a review thread's link under /plan/", `${ON_PLAN}/changes/files/thread/PRRT_1`, THREAD_PANEL],
] as const)(
  "%s opens what it names, matched on the route tree",
  async (_spelling, href, expected) => {
    const opened = await agentOpenedBy(href);

    // SAFETY: each expected key is one of the opened place's own, a missing one reading undefined.
    const read = Object.fromEntries(
      Object.keys(expected).map((key) => [key, opened[key as keyof typeof opened]]),
    );

    assert.deepEqual(read, expected);
  },
);

const ITEM_ID = "5d1e2f3a-4b5c-4d6e-8f70-819203a4b5c6";
const PICTURE = "files/0f1e2d3c-4b5a-4987-8a6b-5c4d3e2f1a0b";

/** Mounts the window over two workspaces on the open task, the service finding the task numbered 42, the Inbox item, and every agent on `alerts`, and opens `href` as a link in it. */
async function placeOpenedBy(href: string) {
  const tab = mount(
    { shown: true, tasks: { ...TWO_WORKSPACES, activeTaskId: TASK.id } },
    {
      [ACT_KIND.TASKS_SELECT]: () => Promise.resolve(true),
      [ACT_KIND.TASKS_FIND]: () => Promise.resolve({ taskId: "alerts" }),
      [ACT_KIND.AGENTS_INBOX_ITEM_HOME]: () =>
        Promise.resolve({ agentId: AGENT_ID, taskId: "alerts", workspaceId: ACME.id }),
      [ACT_KIND.AGENTS_PAGE]: () =>
        Promise.resolve({
          agent: {
            ...RUNNING_AGENT,
            taskId: "alerts",
            automationId: null,
            workspaceId: ACME.id,
            repository: null,
          },
        }),
    },
  );

  await settle();
  act(() => tab.control().onOpenLink(linkAt(href)));
  await settle();
  const control = tab.control();

  return {
    at: tab.at(),
    listed: control.workspace?.slug,
    task: opensAsked(tab.payloads).at(-1),
    version: control.history.open ? control.history.spot?.revision : undefined,
    board: views?.board,
    person: views?.person.userId,
    inbox: inboxNow().open
      ? { chosen: inboxNow().chosen, narrowed: inboxNow().narrowed }
      : undefined,
    automations: views?.automations,
    admin: adminStanding,
  };
}

const ACME_AT = `${LINK_ORIGIN}/acme`;

const BY_ID = {
  inbox: {
    chosen: { taskId: "alerts", itemAgentId: AGENT_ID, itemId: ITEM_ID, opened: true },
    narrowed: undefined,
  },
};

const UNDER_TASK = {
  inbox: { chosen: { taskId: "alerts", itemId: ITEM_ID, opened: true }, narrowed: undefined },
};

const INBOX = { inbox: { chosen: undefined, narrowed: undefined } };
const NARROWED = { inbox: { chosen: undefined, narrowed: "alerts" } };
const EDIT = { kind: AUTOMATIONS_PAGE.EDIT, automationId: "a1" };

test.each([
  ["Home's link", ACME_AT, { listed: "acme", board: false, inbox: undefined }],
  [
    "Home's link under a workspace not the reader's",
    `${LINK_ORIGIN}/someone-elses`,
    { at: "/someone-elses", listed: "personal" },
  ],
  ["the Board's link", `${ACME_AT}/tasks`, { listed: "acme", board: true }],
  ["a task's link", `${ACME_AT}/task/alerts`, { task: "alerts" }],
  ["a task's link under /plan/", `${ACME_AT}/plan/alerts`, { task: "alerts" }],
  ["a task's link by its number", `${ACME_AT}/task/42`, { task: "alerts" }],
  ["a task's link by its key", `${ACME_AT}/task/ACME-42`, { task: "alerts" }],
  [
    "a worker of our own under its task, read as its task",
    `${ACME_AT}/task/alerts/worker/toolu_1`,
    { task: "alerts" },
  ],
  [
    "a worker of our own under /plan/, read as its task",
    `${ACME_AT}/plan/alerts/worker/toolu_1`,
    { task: "alerts" },
  ],
  ["a turn of our own, read as its task", `${ACME_AT}/task/alerts/work/3`, { task: "alerts" }],
  [
    "a picture of the task's description, read as its task",
    `${ACME_AT}/task/alerts/${PICTURE}`,
    { task: "alerts" },
  ],
  ["a version's link", `${LINK_ORIGIN}/personal/task/${TASK.id}/version/3`, { version: 3 }],
  [
    "a version's link under /plan/",
    `${LINK_ORIGIN}/personal/plan/${TASK.id}/version/3`,
    { version: 3 },
  ],
  [
    "a person's link",
    `${LINK_ORIGIN}/personal/person/user-charles`,
    { listed: "personal", person: "user-charles" },
  ],
  ["the Inbox's link", `${ACME_AT}/inbox`, { listed: "acme", ...INBOX }],
  ["a channel's link, read as the Inbox", `${ACME_AT}/channel/c-1`, { listed: "acme", ...INBOX }],
  ["the Inbox's link narrowed to a task", `${ACME_AT}/inbox/task/alerts`, NARROWED],
  ["the Inbox's link narrowed to a task under /plan/", `${ACME_AT}/inbox/plan/alerts`, NARROWED],
  ["an Inbox item's link by its id alone", `${ACME_AT}/inbox/${ITEM_ID}`, BY_ID],
  ["a picture in an Inbox item by its id alone", `${ACME_AT}/inbox/${ITEM_ID}/${PICTURE}`, BY_ID],
  ["an Inbox item's link under its task", `${ACME_AT}/task/alerts/inbox/${ITEM_ID}`, UNDER_TASK],
  ["an Inbox item's link under /plan/", `${ACME_AT}/plan/alerts/inbox/${ITEM_ID}`, UNDER_TASK],
  [
    "a picture in an Inbox item under its task",
    `${ACME_AT}/task/alerts/inbox/${ITEM_ID}/${PICTURE}`,
    UNDER_TASK,
  ],
  ["an Inbox item's link under its agent", `${ACME_AT}/agent/${AGENT_ID}/inbox/${ITEM_ID}`, BY_ID],
  [
    "a picture in an Inbox item under its agent",
    `${ACME_AT}/agent/${AGENT_ID}/inbox/${ITEM_ID}/${PICTURE}`,
    BY_ID,
  ],
  [
    "the Automations link",
    `${ACME_AT}/automations`,
    { automations: { kind: AUTOMATIONS_PAGE.LIST } },
  ],
  ["an automation's link", `${ACME_AT}/automation/a1`, { automations: EDIT }],
  [
    "an automation run's link",
    `${ACME_AT}/automation/a1/run/r1`,
    { automations: { ...EDIT, runId: "r1" } },
  ],
  ["Admin's link", `${ACME_AT}/admin`, { admin: { kind: ADMIN_TAB.DASHBOARD } }],
  ["an Admin section's link", `${ACME_AT}/admin/cost`, { admin: { kind: ADMIN_TAB.COST } }],
  [
    "an Admin account's link",
    `${ACME_AT}/admin/user/user-charles`,
    { admin: { kind: ADMIN_PAGE.ACCOUNT, id: "user-charles" } },
  ],
  [
    "an Admin workspace's link",
    `${ACME_AT}/admin/workspace/w1`,
    { admin: { kind: ADMIN_PAGE.WORKSPACE, id: "w1" } },
  ],
  [
    "an Admin day's link",
    `${ACME_AT}/admin/day/2026-11-06`,
    { admin: { kind: ADMIN_PAGE.DAY, day: "2026-11-06" } },
  ],
  [
    "Settings' link, which the window opens rather than the tab",
    `${ACME_AT}/settings`,
    { task: undefined, inbox: undefined, admin: undefined },
  ],
] as const)(
  "%s opens what it names, matched on the route tree",
  async (_spelling, href, expected) => {
    const opened = await placeOpenedBy(href);

    // SAFETY: each expected key is one of the opened place's own, a missing one reading undefined.
    const read = Object.fromEntries(
      Object.keys(expected).map((key) => [key, opened[key as keyof typeof opened]]),
    );

    assert.deepEqual(read, expected);
  },
);

test("a page loaded at an agent's Changes under its task lands on its route, which opens their tab, and its step then takes the task's address in place", async () => {
  const task = `/${LISTED_STEP}/task/${TASK.id}`;

  const tab = mount({
    shown: true,
    tasks: withAgents([RUNNING_AGENT]),
    history: true,
    loadedAt: `${task}/agent/${AGENT_ID}/changes`,
  });

  const entries = tab.entries();
  await settle();

  assert.deepEqual(panelOf(tab), { open: true, tab: PULLS });
  assert.equal(tab.at(), task);
  assert.equal(tab.entries(), entries, "the step takes the loaded entry in place");
});

test("a Vespin link to an Inbox item opens it in the window's Inbox as it stands, never narrowed to its task, leaving another task it was narrowed to, in the task's workspace, under the task or under its agent, whose task is read, never in the side panel, and one to an automation in the workspace its slug names", async () => {
  const alerts = "alerts";
  const itemId = "5d1e2f3a-4b5c-4d6e-8f70-819203a4b5c6";
  const agentItemId = "7f3a4b5c-6d7e-4f80-9a12-a3b4c5d6e7f8";
  const automationId = "6e2f3a4b-5c6d-4e7f-8a91-92a3b4c5d6e7";

  const tab = mount(
    { shown: true, tasks: { ...TWO_WORKSPACES, activeTaskId: "notes" } },
    {
      [ACT_KIND.TASKS_SELECT]: () => Promise.resolve(true),
      [ACT_KIND.AGENTS_PAGE]: () =>
        Promise.resolve({
          agent: {
            ...RUNNING_AGENT,
            taskId: alerts,
            automationId: null,
            workspaceId: ACME.id,
            repository: null,
          },
        }),
    },
  );

  const opened = () => ({
    open: inboxNow().open,
    chosen: inboxNow().chosen,
    taskId: inboxNow().narrowed,
    panel: tab.control().sidePanel.tab,
  });

  act(() =>
    tab.control().onOpenLink({
      workspace: "renamed-since",
      place: { kind: LINK_DESTINATION.INBOX_ITEM, taskId: alerts, itemId },
    }),
  );
  const underTask = opened();
  const listed = tab.control().workspace?.id;
  act(() => tab.control().onShowInbox({ taskId: "notes" }));
  act(() =>
    tab.control().onOpenLink({
      workspace: "renamed-since",
      place: { kind: LINK_DESTINATION.INBOX_ITEM, agentId: AGENT_ID, itemId: agentItemId },
    }),
  );
  await settle();
  const underAgent = opened();
  act(() =>
    tab.control().onOpenLink({
      workspace: "personal",
      place: { kind: LINK_DESTINATION.AUTOMATION, automationId },
    }),
  );

  assert.deepEqual(underTask, {
    open: true,
    chosen: { taskId: alerts, itemId, opened: true },
    taskId: undefined,
    panel: undefined,
  });
  assert.equal(listed, ACME.id);
  assert.deepEqual(underAgent, {
    open: true,
    chosen: { taskId: alerts, itemAgentId: AGENT_ID, itemId: agentItemId, opened: true },
    taskId: undefined,
    panel: undefined,
  });
  assert.equal(inboxNow().open, false);
  assert.deepEqual(views?.automations, {
    kind: AUTOMATIONS_PAGE.EDIT,
    automationId,
  });
  assert.equal(tab.control().workspace?.id, PERSONAL.id);
});

test("a Vespin link to an Inbox item by its id alone opens it where the service says it stands, in the workspace the service names whatever the slug, and one the service does not find opens the Inbox on it, which a link to it asks after again", async () => {
  const alerts = "alerts";
  const itemId = "5d1e2f3a-4b5c-4d6e-8f70-819203a4b5c6";
  const unknownId = "7f3a4b5c-6d7e-4f80-9a12-a3b4c5d6e7f8";

  // The service finds the first item, then not the second, and then finds the second once asked again.
  const homes = [
    { agentId: AGENT_ID, taskId: alerts, workspaceId: ACME.id },
    { failure: AGENT_CALL_FAILURE.NOT_FOUND },
    { agentId: AGENT_ID, taskId: alerts, workspaceId: ACME.id },
  ] as const;

  let asked = 0;

  const tab = mount(
    { shown: true, tasks: { ...TWO_WORKSPACES, activeTaskId: "notes" } },
    {
      [ACT_KIND.TASKS_SELECT]: () => Promise.resolve(true),
      [ACT_KIND.AGENTS_INBOX_ITEM_HOME]: () => Promise.resolve(homes[asked++] ?? homes[1]),
    },
  );

  act(() =>
    tab.control().onOpenLink({
      workspace: "personal",
      place: { kind: LINK_DESTINATION.INBOX_ITEM, itemId },
    }),
  );
  await settle();
  const found = inboxNow().chosen;
  const listed = tab.control().workspace?.id;
  act(() =>
    tab.control().onOpenLink({
      workspace: "acme",
      place: { kind: LINK_DESTINATION.INBOX_ITEM, itemId: unknownId },
    }),
  );
  await settle();

  assert.deepEqual(found, { taskId: alerts, itemAgentId: AGENT_ID, itemId, opened: true });
  assert.equal(listed, ACME.id);
  assert.equal(inboxNow().open, true);
  assert.deepEqual(inboxNow().chosen, { itemId: unknownId, opened: true });

  act(() =>
    tab.control().onOpenLink({
      workspace: "acme",
      place: { kind: LINK_DESTINATION.INBOX_ITEM, itemId: unknownId },
    }),
  );
  await settle();

  assert.deepEqual(
    inboxNow().chosen,
    { taskId: alerts, itemAgentId: AGENT_ID, itemId: unknownId, opened: true },
    "a link to the item standing missing asks the service again",
  );
});

test("a Vespin link to an Inbox item by its id alone that the device keeps a row of opens it under its task at once, never waiting on the service", async () => {
  const kept = {
    id: ITEM_ID,
    agentId: AGENT_ID,
    key: "b5c6",
    revision: 1,
    version: INBOX_WIRE_VERSION,
    title: "Retry failed emails?",
    needsReply: true,
    status: INBOX_STATUS.OPEN,
    postedAt: 1_000,
    updatedAt: 1_000,
  };

  handDocument(
    stateWithCaseWorkspaces(NO_EXPERIMENTS, {
      [LIVE_READ.INBOX_ITEMS]: { rows: { [INBOX_SCOPE_KIND.TASK]: { alerts: [kept] } } },
    }),
  );

  const tab = mount(
    { shown: true, tasks: { ...TWO_WORKSPACES, activeTaskId: "notes" } },
    {
      [ACT_KIND.TASKS_SELECT]: () => Promise.resolve(true),
      // The service never answers, so only what the device keeps can open the item.
      [ACT_KIND.AGENTS_INBOX_ITEM_HOME]: () => new Promise(() => undefined),
    },
  );

  await settle();
  act(() =>
    tab.control().onOpenLink({
      workspace: "personal",
      place: { kind: LINK_DESTINATION.INBOX_ITEM, itemId: ITEM_ID },
    }),
  );
  await settle();

  assert.equal(inboxNow().open, true);
  assert.deepEqual(inboxNow().chosen, {
    taskId: "alerts",
    itemAgentId: AGENT_ID,
    itemId: ITEM_ID,
    opened: true,
  });
  assert.equal(
    tab.control().workspace?.id,
    ACME.id,
    "it opens in its task's workspace, whatever the slug",
  );
});

test("a Vespin link to a kept Inbox item whose task the list no longer carries asks the service where it stands, since the row names no workspace", async () => {
  const kept = {
    id: ITEM_ID,
    agentId: AGENT_ID,
    key: "b5c6",
    revision: 1,
    version: INBOX_WIRE_VERSION,
    title: "Retry failed emails?",
    needsReply: true,
    status: INBOX_STATUS.OPEN,
    postedAt: 1_000,
    updatedAt: 1_000,
  };

  handDocument(
    stateWithCaseWorkspaces(NO_EXPERIMENTS, {
      [LIVE_READ.INBOX_ITEMS]: { rows: { [INBOX_SCOPE_KIND.TASK]: { "aged-out": [kept] } } },
    }),
  );

  const tab = mount(
    { shown: true, tasks: { ...TWO_WORKSPACES, activeTaskId: "notes" } },
    {
      [ACT_KIND.TASKS_SELECT]: () => Promise.resolve(true),
      [ACT_KIND.AGENTS_INBOX_ITEM_HOME]: () =>
        Promise.resolve({ agentId: AGENT_ID, taskId: "alerts", workspaceId: ACME.id }),
    },
  );

  await settle();
  act(() =>
    tab.control().onOpenLink({
      workspace: "personal",
      place: { kind: LINK_DESTINATION.INBOX_ITEM, itemId: ITEM_ID },
    }),
  );
  await settle();

  assert.deepEqual(inboxNow().chosen, {
    taskId: "alerts",
    itemAgentId: AGENT_ID,
    itemId: ITEM_ID,
    opened: true,
  });
  assert.equal(tab.control().workspace?.id, ACME.id);
});

test("a Vespin link to an Inbox thread on no task opens the thread in the Inbox, by its id alone", async () => {
  const tab = mount(
    { shown: true, tasks: { ...TWO_WORKSPACES, activeTaskId: "notes" } },
    {
      [ACT_KIND.TASKS_SELECT]: () => Promise.resolve(true),
      [ACT_KIND.AGENTS_INBOX_ITEM_HOME]: () =>
        Promise.resolve({ agentId: AGENT_ID, taskId: null, workspaceId: ACME.id }),
    },
  );

  let landed = false;
  act(() =>
    tab
      .control()
      .onOpenLink(
        { workspace: "acme", place: { kind: LINK_DESTINATION.INBOX_ITEM, itemId: ITEM_ID } },
        () => {
          landed = true;
        },
      ),
  );
  await settle();

  assert.equal(tab.control().agentView.agentId, undefined);
  assert.equal(inboxNow().open, true);
  assert.deepEqual(inboxNow().chosen, { itemId: ITEM_ID, opened: true });
  assert.equal(landed, true, "the link says it landed once the Inbox stands");
});

test.each([
  [
    "an Inbox item named by its id alone",
    ACT_KIND.AGENTS_INBOX_ITEM_HOME,
    { agentId: AGENT_ID, taskId: "alerts", workspaceId: ACME.id },
    { kind: LINK_DESTINATION.INBOX_ITEM, itemId: "5d1e2f3a-4b5c-4d6e-8f70-819203a4b5c6" },
  ],
  [
    "a task named by its number",
    ACT_KIND.TASKS_FIND,
    { taskId: "alerts" },
    { kind: LINK_DESTINATION.TASK, taskId: "42" },
  ],
  [
    "an agent named alone",
    ACT_KIND.AGENTS_PAGE,
    {
      agent: {
        ...RUNNING_AGENT,
        id: OTHER_TASK_ID,
        taskId: "alerts",
        automationId: null,
        workspaceId: ACME.id,
        repository: null,
      },
    },
    { kind: LINK_DESTINATION.AGENT, agentId: OTHER_TASK_ID },
  ],
] as const)(
  "a link to %s whose read lands after an Inbox row was chosen leaves the row chosen",
  async (_read, kind, answer, place: LinkDestination) => {
    const answers: Array<() => void> = [];

    const tab = mount(
      { shown: true, tasks: TWO_WORKSPACES },
      {
        [kind]: () => new Promise((resolve) => answers.push(() => resolve(answer))),
        [ACT_KIND.TASKS_SELECT]: () => Promise.resolve(true),
      },
    );

    await settle();
    act(() => inboxDoorNow().open());
    act(() => tab.control().onOpenLink({ workspace: "acme", place }));
    const row = { taskId: "notes", itemId: "thread", opened: true } as const;
    act(() => inboxDoorNow().choose(row));
    await act(async () => {
      await vi.waitFor(() => assert.ok(answers.length > 0));
      answers[0]?.();
    });
    await settle();

    assert.equal(inboxNow().open, true);
    assert.deepEqual(inboxNow().chosen, row);
  },
);

test.each([
  [
    "an Inbox item by its id alone",
    ACT_KIND.AGENTS_INBOX_ITEM_HOME,
    { agentId: AGENT_ID, taskId: "alerts", workspaceId: ACME.id },
    `${LINK_ORIGIN}/acme/inbox/5d1e2f3a-4b5c-4d6e-8f70-819203a4b5c6`,
  ],
  [
    "an agent's Changes named by the agent alone",
    ACT_KIND.AGENTS_PAGE,
    {
      agent: {
        ...RUNNING_AGENT,
        id: OTHER_TASK_ID,
        taskId: "alerts",
        automationId: null,
        workspaceId: ACME.id,
        repository: null,
      },
    },
    `${LINK_ORIGIN}/acme/agent/${OTHER_TASK_ID}/changes`,
  ],
] as const)(
  "a link to %s whose read lands after the window replaced its step with another page leaves that page standing",
  async (_read, kind, answer, href) => {
    const answers: Array<() => void> = [];

    const tab = mount(
      { shown: true, tasks: TWO_WORKSPACES },
      {
        [kind]: () => new Promise((resolve) => answers.push(() => resolve(answer))),
        [ACT_KIND.TASKS_SELECT]: () => Promise.resolve(true),
      },
    );

    await settle();
    act(() => inboxDoorNow().open());
    act(() => tab.control().onOpenLink(linkAt(href)));
    tab.replace("/personal/tasks");
    await act(async () => {
      await vi.waitFor(() => assert.ok(answers.length > 0));
      answers[0]?.();
    });
    await settle();

    assert.equal(tab.at(), "/personal/tasks");
    assert.equal(inboxNow().open, false);
    assert.equal(tab.control().agentView.agentId, undefined);
  },
);

test("a task's Inbox door and its link narrow the Inbox to the task, an agent's waiting thread choosing that thread there, and the Inbox's own row lists everything", async () => {
  const tab = mount({ shown: true, tasks: TWO_WORKSPACES }, {});
  await settle();

  const narrowedTo = () => ({
    open: inboxNow().open,
    chosen: inboxNow().chosen,
    taskId: inboxNow().narrowed,
  });

  act(() => tab.control().onShowInbox({ taskId: "notes" }));
  const door = narrowedTo();
  act(() =>
    tab.control().onOpenLink({
      workspace: "acme",
      place: { kind: LINK_DESTINATION.INBOX, taskId: "alerts" },
    }),
  );
  const linked = narrowedTo();
  act(() => tab.control().onShowInbox({ taskId: "alerts", itemId: "thread" }));
  const thread = narrowedTo();
  act(() => inboxDoorNow().open());

  assert.deepEqual(door, { open: true, chosen: undefined, taskId: "notes" });
  assert.deepEqual(linked, { open: true, chosen: undefined, taskId: "alerts" });
  assert.deepEqual(thread, {
    open: true,
    chosen: { taskId: "alerts", itemId: "thread", opened: true },
    taskId: "alerts",
  });
  assert.deepEqual(narrowedTo(), { open: true, chosen: undefined, taskId: undefined });
});

test("a Vespin link to a person opens their page in the workspace its slug names, in the place of the Inbox", () => {
  const tab = mount({ shown: true, tasks: TWO_WORKSPACES });
  act(() => inboxDoorNow().open());

  act(() =>
    tab.control().onOpenLink({
      workspace: "personal",
      place: { kind: LINK_DESTINATION.PERSON, userId: "user-charles" },
    }),
  );

  assert.equal(tab.control().workspace?.id, PERSONAL.id);
  assert.equal(inboxNow().open, false);
  assert.equal(views?.person.userId, "user-charles");
  assert.equal(views?.person.workspace, PERSONAL.slug);
});

test("a Vespin link whose slug names no workspace of the account's leaves the listed one, and opens its place all the same, whose read decides", () => {
  const tab = mount({ shown: true, tasks: TWO_WORKSPACES });
  const listed = tab.control().workspace?.id;

  act(() =>
    tab.control().onOpenLink({
      workspace: "someone-elses",
      place: { kind: LINK_DESTINATION.AUTOMATION, automationId: OTHER_TASK_ID },
    }),
  );

  assert.equal(tab.control().workspace?.id, listed);
  assert.equal(views?.automations !== undefined, true);
});

test("an agent's page opened from the Automations pages leaves them for the page, as every door into a place of the window's state leaves a routed place", () => {
  const tab = mount({ shown: true, tasks: TWO_WORKSPACES });
  act(() => automationsDoor?.open());
  assert.equal(views?.automations !== undefined, true);

  act(() => tab.control().agentView.onOpen("agent-run-1"));

  assert.equal(views?.automations, undefined, "the Automations pages give way");
  assert.equal(tab.control().agentView.agentId, "agent-run-1");
});

test("a Vespin link to a task's version opens its version history on that version, and one to the task opens the task on its agents", async () => {
  const tab = mount(
    { shown: true, tasks: OPEN },
    { [ACT_KIND.TASKS_SELECT]: () => Promise.resolve(true) },
  );

  await settle();

  act(() =>
    tab.control().onOpenLink({
      workspace: "acme",
      place: { kind: LINK_DESTINATION.VERSION, taskId: TASK.id, revision: 3 },
    }),
  );
  await settle();
  const history = { open: tab.control().history.open, spot: tab.control().history.spot };
  act(() =>
    tab.control().onOpenLink({
      workspace: "acme",
      place: { kind: LINK_DESTINATION.TASK, taskId: TASK.id },
    }),
  );
  await settle();

  assert.deepEqual(history, { open: true, spot: { revision: 3, opened: undefined } });
  assert.equal(tab.control().history.open, false);
  assert.equal(
    tab.control().mainTabs.tab,
    undefined,
    "the task waits on its agents, never its details",
  );
});

test("a Vespin link to a version of a task the service will not hand the reader leaves no version history standing over the task's Not found", async () => {
  const tab = mount(
    {
      shown: true,
      tasks: OPEN,
      descriptions: { ...HELD_DESCRIPTIONS, [OTHER_TASK_ID]: { rows: { gone: true } } },
    },
    { [ACT_KIND.TASKS_SELECT]: () => Promise.resolve(true) },
  );

  await settle();

  act(() =>
    tab.control().onOpenLink({
      workspace: "someone-elses",
      place: { kind: LINK_DESTINATION.VERSION, taskId: OTHER_TASK_ID, revision: 3 },
    }),
  );
  tab.stand({ tasks: { ...OPEN, activeTaskId: OTHER_TASK_ID } });

  assert.equal(tab.control().history.open, false);
  assert.equal(tab.control().region.kind, TASK_REGION.MISSING);
});

test("a task whose description the host holds opens on its description in its first frame again, and one never held reads it", async () => {
  const tab = mount({ shown: true, tasks: OPEN });
  await settle();

  tab.stand({ tasks: { ...OPEN, activeTaskId: OTHER_TASK_ID } });
  const unheld = tab.control().region.kind;
  tab.stand({ tasks: OPEN });

  assert.equal(unheld, TASK_REGION.READING);
  assert.deepEqual(
    tab.control().region,
    { kind: TASK_REGION.READY, task: TASK },
    "no skeleton stands before it",
  );
});

test("a version history opened on a held task lists its versions in its first frame, with no page read", async () => {
  const versions = [revisionLine(2), revisionLine(1)];
  handState(NO_EXPERIMENTS, {
    [LIVE_READ.HISTORY]: { [TASK.id]: { rows: { revisions: versions } } },
  });
  const tab = mount({ shown: true, tasks: OPEN });
  await settle();

  act(() => tab.control().onOpenHistory(TASK.id));
  await settle();

  assert.deepEqual(tab.control().history.list, {
    kind: HISTORY_READ.READY,
    revisions: versions,
    earlier: undefined,
  });
  assert.equal(tab.told.includes(ACT_KIND.TASKS_REVISIONS), false, "no page is read");
});

test("a section shown is let go, so the plan opened again later opens where it would, while a newer ask stands", () => {
  const tab = mount(
    { shown: true, tasks: LISTING },
    { [ACT_KIND.TASKS_SELECT]: () => Promise.resolve(true) },
  );

  const section = { kind: MENTION_KIND.SECTION, taskId: OTHER_TASK_ID, anchor: "rollout" } as const;

  act(() => tab.control().onShowMention(section));
  act(() => tab.control().onShowMention(section));
  act(() => tab.control().onSectionRevealed(1));
  const afterStale = tab.control().sectionReveal;
  act(() => tab.control().onSectionRevealed(2));
  const afterShown = tab.control().sectionReveal;
  act(() => tab.control().onShowMention(section));

  assert.deepEqual(afterStale, { taskId: OTHER_TASK_ID, reveal: { anchor: "rollout", ask: 2 } });
  assert.equal(afterShown, undefined);
  assert.deepEqual(tab.control().sectionReveal?.reveal, { anchor: "rollout", ask: 3 });
});

test("the closed tabs kept are the latest twenty, the oldest let go past them", () => {
  const tab = mount({ shown: true, tasks: OPEN });
  const panel = () => tab.control().sidePanel;
  act(() => panel().onClose(SIDE_PANEL_TAB.DESCRIPTION));
  // Note that each close is of a file of its own, since a tab standing open again is passed over.
  const files = Array.from({ length: 20 }, (_, at) => ({ ...FILE_REF, path: `src/file-${at}.ts` }));

  for (const ref of files) {
    act(() => panel().onOpenFile(ref));
    act(() => panel().onClose(fileTab(ref.path)));
  }

  const reopened: unknown[] = [];

  for (let reopen = tab.control().onReopenClosedTab; reopen !== undefined; ) {
    act(() => reopen?.());
    reopened.push(panel().tab);
    reopen = tab.control().onReopenClosedTab;
  }

  assert.deepEqual(
    reopened,
    files.toReversed().map((ref) => fileTab(ref.path)),
    "the latest first, the description's tab, closed first, not kept",
  );
});

test("a file's tab opens again on the record it closed with, though another plan opened the same path since", () => {
  const tab = mount(
    { shown: true, tasks: OPEN },
    { [ACT_KIND.TASKS_SELECT]: () => Promise.resolve(true) },
  );

  const panel = () => tab.control().sidePanel;
  act(() => panel().onOpenFile(FILE_REF));
  act(() => panel().onClose(fileTab(FILE_REF.path)));

  tab.stand({ tasks: { ...OPEN, activeTaskId: OTHER_TASK_ID } });
  act(() => panel().onOpenFile({ ...FILE_REF, startLine: 5, endLine: 9 }, "b2c3d4e"));
  tab.stand({ tasks: OPEN });

  act(() => tab.control().onReopenClosedTab?.());
  assert.deepEqual(panel().tab, fileTab(FILE_REF.path));
  assert.deepEqual(
    panel().files.map((each) => [each.path, each.range, each.commit]),
    [[FILE_REF.path, { startLine: 1, endLine: 1 }, undefined]],
  );
});

test("a press while a reopen waits on its plan takes no tab of another plan, which opens in its turn", () => {
  const tab = mount(
    { shown: true, tasks: OPEN },
    { [ACT_KIND.TASKS_SELECT]: () => Promise.resolve(true) },
  );

  const panel = () => tab.control().sidePanel;
  act(() => panel().onChoose(PULLS));
  act(() => panel().onClose(PULLS));
  tab.stand({ tasks: { ...OPEN, activeTaskId: OTHER_TASK_ID } });
  act(() => panel().onChoose(PULLS));
  act(() => panel().onClose(PULLS));
  tab.stand({ tasks: { ...OPEN, activeTaskId: THIRD_TASK_ID } });

  act(() => tab.control().onReopenClosedTab?.());
  act(() => tab.control().onReopenClosedTab?.());
  assert.equal(tab.control().boundFor, OTHER_TASK_ID);
  tab.stand({ tasks: { ...OPEN, activeTaskId: OTHER_TASK_ID } });
  assert.deepEqual(panelOf(tab), { open: true, tab: PULLS });

  act(() => tab.control().onReopenClosedTab?.());
  assert.equal(tab.control().boundFor, TASK.id);
  tab.stand({ tasks: OPEN });
  assert.deepEqual(panelOf(tab), { open: true, tab: PULLS });
  assert.equal(tab.control().onReopenClosedTab, undefined);
});

/** A third task, which neither tab was closed on. */
const THIRD_TASK_ID = "4e6a8c0e-2a4c-4e6a-8c0e-2a4c6e8a0c2e";

test("a tab its strip no longer draws, its page gone since, is passed over for the tab closed before it", async () => {
  const page = {
    id: "6c8e0a2c-4e6a-4c8e-8a2c-4e6a8c0e2a4c",
    title: "Invite flow",
    version: 1,
    at: 1,
  };

  fakeActs({
    act: () => Promise.resolve({ status: FAKE_ANSWER.REFUSED, reason: "Not in this test." }),
  });
  handState(NO_EXPERIMENTS);
  // Note that the open task's pages are held through the window's act port and laid on the document, as the host lays them.
  const reads = handHostReads({});
  const asked = holdPages(reads.deliverPages, () => ({ rows: [page] }));
  const tab = mount({ shown: true, tasks: OPEN }, {});
  await settle();
  assert.deepEqual(asked, [{ taskId: TASK.id }]);
  // Note that each read of the pages reaches their query one notify tick later, which lands before the tabs move.
  await vi.waitFor(() => assert.equal(tab.control().pages?.length, 1));
  const panel = () => tab.control().sidePanel;
  act(() => panel().onChoose(PULLS));
  act(() => panel().onClose(PULLS));
  act(() => panel().onChoose(pageTab(page.id)));
  act(() => panel().onClose(pageTab(page.id)));
  // The page is gone since: the task's pages, read again, hold none.
  act(() => reads.deliverPages({ [PAGE_OWNER.TASK]: { [TASK.id]: { rows: [] } } }));
  await settle();
  await vi.waitFor(() => assert.equal(tab.control().pages?.length, 0));

  act(() => tab.control().onReopenClosedTab?.());
  assert.deepEqual(panelOf(tab), { open: true, tab: PULLS });
  assert.equal(tab.control().onReopenClosedTab, undefined, "the page's tab is not kept to reopen");
});

test("a delivery moving a task the tab reads nothing of leaves the tab's answer the same object, as the sidebar lists the task moved", () => {
  const tab = mount({ shown: true, tasks: TWO_WORKSPACES });
  const before = tab.control();

  tab.stand({
    tasks: {
      ...TWO_WORKSPACES,
      tasks: [row("launch", 5), ...TWO_WORKSPACES.tasks],
    },
  });

  assert.equal(tab.control(), before);
  assert.deepEqual(tab.listed(), ["launch", "notes", "billing"]);
});

test("the sidebar lists the first workspace's plans first, a workspace chosen lists its own alone while every plan stays findable, and New plan starts in the one chosen", async () => {
  const tab = mount({ shown: true, tasks: TWO_WORKSPACES }, UNSTARTED);

  const personal = {
    workspace: tab.control().workspace?.id,
    tasks: tab.listed(),
  };

  await tab.control().newTask.start("Invites", null, tab.control().newTask.workspaceId);
  act(() => tab.control().onChooseWorkspace(ACME.id));
  await tab.control().newTask.start("Usage", "acme/relay", tab.control().newTask.workspaceId);

  assert.deepEqual(personal, {
    workspace: PERSONAL.id,
    tasks: ["notes", "billing"],
  });
  assert.equal(tab.control().workspace?.id, ACME.id);
  assert.deepEqual(tab.listed(), ["alerts"]);
  assert.deepEqual(startedIn(tab.payloads), [PERSONAL.id, ACME.id]);
  assert.deepEqual(
    tab.every(),
    ["notes", "alerts", "billing"],
    "the palette, the inbox, and the history find every workspace's plans",
  );
});

test("opening a plan of another workspace lists that workspace once it opened, one of the workspace listed changes nothing, and one that would not open changes nothing", async () => {
  let opens = true;

  const tab = mount(
    { shown: true, tasks: TWO_WORKSPACES },
    { [ACT_KIND.TASKS_SELECT]: () => Promise.resolve(opens) },
  );

  opens = false;
  act(() => tab.control().onSelect("alerts"));
  await settle();
  const refused = tab.control().workspace?.id;
  const keptAfterRefusal = window.localStorage.getItem("app.chosenWorkspace");
  opens = true;
  act(() => tab.control().onSelect("billing"));
  await settle();
  const stayed = tab.control().workspace?.id;
  act(() => tab.control().onSelect("alerts"));
  await settle();

  assert.equal(refused, PERSONAL.id, "a plan that would not open leaves the workspace");
  assert.equal(keptAfterRefusal, null, "and keeps nothing for the next launch");
  assert.equal(stayed, PERSONAL.id);
  assert.equal(tab.control().workspace?.id, ACME.id);
  assert.deepEqual(tab.listed(), ["alerts"]);
});

/** A task's inbox waiting on the developer: `count` open items, each asked by one agent. */
function waitingIn(taskId: string, count: number): AppInboxTask {
  return {
    taskId,
    items: Array.from({ length: count }, (_, index) => ({
      id: `${taskId}-item-${index}`,
      agentId: `${taskId}-agent`,
      title: "Which retry budget?",
      postedAt: index,
    })),
  };
}

test("the Inbox lists the chosen workspace's share of what waits, and a plan the list has not read yet is in neither share", () => {
  const tab = mount({
    shown: true,
    tasks: TWO_WORKSPACES,
    inboxWaiting: [waitingIn("notes", 1), waitingIn("alerts", 2), waitingIn("unread", 3)],
    inboxTasks: [
      { taskId: "notes", items: 1, updatedAt: 3 },
      { taskId: "alerts", items: 2, updatedAt: 2 },
      { taskId: "unread", items: 3, updatedAt: 1 },
    ],
  });

  const share = () => {
    assert.ok(listedInbox, "a surface reads the listed share");

    return {
      inbox: listedInbox.inbox.map((task) => task.taskId),
      inboxTasks: listedInbox.inboxTasks.map((holding) => holding.taskId),
    };
  };

  const personal = share();
  act(() => tab.control().onChooseWorkspace(ACME.id));

  assert.deepEqual(personal, { inbox: ["notes"], inboxTasks: ["notes"] });
  assert.deepEqual(share(), { inbox: ["alerts"], inboxTasks: ["alerts"] });
});

test("an Inbox item chosen in one workspace gives way as another is listed, so its plan's Inbox no longer stands on screen", () => {
  const tab = mount({ shown: true, tasks: TWO_WORKSPACES });

  act(() => inboxDoorNow().open());
  act(() => inboxDoorNow().choose({ taskId: "notes", itemId: "notes-item-0" }));
  const chosen = inboxNow().chosen;
  act(() => tab.control().onChooseWorkspace(ACME.id));

  assert.deepEqual(chosen, { taskId: "notes", itemId: "notes-item-0" });
  assert.equal(inboxNow().chosen, undefined);
  assert.equal(tab.control().inboxShown, null);
});

test("the Inbox opens on nothing chosen, from its row and from a link, whatever was chosen in it before", () => {
  const tab = mount(
    { shown: true, tasks: { ...OPEN, tasks: [listed()] } },
    { [ACT_KIND.TASKS_CLOSE]: () => Promise.resolve() },
  );

  const choose = () => {
    act(() => inboxDoorNow().openItem({ taskId: TASK.id, itemId: "item-1" }));
    act(() => boardDoor?.open());
  };

  choose();
  act(() => inboxDoorNow().open());
  const fromRow = inboxNow().chosen;
  choose();
  act(() =>
    tab.control().onOpenLink({ workspace: "acme", place: { kind: LINK_DESTINATION.INBOX } }),
  );
  const fromLink = inboxNow().chosen;

  assert.equal(fromRow, undefined);
  assert.equal(fromLink, undefined);
});

test("a start refused after another agent's page was opened leaves that page standing rather than the one the start was pressed on", async () => {
  const answers: Array<(answer: PortActResult<typeof ACT_KIND.TASKS_START>) => void> = [];

  const tab = mount(
    { shown: true, tasks: TWO_WORKSPACES },
    { [ACT_KIND.TASKS_START]: () => new Promise((resolve) => answers.push(resolve)) },
  );

  act(() => tab.control().agentView.onOpen("agent-a"));

  const handed = {
    idempotencyKey: AGENT_KEY,
    prompt: "Sweep the tests.",
    attachments: [],
    choice: undefined,
    disabledServers: [],
  };

  let note: Promise<Failure | undefined> = Promise.resolve(undefined);
  act(() => {
    note = tab.control().newTask.start("", "acme/web", undefined, { handed });
  });
  act(() => tab.control().agentView.onOpen("agent-b"));
  await act(async () => {
    await vi.waitFor(() => assert.ok(answers.length > 0));
    answers[0]?.({ failure: TASK_CALL_FAILURE.REPOSITORY_NOT_REACHABLE });
    await note;
  });

  assert.equal(tab.control().agentView.agentId, "agent-b");
});

test("a start refused that was pressed on the page saying a workspace is not there stands that page again", async () => {
  handState(NO_EXPERIMENTS, { tasks: TWO_WORKSPACES });
  const answers: Array<(answer: PortActResult<typeof ACT_KIND.TASKS_START>) => void> = [];

  const tab = mount(
    { shown: true, tasks: TWO_WORKSPACES },
    { [ACT_KIND.TASKS_START]: () => new Promise((resolve) => answers.push(resolve)) },
  );

  await settleQueries();
  act(() =>
    tab.control().onOpenLink({ workspace: "ghost", place: { kind: LINK_DESTINATION.HOME } }),
  );

  const handed = {
    idempotencyKey: AGENT_KEY,
    prompt: "Sweep the tests.",
    attachments: [],
    choice: undefined,
    disabledServers: [],
  };

  let note: Promise<Failure | undefined> = Promise.resolve(undefined);
  act(() => {
    note = tab.control().newTask.start("", "acme/web", undefined, { handed });
  });
  await act(async () => {
    await vi.waitFor(() => assert.ok(answers.length > 0));
    answers[0]?.({ failure: TASK_CALL_FAILURE.REPOSITORY_NOT_REACHABLE });
    await note;
  });

  assert.equal(tab.at(), "/ghost");
});

test("a start refused after the Board was opened leaves the Board standing rather than the agent's page the start was pressed on", async () => {
  const answers: Array<(answer: PortActResult<typeof ACT_KIND.TASKS_START>) => void> = [];

  const tab = mount(
    { shown: true, tasks: TWO_WORKSPACES },
    { [ACT_KIND.TASKS_START]: () => new Promise((resolve) => answers.push(resolve)) },
  );

  act(() => tab.control().agentView.onOpen("agent-a"));

  const handed = {
    idempotencyKey: AGENT_KEY,
    prompt: "Sweep the tests.",
    attachments: [],
    choice: undefined,
    disabledServers: [],
  };

  let note: Promise<Failure | undefined> = Promise.resolve(undefined);
  act(() => {
    note = tab.control().newTask.start("", "acme/web", undefined, { handed });
  });
  act(() => boardDoor?.open());
  await act(async () => {
    await vi.waitFor(() => assert.ok(answers.length > 0));
    answers[0]?.({ failure: TASK_CALL_FAILURE.REPOSITORY_NOT_REACHABLE });
    await note;
  });

  assert.equal(views?.board, true);
  assert.equal(tab.control().agentView.agentId, undefined);
});

/** New task's agent start, its words handed, as the card presses it. */
function handedStart() {
  return {
    idempotencyKey: AGENT_KEY,
    prompt: "Sweep the tests.",
    attachments: [],
    choice: undefined,
    disabledServers: [],
  };
}

test.each([
  [
    "a task's open",
    ACT_KIND.TASKS_SELECT,
    (tab: ReturnType<typeof mount>): void => tab.control().onSelect("alerts"),
  ],
  [
    "New task's agent start",
    ACT_KIND.TASKS_START,
    (tab: ReturnType<typeof mount>): void =>
      void tab.control().newTask.start("", "acme/web", undefined, { handed: handedStart() }),
  ],
] as const)(
  "%s pressed on the Inbox and refused after the Board was opened leaves the Board standing rather than the Inbox",
  async (_door, kind, press) => {
    const refusals: Array<() => void> = [];

    const tab = mount(
      { shown: true, tasks: TWO_WORKSPACES },
      {
        [kind]: () =>
          new Promise((_resolve, reject) => refusals.push(() => reject(new Error("Refused.")))),
      },
    );

    act(() => inboxDoorNow().open());
    act(() => press(tab));
    act(() => boardDoor?.open());
    await act(async () => {
      await vi.waitFor(() => assert.ok(refusals.length > 0));
      refusals[0]?.();
    });
    await settle();

    assert.deepEqual(
      { board: views?.board, inbox: inboxNow().open },
      { board: true, inbox: false },
    );
  },
);

test("a start refused while the Inbox item it was pressed over was still being found by its address leaves it to be found, rather than holding it unopened", async () => {
  const itemId = "5d1e2f3a-4b5c-4d6e-8f70-819203a4b5c6";
  const homes: Array<() => void> = [];
  const refusals: Array<() => void> = [];

  const tab = mount(
    { shown: true, tasks: TWO_WORKSPACES },
    {
      [ACT_KIND.AGENTS_INBOX_ITEM_HOME]: () =>
        new Promise((resolve) => {
          homes.push(() =>
            resolve({ agentId: AGENT_ID, taskId: "notes", workspaceId: PERSONAL.id }),
          );
        }),
      [ACT_KIND.TASKS_START]: () =>
        new Promise((_resolve, reject) => refusals.push(() => reject(new Error("Refused.")))),
    },
  );

  tab.arrive(`/personal/inbox/${itemId}`);
  await vi.waitFor(() => assert.ok(homes.length > 0));
  act(() => {
    void tab.control().newTask.start("", "acme/web", undefined, { handed: handedStart() });
  });
  await act(async () => {
    await vi.waitFor(() => assert.ok(refusals.length > 0));
    refusals[0]?.();
  });
  await settle();
  await act(async () => {
    for (const answer of homes) answer();
  });
  await settle();

  assert.deepEqual(inboxNow().chosen, {
    taskId: "notes",
    itemAgentId: AGENT_ID,
    itemId,
    opened: true,
  });
});

test("a person's page is theirs in the workspace it opened in: another listed in its place closes it, and one opened from another workspace lists that one first", async () => {
  const tab = mount({ shown: true, tasks: TWO_WORKSPACES });

  act(() => tab.control().onOpenPerson("user-charles", "Charles Pan"));
  const opened = views?.person.userId;
  act(() => tab.control().onChooseWorkspace(ACME.id));
  // The page gives way through the router, whose move lands once the page's own has.
  await act(async () => undefined);
  const afterSwitch = views?.person.userId;
  act(() => tab.control().onOpenPerson("user-maya", "Maya Okafor", PERSONAL.id));

  assert.equal(opened, "user-charles");
  assert.equal(afterSwitch, undefined);
  assert.equal(tab.control().workspace?.id, PERSONAL.id);
  assert.equal(views?.person.userId, "user-maya");
});

test("a Manager's page, its thread open beside it, gives way to the home page of another workspace chosen, whatever was last open there", async () => {
  const three = [PERSONAL, ACME, PLATFORM];

  const tab = mount(
    { shown: true, tasks: { ...TWO_WORKSPACES, workspaces: three, activeTaskId: "alerts" } },
    OPENS,
  );

  tab.stand({ tasks: { ...TWO_WORKSPACES, workspaces: three, activeTaskId: "notes" } });
  act(() => tab.control().agentView.onOpen("manager-1"));
  await settle();
  act(() => tab.control().sidePanel.onOpen(threadTab("thread-1", "manager-1")));
  const opened = { agent: tab.control().agentView.agentId, beside: tab.control().sidePanel.tab };
  const opensBefore = opensAsked(tab.payloads).length;
  act(() => tab.control().onChooseWorkspace(ACME.id));
  await settle();

  assert.deepEqual(opened, { agent: "manager-1", beside: threadTab("thread-1", "manager-1") });
  assert.equal(tab.control().workspace?.id, ACME.id);
  assert.equal(tab.control().agentView.agentId, undefined);
  assert.deepEqual(
    opensAsked(tab.payloads).slice(opensBefore),
    [],
    "the task last open there stays shut",
  );
  assert.equal(tab.at(), "/acme");
  assert.notDeepEqual(tab.control().sidePanel.tab, threadTab("thread-1", "manager-1"));
});

test("a person's page opened in another workspace lists it without reopening its last plan, so no refused reopen takes the page with it", async () => {
  const tab = mount(
    {
      shown: true,
      tasks: {
        ...TWO_WORKSPACES,
        workspaces: [PERSONAL, ACME, PLATFORM],
        activeTaskId: "alerts",
      },
    },
    OPENS,
  );

  tab.stand({
    tasks: { ...TWO_WORKSPACES, workspaces: [PERSONAL, ACME, PLATFORM], activeTaskId: "notes" },
  });
  const opensBefore = opensAsked(tab.payloads).length;

  act(() => tab.control().onOpenPerson("user-maya", "Maya Okafor", ACME.id));
  await settle();

  assert.equal(tab.control().workspace?.id, ACME.id);
  assert.equal(opensAsked(tab.payloads).length, opensBefore);
  assert.equal(views?.person.userId, "user-maya");
});

/** The tasks each open the tab asked of main named, in order. */
function opensAsked(
  payloads: readonly { readonly kind: PortActKind; readonly payload: unknown }[],
) {
  return payloads.flatMap((asked) =>
    asked.kind === ACT_KIND.TASKS_SELECT
      ? [Option.getOrUndefined(readOpened(asked.payload))?.taskId]
      : [],
  );
}

const readOpened = Schema.decodeUnknownOption(Schema.Struct({ taskId: Schema.String }));

/** Main's answers: every open lands, and every leave. */
const OPENS = {
  [ACT_KIND.TASKS_SELECT]: () => Promise.resolve(true),
  [ACT_KIND.TASKS_CLOSE]: () => Promise.resolve(undefined),
};

test("a person's page opened while a plan's open is still out stands when the open answers late, listing nothing over it", async () => {
  let answer: (opened: boolean) => void = () => undefined;

  const tab = mount(
    { shown: true, tasks: { ...TWO_WORKSPACES, activeTaskId: "notes" } },
    {
      [ACT_KIND.TASKS_SELECT]: () =>
        new Promise<boolean>((resolve) => {
          answer = resolve;
        }),
      [ACT_KIND.TASKS_CLOSE]: () => Promise.resolve(undefined),
    },
  );

  act(() => tab.control().onSelect("alerts"));
  act(() => tab.control().onOpenPerson("user-maya", "Maya Okafor", PERSONAL.id));
  await act(async () => answer(true));
  await settle();

  assert.equal(tab.control().workspace?.id, PERSONAL.id);
  assert.equal(views?.person.userId, "user-maya");
});

test("a plan opened from another workspace says the window switched, and Back lists the workspace left with the plan that stood open there", async () => {
  const tab = mount({ shown: true, tasks: { ...TWO_WORKSPACES, activeTaskId: "notes" } }, OPENS);

  act(() => tab.control().onSelect("alerts"));
  await settle();
  const switched = { workspace: tab.control().workspace?.id, says: newestToastSays() };
  tab.stand({ tasks: { ...TWO_WORKSPACES, activeTaskId: "alerts" } });
  const back = newestToastAction() ?? assert.fail("the toast offers a way back");
  const backSays = back.textContent;
  act(() => back.click());
  await settle();

  assert.deepEqual(switched, { workspace: ACME.id, says: "Switched to acmeBack to Personal" });
  assert.equal(backSays, "Back to Personal");
  assert.equal(tab.control().workspace?.id, PERSONAL.id);
  assert.deepEqual(opensAsked(tab.payloads), ["alerts", "notes"]);
});

test("Back from a switch made on the home page lists the workspace left and its home page again", async () => {
  const fromHome = mount({ shown: true, tasks: TWO_WORKSPACES }, OPENS);
  act(() => fromHome.control().onSelect("alerts"));
  await settle();
  fromHome.stand({ tasks: { ...TWO_WORKSPACES, activeTaskId: "alerts" } });
  act(() => newestToastAction()?.click());
  await settle();

  assert.equal(fromHome.control().workspace?.id, PERSONAL.id);
  assert.ok(fromHome.told.includes(ACT_KIND.TASKS_CLOSE), "Back from home returns home");
});

test("a workspace chosen while a plan is open opens the plan last open there, or the home page where none was", async () => {
  const tab = mount(
    {
      shown: true,
      tasks: {
        ...TWO_WORKSPACES,
        workspaces: [PERSONAL, ACME, PLATFORM],
        activeTaskId: "alerts",
      },
    },
    OPENS,
  );

  tab.stand({
    tasks: { ...TWO_WORKSPACES, workspaces: [PERSONAL, ACME, PLATFORM], activeTaskId: "notes" },
  });

  act(() => tab.control().onChooseWorkspace(ACME.id));
  await settle();
  const reopened = opensAsked(tab.payloads);
  tab.stand({
    tasks: { ...TWO_WORKSPACES, workspaces: [PERSONAL, ACME, PLATFORM], activeTaskId: "alerts" },
  });
  act(() => tab.control().onChooseWorkspace(PLATFORM.id));
  await settle();

  assert.deepEqual(reopened, ["alerts"]);
  assert.equal(tab.control().workspace?.id, PLATFORM.id);
  assert.ok(tab.told.includes(ACT_KIND.TASKS_CLOSE), "a workspace with no plan opened shows home");
});

test("a remembered plan that moved to another workspace since, or would not open, gives way to the home page of the workspace chosen", async () => {
  const three = [PERSONAL, ACME, PLATFORM];

  const moved = {
    ...TWO_WORKSPACES,
    workspaces: three,
    tasks: TWO_WORKSPACES.tasks.map((task) =>
      task.id === "alerts" ? { ...task, workspaceId: PLATFORM.id } : task,
    ),
  };

  const tab = mount(
    { shown: true, tasks: { ...TWO_WORKSPACES, workspaces: three, activeTaskId: "alerts" } },
    OPENS,
  );

  tab.stand({ tasks: { ...moved, activeTaskId: "notes" } });
  act(() => tab.control().onChooseWorkspace(ACME.id));
  await settle();

  assert.deepEqual(opensAsked(tab.payloads), []);
  assert.ok(tab.told.includes(ACT_KIND.TASKS_CLOSE));
  assert.equal(tab.control().workspace?.id, ACME.id);

  window.localStorage.clear();

  const refused = mount(
    { shown: true, tasks: { ...TWO_WORKSPACES, workspaces: three, activeTaskId: "alerts" } },
    { ...OPENS, [ACT_KIND.TASKS_SELECT]: () => Promise.resolve(false) },
  );

  refused.stand({ tasks: { ...TWO_WORKSPACES, workspaces: three, activeTaskId: "notes" } });
  act(() => refused.control().onChooseWorkspace(ACME.id));
  await settle();

  assert.deepEqual(opensAsked(refused.payloads), ["alerts"]);
  assert.ok(refused.told.includes(ACT_KIND.TASKS_CLOSE), "the home page stands in for it");
  assert.equal(refused.control().workspace?.id, ACME.id);
});

test("a workspace chosen is listed at once, and a reopen answered after another was chosen leaves the newer choice standing", async () => {
  const three = [PERSONAL, ACME, PLATFORM];
  // The first reopen waits on main until the test answers it.
  const answers: ((opened: boolean) => void)[] = [];
  const held = new Promise<boolean>((answer) => answers.push(answer));

  const tab = mount(
    { shown: true, tasks: { ...TWO_WORKSPACES, workspaces: three, activeTaskId: "alerts" } },
    { ...OPENS, [ACT_KIND.TASKS_SELECT]: () => held },
  );

  tab.stand({ tasks: { ...TWO_WORKSPACES, workspaces: three, activeTaskId: "notes" } });

  act(() => tab.control().onChooseWorkspace(ACME.id));
  const listedAtOnce = tab.control().workspace?.id;
  act(() => tab.control().onChooseWorkspace(PLATFORM.id));
  await settle();
  const leaves = tab.told.filter((kind) => kind === ACT_KIND.TASKS_CLOSE).length;

  for (const answer of answers) answer(false);
  await settle();

  assert.equal(listedAtOnce, ACME.id);
  assert.equal(tab.control().workspace?.id, PLATFORM.id);
  assert.equal(
    tab.told.filter((kind) => kind === ACT_KIND.TASKS_CLOSE).length,
    leaves,
    "the refused reopen leaves nothing the newer choice opened",
  );
});

test("a switch toast's Back does nothing once the window has moved on from the switch it reports", async () => {
  const three = [PERSONAL, ACME, PLATFORM];

  const tab = mount(
    { shown: true, tasks: { ...TWO_WORKSPACES, workspaces: three, activeTaskId: "notes" } },
    OPENS,
  );

  act(() => tab.control().onSelect("alerts"));
  await settle();
  tab.stand({ tasks: { ...TWO_WORKSPACES, workspaces: three, activeTaskId: "alerts" } });
  const back = newestToastAction() ?? assert.fail("the toast offers a way back");
  act(() => tab.control().onChooseWorkspace(PLATFORM.id));
  await settle();
  tab.stand({ tasks: { ...TWO_WORKSPACES, workspaces: three } });

  act(() => back.click());
  await settle();

  assert.equal(tab.control().workspace?.id, PLATFORM.id);
  assert.deepEqual(opensAsked(tab.payloads), ["alerts"]);
});

test("a workspace chosen from the home page lists it and opens nothing", async () => {
  const home = mount(
    { shown: true, tasks: { ...TWO_WORKSPACES, workspaces: [PERSONAL, ACME, PLATFORM] } },
    OPENS,
  );

  act(() => home.control().onChooseWorkspace(ACME.id));
  await settle();

  assert.equal(home.control().workspace?.id, ACME.id);
  assert.deepEqual(
    [opensAsked(home.payloads), home.told.includes(ACT_KIND.TASKS_CLOSE)],
    [[], false],
  );
});

test("a workspace chosen is chosen again on the next launch, and one the account is no longer in gives way to the first one", () => {
  const first = mount({ shown: true, tasks: TWO_WORKSPACES });
  act(() => first.control().onChooseWorkspace(ACME.id));
  closeWindow();

  const relaunched = mount({ shown: true, tasks: TWO_WORKSPACES });
  const kept = relaunched.control().workspace?.id;
  relaunched.stand({ tasks: { ...TWO_WORKSPACES, workspaces: [PERSONAL] } });

  assert.equal(kept, ACME.id);
  assert.equal(relaunched.control().workspace?.id, PERSONAL.id);
  assert.deepEqual(relaunched.listed(), ["notes", "billing"]);
});

test("before the workspaces are read every plan is listed and New plan names no workspace, so the service starts it in the first one", async () => {
  const tab = mount({ shown: true, tasks: { ...TWO_WORKSPACES, workspaces: [] } }, UNSTARTED);

  await tab.control().newTask.start("Invites", null, tab.control().newTask.workspaceId);

  assert.equal(tab.control().workspace, undefined);
  assert.deepEqual(tab.listed(), ["notes", "alerts", "billing"]);
  assert.deepEqual(startedIn(tab.payloads), [undefined]);
});

test("the repository chip's list for a workspace with GitHub connected is its repositories alone, under no heading", async () => {
  const listed = {
    repositories: {
      installed: true,
      repositories: [
        {
          owner: "acme",
          name: "relay",
          fullName: "acme/relay",
          defaultBranch: "main",
          private: true,
          updatedAt: 1,
        },
      ],
      installationUrl: "https://github.com/apps/luke/installations/new",
    },
  };

  // Note that the tab and the chip stand on the test's one Query client, so the document each writes into it is the same one.
  holdRepositoryLists(handHostReads({}).deliverRepositoryLists, () => listed);

  const tab = mount(
    {
      shown: true,
      tasks: {
        ...TWO_WORKSPACES,
        workspaces: [PERSONAL, { ...ACME, github: { login: "acme", active: true } }],
      },
    },
    {},
  );

  installScrollIntoView();
  const chip = document.body.appendChild(document.createElement("div"));
  const chipRoot = createRoot(chip);
  roots.push(chipRoot);
  act(() =>
    chipRoot.render(
      withQueryClient(
        createElement(RepositoryChip, {
          value: null,
          chooser: tab.control().newTask.repositoriesIn(ACME.id),
          onChoose: () => undefined,
          place: CHIP_PLACE.FIELD,
        }),
      ),
    ),
  );
  await settle();
  act(() => chip.querySelector<HTMLButtonElement>(".ui-chip")?.click());
  await settle();

  const menu = chip.querySelector('[aria-label="Repository"]') ?? assert.fail("the menu opens");
  await vi.waitFor(() =>
    assert.deepEqual(
      [
        // A row names the repository, then its owner after it.
        [...menu.querySelectorAll('[role="option"]')].map((row) =>
          [".ui-combobox-option-detail", ".ui-combobox-option-label"]
            .map((part) => row.querySelector(part)?.textContent)
            .join("/"),
        ),
        [...menu.querySelectorAll('[role="group"]')].map((group) =>
          group.getAttribute("aria-label"),
        ),
      ],
      [["acme/relay"], []],
    ),
  );
});

test("a plan moved lists the workspace it moved to while it is still open, and a move answered after another plan opened leaves the sidebar where it is", async () => {
  const answers: ((answer: { workspaceId: string }) => void)[] = [];

  const tab = mount(
    { shown: true, tasks: { ...TWO_WORKSPACES, activeTaskId: "billing" } },
    { [ACT_KIND.TASKS_MOVE]: () => new Promise((resolve) => answers.push(resolve)) },
  );

  const staying = tab.control().onMoveTask("billing", ACME.id);
  tab.stand({ tasks: { ...TWO_WORKSPACES, activeTaskId: "notes" } });
  await vi.waitFor(() => assert.equal(answers.length, 1));
  answers[0]?.({ workspaceId: ACME.id });
  await settle();
  const late = tab.control().workspace?.id;
  tab.stand({ tasks: { ...TWO_WORKSPACES, activeTaskId: "billing" } });
  const moved = tab.control().onMoveTask("billing", ACME.id);
  await vi.waitFor(() => assert.equal(answers.length, 2));
  answers[1]?.({ workspaceId: ACME.id });
  await settle();

  assert.equal(await staying, true);
  assert.equal(
    late,
    PERSONAL.id,
    "the plan open when the move landed is another than the one moved",
  );
  assert.equal(await moved, true);
  assert.equal(tab.control().workspace?.id, ACME.id);
});

test("a refused move says so in a toast, unless its caller says it itself", async () => {
  const tab = mount(
    { shown: true, tasks: { ...TWO_WORKSPACES, activeTaskId: "billing" } },
    { [ACT_KIND.TASKS_MOVE]: () => Promise.resolve({ failure: TASK_CALL_FAILURE.UNANSWERED }) },
  );

  const quiet = await tab.control().onMoveTask("billing", ACME.id, { quiet: true });
  await settle();
  const saidQuietly = newestToastSays();
  const told = await tab.control().onMoveTask("billing", ACME.id);
  await settle();

  const refused = "The task could not be moved. Try again.";
  assert.deepEqual([quiet, told], [false, false]);
  assert.notEqual(saidQuietly, refused, "the caller says the refusal, so no toast does");
  assert.equal(newestToastSays(), refused);
});

test("a move pressed before the workspaces were read still lists the workspace it moved to once they land", async () => {
  const answers: ((answer: { workspaceId: string }) => void)[] = [];

  const tab = mount(
    { shown: true, tasks: { ...TWO_WORKSPACES, workspaces: [], activeTaskId: "billing" } },
    { [ACT_KIND.TASKS_MOVE]: () => new Promise((resolve) => answers.push(resolve)) },
  );

  const moved = tab.control().onMoveTask("billing", ACME.id);
  tab.stand({ tasks: { ...TWO_WORKSPACES, activeTaskId: "billing" } });
  await vi.waitFor(() => assert.equal(answers.length, 1));
  answers[0]?.({ workspaceId: ACME.id });
  await settle();

  assert.equal(await moved, true);
  assert.equal(tab.control().workspace?.id, ACME.id);
});

test("a workspace chosen while a move is out, even the first chosen after the workspaces land, stays listed when the move lands", async () => {
  const answers: ((answer: { workspaceId: string }) => void)[] = [];

  const tab = mount(
    { shown: true, tasks: { ...TWO_WORKSPACES, workspaces: [], activeTaskId: "billing" } },
    { [ACT_KIND.TASKS_MOVE]: () => new Promise((resolve) => answers.push(resolve)) },
  );

  const moved = tab.control().onMoveTask("billing", ACME.id);
  // Note that the move is sent a step after the press, as its mutation sends it, and the workspaces land and one is chosen while it is out.
  await vi.waitFor(() => assert.equal(answers.length, 1));
  tab.stand({ tasks: { ...TWO_WORKSPACES, activeTaskId: "billing" } });
  act(() => tab.control().onChooseWorkspace(PERSONAL.id));
  answers[0]?.({ workspaceId: ACME.id });
  await settle();

  assert.equal(await moved, true);
  assert.equal(tab.control().workspace?.id, PERSONAL.id);
});

test("a workspace left lists the account's own workspace, whichever was listed, and turns to the home page", async () => {
  const own = { ...PERSONAL, personal: true as const };

  const tab = mount({
    shown: true,
    tasks: { ...TWO_WORKSPACES, workspaces: [ACME, own], activeTaskId: "billing" },
  });

  act(() => tab.control().onChooseWorkspace(ACME.id));
  const chosen = tab.control().workspace?.id;

  act(() => tab.control().onLeftWorkspace(ACME.id));
  const afterListed = tab.control().workspace?.id;
  act(() => tab.control().onChooseWorkspace(ACME.id));
  act(() => tab.control().onLeftWorkspace("workspace-elsewhere"));

  assert.equal(chosen, ACME.id);
  assert.equal(afterListed, PERSONAL.id);
  assert.equal(tab.control().workspace?.id, PERSONAL.id);
  await vi.waitFor(() =>
    assert.equal(
      tab.told.includes(ACT_KIND.TASKS_CLOSE),
      true,
      "the open plan is left for the home page",
    ),
  );
});

test("a fixture run lists its first workspace's plans under the switcher, and a choice there is kept nowhere", async () => {
  // The window is drawn once the synthetic tasks have landed (`App`).
  await loadTasksFixture();
  const fixture = mount({ shown: true, fixtureMode: true, profile: RUN_PROFILE.IDLE });
  const staged = fixture.listedNames();
  act(() => fixture.control().onChooseWorkspace("workspace-acme"));

  assert.deepEqual(staged, ["Teammate invitations", "Billing export"]);
  assert.deepEqual(fixture.listedNames(), ["Usage alerts"]);
  assert.equal(fixture.control().workspaces.length, 2);
  assert.equal(window.localStorage.length, 0);
});

test("the person profile's fixture run reads the tasks as its signed-in account's, where the tasks profile's are nobody's", async () => {
  await loadTasksFixture();
  const run = { shown: true, fixtureMode: true };

  assert.equal(mount({ ...run, profile: RUN_PROFILE.PERSON }).control().me, "user-ada");
  assert.equal(mount({ ...run, profile: RUN_PROFILE.TASKS }).control().me, undefined);
});

test("an agent profile opens its task on the agent it stages, beside the agent's tab it names, where the tasks profile's task holds no agent", async () => {
  // The window is drawn once the synthetic tasks have landed (`App`).
  await loadTasksFixture();
  const run = { shown: true, fixtureMode: true };
  const tasks = mount({ ...run, profile: RUN_PROFILE.TASKS });
  const checks = mount({ ...run, profile: RUN_PROFILE.AGENT_CHECKS });
  const file = mount({ ...run, profile: RUN_PROFILE.AGENT_FILE });
  const terminal = mount({ ...run, profile: RUN_PROFILE.AGENT_TERMINAL });
  // Note that the page profile's page is held on the open task's pages, as its fixture run's document lays it (`fixtureAppState`).
  handState(NO_EXPERIMENTS, {
    run: { ...stateWith({}, {}).run, fixtureMode: true, profile: RUN_PROFILE.AGENT_PAGE },
  });
  const page = mount({ ...run, profile: RUN_PROFILE.AGENT_PAGE }, {});
  await settle();

  assert.deepEqual(tasks.control().agents.agentIds, []);
  const checksAgents = checks.control().agents;
  assert.deepEqual(
    checksAgents.agentIds?.map((agentId) => checksAgents.rowNow(agentId)?.title),
    ["Add teammate invitations"],
  );
  const fixturePullRequest = { repository: "ada/relay", number: 214 };
  assert.deepEqual(checks.control().sidePanel.tab, changesTab(fixturePullRequest));
  assert.equal(
    ofPullRequest(checks.control().sidePanel.pullRequestViews, fixturePullRequest),
    PULL_REQUEST_VIEW.CHECKS,
  );
  assert.deepEqual(file.control().sidePanel.tab, fileTab("src/members/invite.ts"));
  const cloud = terminal.control().sidePanel.tab;
  assert.ok(cloud instanceof Object && "terminal" in cloud);
  assert.deepEqual([cloud.terminal, cloud.title], [FIXTURE_AGENT_ID, "Cloud 1"]);
  // Note that the page is held on the task's pages, whose read reaches its query a moment after the document.
  await vi.waitFor(() => assert.deepEqual(page.control().sidePanel.tab, pageTab(FIXTURE_IDS.PAGE)));
});

/** The task as the list names it. */
function listed(): TaskListParts["tasks"][number] {
  const { description: _document, ...summary } = TASK;

  return summary;
}

/** The task listed and open, its agents as the list followed live carries them. */
function withAgents(agents: readonly AgentSummary[]): WrittenTasksView {
  return {
    ...OPEN,
    tasks: [listed()],
    taskAgents: agents.map((agent) => listedAgent(agent)),
    listed: true,
  };
}

/** The view once the list is read with nothing open, holding `plans`. */
function listRead(tasks: TaskListParts["tasks"]): WrittenTasksView {
  return { ...IDLE_TASKS_VIEW, listStatus: TASKS_READ.READY, tasks };
}

test("while a page stands its ask, a way out asks instead of going, Leave goes where was asked, and once the ask is down the doors go at once", async () => {
  const tab = mount({ shown: true, tasks: { ...listRead([listed()]), workspaces: [ACME] } });
  act(() => inboxDoorNow().open());
  const asked: (() => void)[] = [];
  const ask: LeaveAsk = (leave) => void asked.push(leave);
  let down: () => void = () => undefined;
  act(() => {
    down = tab.control().placeLeave.stand(ask);
  });

  // Note that the router's move waits a turn on its blocker, which stands while the page holds its ask.
  act(() => boardDoor?.open());
  await settle();
  act(() => tab.control().onChooseWorkspace("workspace-other"));
  assert.equal(inboxNow().open, true, "the page stands while it is asked about");
  assert.equal(asked.length, 2, "the workspace switcher asks as the Board's move does");

  act(() => asked[0]?.());
  await settle();
  assert.equal(views?.board, true, "Leave goes where the first way out went");

  act(() => down());
  act(() => inboxDoorNow().open());
  await settle();
  assert.equal(inboxNow().open, true);
  assert.equal(asked.length, 2, "nothing is asked once the ask is down");
});

/** The task the doors below go to, listed beside the open one in the open one's workspace. */
const BILLING = row("billing", 2);

/** The window on the Inbox over the open task, as the doors below are pressed from it, or on `away`'s place instead; over none where `bound` says so. */
async function onInbox(
  away: (control: TasksControl) => void = () => inboxDoorNow().open(),
  bound = true,
) {
  const tab = mount(
    {
      shown: true,
      // Note that the window's history stands beside the tab, since a door's step is written through it.
      history: true,
      tasks: {
        ...TWO_WORKSPACES,
        tasks: [row("notes", 4), BILLING],
        ...(bound ? { activeTaskId: "notes" } : undefined),
      },
    },
    {
      [ACT_KIND.TASKS_SELECT]: () => Promise.resolve(true),
      [ACT_KIND.TASKS_CLOSE]: () => Promise.resolve(),
    },
  );

  await settle();
  act(() => away(tab.control()));
  await settle();

  return tab;
}

/** What a press leaves the window on: its address and steps, the task bound and asked for, the place standing, the tab shown, and the section asked into view. */
function windowOf(tab: Awaited<ReturnType<typeof onInbox>>) {
  const control = tab.control();

  return {
    at: tab.at(),
    entries: tab.entries(),
    bound: control.boundFor,
    asked: opensAsked(tab.payloads),
    inbox: inboxNow().open
      ? { chosen: inboxNow().chosen, narrowed: inboxNow().narrowed }
      : undefined,
    agentPage: control.agentView.agentId,
    automations: views?.automations !== undefined,
    board: views?.board,
    person: views?.person.userId,
    admin: adminStanding !== undefined,
    history: control.history.open,
    listed: control.workspace?.id,
    tab: control.mainTabs.tab,
    side: control.sidePanel.open ? control.sidePanel.tab : undefined,
    section:
      control.sectionReveal === undefined
        ? undefined
        : { taskId: control.sectionReveal.taskId, anchor: control.sectionReveal.reveal.anchor },
    pin: control.chosenPin,
  };
}

/** The doors that show a tab of a task, each pressed for the task the doors below go to. */
const TAB_DOORS: [string, (control: TasksControl) => void][] = [
  ["a column tab", (control) => control.onShowColumnTab(BILLING.id, agentTab(AGENT_ID))],
  ["a side panel tab", (control) => control.onShowPanelTab(BILLING.id, PULLS)],
  ["an agent", (control) => control.onShowAgent(BILLING.id, AGENT_ID)],
  [
    "a version's source",
    (control) =>
      control.onShowSource(BILLING.id, { kind: REVISION_SOURCE.AGENT, agentId: AGENT_ID }),
  ],
  [
    "a task's mention",
    (control) => control.onShowMention({ kind: MENTION_KIND.TASK, taskId: BILLING.id }),
  ],
  [
    "a section's mention",
    (control) =>
      control.onShowMention({ kind: MENTION_KIND.SECTION, taskId: BILLING.id, anchor: "rollout" }),
  ],
  [
    "a mention in New task's card",
    (control) => control.newTask.onShowMention({ kind: MENTION_KIND.TASK, taskId: BILLING.id }),
  ],
];

/** The window on the Board, as the Inbox's doors below are pressed from it. */
const FROM_BOARD = () => boardDoor?.open();

/** The doors of the router's places, each pressed from the Inbox over the open task, or from `away`'s place where named. */
const ROUTED_DOORS: [
  string,
  (control: TasksControl) => void,
  ((control: TasksControl) => void)?,
][] = [
  ["Admin", () => adminDoor?.open()],
  ["the Board", () => boardDoor?.open()],
  ["a person's page", (control) => control.onOpenPerson("user-ada", "Ada")],
  [
    "a person's page in another workspace, which it lists",
    (control) => control.onOpenPerson("user-ada", "Ada", ACME.id),
  ],
  ["Automations", () => automationsDoor?.open()],
  ["the Inbox", () => inboxDoorNow().open(), FROM_BOARD],
  [
    "an Inbox item",
    () =>
      inboxDoorNow().openItem({
        taskId: BILLING.id,
        itemAgentId: AGENT_ID,
        itemId: ITEM_ID,
        opened: true,
      }),
    FROM_BOARD,
  ],
  ["a task's Inbox", (control) => control.onShowInbox({ taskId: BILLING.id }), FROM_BOARD],
  [
    "a task's Inbox item",
    (control) => control.onShowInbox({ taskId: BILLING.id, itemId: ITEM_ID }),
    FROM_BOARD,
  ],
  ["the version history, sought to a version", (control) => control.onOpenHistory(BILLING.id, 1)],
  ["the Inbox's close", () => inboxRoute?.onClose()],
];

test.each(ROUTED_DOORS)(
  "%s over a page holding unsaved work asks, Cancel leaves the window as it stood, and Leave arrives as the press does with no ask",
  async (_door, press, away) => askedOver(press, away),
);

test.each(ROUTED_DOORS.filter(([door]) => door.endsWith("close")))(
  "%s with no task bound, over a page holding unsaved work, asks, Cancel leaves the window as it stood, and Leave arrives on Home as the press does with no ask",
  async (_door, press, away) => askedOver(press, away, false),
);

test("Automations pressed over its own page holding unsaved work asks still, and Leave keeps the page standing", async () => {
  const tab = await onInbox(() => automationsDoor?.open());
  const asks: (() => void)[] = [];
  act(() => void tab.control().placeLeave.stand((leave) => asks.push(leave)));
  const stood = windowOf(tab);
  act(() => automationsDoor?.open());
  await settle();
  act(() => asks[0]?.());
  await settle();

  assert.equal(asks.length, 1, "the press asks, as it does over any other page");
  assert.deepEqual(windowOf(tab), stood);
});

test("an Inbox item kept at a page's leave ask holds nothing, so its address landed on later is found as the service says", async () => {
  const tab = await onInbox(FROM_BOARD);
  let down: () => void = () => undefined;
  act(() => {
    down = tab.control().placeLeave.stand((_leave, stay) => stay());
  });
  act(() =>
    inboxDoorNow().openItem({
      taskId: BILLING.id,
      itemAgentId: AGENT_ID,
      itemId: ITEM_ID,
      opened: true,
    }),
  );
  await settle();
  act(() => down());
  tab.arrive(`/personal/inbox/${ITEM_ID}`);
  await settle();

  assert.deepEqual(inboxNow().chosen, { itemId: ITEM_ID, opened: true });
});

test.each<[string, (control: TasksControl) => void]>([
  ["a list's press", (control) => control.onSelect(BILLING.id)],
  [
    "a row gone back to, from the sidebar, ⌘K, or Recent",
    (control) => control.onResume(BILLING.id),
  ],
  ["the tab switcher's task", (control) => control.onRestoreTask(BILLING.id)],
  ["a task named by the Inbox or a chip", (control) => control.onShowTask(BILLING.id)],
  ["Home", (control) => control.onGoHome()],
  ["leaving the task", (control) => control.onLeaveTask()],
  ["an agent's page", (control) => control.agentView.onOpen(AGENT_ID)],
  [
    "a pinned tab",
    (control) => control.onOpenPinnedTab({ task: BILLING.id, tab: PULLS, label: "#1", at: 1 }),
  ],
  ...TAB_DOORS,
])(
  "%s over a page holding unsaved work asks, Cancel leaves the window as it stood, and Leave arrives as the press does with no ask",
  async (_door, press) => askedOver(press),
);

test("the tab switcher's task, moved over an automation holding unsaved work, which its own place then stands in, asks once, Cancel leaves the window as it stood, and Leave arrives as the press does with no ask", async () =>
  askedOver(
    (control) => control.onShowColumnTab(BILLING.id, agentTab(AGENT_ID), true),
    () => automationsDoor?.open(),
  ));

test.each(TAB_DOORS)(
  "%s over an automation holding unsaved work, which the task opens under, asks, Cancel leaves the window as it stood, and Leave arrives as the press does with no ask",
  async (_door, press) => askedOver(press, () => automationsDoor?.open()),
);

/** The workspace doors, each pressed from `away`'s place over Personal's open task, or over no task where `bound` is false. */
const WORKSPACE_DOORS: [
  string,
  (control: TasksControl) => void,
  ((control: TasksControl) => void) | undefined,
  boolean?,
][] = [
  [
    "another workspace chosen, which leaves the open task",
    (control) => control.onChooseWorkspace(ACME.id),
    () => undefined,
  ],
  [
    "another workspace chosen over the Inbox",
    (control) => control.onChooseWorkspace(ACME.id),
    undefined,
  ],
  [
    "another workspace chosen over the Inbox with no task open, which turns it",
    (control) => control.onChooseWorkspace(ACME.id),
    undefined,
    false,
  ],
  [
    "another workspace chosen over an automation with no task open, which turns it",
    (control) => control.onChooseWorkspace(ACME.id),
    () => automationsDoor?.open(EDIT),
    false,
  ],
  [
    "another workspace chosen over the Board with no task open, which turns it",
    (control) => control.onChooseWorkspace(ACME.id),
    FROM_BOARD,
    false,
  ],
];

test.each(WORKSPACE_DOORS)(
  "%s over a page holding unsaved work asks, Cancel leaves the window as it stood, and Leave arrives as the press does with no ask",
  async (_door, press, away, bound) => askedOver(press, away, bound),
);

/** A link to each family of places, opened in the Tasks tab as the window hands it one, each naming the task the doors above go to. */
const ON_BILLING = `${LINK_ORIGIN}/personal/task/${BILLING.id}`;

const LINK_DOORS: [string, string][] = [
  ["a comment thread's link", `${ON_BILLING}?comment=thread-1`],
  ["a section's link", `${ON_BILLING}#rollout`],
  ["a page's link", `${ON_BILLING}/page/page-1`],
  ["an agent's link", `${ON_BILLING}/agent/${AGENT_ID}`],
  ["a message's link", `${ON_BILLING}/agent/${AGENT_ID}/message/msg-7`],
  ["a worker's link", `${ON_BILLING}/agent/${AGENT_ID}/worker/toolu_1`],
  ["a Changes link", `${ON_BILLING}/agent/${AGENT_ID}/changes`],
  ["a review thread's link", `${ON_BILLING}/agent/${AGENT_ID}/changes/files/thread/PRRT_1`],
  ["a task's link", ON_BILLING],
  ["a version's link", `${ON_BILLING}/version/1`],
  ["Home's link in another workspace", `${LINK_ORIGIN}/acme`],
  ["the Board's link in another workspace", `${LINK_ORIGIN}/acme/tasks`],
  ["a person's link in another workspace", `${LINK_ORIGIN}/acme/person/user-ada`],
  ["the Automations link in another workspace", `${LINK_ORIGIN}/acme/automations`],
  ["an automation's link in another workspace", `${LINK_ORIGIN}/acme/automation/a1`],
  ["the Inbox's link in another workspace", `${LINK_ORIGIN}/acme/inbox`],
  ["an Inbox item's link under its task", `${ON_BILLING}/inbox/${ITEM_ID}`],
];

test.each(LINK_DOORS)(
  "%s over a page holding unsaved work asks, Cancel leaves the window as it stood, and Leave arrives as the link does with no ask",
  async (_door, href) => askedOver((control) => control.onOpenLink(linkAt(href)), FROM_BOARD),
);

test("a link to a task number the service finds none for, over an automation holding unsaved work, keeps the page's ask once Leave leaves it standing", async () => {
  const tab = mount(
    {
      shown: true,
      history: true,
      tasks: { ...TWO_WORKSPACES, tasks: [row("notes", 4), BILLING], activeTaskId: "notes" },
    },
    {
      [ACT_KIND.TASKS_FIND]: () => Promise.resolve({ failure: TASK_CALL_FAILURE.UNANSWERED }),
      [ACT_KIND.TASKS_SELECT]: () => Promise.resolve(false),
    },
  );

  await settle();
  act(() => automationsDoor?.open(EDIT));
  await settle();
  const asks: (() => void)[] = [];
  act(() => void tab.control().placeLeave.stand((leave) => asks.push(leave)));
  act(() => tab.control().onOpenLink(linkAt(`${LINK_ORIGIN}/personal/task/99`)));
  await settle();
  act(() => asks[0]?.());
  await settle();
  const stays = views?.automations !== undefined;
  act(() => boardDoor?.open());
  await settle();

  assert.equal(stays, true, "the automation still stands, its work unsaved");
  assert.equal(asks.length, 2, "leaving it later still asks");
});

test("a task pressed on the Board leaves the Board for its task's own place", async () => {
  const tab = await onInbox(FROM_BOARD);
  act(() => tab.control().onSelect(BILLING.id));
  await settle();

  assert.equal(views?.board, false);
  assert.equal(tab.at(), `/personal/task/${BILLING.id}`);
});

test.each<[string, (control: TasksControl) => void, string]>([
  ["the Board", FROM_BOARD, "/personal/tasks"],
  [
    "a person's page",
    (control) => control.onOpenPerson("user-ada", "Ada"),
    "/personal/person/user-ada",
  ],
])(
  "a task pressed on %s that the host refuses to open stands that page again",
  async (_page, away, at) => {
    const tab = mount(
      {
        shown: true,
        history: true,
        tasks: { ...TWO_WORKSPACES, tasks: [row("notes", 4), BILLING], activeTaskId: "notes" },
      },
      { [ACT_KIND.TASKS_SELECT]: () => Promise.resolve(false) },
    );

    await settle();
    act(() => away(tab.control()));
    await settle();
    act(() => tab.control().onSelect(BILLING.id));
    await settle();

    assert.equal(tab.at(), at);
  },
);

test("a section's mention over a page holding unsaved work asks the section into view on its task once Leave is pressed", async () => {
  const tab = await onInbox();
  const asks: (() => void)[] = [];
  act(() => void tab.control().placeLeave.stand((leave) => asks.push(leave)));
  await settle();
  act(() =>
    tab
      .control()
      .onShowMention({ kind: MENTION_KIND.SECTION, taskId: BILLING.id, anchor: "rollout" }),
  );
  await settle();
  const asked = windowOf(tab).section;
  act(() => asks[0]?.());
  await settle();

  assert.equal(asked, undefined, "nothing is asked into view while the leave is asked");
  assert.deepEqual(windowOf(tab).section, { taskId: BILLING.id, anchor: "rollout" });
});

/** A press made with no ask standing over `away`'s place, and again with one standing, kept with Cancel and let go with Leave. */
async function askedOver(
  press: (control: TasksControl) => void,
  away?: (control: TasksControl) => void,
  bound?: boolean,
) {
  const unasked = await onInbox(away, bound);
  act(() => press(unasked.control()));
  await settle();
  const arrived = windowOf(unasked);
  closeWindow();
  // Note that the second window starts as the first did, with nothing the first chose kept for it.
  window.localStorage.clear();

  const tab = await onInbox(away, bound);
  const asks: { readonly leave: () => void; readonly stay: () => void }[] = [];
  act(() => void tab.control().placeLeave.stand((leave, stay) => asks.push({ leave, stay })));
  await settle();
  const stood = windowOf(tab);
  act(() => press(tab.control()));
  await settle();
  act(() => asks[0]?.stay());
  await settle();
  const kept = windowOf(tab);
  act(() => press(tab.control()));
  await settle();
  act(() => asks[1]?.leave());
  await settle();

  assert.equal(asks.length, 2, "each press asks once");
  assert.deepEqual(kept, stood, "Cancel changes nothing");
  assert.notDeepEqual(arrived, stood, "the press moves the window");
  assert.deepEqual(windowOf(tab), arrived);
}

test("the Board stands in the plan's place over the Inbox, which it puts away", () => {
  mount({ shown: true, tasks: { ...listRead([listed()]), workspaces: [ACME] } });
  act(() => inboxDoorNow().open());
  act(() => boardDoor?.open());

  assert.equal(views?.board, true);
  assert.equal(inboxNow().open, false);
});

test("Home from an open plan leaves it, and from Home only puts the page in its place away, asking the host nothing", async () => {
  const tab = mount(
    { shown: true, tasks: { ...OPEN, tasks: [listed()] } },
    { [ACT_KIND.TASKS_CLOSE]: () => Promise.resolve() },
  );

  act(() => tab.control().onGoHome());
  await vi.waitFor(() => assert.equal(tab.told.at(-1), ACT_KIND.TASKS_CLOSE));
  assert.equal(tab.control().boundFor, undefined);

  const home = mount({ shown: true, tasks: listRead([]) });
  act(() => inboxDoorNow().open());
  const toldBefore = home.told.length;
  act(() => home.control().onGoHome());
  await settle();
  assert.equal(inboxNow().open, false);
  assert.equal(home.control().page, TASKS_PAGE.HOME);
  assert.deepEqual(home.told.slice(toldBefore), [], "the host is asked nothing");
});

/** A pin's payload, read back as the act's own schema admits it. */
const readTaskPin = Schema.decodeUnknownOption(
  Schema.Struct({ taskId: Schema.String, pinned: Schema.Boolean }),
);

test("a Plan tab an earlier version pinned to the sidebar becomes the task's own pin once the list names the task, and leaves this Mac's pins once that pin landed; a task already pinned only lets the tab's pin go, and a refused pin keeps the tab's for the next launch", async () => {
  const pin = (task: string, at: number) => ({ task, tab: "plan", label: "Plan", at });

  const kept = () =>
    window.localStorage.setItem(
      "app.sidePanel",
      JSON.stringify({
        open: true,
        tabs: ["plan"],
        width: 320,
        pins: [pin(TASK.id, 1), pin(OTHER_TASK_ID, 2)],
      }),
    );

  const pinnedAlready = { ...listed(), id: OTHER_TASK_ID, pinnedAt: 5 };

  const asked = (tab: ReturnType<typeof mount>) =>
    tab.payloads
      .filter((each) => each.kind === ACT_KIND.TASKS_PIN)
      .map((each) => Option.getOrUndefined(readTaskPin(each.payload)));

  kept();

  const landed = mount(
    { shown: true, tasks: listRead([listed(), pinnedAlready]) },
    { [ACT_KIND.TASKS_PIN]: () => Promise.resolve(true) },
  );

  await act(async () => undefined);
  assert.deepEqual(asked(landed), [{ taskId: TASK.id, pinned: true }]);
  assert.deepEqual(landed.control().sidePanel.pins, [], "neither tab stays pinned on this Mac");
  closeWindow();

  kept();

  const refused = mount(
    { shown: true, tasks: listRead([listed(), pinnedAlready]) },
    { [ACT_KIND.TASKS_PIN]: () => Promise.resolve(false) },
  );

  await act(async () => undefined);
  // The list read again asks no second time: the tab's pin waits for the next launch.
  refused.stand({ tasks: listRead([{ ...listed(), updatedAt: 9 }, pinnedAlready]) });
  await act(async () => undefined);
  assert.deepEqual(asked(refused), [{ taskId: TASK.id, pinned: true }]);
  assert.deepEqual(
    refused.control().sidePanel.pins.map((pin) => pin.task),
    [TASK.id],
    "the refused task's tab stays pinned, the pinned task's goes",
  );
});

/** A start's agent, read back where it names one. */
const readAgentNamed = Schema.decodeUnknownOption(
  Schema.Struct({
    planning: Schema.optionalKey(Schema.Boolean),
    agent: Schema.optionalKey(
      Schema.Struct({
        idempotencyKey: Schema.String,
        prompt: Schema.optionalKey(Schema.String),
        blank: Schema.optionalKey(Schema.Boolean),
        model: Schema.optionalKey(Schema.String),
        effort: Schema.optionalKey(Schema.String),
      }),
    ),
  }),
);

/** The task New task's Agent mode starts, as the host opens it once started. */
const AGENT_TASK: WrittenTasksView = { ...OPEN, activeTaskId: OTHER_TASK_ID };

/** The descriptions the host holds once Agent mode's task started: the started task's beside the open one's. */
const AGENT_DESCRIPTIONS: AppHeldTasks = {
  ...HELD_DESCRIPTIONS,
  [OTHER_TASK_ID]: {
    rows: { task: { ...TASK, id: OTHER_TASK_ID, name: "Untitled", repository: "acme/web" } },
  },
};

/** The key New task's card minted for its agent's start. */
const AGENT_KEY = "5b7e2c1a-9d4f-4a3b-8e6c-2f1d0a9b8c7e";

/** Agent mode's start pressed with the words and the chip's model, answering why the card holds it, then the task standing open. */
async function startAgentTask(tab: ReturnType<typeof mount>) {
  const choice = { model: "anthropic/claude-opus-5.5", effort: "high" };
  const prompt = "Make the sidebar keep its folds.";
  act(() => tab.control().newTask.onOpen());
  let note: Failure | undefined = { reason: FAILURE_REASON.OTHER, text: "unanswered" };
  await act(async () => {
    note = await tab.control().newTask.start("", "acme/web", undefined, {
      handed: { idempotencyKey: AGENT_KEY, prompt, attachments: [], choice, disabledServers: [] },
    });
  });
  tab.stand({ tasks: AGENT_TASK });
  await settle();

  const starts = tab.payloads
    .filter(({ kind }) => kind === ACT_KIND.TASKS_START)
    .map(({ payload }) => Option.getOrUndefined(readAgentNamed(payload)));

  return { choice, prompt, note, starts };
}

test("New sub-task on the open task the list has not read opens New task as a sub-task of that task", async () => {
  const tab = mount({ shown: true, tasks: OPEN });
  await settle();

  act(() => tab.control().newTask.onOpenRelated(TASK.id, TASK_CREATE_RELATION_KIND.SUB_TASK_OF));

  assert.equal(tab.newTaskShown().open, true);
  const relation = tab.newTaskShown().preset?.relation;
  assert.equal(relation?.kind, "sub-task-of");
  assert.equal(relation?.task.id, TASK.id);
  assert.equal(relation?.task.workspaceId, "workspace-personal");
});

test("New task's Agent mode sends one start carrying the agent, its words and model, and opens the task on the agent it started", async () => {
  const started = { ...RUNNING_AGENT, taskId: OTHER_TASK_ID };

  const tab = mount(
    { shown: true, tasks: withAgents([started]), descriptions: AGENT_DESCRIPTIONS },
    {
      [ACT_KIND.TASKS_START]: () =>
        Promise.resolve({ taskId: OTHER_TASK_ID, agentStart: { agent: started } }),
    },
  );

  const { choice, prompt, note, starts } = await startAgentTask(tab);

  assert.equal(note, undefined);
  assert.equal(tab.newTaskShown().open, false, "the dialog closes");
  assert.equal(starts.length, 1);
  const { idempotencyKey, ...agent } = starts[0]?.agent ?? { idempotencyKey: "" };
  assert.equal(starts[0]?.planning, false);
  assert.deepEqual(
    agent,
    { prompt, ...choice },
    "the agent carries the words and the chip's model",
  );
  assert.equal(idempotencyKey, AGENT_KEY, "the agent carries the card's key");
  assert.deepEqual(
    tab.payloads.filter(({ kind }) => kind === ACT_KIND.AGENTS_START),
    [],
    "no second call starts the agent",
  );
  assert.equal(tab.control().agents.draft, undefined, "no draft stands in its place");
  assert.deepEqual(tab.control().mainTabs.tab, agentTab(AGENT_ID), "the task opens on its tab");
});

test("New task's Talk starts the task's agent blank on the chip's model, opens the task on it, and calls the agent it started", async () => {
  const started = { ...RUNNING_AGENT, taskId: OTHER_TASK_ID };

  const tab = mount(
    { shown: true, tasks: withAgents([started]), descriptions: AGENT_DESCRIPTIONS },
    {
      [ACT_KIND.TASKS_START]: () =>
        Promise.resolve({ taskId: OTHER_TASK_ID, agentStart: { agent: started } }),
    },
  );

  const choice = { model: "anthropic/claude-opus-5.5", effort: "high" };
  const called: unknown[] = [];
  act(() => tab.control().newTask.onOpen());
  await act(async () => {
    await tab.control().newTask.start("", "acme/web", undefined, {
      handed: {
        idempotencyKey: AGENT_KEY,
        prompt: "",
        attachments: [],
        choice,
        disabledServers: [],
        talk: (into) => called.push(into),
      },
    });
  });
  tab.stand({ tasks: AGENT_TASK });
  await settle();

  const starts = tab.payloads
    .filter(({ kind }) => kind === ACT_KIND.TASKS_START)
    .map(({ payload }) => Option.getOrUndefined(readAgentNamed(payload)));

  assert.deepEqual(starts[0]?.agent, { idempotencyKey: AGENT_KEY, blank: true, ...choice });
  assert.deepEqual(tab.control().mainTabs.tab, agentTab(AGENT_ID), "the task opens on its tab");
  assert.deepEqual(called, [{ agentId: AGENT_ID, taskId: OTHER_TASK_ID }]);
});

test("archiving a task's last agent takes its tab at once, and a refused archive brings it back", async () => {
  const archived = Promise.withResolvers<PortActResult<typeof ACT_KIND.AGENTS_ARCHIVE>>();

  const tab = mount(
    { shown: true, tasks: withAgents([RUNNING_AGENT]) },
    {
      [ACT_KIND.AGENTS_ARCHIVE]: () => archived.promise,
    },
  );

  await settle();
  act(() => tab.control().mainTabs.onChoose(agentTab(AGENT_ID)));
  assert.deepEqual(tab.control().mainTabs.tab, agentTab(AGENT_ID));

  // The host draws the archive on the list as it is asked, and takes it back as the service refuses it.
  await act(async () => {
    void tab.control().agents.onArchive(AGENT_ID, true);
  });
  tab.stand({ tasks: withAgents([{ ...RUNNING_AGENT, archivedAt: 5 }]) });
  await settle();
  assert.ok(
    !tab
      .control()
      .mainTabs.tabs.some(
        (each) => !Predicate.isString(each) && each.kind === STRIP_TAB_KIND.AGENT,
      ),
    "the agent leaves at once",
  );

  tab.stand({ tasks: withAgents([RUNNING_AGENT]) });
  await act(async () => archived.resolve({ failure: AGENT_CALL_FAILURE.NOT_FOUND }));
  await settle();
  assert.deepEqual(tab.control().mainTabs.tab, agentTab(AGENT_ID));
});

test("an archived agent opens in a tab of its task's column, which stays once it is brought back and closes as it is archived again", async () => {
  const archived = { ...RUNNING_AGENT, archivedAt: 5 };
  const tab = mount({ shown: true, tasks: withAgents([archived]) });
  await settle();

  const agentTabs = () =>
    tab
      .control()
      .mainTabs.tabs.filter(
        (each) => !Predicate.isString(each) && each.kind === STRIP_TAB_KIND.AGENT,
      );

  assert.deepEqual(agentTabs(), [], "an archived agent's tab stands only once opened");

  act(() => tab.control().onShowAgent(TASK.id, AGENT_ID));
  assert.equal(tab.control().agentView.agentId, undefined, "no page of its own stands");
  assert.deepEqual(tab.control().mainTabs.tab, agentTab(AGENT_ID));

  tab.stand({ tasks: withAgents([RUNNING_AGENT]) });
  await settle();
  assert.deepEqual(tab.control().mainTabs.tab, agentTab(AGENT_ID), "brought back, its tab stays");

  tab.stand({ tasks: withAgents([{ ...RUNNING_AGENT, archivedAt: 6 }]) });
  await settle();
  assert.deepEqual(agentTabs(), [], "archived again, its tab closes");
});

test("a task started, with an agent or without, leaves a hidden side panel hidden", async () => {
  const started = { ...RUNNING_AGENT, taskId: OTHER_TASK_ID };

  const tab = mount(
    { shown: true, tasks: withAgents([started]), descriptions: AGENT_DESCRIPTIONS },
    {
      [ACT_KIND.TASKS_START]: () =>
        Promise.resolve({ taskId: OTHER_TASK_ID, agentStart: { agent: started } }),
    },
  );

  act(() => tab.control().sidePanel.onSetOpen(false));
  assert.equal(tab.control().sidePanel.open, false);

  await act(async () => {
    await tab.control().newTask.start("Dark mode", null, undefined);
  });
  assert.equal(tab.control().sidePanel.open, false, "a bare task opens no plan beside it");

  await startAgentTask(tab);
  assert.deepEqual(tab.control().mainTabs.tab, agentTab(AGENT_ID));
  assert.equal(tab.control().sidePanel.open, false, "the plan does not open beside the agent");
});

test("New task's agent opens alone, no plan beside it, and the task left opens again with its panel as it was left", async () => {
  const started = { ...RUNNING_AGENT, taskId: OTHER_TASK_ID };

  const tab = mount(
    { shown: true, tasks: withAgents([started]), descriptions: AGENT_DESCRIPTIONS },
    {
      [ACT_KIND.TASKS_START]: () =>
        Promise.resolve({ taskId: OTHER_TASK_ID, agentStart: { agent: started } }),
    },
  );

  act(() => tab.control().sidePanel.onOpenFile(FILE_REF));
  assert.deepEqual(panelOf(tab), { open: true, tab: FILE });

  await startAgentTask(tab);
  assert.deepEqual(tab.control().mainTabs.tab, agentTab(AGENT_ID));
  assert.equal(tab.control().sidePanel.open, false, "the plan does not open beside the agent");

  tab.stand({ tasks: OPEN });
  await settle();
  assert.deepEqual(panelOf(tab), { open: true, tab: FILE }, "the task left opens on its tab again");
});

test("New task's agent stands on its task before the task's agents or its transcript are read", async () => {
  const started = { ...RUNNING_AGENT, taskId: OTHER_TASK_ID };

  const tab = mount(
    { shown: true, tasks: OPEN, descriptions: AGENT_DESCRIPTIONS },
    {
      [ACT_KIND.TASKS_START]: () =>
        Promise.resolve({ taskId: OTHER_TASK_ID, agentStart: { agent: started } }),
    },
  );

  await startAgentTask(tab);

  const agents = tab.control().agents;
  assert.deepEqual(agents.agentIds, [AGENT_ID], "the agent stands as the task's list");
  assert.deepEqual(tab.control().mainTabs.tab, agentTab(AGENT_ID), "the task opens on its tab");
});

test("New task's agent start opens its page at once, before the service answers, which opens the agent's own tab in its place", async () => {
  const started = { ...RUNNING_AGENT, taskId: OTHER_TASK_ID };
  const answers: Array<(answer: PortActResult<typeof ACT_KIND.TASKS_START>) => void> = [];

  const tab = mount(
    { shown: true, tasks: withAgents([started]), descriptions: AGENT_DESCRIPTIONS },
    {
      [ACT_KIND.TASKS_START]: () => new Promise((resolve) => answers.push(resolve)),
    },
  );

  const prompt = "Make the sidebar keep its folds.";
  const choice = { model: "anthropic/claude-opus-5.5", effort: "high" };
  act(() => tab.control().newTask.onOpen());
  let note: Promise<Failure | undefined> = Promise.resolve(undefined);
  act(() => {
    note = tab.control().newTask.start("", "acme/web", undefined, {
      handed: {
        idempotencyKey: AGENT_KEY,
        prompt,
        attachments: [],
        choice,
        disabledServers: [],
      },
    });
  });

  assert.equal(tab.newTaskShown().open, false, "the dialog closes as Start is pressed");
  assert.equal(tab.newTaskShown().starting, true, "the page stands at once");

  await act(async () => {
    await vi.waitFor(() => assert.ok(answers.length > 0));
    answers[0]?.({ taskId: OTHER_TASK_ID, agentStart: { agent: started } });
    await note;
  });
  tab.stand({ tasks: AGENT_TASK });
  await settle();
  assert.equal(tab.newTaskShown().starting, false, "the task's own page takes its place");
  assert.deepEqual(tab.control().mainTabs.tab, agentTab(AGENT_ID));
});

test("what the developer opened while New task's agent start was out, a page and New task again, still stands as the start lands", async () => {
  const started = { ...RUNNING_AGENT, taskId: OTHER_TASK_ID };
  const answers: Array<(answer: PortActResult<typeof ACT_KIND.TASKS_START>) => void> = [];

  const tab = mount(
    { shown: true, tasks: { ...OPEN, workspaces: [ACME] } },
    { [ACT_KIND.TASKS_START]: () => new Promise((resolve) => answers.push(resolve)) },
  );

  act(() => tab.control().newTask.onOpen());
  let note: Promise<Failure | undefined> = Promise.resolve(undefined);
  act(() => {
    note = tab.control().newTask.start("", "acme/web", undefined, {
      handed: {
        idempotencyKey: AGENT_KEY,
        prompt: "Fix it.",
        attachments: [],
        choice: undefined,
        disabledServers: [],
      },
    });
  });
  act(() => automationsDoor?.open());
  act(() => tab.control().newTask.onOpen());

  await act(async () => {
    await vi.waitFor(() => assert.ok(answers.length > 0));
    answers[0]?.({ taskId: OTHER_TASK_ID, agentStart: { agent: started } });
    await note;
  });
  assert.equal(views?.automations !== undefined, true, "the page stands");
  assert.equal(tab.newTaskShown().open, true, "New task stands");
  assert.equal(tab.newTaskShown().starting, false);
});

test("New task's agent start refused after its page opened opens the card again on the repository, model, and press it held, saying why, over the version history it was asked from", async () => {
  const answers: Array<(answer: PortActResult<typeof ACT_KIND.TASKS_START>) => void> = [];

  const tab = mount(
    { shown: true, tasks: OPEN },
    {
      [ACT_KIND.TASKS_START]: () => new Promise((resolve) => answers.push(resolve)),
      [ACT_KIND.TASKS_SELECT]: () => Promise.resolve(true),
    },
  );

  act(() =>
    tab.control().onOpenLink({
      workspace: "acme",
      place: { kind: LINK_DESTINATION.VERSION, taskId: TASK.id, revision: 3 },
    }),
  );
  assert.equal(tab.control().history.open, true);

  const handed = {
    idempotencyKey: AGENT_KEY,
    prompt: "Make the sidebar keep its folds.",
    attachments: [],
    choice: undefined,
    disabledServers: [],
  };

  const card = {
    repository: "acme/web",
    choice: { model: "anthropic/claude-opus-5.5", effort: "high" },
    press: {
      key: AGENT_KEY,
      ask: { repository: "acme/web", workspaceId: undefined, relations: [], agent: handed },
    },
    relations: [],
    words: handed.prompt,
  };

  act(() => tab.control().newTask.onOpen());
  let note: Promise<Failure | undefined> = Promise.resolve(undefined);
  act(() => {
    note = tab.control().newTask.start("", "acme/web", undefined, { handed, card });
  });
  assert.equal(tab.newTaskShown().open, false);

  let refused: Failure | undefined;
  await act(async () => {
    await vi.waitFor(() => assert.ok(answers.length > 0));
    answers[0]?.({ failure: TASK_CALL_FAILURE.REPOSITORY_NOT_REACHABLE });
    refused = await note;
  });
  assert.ok(refused !== undefined);
  assert.equal(tab.newTaskShown().starting, false, "the page gives way");
  assert.equal(tab.newTaskShown().open, true, "the card opens again");
  assert.deepEqual(tab.newTaskShown().preset?.refused, { card, note: refused });
  assert.equal(tab.control().history.open, true, "the version history stands behind it again");
});

test("Create with an agent opens New task's card for an automation's agent over the Automations page, and a start refused after it closed opens the same card again, the page behind it", async () => {
  const answers: Array<(answer: PortActResult<typeof ACT_KIND.TASKS_START>) => void> = [];

  const tab = mount(
    { shown: true, tasks: { ...OPEN, workspaces: [ACME] } },
    { [ACT_KIND.TASKS_START]: () => new Promise((resolve) => answers.push(resolve)) },
  );

  act(() => automationsDoor?.open());
  act(() => tab.control().newTask.onOpenForAutomation());
  assert.equal(tab.newTaskShown().open, true);
  assert.deepEqual(tab.newTaskShown().preset, { purpose: NEW_TASK_PURPOSE.AUTOMATION });
  assert.equal(views?.automations !== undefined, true, "the page stands behind the card");

  const handed = {
    idempotencyKey: AGENT_KEY,
    prompt: "# Create an automation",
    attachments: [],
    choice: undefined,
    disabledServers: [],
  };

  const card = {
    purpose: NEW_TASK_PURPOSE.AUTOMATION,
    repository: "acme/web",
    choice: undefined,
    press: {
      key: AGENT_KEY,
      ask: { repository: "acme/web", workspaceId: undefined, relations: [], agent: handed },
    },
    relations: [],
    words: handed.prompt,
  };

  let note: Promise<Failure | undefined> = Promise.resolve(undefined);
  act(() => {
    note = tab.control().newTask.start("", "acme/web", undefined, { handed, card });
  });
  assert.equal(tab.newTaskShown().open, false);
  await act(async () => {
    await vi.waitFor(() => assert.ok(answers.length > 0));
    answers[0]?.({ failure: TASK_CALL_FAILURE.REPOSITORY_NOT_REACHABLE });
    await note;
  });
  assert.equal(tab.newTaskShown().open, true, "the card opens again");
  assert.equal(
    tab.newTaskShown().preset?.purpose,
    NEW_TASK_PURPOSE.AUTOMATION,
    "for an automation's agent",
  );
  assert.equal(views?.automations !== undefined, true, "the page stands behind it again");
});

test("an agent refused as New task's Agent mode started its task opens the task on a draft holding the words, model, and why, whose Retry starts the agent on that task under the start's key", async () => {
  const started = { ...RUNNING_AGENT, taskId: OTHER_TASK_ID };

  const tab = mount(
    { shown: true, tasks: OPEN, descriptions: AGENT_DESCRIPTIONS },
    {
      [ACT_KIND.TASKS_START]: () =>
        Promise.resolve({
          taskId: OTHER_TASK_ID,
          agentStart: { failure: AGENT_CALL_FAILURE.UNANSWERED },
        }),
      // The host answers a Start once the list carries the agent its own Start made.
      [ACT_KIND.AGENTS_START]: () => {
        tab.stand({
          tasks: {
            ...AGENT_TASK,
            tasks: [{ ...listed(), id: OTHER_TASK_ID }],
            taskAgents: [listedAgent(started)],
            listed: true,
          },
        });

        return Promise.resolve({ agent: started });
      },
    },
  );

  const { choice, prompt, note, starts } = await startAgentTask(tab);
  const draft = tab.control().agents.draft;

  assert.equal(note, undefined, "the task started, so the card says nothing");
  assert.equal(tab.newTaskShown().open, false, "the dialog closes");
  assert.ok(draft, "the new task holds a draft agent");
  assert.deepEqual(
    { prompt: draft.prompt, choice: draft.choice },
    { prompt, choice },
    "the draft holds the words and the model",
  );
  assert.match(draft.refused?.text ?? "", /could not be started/u);
  assert.deepEqual(
    draft.refused?.cause,
    { failure: AGENT_CALL_FAILURE.UNANSWERED },
    "and the answer that refused it, which the draft's tab reports in its place",
  );
  assert.deepEqual(tab.control().mainTabs.tab, draftTab(draft.id), "the task opens on its tab");
  assert.equal(draft.id, AGENT_KEY, "the draft holds the start's key");
  assert.deepEqual(
    tab.payloads.filter(({ kind }) => kind === ACT_KIND.AGENTS_START),
    [],
    "nothing is sent again by itself",
  );

  // The draft tab's Retry sends what the draft holds.
  await act(async () => {
    await tab.control().agents.startPrompt(draft.id, draft.prompt, draft.choice, draft.attachments);
  });
  await settle();
  const retries = tab.payloads.filter(({ kind }) => kind === ACT_KIND.AGENTS_START);
  assert.equal(retries.length, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(retries[0]?.payload)), {
    taskId: OTHER_TASK_ID,
    idempotencyKey: draft.id,
    prompt,
    ...choice,
  });
  assert.equal(starts.length, 1, "the task's start is never sent again");
  assert.deepEqual(tab.control().mainTabs.tab, agentTab(AGENT_ID));
});

/** The payload of every act of `kind` the tab asked, in order. */
function payloadsOf(tab: ReturnType<typeof mount>, kind: PortActKind): unknown[] {
  return tab.payloads.filter((asked) => asked.kind === kind).map((asked) => asked.payload);
}

/** Opens a new agent's draft on the open task as the column's "+" does, and answers it. */
function openDraft(tab: ReturnType<typeof mount>) {
  act(() => {
    const control = tab.control();
    control.mainTabs.onChoose(draftTab(control.agents.onNewDraft()));
  });

  return tab.control().agents.draft ?? assert.fail("no draft opened");
}

test("a task with no agent opens no draft while its column is out of view, and opens one once it is shown", async () => {
  const tab = mount({ shown: false, tasks: withAgents([]) });
  await settle();
  assert.equal(tab.control().agents.draft, undefined, "nothing opens out of view");
  assert.equal(tab.control().mainTabs.tab, undefined);

  tab.stand({ shown: true });
  await settle();
  const draft = tab.control().agents.draft;
  assert.ok(draft, "a draft opens once the column is shown");
  assert.deepEqual(tab.control().mainTabs.tab, draftTab(draft.id));
});

test("a task with no agent opens on a new agent's draft, which closes once left holding nothing, while one holding words stays", async () => {
  const tab = mount({ shown: true, tasks: withAgents([]) });
  await settle();
  const column = () => tab.control().mainTabs;
  const empty = tab.control().agents.draft;
  assert.ok(empty, "a draft opens by itself");
  assert.deepEqual(column().tabs, [MAIN_TAB.OVERVIEW, draftTab(empty.id)]);
  assert.deepEqual(column().tab, draftTab(empty.id));
  act(() => column().onChoose(MAIN_TAB.OVERVIEW));
  await settle();
  assert.equal(tab.control().agents.draft, undefined, "the empty draft left is let go");
  assert.deepEqual(column().tabs, [MAIN_TAB.OVERVIEW]);

  // Left for another task on its draft, the task opens on a new agent's draft again on coming back, as it was left.
  openDraft(tab);
  tab.stand({ tasks: { ...OPEN, activeTaskId: OTHER_TASK_ID } });
  await settle();
  tab.stand({ tasks: withAgents([]) });
  await settle();
  const back = tab.control().agents.draft;
  assert.ok(back, "coming back, a draft stands");
  assert.deepEqual(column().tab, draftTab(back.id), "the task opens on it, not on its details");
  assert.deepEqual(column().tabs, [MAIN_TAB.OVERVIEW, draftTab(back.id)], "one draft alone");

  // And one left for another place, as Settings hides the tasks, from the details it was opened over.
  act(() => column().onChoose(MAIN_TAB.OVERVIEW));
  await settle();
  const left = openDraft(tab);
  tab.stand({ shown: false });
  await settle();
  tab.stand({ shown: true });
  await settle();
  const fresh = tab.control().agents.draft;
  assert.ok(fresh !== undefined && fresh.id !== left.id, "the draft left for Settings is let go");
  assert.deepEqual(column().tabs, [MAIN_TAB.OVERVIEW, draftTab(fresh.id)], "and a new one stands");

  const written = openDraft(tab);
  act(() => tab.control().agents.onDraftHeld((now) => ({ ...now, text: "Fix login." })));
  act(() => column().onChoose(MAIN_TAB.OVERVIEW));
  await settle();
  assert.deepEqual(column().tabs, [MAIN_TAB.OVERVIEW, draftTab(written.id)], "words keep it");
  assert.deepEqual(payloadsOf(tab, ACT_KIND.AGENTS_START), [], "nothing is started");
});

test("closing a draft holding words lets it go at once, and its toast's Undo opens its tab again with the same words, files, and chips", async () => {
  const tab = mount({ shown: true, tasks: withAgents([]) });
  await settle();
  const draft = openDraft(tab);
  const prompt = "Rename the invite email's subject.";
  const notes = { name: "notes.md", mediaType: "text/plain", data: "IyBOb3Rlcw==" } as const;
  const choice = { model: "openai/gpt-6.1-sol", effort: "xhigh" } as const;
  act(() => tab.control().agents.onDraftChange({ choice }));
  act(() =>
    tab
      .control()
      .agents.onDraftHeld((now) => ({ text: prompt, attachments: [...now.attachments, notes] })),
  );

  act(() => {
    tab.control().mainTabs.onClose(draftTab(draft.id));
    tab.control().agents.onDiscardDraft(draft.id);
  });
  await settle();
  assert.notEqual(tab.control().agents.draft?.id, draft.id, "the draft closed is let go at once");
  assert.equal(newestToastSays(), "Draft closedUndo");

  act(() => _undoButton().click());
  await settle();
  assert.deepEqual(tab.control().agents.draft, {
    id: draft.id,
    prompt,
    attachments: [notes],
    choice,
  });
  assert.deepEqual(tab.control().mainTabs.tab, draftTab(draft.id), "and its tab is shown again");
  assert.deepEqual(payloadsOf(tab, ACT_KIND.AGENTS_START), [], "nothing is started");
});

test("a draft closed with words whose place a fork has taken since is laid into that fork by Undo, the fork kept", async () => {
  const tab = mount({ shown: true, tasks: withAgents([]) });
  await settle();
  const closed = openDraft(tab);
  act(() => tab.control().agents.onDraftHeld((now) => ({ ...now, text: "Fix login." })));
  act(() => {
    tab.control().mainTabs.onClose(draftTab(closed.id));
    tab.control().agents.onDiscardDraft(closed.id);
  });
  await settle();
  const fork = { agentId: AGENT_ID, opening: "Ship the invite email." };
  act(() => {
    tab.control().agents.onForkDraft(fork);
  });
  act(() => tab.control().agents.onDraftHeld((now) => ({ ...now, text: "Keep its tests." })));

  act(() => _undoButton().click());
  await settle();
  const draft = tab.control().agents.draft;
  assert.equal(draft?.prompt, "Keep its tests.\n\nFix login.");
  assert.deepEqual(draft?.fork, fork, "the fork written since is kept");
  assert.deepEqual(tab.control().mainTabs.tab, draftTab(draft?.id), "and its tab is shown");
});

test("a closed draft's Undo is withdrawn as its task is left", async () => {
  const tab = mount({ shown: true, tasks: withAgents([]) });
  await settle();
  const closed = openDraft(tab);
  act(() => tab.control().agents.onDraftHeld((now) => ({ ...now, text: "Fix login." })));
  act(() => tab.control().agents.onDiscardDraft(closed.id));
  await settle();
  assert.equal(newestToastSays(), "Draft closedUndo");

  tab.stand({ tasks: { ...OPEN, activeTaskId: OTHER_TASK_ID } });
  await settle();
  assert.notEqual(newestToastSays(), "Draft closedUndo");
});

test("a task opened is timed from the press to its document drawn ready, and one refused is timed by no span", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(2_000_000);
  const spans: PanelSpan[] = [];
  const uninstall = installPanelSpanRecorder((span) => spans.push(span));
  let opens = true;

  const tab = mount(
    {
      shown: true,
      tasks: { ...OPEN, activeTaskId: OTHER_TASK_ID },
      descriptions: {
        ...HELD_DESCRIPTIONS,
        [OTHER_TASK_ID]: { rows: { task: { ...TASK, id: OTHER_TASK_ID } } },
      },
    },
    { [ACT_KIND.TASKS_SELECT]: () => Promise.resolve(opens) },
  );

  await settle();

  act(() => tab.control().onSelect(TASK.id));
  vi.setSystemTime(2_000_650);
  tab.stand({ tasks: OPEN });

  // The task open already is no wait; another refused is no span.
  act(() => tab.control().onSelect(TASK.id));
  opens = false;
  act(() => tab.control().onSelect(OTHER_TASK_ID));
  await act(async () => undefined);
  tab.stand({ tasks: { ...OPEN, activeTaskId: OTHER_TASK_ID } });
  uninstall();
  vi.useRealTimers();

  assert.deepEqual(
    spans.map((span) => ({
      name: span.name,
      waited: span.endedAt - span.startedAt,
      attributes: span.attributes(),
    })),
    [
      {
        name: PANEL_SPAN.TASK_OPEN,
        waited: 650,
        attributes: { [PANEL_SPAN_ATTRIBUTE.DESCRIPTION_CHARS]: TASK.description.body.length },
      },
    ],
  );
});

/**
 * Runs the tab's waits on this clock, as the window's run on its own. Note
 * that the host's holds, the task's cloud Browser tabs among them, are
 * answered quietly with nothing laid, because a hold refused is opened again
 * on a backoff, and a day passed on this clock would run every one of those
 * waits.
 */
function serveClock(clock: Clock.Clock): void {
  serveEffectsOn(Context.make(Clock.Clock, clock));
  fakeActPort({});
}

/** Lets `span` pass on the test's clock, then lets what fell due land. */
const passing = (span: Duration.Input) => Effect.andThen(TestClock.adjust(span), landed);

const FINISHED_ID = "4f6e2a1b-7c3d-4e5f-8a9b-0c1d2e3f4a5b";
const UNSEEN_ID = "6a7b8c9d-0e1f-4a2b-8c3d-4e5f6a7b8c9d";

/** Two agents beside the running one: one whose turn ended and was seen, and one whose turn ended unseen. */
const IDLE_AGENTS: readonly AgentSummary[] = [
  RUNNING_AGENT,
  { ...RUNNING_AGENT, id: FINISHED_ID, createdAt: 4, status: AGENT_STATUS.COMPLETED },
  { ...RUNNING_AGENT, id: UNSEEN_ID, createdAt: 5, status: AGENT_STATUS.COMPLETED },
];

/** An item waiting in the open task's Inbox, posted by the agent given. */
function waitingFrom(agentId: string): AppInboxTask {
  return {
    taskId: TASK.id,
    items: [{ id: `item-${agentId}`, agentId, title: "A question", postedAt: 1 }],
  };
}

it.effect(
  "a side panel tab not viewed for a day closes itself onto ⇧⌘T's stack, while the tab shown and a pinned one stay",
  () =>
    Effect.gen(function* () {
      serveClock(yield* Clock.Clock);
      const tab = mount({ shown: true, tasks: withAgents([RUNNING_AGENT]) }, {});
      yield* landed;
      const panel = () => tab.control().sidePanel;
      const file = fileTab(FILE_REF.path);
      const pulls = PULLS;
      act(() => panel().onOpenFile(FILE_REF));
      yield* passing(Duration.seconds(30));
      // The file is left half a minute after it opened, between any two minutes the window counts.
      act(() => panel().onChoose(pulls));
      act(() => panel().onPin({ task: TASK.id }, pulls, "Pull request"));
      yield* landed;
      const strip = panel().strip;
      assert.deepEqual(strip, [file, pulls]);

      yield* passing(Duration.subtract(Duration.hours(24), Duration.seconds(30)));
      assert.deepEqual(panel().strip, strip, "a day has not passed since the file was left");

      yield* passing(Duration.seconds(30));
      assert.deepEqual(
        panel().strip,
        [pulls],
        "the file's tab closed; the pinned Pull request, the tab shown, stays",
      );
      assert.deepEqual(panelOf(tab), { open: true, tab: pulls });

      act(() => tab.control().onReopenClosedTab?.());
      assert.deepEqual(panel().strip, strip, "⇧⌘T stands it back where it stood");
      assert.deepEqual(panel().tab, file);
    }),
);

it.effect(
  "an agent's tab not viewed for a day closes unless the agent works, waits on the developer, or ended unseen, and opens again as an Inbox item of its wakes it, where one closed by hand stays closed",
  () =>
    Effect.gen(function* () {
      serveClock(yield* Clock.Clock);

      const tab = mount(
        { shown: true, tasks: withAgents(IDLE_AGENTS), unseenAgents: [UNSEEN_ID] },
        {},
      );

      yield* landed;
      const column = () => tab.control().mainTabs;
      const running = agentTab(AGENT_ID);
      const finished = agentTab(FINISHED_ID);
      const unseen = agentTab(UNSEEN_ID);
      act(() => column().onChoose(finished));
      act(() => column().onChoose(running));
      yield* landed;
      assert.deepEqual(column().tabs, [MAIN_TAB.OVERVIEW, running, finished, unseen]);

      yield* passing(Duration.days(1));
      assert.deepEqual(
        column().tabs,
        [MAIN_TAB.OVERVIEW, running, unseen],
        "the finished agent's tab closed",
      );
      assert.deepEqual(column().tab, running);
      assert.ok(tab.control().onReopenClosedTab, "and stands on ⇧⌘T's stack");

      act(() => column().onClose(unseen));
      tab.stand({ inboxWaiting: [waitingFrom(FINISHED_ID), waitingFrom(UNSEEN_ID)] });
      yield* landed;
      assert.deepEqual(
        column().tabs,
        [MAIN_TAB.OVERVIEW, running, finished],
        "the agent closed for being idle is back with its item, the one closed by hand is not",
      );
      assert.deepEqual(
        column().tab,
        running,
        "and comes back without taking the shown tab's place",
      );
    }),
);

it.effect(
  "when a tab was last viewed is kept across a launch, so a Pull request tab left a day before the window opens again closes as its task opens",
  () =>
    Effect.gen(function* () {
      const clock = yield* Clock.Clock;
      const listed = {};
      const pulls = PULLS;
      serveClock(clock);
      const first = mount({ shown: true, tasks: OPEN }, listed);
      yield* landed;
      // Note that another pull request's tab is shown last, so the first is not the one shown.
      const shown = changesTab({ repository: "acme/relay", number: 43 });
      act(() => first.control().sidePanel.onChoose(pulls));
      act(() => first.control().sidePanel.onChoose(shown));
      yield* landed;
      assert.deepEqual(first.control().sidePanel.strip, [pulls, shown]);
      closeWindow();

      yield* TestClock.adjust(Duration.hours(25));
      serveClock(clock);
      const again = mount({ shown: true, tasks: OPEN }, listed);
      yield* landed;
      assert.deepEqual(again.control().sidePanel.strip, [shown]);
      assert.ok(again.control().onReopenClosedTab, "and stands on ⇧⌘T's stack");
    }),
);

it.effect(
  "a tab kept before the window counted when tabs were viewed counts as viewed now, so nothing closes the moment it is first counted",
  () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(Duration.toMillis(Duration.days(30)));
      window.localStorage.setItem(
        "app.mainTabs",
        JSON.stringify({
          closedAgents: [],
          tasks: { [TASK.id]: { recent: [{ agent: FINISHED_ID }, { agent: AGENT_ID }] } },
        }),
      );
      serveClock(yield* Clock.Clock);

      const tab = mount(
        { shown: true, tasks: withAgents(IDLE_AGENTS), unseenAgents: [UNSEEN_ID] },
        {},
      );

      yield* landed;
      const column = () => tab.control().mainTabs;
      const running = agentTab(AGENT_ID);
      const finished = agentTab(FINISHED_ID);
      const unseen = agentTab(UNSEEN_ID);
      yield* passing(Duration.minutes(1));
      assert.deepEqual(
        column().tabs,
        [MAIN_TAB.OVERVIEW, running, finished, unseen],
        "its first count leaves it open",
      );

      yield* passing(Duration.days(1));
      assert.deepEqual(
        column().tabs,
        [MAIN_TAB.OVERVIEW, running, unseen],
        "a day unviewed after it closes it",
      );
    }),
);

it.effect(
  "an agent's tab left chosen under the side panel filling the window is no longer viewed, so a day of it closes the tab",
  () =>
    Effect.gen(function* () {
      serveClock(yield* Clock.Clock);

      const tab = mount(
        { shown: true, tasks: withAgents(IDLE_AGENTS), unseenAgents: [UNSEEN_ID] },
        {},
      );

      yield* landed;
      const column = () => tab.control().mainTabs;
      act(() => column().onChoose(agentTab(FINISHED_ID)));
      act(() => tab.control().sidePanel.onChoose(PULLS));
      act(() => tab.control().sidePanel.onToggleFullScreen());
      yield* landed;
      assert.equal(tab.control().sidePanel.fullScreen, true);

      yield* passing(Duration.days(1));
      assert.deepEqual(column().tabs, [MAIN_TAB.OVERVIEW, agentTab(AGENT_ID), agentTab(UNSEEN_ID)]);
    }),
);

it.effect(
  "a tab shown as its task is left for one whose agents are still unread is stamped as it was left, not when it was last stamped",
  () =>
    Effect.gen(function* () {
      serveClock(yield* Clock.Clock);

      const tab = mount(
        { shown: true, tasks: withAgents(IDLE_AGENTS), unseenAgents: [UNSEEN_ID] },
        { [ACT_KIND.TASKS_SELECT]: () => Promise.resolve(true) },
      );

      yield* landed;
      const column = () => tab.control().mainTabs;
      act(() => column().onChoose(agentTab(FINISHED_ID)));
      act(() => tab.control().sidePanel.onChoose(PULLS));
      yield* passing(Duration.minutes(50));
      tab.stand({ tasks: { ...withAgents(IDLE_AGENTS), activeTaskId: OTHER_TASK_ID } });
      yield* landed;
      // The panel filling the window over the column keeps the tab from being viewed again on return, the task opened on its tab as a pin opens it.
      act(() => tab.control().sidePanel.onChoose(PULLS));
      act(() => tab.control().sidePanel.onToggleFullScreen());

      yield* passing(Duration.hours(23));
      act(() => tab.control().sidePanel.onShow(TASK.id, PULLS));
      tab.stand({ tasks: withAgents(IDLE_AGENTS) });
      yield* passing(Duration.minutes(30));
      assert.deepEqual(
        column().tabs,
        [MAIN_TAB.OVERVIEW, agentTab(AGENT_ID), agentTab(FINISHED_ID), agentTab(UNSEEN_ID)],
        "a day has not passed since it was left",
      );

      yield* passing(Duration.hours(1));
      assert.deepEqual(column().tabs, [MAIN_TAB.OVERVIEW, agentTab(AGENT_ID), agentTab(UNSEEN_ID)]);
    }),
);

test("New task over Home under Admin opens its dialog, since Home's composer is not on screen", () => {
  const tab = mount({ shown: true, admin: true });
  act(() => tab.control().newTask.onOpen());
  assert.equal(tab.newTaskShown().open, true);
});
