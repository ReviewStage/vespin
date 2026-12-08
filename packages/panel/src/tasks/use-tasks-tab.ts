import type { AgentSummary } from "@repo/features/agent-wire";
import { descriptionMarkdown } from "@repo/features/description-markdown";
import { dictationKeywords } from "@repo/features/dictation-keywords";
import type { FailureFacts } from "@repo/features/failure-facts";
import type { InboxItemPlace } from "@repo/features/inbox-attachment-link";
import type { InboxItemHome } from "@repo/features/inbox-wire";
import {
  LINK_DESTINATION,
  type LinkDestination,
  type NumberedAddress,
  pullRequestAddressOf,
  type ReadLink,
  taskLinkStep,
  taskNumberOf,
  withTaskId,
} from "@repo/features/link-grammar";
import { type DescriptionMention, MENTION_KIND } from "@repo/features/mention-link";
import type { PageLine } from "@repo/features/page-wire";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import type { CodeRef, TaskAgentPin, TaskRelationKind } from "@repo/features/task-wire";
import {
  documentRegion,
  renamedRegion,
  SETTLED_STATUS,
  TASK_MARK,
  TASK_REGION,
  TASKS_PAGE,
  type TaskMark,
  type TaskNames,
  type TaskRegion,
  type TasksPage,
  tasksPage,
} from "@repo/features/tasks-model";
import { TASK_CALL_FAILURE, TASKS_READ, type TasksView } from "@repo/features/tasks-view";
import { type Workspace, workspaceOfSlug } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { type HeldStanding, taskListStanding } from "@repo/host/held-read";
import type { SettingsLink } from "@repo/settings/settings-views";
import { STATUS_TONE, useRest } from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import {
  agentTab,
  changesTab,
  draftTab,
  pageTab,
  pullRequestLabelOf,
  STRIP_TAB_KIND,
  type StripTab,
  sameTab,
  subagentTab,
} from "@repo/ui/tab-strip-model";
import { useStateWithRef } from "@repo/ui/use-state-with-ref";
import {
  mutationOptions,
  type QueryClient,
  QueryObserver,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { absurd, Predicate } from "effect";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { askAct, sendAct, unreachedAs } from "../act.js";
import { actMutation, pressMutation } from "../act-mutations.js";
import { useAdminRoute } from "../admin/admin-route.js";
import { adminViewOfLink } from "../admin/routing.js";
import type { AgentRoute } from "../agent-route.js";
import { useAutomationsRoute } from "../automations-route.js";
import { useCopyToast } from "../copy-feedback.js";
import { useChosenWorkspace } from "../desktop/chosen-workspace.js";
import { showAgentsColumn } from "../desktop/main-tabs.js";
import { ManagerPagesHeld } from "../desktop/manager-page-held.js";
import { keptItemHome, listedInboxChoice, useInboxRoute } from "../inbox-route.js";
import { heldTaskQuery, historyRetryMutation } from "../live-reads.js";
import { useMutationCalls } from "../mutation-calls.js";
import { PANEL_SPAN, PANEL_SPAN_ATTRIBUTE, recordPanelSpan } from "../panel-spans.js";
import {
  LINK_ROUTED_PLACE,
  ON_STANDING_TASK,
  onTasksTab,
  type RoutedLink,
  routedLinkOf,
} from "../places/link-places.js";
import type { LinkRead } from "../places/link-reads.js";
import { useNarrowBacks } from "../places/narrow-backs.js";
import { PLACE_BINDING, useTaskAsk } from "../places/place-binding.js";
import type { PlaceLeave } from "../places/place-leave.js";
import { versionHistoryAddressOf } from "../places/routed-doors.js";
import { ROUTED_PLACE, type RoutedPlace } from "../places/routed-places.js";
import { type LinkStep, type TaskAt, taskAtOf, taskOfAt } from "../places/task-step.js";
import { isTaskPlace, type Place } from "../places/window-steps.js";
import { SHELL_ROOM, type ShellRoom } from "../shell-room.js";
import { useSteadyDoor, useSteadyDoors } from "../steady-door.js";
import {
  useSteppedTasks,
  useTaskAgentsPending,
  useTaskListCollections,
  useTaskListRow,
  useTaskListRowAs,
  useTaskListRows,
} from "../task-list-collections.js";
import type { TaskRoute } from "../task-route.js";
import { useToast } from "../toast.js";
import { useVersionHistoryRoute } from "../version-history-route.js";
import {
  type HomeRoute,
  type UnknownWorkspaceRoute,
  useBoardRoute,
  usePersonRoute,
} from "../workspace-routes.js";
import { inboxItemHomeQueryOptions, taskByNumberQueryOptions } from "./agent-reads.js";
import { type AgentThreadViews, useAgentThreadViews } from "./agent-thread-views.js";
import { AUTOMATIONS_PAGE, type AutomationsPlace } from "./automations-place.js";
import { type ByPullRequest, NO_PULL_REQUESTS_KEPT, withPullRequest } from "./by-pull-request.js";
import {
  CLOSED_TAB_STRIP,
  type ClosedTab,
  NO_CLOSED_TABS,
  withClosedTab,
  withUndrawnPassed,
} from "./closed-tabs.js";
import { useCloudBrowserDrafts, useCloudBrowserTabs } from "./cloud-browser-tabs.js";
import type { SectionReveal } from "./description-body.js";
import type { RevisionSource } from "./description-history-model.js";
import type { MessageReveal } from "./message-links.js";
import {
  stripTabClosesIdle,
  stripTabDrawsAgain,
  stripTabEndsSession,
  stripTabLink,
  stripTabPin,
  stripTabReopens,
  TAB_PIN,
} from "./strip-tab-kinds.js";
import {
  COLUMN,
  type Column,
  type ColumnKeysHeard,
  pressTab,
  TAB_PRESS,
  useColumnKeys,
} from "./tab-press.js";
import {
  type RelationMenuAsk,
  type RepositoryMenuAsk,
  useTaskMenus,
} from "./task-repository-menus.js";
import { MAIN_TAB, SIDE_PANEL_TAB } from "./task-tab-model.js";
import { loadedTasksFixture } from "./tasks-fixture-loader.js";
import type { ThreadAsked, ThreadReveal } from "./thread-reveal.js";
import { useAgentPullRequestAddress } from "./use-agent-pull-request.js";
import { holdsNothing, readAgentById, type TaskAgentsControl, useAgents } from "./use-agents.js";
import {
  type DescriptionHistoryControl,
  type DescriptionHistorySource,
  type HistorySpot,
  useDescriptionHistory,
} from "./use-description-history.js";
import { useHistoryOpenSpan, useHistoryRows } from "./use-history-rows.js";
import { useIdleTabs } from "./use-idle-tabs.js";
import { useInboxWaitingTasks } from "./use-inbox-slices.js";
import { useInboxTaskAgents } from "./use-inbox-task-agents.js";
import { isOverviewTab, type MainTab, type MainTabsControl, useMainTabs } from "./use-main-tabs.js";
import { type NewTask, type NewTaskShown, useNewTask } from "./use-new-task.js";
import { usePageLines } from "./use-page-lines.js";
import { usePinWrites } from "./use-pin-writes.js";
import { usePinnedTabTasks } from "./use-pinned-tab-tasks.js";
import {
  DRAWN_KINDS,
  type SidebarPin,
  type SidePanelControl,
  type SidePanelTab,
  type TaskHolds,
  useSidePanel,
} from "./use-side-panel.js";
import { useTaskDocument, useTaskOpenSpan } from "./use-task-document.js";
import { useTaskPullRequests } from "./use-task-work.js";
import { useEndTerminalTab, useHeldTerminalTabs } from "./use-terminal-session.js";
import { useWarmAgent, warmableAgent } from "./use-warm-agent.js";
import { listedAgentIn } from "./use-workspace-agents.js";
import { sayRestored } from "./version-view.js";

export type InboxChoice = (
  | { readonly taskId: string; readonly itemAgentId?: string; readonly itemId: string }
  | { readonly itemId: string }
) & {
  readonly opened?: true;
};

export interface InboxViewControl {
  readonly onClear: () => void;
  readonly single?: boolean;
  readonly onSingle?: (single: boolean) => void;
  readonly pages: readonly PageLine[] | undefined;
  readonly onTaskAgents: (
    taskId: string,
    agentIds: readonly string[],
    heldIds?: readonly string[] | undefined,
  ) => void;
}

interface AgentViewControl {
  readonly agentId: string | undefined;
  readonly onOpen: (agentId: string, home?: string) => void;
}

type AgentPlaceKind =
  | typeof LINK_DESTINATION.AGENT
  | typeof LINK_DESTINATION.MESSAGE
  | typeof LINK_DESTINATION.WORKER
  | typeof LINK_DESTINATION.CHANGES
  | typeof LINK_DESTINATION.PULL_REQUEST_THREAD;

type AgentPlaceOf<K extends AgentPlaceKind> = Extract<LinkDestination, { readonly kind: K }>;

type AgentPlace = AgentPlaceOf<AgentPlaceKind>;

const AGENT_PLACE_KINDS: ReadonlySet<LinkDestination["kind"]> = new Set<AgentPlaceKind>([
  LINK_DESTINATION.AGENT,
  LINK_DESTINATION.MESSAGE,
  LINK_DESTINATION.WORKER,
  LINK_DESTINATION.CHANGES,
  LINK_DESTINATION.PULL_REQUEST_THREAD,
]);

function isAgentPlace(place: LinkDestination): place is AgentPlace {
  return AGENT_PLACE_KINDS.has(place.kind);
}

type OverviewPlace = Extract<
  LinkDestination,
  {
    readonly kind:
      | typeof LINK_DESTINATION.TASK
      | typeof LINK_DESTINATION.SECTION
      | typeof LINK_DESTINATION.COMMENT;
  }
>;

type TaskTabPlace =
  | (AgentPlaceOf<
      | typeof LINK_DESTINATION.WORKER
      | typeof LINK_DESTINATION.CHANGES
      | typeof LINK_DESTINATION.PULL_REQUEST_THREAD
    > & { readonly taskId: string })
  | Extract<
      LinkDestination,
      { readonly kind: typeof LINK_DESTINATION.PAGE; readonly taskId: string }
    >;

function stepOf(workspace: Pick<Workspace, "id" | "slug">): string {
  return workspace.slug ?? workspace.id;
}

export interface TasksControl {
  page: TasksPage;
  shown: boolean;
  signedIn: boolean;
  me: string | undefined;
  typedNames: TaskNames;
  pendingTasks?: ReadonlySet<string>;
  taskWorkspaces?: readonly string[];
  workspaces: readonly Workspace[];
  workspace: Workspace | undefined;
  onChooseWorkspace: (workspaceId: string) => void;
  onStepIn: (workspaceId: string, to: Place) => void;
  onLeftWorkspace: (workspaceId: string) => void;
  activeTaskId: string | undefined;
  hostTaskId: string | undefined;
  taskOnScreen: boolean;
  boundFor: string | undefined;
  onPointTask: (taskId: string | undefined) => void;
  listFailed: boolean;
  listFailure?: FailureFacts;
  listRead: boolean;
  listStanding: HeldStanding;
  listKept: boolean;
  region: TaskRegion;
  copy: { onPress: () => void };
  mainTabs: MainTabsControl;
  sidePanel: SidePanelControl;
  unreadTabs: readonly StripTab[];
  pages: readonly PageLine[] | undefined;
  agents: TaskAgentsControl;
  history: VersionHistoryControl;
  onOpenHistory: (taskId: string, save?: number) => void;
  onSelect: (taskId: string) => void;
  onRestoreTask: (taskId: string, over?: boolean) => void;
  onStandTask: () => void;
  taskView: { readonly taskId: string | undefined };
  onArriveTask: (taskId: string) => void;
  onShowAgent: (taskId: string, agentId: string) => void;
  onShowColumnTab: (taskId: string, tab: MainTab, over?: boolean) => void;
  onShowPanelTab: (taskId: string, tab: SidePanelTab, over?: boolean) => void;
  tabKeys: ColumnKeysHeard;
  onTabKeys: (column: Column) => void;
  takeTabKeys: (ask: number) => boolean;
  onShowSource: (taskId: string, source: RevisionSource) => void;
  onShowTask: (taskId: string) => void;
  onShowMention: (mention: DescriptionMention) => void;
  onOpenLink: (link: ReadLink, landed?: () => void) => void;
  messageReveal: MessageReveal | undefined;
  onMessageRevealed: (ask: number) => void;
  onRevealMessage: (place: AgentPlaceOf<typeof LINK_DESTINATION.MESSAGE>, thread?: boolean) => void;
  threadReveal: ThreadReveal | undefined;
  onThreadRevealed: (ask: number) => void;
  onRevealThread: (pullRequest: NumberedAddress, thread: ThreadAsked) => void;
  sectionReveal: { readonly taskId: string; readonly reveal: SectionReveal } | undefined;
  onSectionRevealed: (ask: number) => void;
  commentReveal:
    | { readonly taskId: string; readonly thread: string; readonly ask: number }
    | undefined;
  onCommentRevealed: (ask: number) => void;
  onShowInbox: (item: {
    readonly taskId: string;
    readonly itemId?: string;
    readonly itemAgentId?: string;
  }) => void;
  inboxShown: string | null;
  inboxView: InboxViewControl;
  onThreadsShown: (agentId: string) => void;
  onThreadsLeft: (agentId: string) => void;
  agentThreads: AgentThreadViews;
  managerPages: ManagerPagesHeld;
  agentView: AgentViewControl;
  onOpenPerson: (userId: string, name?: string, workspaceId?: string) => void;
  onAutomationRuns: (shown: boolean) => void;
  atHome: boolean;
  taskPlaceStands: boolean;
  onShowFile: (taskId: string, ref: CodeRef, commit: string | undefined) => void;
  onOpenPinnedTab: (pin: SidebarPin) => void;
  onReopenClosedTab: (() => void) | undefined;
  chosenPin: SidebarPin | undefined;
  repositoryMenu: RepositoryMenuAsk | undefined;
  onChangeRepository: (taskId: string) => void;
  relationMenu: RelationMenuAsk | undefined;
  onAddRelation: (taskId: string, kind: TaskRelationKind) => void;
  onMoveTask: (
    taskId: string,
    workspaceId: string,
    told?: { readonly quiet: boolean },
  ) => Promise<boolean>;
  moveTask: TaskMoveMutation;
  onRetryList: () => void;
  newTask: NewTask;
  onLeaveTask: () => void;
  onGoHome: () => void;
  onLeaveRouted: () => void;
  onUnbindTask: () => void;
  typedNamesNow: () => TaskNames;
  onDraftName: (taskId: string, name: string | undefined) => void;
  agentsCarried: boolean;
  placeLeave: PlaceLeave;
}

export interface VersionHistoryControl extends DescriptionHistoryControl {
  open: boolean;
}

interface HistorySeek {
  readonly taskId: string;
  readonly save: number;
}

function chosenPinOf(
  chosen: PinChoice | undefined,
  boundFor: string | undefined,
): SidebarPin | undefined {
  if (chosen === undefined) return undefined;
  const { pin } = chosen;

  return pin.task === boundFor ? pin : undefined;
}

function pinOnTask(pin: SidebarPin, taskId: string): boolean {
  return pin.task === taskId;
}

interface PinChoice {
  readonly pin: SidebarPin;
  readonly over: string | undefined;
}

const NO_TAKE_BACK = (): void => undefined;

const POINT_RESTS = "120 millis";

const NOTHING = (): void => undefined;

const NO_PENDING_TASKS: readonly string[] = [];

const NO_PAGES: readonly PageLine[] = [];

const NO_HOLDS: TaskHolds = {};

const NO_IDS: readonly string[] = [];

const taskUnreached = unreachedAs(TASK_CALL_FAILURE.UNANSWERED);

const NO_TASK_AGENT_PINS: readonly TaskAgentPin[] = [];

const TASK_COPIED_NOTE = "Description copied";

const MOVE_REFUSED_NOTE = "The task could not be moved. Try again.";

interface TaskMoveAsk {
  readonly taskId: string;
  readonly workspaceId: string;
  readonly quiet: boolean;
}

export function taskMoveMutation(run: (asked: TaskMoveAsk) => Promise<boolean>) {
  return mutationOptions({ mutationKey: [ACT_KIND.TASKS_MOVE], mutationFn: run });
}

type TaskMoveMutation = ReturnType<typeof taskMoveMutation>;

function drawnTasksView(hosted: TasksView, drawn: string | undefined): TasksView {
  if (hosted.activeTaskId === drawn) return hosted;
  const { activeTaskId: _hosted, ...rest } = hosted;

  return drawn === undefined ? rest : { ...rest, activeTaskId: drawn };
}

function switchedNote(workspace: string): string {
  return `Switched to ${workspace}`;
}

function backNote(workspace: string): string {
  return `Back to ${workspace}`;
}

function choiceTaskOf(choice: InboxChoice): string | undefined {
  return "taskId" in choice ? choice.taskId : undefined;
}

function choiceItemAgentOf(choice: InboxChoice): string | undefined {
  return "taskId" in choice ? choice.itemAgentId : undefined;
}

function readInboxItemHome(
  queryClient: QueryClient,
  itemId: string,
): Promise<InboxItemHome | undefined> {
  return queryClient.fetchQuery(inboxItemHomeQueryOptions(itemId)).then(
    (answer) => ("failure" in answer ? undefined : answer),
    () => undefined,
  );
}

export interface TasksTab {
  readonly control: TasksControl;
  readonly newTaskShown: NewTaskShown;
}

export function useTasksTab(input: {
  tasks: TasksView;
  run: { readonly fixtureMode: boolean; readonly profile: string };
  signedIn: boolean;
  account: string | undefined;
  accountId?: string | undefined;
  shown: boolean;
  unseenAgents: readonly string[];
  onOpenIntegrations: () => void;
  onOpenApiKeys: TaskAgentsControl["onOpenApiKeys"];
  onOpenSettings: (link: SettingsLink) => void;
  placeLeave: PlaceLeave;
  room: ShellRoom;
  agentView: AgentRoute;
  unknownWorkspaceView: UnknownWorkspaceRoute;
  homeView: HomeRoute;
  taskView: TaskRoute;
  place: RoutedPlace | undefined;
  arrivals: () => number;
  linkReads: LinkRead;
  visitTask: (at: TaskAt, step: LinkStep) => boolean;
  openTask: (at: TaskAt, taskId: string) => boolean;
  landIn: (workspaceId: string) => boolean;
}): TasksTab {
  const { shown, placeLeave } = input;
  const queryClient = useQueryClient();
  const { mutateAsync: sendSelect } = useMutationCalls(actMutation(ACT_KIND.TASKS_SELECT));
  const { mutateAsync: sendClose } = useMutationCalls(actMutation(ACT_KIND.TASKS_CLOSE));
  const { mutateAsync: sendRestore } = useMutationCalls(actMutation(ACT_KIND.TASKS_RESTORE));
  const { mutate: tellShown } = useMutationCalls(actMutation(ACT_KIND.AGENTS_SHOWN));
  const { mutate: refreshTasks } = useMutationCalls(pressMutation(ACT_KIND.TASKS_REFRESH));
  const copyWithToast = useCopyToast();
  const toast = useToast();
  const [chosen, setChosen] = useState<PinChoice | undefined>(undefined);
  const [historySeek, setHistorySeek] = useState<HistorySeek | undefined>(undefined);
  const narrowRoom = input.room === SHELL_ROOM.NARROW;
  const historyRoute = useVersionHistoryRoute({ narrow: narrowRoom });
  const routedInbox = useInboxRoute();
  const backs = useNarrowBacks(narrowRoom);
  const routedBoard = useBoardRoute();
  const routedPerson = usePersonRoute();
  const pagesNow = useRef({ board: routedBoard, person: routedPerson });
  pagesNow.current = { board: routedBoard, person: routedPerson };
  const routedAutomations = useAutomationsRoute({ narrow: narrowRoom });

  const overPlan =
    routedInbox.open ||
    input.agentView.agentId !== undefined ||
    input.unknownWorkspaceView.workspace !== undefined;

  const inboxView = routedInbox.open ? routedInbox : undefined;

  const [inboxSingle, setInboxSingle] = useState(false);
  const agentView = input.agentView.agentId === undefined ? undefined : input.agentView;
  const navigations = useRef(0);
  const router = useRouter();
  const { arrivals } = input;

  const linkRead = () => {
    const mine = navigations.current;
    const unmoved = input.linkReads();

    return () => navigations.current === mine && unmoved();
  };

  const pressedOverNow = useRef<(history: boolean, moved: boolean) => () => void>(
    () => () => undefined,
  );

  pressedOverNow.current = (history, moved) => {
    const landed = arrivals() + (moved ? 1 : 0);
    const unknownBefore = input.unknownWorkspaceView.workspace;

    const agentBefore =
      agentView?.agentId === undefined || agentView.workspace === undefined
        ? undefined
        : { agentId: agentView.agentId, workspace: agentView.workspace };

    const inboxBefore =
      inboxView?.standingIn === undefined
        ? undefined
        : {
            workspace: inboxView.standingIn,
            chosen: inboxView.chosen,
          };

    const boardBefore = routedBoard.standingIn;

    const personBefore =
      routedPerson.userId === undefined || routedPerson.workspace === undefined
        ? undefined
        : {
            userId: routedPerson.userId,
            name: routedPerson.name,
            workspace: routedPerson.workspace,
          };

    const historyBefore =
      !history || historyRoute.workspace === undefined || historyRoute.task === undefined
        ? undefined
        : { workspace: historyRoute.workspace, task: historyRoute.task, spot: historyRoute.spot };

    const { unknownWorkspaceView, agentView: agentRoute } = input;
    const inboxRoute = routedInbox;

    return () => {
      if (arrivals() > landed) return;

      if (unknownBefore !== undefined) unknownWorkspaceView.onOpen(unknownBefore);

      if (agentBefore !== undefined) agentRoute.onOpen(agentBefore.agentId, agentBefore.workspace);

      if (inboxBefore !== undefined) {
        if (inboxBefore.chosen === undefined) inboxRoute.onOpen(inboxBefore.workspace);
        else inboxRoute.onChoose(inboxBefore.chosen, inboxBefore.workspace);
      }

      if (boardBefore !== undefined) pagesNow.current.board.onOpen(boardBefore);

      if (personBefore !== undefined) {
        const { userId, name, workspace } = personBefore;
        pagesNow.current.person.onOpen(userId, name, workspace);
      }

      if (historyBefore !== undefined) {
        historyRoute.onOpen(historyBefore.workspace, historyBefore.task, historyBefore.spot);
      }
    };
  };

  const tasksFixture = loadedTasksFixture();

  const [fileFor, setFileFor] = useState<
    | { readonly taskId: string; readonly ref: CodeRef; readonly commit: string | undefined }
    | undefined
  >(undefined);

  const [sectionReveal, setSectionReveal] = useState<TasksControl["sectionReveal"]>(undefined);
  const [messageReveal, setMessageReveal] = useState<MessageReveal | undefined>(undefined);
  const [commentReveal, setCommentReveal] = useState<TasksControl["commentReveal"]>(undefined);
  const messageAsks = useRef(0);
  const [threadReveal, setThreadReveal] = useState<ThreadReveal | undefined>(undefined);
  const sectionAsks = useRef(0);
  const commentAsks = useRef(0);

  const [closedTabs, setClosedTabs, latestClosedTabs] =
    useStateWithRef<readonly ClosedTab[]>(NO_CLOSED_TABS);

  const [reopenFor, setReopenFor, latestReopenFor] =
    useStateWithRef<readonly ClosedTab[]>(NO_CLOSED_TABS);

  const fixture = tasksFixture?.fixtureTasksView(input.run);
  const boundForGood = fixture !== undefined && tasksFixture?.fixtureOpensTasks(input.run) !== true;
  const hosted = fixture ?? input.tasks;
  const openTaskId = hosted.activeTaskId;
  const { boundFor, ask, boundNow, boundForNow } = useTaskAsk(openTaskId);
  const viewed = useMemo(() => drawnTasksView(hosted, boundFor), [hosted, boundFor]);
  const accountSignedIn = input.signedIn;
  const [drafts, setDrafts] = useState<TaskNames>(new Map());

  const draftName = useCallback((taskId: string, name: string | undefined) => {
    setDrafts((held) => {
      if (held.get(taskId) === name) return held;
      const next = new Map(held);

      if (name === undefined) next.delete(taskId);
      else next.set(taskId, name);

      return next;
    });
  }, []);

  useEffect(() => {
    if (!accountSignedIn) setClosedTabs(NO_CLOSED_TABS);
  }, [accountSignedIn, setClosedTabs]);

  const pendingTasks = useMemo(
    () => new Set(viewed.pendingTasks ?? NO_PENDING_TASKS),
    [viewed.pendingTasks],
  );

  const listedRows = useTaskListRows(drafts);
  const listCollections = useTaskListCollections();
  const workspace = useChosenWorkspace(viewed.workspaces, fixture !== undefined);
  const workspaceChoices = useRef(0);
  const listWorkspace = workspace.choose;

  const chooseListed = useCallback(
    (workspaceId: string) => {
      workspaceChoices.current += 1;
      listWorkspace(workspaceId);
    },
    [listWorkspace],
  );

  const listedWorkspace = workspace.chosen;

  const routedAdmin = useAdminRoute({
    listedSlug: () => (listedWorkspace === undefined ? undefined : stepOf(listedWorkspace)),
  });

  const personWorkspace =
    routedPerson.workspace === undefined
      ? undefined
      : workspaceOfSlug(viewed.workspaces, routedPerson.workspace)?.id;

  const personElsewhere =
    routedPerson.userId !== undefined &&
    listedWorkspace !== undefined &&
    personWorkspace !== undefined &&
    personWorkspace !== listedWorkspace.id;

  const closePerson = routedPerson.onClose;
  useEffect(() => {
    if (personElsewhere) closePerson();
  }, [personElsewhere, closePerson]);

  const boardWorkspace =
    routedBoard.standingIn === undefined
      ? undefined
      : workspaceOfSlug(viewed.workspaces, routedBoard.standingIn)?.id;

  const boardElsewhere =
    routedBoard.open &&
    listedWorkspace !== undefined &&
    boardWorkspace !== undefined &&
    boardWorkspace !== listedWorkspace.id;

  const listedStep = listedWorkspace === undefined ? undefined : stepOf(listedWorkspace);
  const turnBoard = routedBoard.onTurn;
  useEffect(() => {
    if (boardElsewhere && listedStep !== undefined) turnBoard(listedStep);
  }, [boardElsewhere, listedStep, turnBoard]);

  const automationsWorkspace =
    routedAutomations.standingIn === undefined
      ? undefined
      : workspaceOfSlug(viewed.workspaces, routedAutomations.standingIn)?.id;

  const automationsElsewhere =
    listedWorkspace !== undefined &&
    automationsWorkspace !== undefined &&
    automationsWorkspace !== listedWorkspace.id;

  const turnAutomations = routedAutomations.onTurn;
  useEffect(() => {
    if (automationsElsewhere && listedStep !== undefined) turnAutomations(listedStep);
  }, [automationsElsewhere, listedStep, turnAutomations]);

  const inboxWorkspace =
    routedInbox.standingIn === undefined
      ? undefined
      : workspaceOfSlug(viewed.workspaces, routedInbox.standingIn)?.id;

  const inboxElsewhere =
    listedWorkspace !== undefined &&
    inboxWorkspace !== undefined &&
    inboxWorkspace !== listedWorkspace.id;

  const turnInbox = routedInbox.onTurn;
  useEffect(() => {
    if (inboxElsewhere && listedStep !== undefined) turnInbox(listedStep);
  }, [inboxElsewhere, listedStep, turnInbox]);
  const agentsCarried = viewed.listed === true;
  const inboxWaiting = useInboxWaitingTasks();
  const signedIn = fixture !== undefined || input.signedIn;
  const page = tasksPage(viewed);
  const openedTaskId = viewed.activeTaskId;
  const openListed = useTaskListRow(listCollections.tasks, openedTaskId);
  const openTaskDocument = useTaskDocument(openedTaskId, openListed);
  const openDocumentRead = openTaskDocument.read;

  const region = useMemo(
    () => renamedRegion(documentRegion({ activeTaskId: openedTaskId }, openDocumentRead), drafts),
    [openedTaskId, openDocumentRead, drafts],
  );

  const mainRef = useRef<MainTabsControl | undefined>(undefined);
  const openDocument = region.kind === TASK_REGION.READY ? region.task : undefined;

  const dictationWords = useMemo(
    () =>
      openDocument === undefined || openDocument.id !== viewed.activeTaskId
        ? []
        : dictationKeywords({
            repository: openDocument.repository,
            title: openDocument.name,
            body: openDocument.description.body,
          }),
    [openDocument, viewed.activeTaskId],
  );

  const openAgentsPending = useTaskAgentsPending(viewed.activeTaskId);

  const { control: agents, modelsRead } = useAgents({
    taskId: viewed.activeTaskId,
    settledTaskId: openTaskId,
    repository:
      openDocument?.id === viewed.activeTaskId ? (openDocument?.repository ?? null) : null,
    agentsFollowed: agentsCarried && openListed !== undefined && !openAgentsPending,
    onOpenIntegrations: input.onOpenIntegrations,
    onOpenApiKeys: input.onOpenApiKeys,
    me: input.accountId,
    onStarted: (agentId) => mainRef.current?.onChoose(agentTab(agentId)),
    onDraftRestored: (on, draftId) => mainRef.current?.onShow(on, draftTab(draftId)),
    keywords: dictationWords,
  });

  const mainTabs = useMainTabs(
    fixture === undefined ? undefined : { tab: tasksFixture?.fixtureColumnTab(input.run) },
    viewed.activeTaskId,
    agents.agentIds,
    agents.archivedIds,
    agents.draft?.id,
  );

  mainRef.current = mainTabs;

  const columnEmpty =
    viewed.activeTaskId !== undefined &&
    agents.agentIds !== undefined &&
    mainTabs.tab === undefined;

  const opensDraft = input.room !== SHELL_ROOM.NARROW;

  const fillColumn = useSteadyDoor(() => {
    if (opensDraft) agents.onNewDraft();
    else mainTabs.onChoose(MAIN_TAB.OVERVIEW);
  });

  const activePages = useMemo(
    () => (viewed.activeTaskId === undefined ? undefined : { taskId: viewed.activeTaskId }),
    [viewed.activeTaskId],
  );

  const taskPages = usePageLines(activePages).lines;

  const pages = useMemo(() => (taskPages ?? NO_PAGES).map((page) => page.id), [taskPages]);

  const inboxChosen = listedInboxChoice(inboxView?.chosen, {
    workspace: listedWorkspace,
    task: listedRows.task,
  });

  const inboxTask = inboxChosen === undefined ? undefined : choiceTaskOf(inboxChosen);

  const inboxTaskAgents = useInboxTaskAgents(inboxView === undefined ? undefined : inboxTask);
  const activeTaskId = viewed.activeTaskId;

  const ownAgentId = inboxView === undefined ? agentView?.agentId : undefined;

  const cloudPlace = useMemo(
    () =>
      inboxView !== undefined || ownAgentId !== undefined || activeTaskId === undefined
        ? undefined
        : { taskId: activeTaskId },
    [inboxView, ownAgentId, activeTaskId],
  );

  const cloudListed = useCloudBrowserTabs(cloudPlace, cloudPlace !== undefined);
  const cloudDrafts = useCloudBrowserDrafts(cloudPlace, cloudPlace !== undefined);

  const cloudBrowsers = useMemo(
    () =>
      cloudPlace === undefined
        ? NO_IDS
        : cloudListed === undefined
          ? undefined
          : [...cloudListed.map((each) => each.id), ...cloudDrafts.map((each) => each.id)],
    [cloudPlace, cloudListed, cloudDrafts],
  );

  const panelTaskId =
    inboxView !== undefined ? inboxTask : ownAgentId !== undefined ? undefined : activeTaskId;

  const panelRepository =
    (panelTaskId === undefined ? undefined : listedRows.task(panelTaskId))?.repository ?? null;

  const panelFileReads = useMemo(
    () =>
      panelTaskId === undefined
        ? undefined
        : { place: { taskId: panelTaskId }, repository: panelRepository },
    [panelTaskId, panelRepository],
  );

  const panelPages = useMemo(
    () =>
      ownAgentId !== undefined
        ? { agentId: ownAgentId }
        : panelTaskId === undefined
          ? undefined
          : { taskId: panelTaskId },
    [ownAgentId, panelTaskId],
  );

  const panelPageLines = usePageLines(panelPages).lines;

  const panelPageIds = useMemo(
    () => (panelPageLines ?? NO_PAGES).map((page) => page.id),
    [panelPageLines],
  );

  const columnAgent =
    mainTabs.tab !== undefined &&
    !isOverviewTab(mainTabs.tab) &&
    mainTabs.tab.kind === STRIP_TAB_KIND.AGENT
      ? mainTabs.tab.agent
      : undefined;

  const cloudBrowserAgents = useMemo(
    () =>
      new Map(
        [...(cloudListed ?? []), ...cloudDrafts].map((each) => [each.id, each.agentId] as const),
      ),
    [cloudListed, cloudDrafts],
  );

  const stagedPanel = tasksFixture?.fixtureSidePanel(input.run);
  useHeldTerminalTabs(stagedPanel?.terminals);

  const sidePanel = useSidePanel(
    stagedPanel,
    ownAgentId !== undefined
      ? { id: undefined, holds: NO_HOLDS, bare: true, pages: panelPages, stop: ownAgentId }
      : inboxView !== undefined
        ? {
            id: inboxTask,
            holds: NO_HOLDS,
            bare: true,
            files: panelFileReads,
            pages: panelPages,
            stop: inboxChosen?.itemId,
            agent: inboxChosen === undefined ? undefined : choiceItemAgentOf(inboxChosen),
            threads: true,
          }
        : {
            id: viewed.activeTaskId,
            holds: NO_HOLDS,
            files: panelFileReads,
            pages: panelPages,
            agent: columnAgent,
          },
    inboxView !== undefined || ownAgentId !== undefined ? NO_IDS : mainTabs.openAgents,
    NO_IDS,
    panelPageIds,
    ownAgentId !== undefined
      ? NO_IDS
      : inboxView !== undefined
        ? inboxTaskAgents.agentIds
        : agents.agentIds,
    input.room,
    cloudBrowsers,
    ownAgentId !== undefined
      ? NO_IDS
      : inboxView !== undefined
        ? inboxTaskAgents.heldIds
        : agents.heldIds,
    cloudBrowserAgents,
  );

  usePinnedTabTasks(sidePanel.pins, listCollections.tasks);

  const { keys: tabKeys, onKeys, takeKeys } = useColumnKeys();

  const [agentPageAsked, setAgentPageAsked] = useState<
    { readonly agentId: string; readonly pageId: string } | undefined
  >(undefined);

  useEffect(() => {
    if (agentPageAsked === undefined || agentPageAsked.agentId !== ownAgentId) return;
    const { agentId, pageId } = agentPageAsked;
    setAgentPageAsked(undefined);
    pressTab(
      { sidePanel, mainTabs, onKeys },
      { kind: TAB_PRESS.PANEL, tab: pageTab(pageId), place: { agentId } },
    );
  }, [agentPageAsked, ownAgentId, sidePanel, mainTabs, onKeys]);

  const [besideAsked, setBesideAsked] = useState<
    { readonly taskId: string; readonly navigation: number } | undefined
  >(undefined);

  const drawnTaskId =
    ownAgentId === undefined && inboxView === undefined ? viewed.activeTaskId : undefined;

  useEffect(() => {
    if (besideAsked === undefined) return;

    if (besideAsked.navigation !== navigations.current) {
      setBesideAsked(undefined);

      return;
    }

    if (besideAsked.taskId !== drawnTaskId || agents.agentIds === undefined) return;
    setBesideAsked(undefined);

    if (input.room !== SHELL_ROOM.NARROW && isOverviewTab(mainTabs.tab)) {
      showAgentsColumn(mainTabs, agents, mainTabs.onChoose);
    }
  }, [besideAsked, drawnTaskId, input.room, mainTabs, agents]);

  const activePullRequests = useTaskPullRequests(viewed.activeTaskId ?? "");

  const pinLabels = useMemo(
    () => ({
      pullRequests: activePullRequests.reduce<ByPullRequest<string>>((named, line) => {
        const address = line.url === undefined ? undefined : pullRequestAddressOf(line.url);

        return address === undefined
          ? named
          : withPullRequest(named, address, pullRequestLabelOf(line));
      }, NO_PULL_REQUESTS_KEPT),
    }),
    [activePullRequests],
  );

  const { onRenamePins } = sidePanel;
  useEffect(() => {
    if (viewed.activeTaskId !== undefined) onRenamePins(viewed.activeTaskId, pinLabels);
  }, [viewed.activeTaskId, pinLabels, onRenamePins]);

  const markTaskNow = useRef<(taskId: string, mark: TaskMark) => Promise<boolean>>(() =>
    Promise.resolve(false),
  );

  const migratedPins = useRef(new Set<string>());
  const { onUnpin } = sidePanel;
  useEffect(() => {
    for (const pin of sidePanel.pins) {
      if (!("task" in pin)) continue;
      const { task: taskId, tab } = pin;

      if (tab !== SIDE_PANEL_TAB.DESCRIPTION || migratedPins.current.has(taskId)) continue;
      const pinned = listedRows.task(taskId);

      if (pinned === undefined) continue;
      migratedPins.current.add(taskId);

      if (pinned.pinnedAt !== undefined) {
        onUnpin({ task: taskId }, tab);
        continue;
      }

      markTaskNow.current(pinned.id, TASK_MARK.PIN).then((changed) => {
        if (changed) onUnpin({ task: taskId }, tab);
      });
    }
  }, [sidePanel.pins, listedRows, onUnpin]);

  const routedOver =
    routedAdmin.open ||
    routedBoard.open ||
    routedPerson.userId !== undefined ||
    routedAutomations.open;

  const stateShown = shown && !routedOver;
  const columnInView = stateShown && !historyRoute.open && !overPlan && !sidePanel.fullScreen;
  const columnShown = columnInView && fixture === undefined;
  useEffect(() => {
    if (columnEmpty && columnInView) fillColumn();
  }, [columnEmpty, columnInView, fillColumn]);
  const shownTab = mainTabs.tab;

  const draftInView =
    columnInView &&
    shownTab !== undefined &&
    !isOverviewTab(shownTab) &&
    shownTab.kind === STRIP_TAB_KIND.DRAFT
      ? shownTab.draft
      : undefined;

  const blankDraft =
    agents.draft !== undefined && holdsNothing(agents.draft) ? agents.draft.id : undefined;

  const columnSettled = shownTab !== undefined;
  const discardDraftNow = useRef(agents.onDiscardDraft);
  discardDraftNow.current = agents.onDiscardDraft;
  const blankInView = useRef<string | undefined>(undefined);
  useEffect(() => {
    const left = blankInView.current;
    blankInView.current =
      draftInView !== undefined && draftInView === blankDraft ? blankDraft : undefined;

    if (left !== undefined && left !== draftInView) discardDraftNow.current(left);

    if (blankDraft !== undefined && blankDraft !== draftInView && columnSettled) {
      discardDraftNow.current(blankDraft);
    }
  }, [draftInView, blankDraft, columnSettled]);
  const [threadsShown, setThreadsShown] = useState<string | undefined>(undefined);

  const onThreadsLeft = useCallback(
    (agentId: string) => setThreadsShown((shown) => (shown === agentId ? undefined : shown)),
    [],
  );

  const agentThreads = useAgentThreadViews();
  const [managerPages] = useState(() => new ManagerPagesHeld());

  const inboxTranscript =
    stateShown &&
    fixture === undefined &&
    inboxView !== undefined &&
    sidePanel.open &&
    sidePanel.tab !== undefined &&
    !Predicate.isString(sidePanel.tab) &&
    sidePanel.tab.kind === STRIP_TAB_KIND.TRANSCRIPT
      ? sidePanel.tab.transcript
      : undefined;

  const shownAgent =
    stateShown && fixture === undefined && agentView?.agentId !== undefined
      ? agentView.agentId
      : inboxTranscript !== undefined
        ? inboxTranscript
        : columnShown &&
            mainTabs.tab !== undefined &&
            !isOverviewTab(mainTabs.tab) &&
            mainTabs.tab.kind === STRIP_TAB_KIND.AGENT &&
            mainTabs.tab.agent !== threadsShown
          ? mainTabs.tab.agent
          : null;

  const shownInbox =
    stateShown && fixture === undefined && inboxView !== undefined ? (inboxTask ?? null) : null;

  const reportedAgent = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (reportedAgent.current === shownAgent) return;
    reportedAgent.current = shownAgent;
    tellShown({ agentId: shownAgent });
  }, [shownAgent, tellShown]);

  const warmAgent =
    shownAgent ??
    (shownInbox === null || inboxChosen === undefined ? undefined : choiceItemAgentOf(inboxChosen));

  const warmListed = useTaskListRowAs(listCollections.agents, warmAgent, warmableAgent);
  const warmHeld = warmableAgent(agents.rows.held?.find((agent) => agent.id === warmAgent));
  useWarmAgent(warmListed || warmHeld ? warmAgent : undefined);

  useQuery(heldTaskQuery(boundForGood ? undefined : boundFor));

  const pointedHold = useRef<{ readonly taskId: string; readonly release: () => void } | undefined>(
    undefined,
  );

  const pointRest = useRest<string>(POINT_RESTS, (taskId) => {
    if (pointedHold.current?.taskId === taskId) return;
    pointedHold.current?.release();
    const observer = new QueryObserver(queryClient, heldTaskQuery(taskId));
    pointedHold.current = { taskId, release: observer.subscribe(() => {}) };
  });

  const pointTask = useCallback(
    (taskId: string | undefined) => {
      if (!boundForGood) pointRest.aim(taskId);
    },
    [boundForGood, pointRest],
  );

  useEffect(() => () => pointedHold.current?.release(), []);

  const homeElsewhere =
    input.homeView.open &&
    boundFor === undefined &&
    listedStep !== undefined &&
    input.homeView.standingIn !== listedStep;

  const homeWasIn = useRef<string | undefined>(undefined);
  const unknownIn = input.unknownWorkspaceView.workspace;

  if (input.homeView.open) homeWasIn.current = input.homeView.standingIn;
  else if (unknownIn !== homeWasIn.current) homeWasIn.current = undefined;
  const homeLost = unknownIn !== undefined && unknownIn === homeWasIn.current;
  const turnHome = input.homeView.onTurn;
  useEffect(() => {
    if ((homeElsewhere || homeLost) && listedStep !== undefined) turnHome(listedStep);
  }, [homeElsewhere, homeLost, listedStep, turnHome]);

  const routedStep = historyRoute.task;

  const routedNumber =
    routedStep === undefined
      ? undefined
      : taskNumberOf({ kind: LINK_DESTINATION.TASK, taskId: routedStep });

  const routedHome =
    historyRoute.workspace === undefined
      ? undefined
      : workspaceOfSlug(viewed.workspaces, historyRoute.workspace)?.id;

  const homeNamed =
    historyRoute.workspace === undefined ||
    viewed.workspaces.length === 0 ||
    routedHome !== undefined;

  const namesTask = (task: {
    readonly id: string;
    readonly number?: number | undefined;
    readonly workspaceId: string;
  }) =>
    task.id === routedStep ||
    (homeNamed &&
      taskLinkStep(task) === routedStep &&
      (routedHome === undefined || task.workspaceId === routedHome));

  const historyStepped = useSteppedTasks(routedStep);

  const heldTask =
    routedStep === undefined
      ? undefined
      : (historyStepped.find(namesTask) ??
        (region.kind === TASK_REGION.READY && namesTask(region.task) ? region.task : undefined));

  const findsTask =
    heldTask === undefined && routedNumber !== undefined && historyRoute.workspace !== undefined;

  const found = useQuery({
    ...taskByNumberQueryOptions(historyRoute.workspace ?? "", routedNumber ?? 0),
    enabled: findsTask,
    select: (answer) => ("taskId" in answer ? answer.taskId : undefined),
  });

  const foundTask = found.data;
  const numberMissing = findsTask && !found.isPending && foundTask === undefined;

  const routedHistoryTask =
    routedStep === undefined
      ? undefined
      : (heldTask?.id ?? (routedNumber === undefined ? routedStep : foundTask));

  const landHistory = useRef<(taskId: string) => void>(() => undefined);
  useEffect(() => {
    if (routedHistoryTask === undefined) return;
    landHistory.current(routedHistoryTask);

    return () => setHistorySeek(undefined);
  }, [routedHistoryTask]);

  const historyOpen =
    routedHistoryTask !== undefined &&
    routedHistoryTask === boundFor &&
    region.kind !== TASK_REGION.MISSING;

  const historyMissing =
    routedHistoryTask !== undefined &&
    routedHistoryTask === viewed.activeTaskId &&
    region.kind === TASK_REGION.MISSING;

  const giveHistoryWay = useRef(historyRoute.onGiveWay);
  giveHistoryWay.current = historyRoute.onGiveWay;
  useEffect(() => {
    if (historyMissing) giveHistoryWay.current();
  }, [historyMissing]);
  const showMissingTask = useRef<(taskId: string) => void>(() => undefined);
  useEffect(() => {
    if (!numberMissing || routedStep === undefined) return;
    giveHistoryWay.current();
    showMissingTask.current(routedStep);
  }, [numberMissing, routedStep]);

  if (chosen !== undefined && openTaskId !== chosen.over) {
    const pinTask = "task" in chosen.pin ? chosen.pin.task : undefined;
    setChosen(openTaskId === pinTask ? { pin: chosen.pin, over: openTaskId } : undefined);
  }

  const listedId = listedWorkspace?.id;
  const workspacesNow = viewed.workspaces;
  const lastOpenIn = useRef(new Map<string, string>());

  const openWorkspaceId =
    openTaskId === undefined ? undefined : listedRows.task(openTaskId)?.workspaceId;

  const pageAgent = useTaskListRow(listCollections.agents, agentView?.agentId);

  const agentPageIn =
    agentView === undefined || (pageAgent !== undefined && pageAgent.taskId !== null)
      ? undefined
      : (pageAgent?.workspaceId ??
        (agentView.workspace === undefined
          ? undefined
          : workspaceOfSlug(viewed.workspaces, agentView.workspace)?.id));

  const reopensIn = (workspaceId: string, last: string | undefined): boolean =>
    last !== undefined && listedRows.task(last)?.workspaceId === workspaceId;

  useEffect(() => {
    if (openTaskId !== undefined && openWorkspaceId !== undefined) {
      lastOpenIn.current.set(openWorkspaceId, openTaskId);
    }
  }, [openTaskId, openWorkspaceId]);

  const opening = useRef<{ readonly taskId: string; readonly startedAt: number } | undefined>(
    undefined,
  );

  const readyTask = region.kind === TASK_REGION.READY ? region.task : undefined;
  useEffect(() => {
    const timed = opening.current;

    if (timed === undefined || readyTask?.id !== timed.taskId) return;
    opening.current = undefined;
    const descriptionChars = readyTask.description.body.length;
    recordPanelSpan({
      name: PANEL_SPAN.TASK_OPEN,
      startedAt: timed.startedAt,
      endedAt: Date.now(),
      attributes: () => ({ [PANEL_SPAN_ATTRIBUTE.DESCRIPTION_CHARS]: descriptionChars }),
    });
  }, [readyTask]);

  const addressStepped = useSteppedTasks(input.taskView.at?.task);

  const addressed = useMemo(
    () =>
      readyTask === undefined || addressStepped.some((task) => task.id === readyTask.id)
        ? addressStepped
        : [...addressStepped, readyTask],
    [addressStepped, readyTask],
  );

  const taskRouted =
    input.taskView.saved ??
    (input.taskView.at === undefined
      ? undefined
      : taskOfAt(input.taskView.at, addressed, workspacesNow));

  const opensTaskPlace =
    input.place === undefined ||
    input.place.binding !== PLACE_BINDING.KEPT ||
    input.place.inTaskPlace;

  const linking = useRef<LinkStep | undefined>(undefined);

  const stagedElsewhere = (taskId: string | undefined): boolean =>
    boundForGood && taskId !== undefined && taskId !== openTaskId;

  const standTaskPlace = (
    taskId: string | undefined,
    over = false,
    takesStepless = false,
  ): boolean => {
    if (!opensTaskPlace && !over) return false;

    if (stagedElsewhere(taskId)) return false;
    const toward = boundForGood ? openTaskId : taskId;

    if (toward === undefined) {
      const moved = !input.homeView.open;
      input.homeView.onOpen();

      return moved;
    }

    const listedToward = listedRows.task(toward);
    const named = listedToward === undefined ? addressed : [listedToward, ...addressed];

    const at = taskAtOf(
      toward,
      named,
      workspacesNow,
      listedWorkspace,
      input.taskView.workspaceNow(),
    );

    if (at === undefined) return false;
    const now = input.taskView.atNow();

    const standing =
      input.taskView.savedNow() === toward ||
      (now !== undefined &&
        ((now.workspace === at.workspace && now.task === at.task) ||
          taskOfAt(now, named, workspacesNow) === toward));

    if (standing) return false;
    const step = linking.current;

    if (step !== undefined && step.taskId === toward && input.visitTask(at, step)) return true;
    const written = placeLeave.free() && input.openTask(at, toward);

    if (!written) input.taskView.onOpen(at, takesStepless);

    return true;
  };

  const standTask = useRef(standTaskPlace);
  standTask.current = standTaskPlace;
  const routedTask = useRef({ taskId: taskRouted, opens: opensTaskPlace });
  routedTask.current = { taskId: taskRouted, opens: opensTaskPlace };
  const arrivedMove = useRef<boolean | undefined>(undefined);

  const openTask = useCallback(
    (taskId: string, onOpened: () => void, onRefused?: () => void, stays = false) => {
      if (boundForGood && taskId !== openTaskId) return;

      const moved =
        !stays &&
        (arrivedMove.current ??
          (routedTask.current.opens &&
            (boundForGood ? openTaskId : taskId) !== routedTask.current.taskId));

      const standBack = pressedOverNow.current(false, moved);
      const takeBack = boundForGood ? NO_TAKE_BACK : ask(taskId);

      if (!stays) standTask.current(taskId);
      const timed = { taskId, startedAt: Date.now() };
      opening.current = taskId === openTaskId ? undefined : timed;

      const withdraw = () => {
        takeBack();

        if (opening.current === timed) opening.current = undefined;

        if (onRefused !== undefined) onRefused();
        else if (!boundForGood && taskId !== openTaskId) standBack();
      };

      sendSelect({ taskId }).then((opened) => {
        if (!opened) {
          withdraw();

          return;
        }

        onOpened();
      }, withdraw);
    },
    [sendSelect, boundForGood, openTaskId, ask],
  );

  const unbindTask = useCallback(() => {
    opening.current = undefined;

    if (boundForGood) return;
    const takeBack = ask(undefined);
    sendClose().catch(takeBack);
  }, [boundForGood, ask, sendClose]);

  const homeOpen = input.homeView.open;
  const homeNow = useRef({ home: input.homeView, boundFor });
  homeNow.current = { home: input.homeView, boundFor };

  const leaveMove = useCallback((): boolean => {
    const now = homeNow.current;

    if (boundForGood && now.boundFor !== undefined) return standTask.current(now.boundFor);

    if (now.home.open) return false;
    now.home.onOpen();

    return true;
  }, [boundForGood]);

  const leaveTask = useCallback(() => {
    const bound = homeNow.current.boundFor;

    if (!leaveMove() && !boundForGood && bound !== undefined) unbindTask();
  }, [boundForGood, leaveMove, unbindTask]);

  const shownTaskId = viewed.activeTaskId;
  const openRow = shownTaskId === undefined ? undefined : listedRows.task(shownTaskId);

  const openSettled =
    openRow === undefined
      ? undefined
      : openRow.status === SETTLED_STATUS.DONE || openRow.status === SETTLED_STATUS.CANCELED;

  const listReady = viewed.listStatus === TASKS_READ.READY;
  const openStood = useRef<{ taskId: string; settled: boolean } | undefined>(undefined);
  useEffect(() => {
    const was = openStood.current;
    openStood.current =
      shownTaskId === undefined || openSettled === undefined
        ? undefined
        : { taskId: shownTaskId, settled: openSettled };

    if (was === undefined || was.taskId !== shownTaskId || !stateShown) return;
    const removed = openSettled === undefined && listReady;

    if (removed || (!was.settled && openSettled === true)) leaveTask();
  }, [shownTaskId, openSettled, listReady, stateShown, leaveTask]);

  const switchWorkspace = useCallback(
    (workspaceId: string, left = false) => {
      navigations.current += 1;
      const mine = navigations.current;
      chooseListed(workspaceId);

      if (agentPageIn !== undefined && agentPageIn !== workspaceId) {
        if (!left) leaveTask();

        return;
      }

      if (openWorkspaceId === undefined || openWorkspaceId === workspaceId) return;
      const last = lastOpenIn.current.get(workspaceId);
      const reopens = reopensIn(workspaceId, last);

      if (last === undefined || !reopens) {
        if (!left) leaveTask();

        return;
      }

      openTask(
        last,
        () => undefined,
        () => {
          if (navigations.current === mine) leaveTask();
        },
      );
    },
    [chooseListed, agentPageIn, openWorkspaceId, listedRows, openTask, leaveTask],
  );

  const switchMove = (workspaceId: string): boolean => {
    if (agentPageIn !== undefined && agentPageIn !== workspaceId) {
      if (leaveMove()) return true;
    } else if (openWorkspaceId !== undefined && openWorkspaceId !== workspaceId) {
      const last = lastOpenIn.current.get(workspaceId);
      const reopens = reopensIn(workspaceId, last);

      if (last === undefined || !reopens) {
        if (leaveMove()) return true;
      } else if (standTaskPlace(last)) return false;
    }

    turnListPage(workspaceId);

    return false;
  };

  const turnListPage = (workspaceId: string) => {
    const target = workspacesNow.find((each) => each.id === workspaceId);

    if (target === undefined) return;
    const step = stepOf(target);

    if (routedBoard.open) turnBoard(step, true);
    else if (routedAutomations.standingIn !== undefined) turnAutomations(step, true);
    else if (routedInbox.standingIn !== undefined) turnInbox(step, true);
    else if (input.homeView.open && boundFor === undefined) turnHome(step, true);
  };

  const stepIn = (workspaceId: string, to: Place) => {
    navigations.current += 1;
    chooseListed(workspaceId);

    const open = standingNow.current.open;
    const openIn = open === undefined ? undefined : listedRows.task(open)?.workspaceId;

    if (!isTaskPlace(to) && openIn !== undefined && openIn !== workspaceId) unbindTask();
  };

  const chooseWorkspace = (workspaceId: string) => {
    if (workspaceId !== listedId && input.landIn(workspaceId)) return;
    let left = false;
    placeLeave.arrive(
      (free) => {
        if (free) turnListPage(workspaceId);
        else left = switchMove(workspaceId);
      },
      () => switchWorkspace(workspaceId, left),
    );
  };

  const standingNow = useRef({ listed: listedId, open: openTaskId });
  standingNow.current = { listed: listedId, open: openTaskId };

  const select = useCallback(
    (taskId: string, stays = false) => {
      navigations.current += 1;
      const mine = navigations.current;
      const taskWorkspace = listedRows.task(taskId)?.workspaceId;
      const target = workspacesNow.find((each) => each.id === taskWorkspace);
      const from = workspacesNow.find((each) => each.id === listedId);
      const over = openTaskId;

      const opened = () => {
        if (navigations.current !== mine) return;

        if (target === undefined || target.id === listedId) return;
        chooseListed(target.id);

        if (from === undefined) return;

        const back = () => {
          const now = standingNow.current;

          if (now.listed !== target.id || now.open !== taskId) return;
          navigations.current += 1;
          const backed = navigations.current;
          chooseListed(from.id);

          if (over === undefined) leaveTask();
          else {
            openTask(
              over,
              () => undefined,
              () => {
                if (navigations.current === backed) leaveTask();
              },
            );
          }
        };

        toast({
          words: switchedNote(target.name),
          tone: STATUS_TONE.COMPLETE,
          glyph: GLYPH.WORKSPACE,
          action: { label: backNote(from.name), onPress: back },
        });
      };

      openTask(taskId, opened, undefined, stays);
    },
    [listedRows, workspacesNow, listedId, openTaskId, openTask, chooseListed, toast, leaveTask],
  );

  landHistory.current = (taskId) => {
    if (taskId !== boundFor) select(taskId, true);
  };

  const typedNames = useRef(drafts);
  typedNames.current = drafts;
  const typedNamesNow = useCallback(() => typedNames.current, []);

  const openNow = useRef(openTaskId);
  openNow.current = openTaskId;

  markTaskNow.current = usePinWrites(typedNamesNow).onMarkTask;

  const { taskAgentPins = NO_TASK_AGENT_PINS } = viewed;

  const pressCopy = () => {
    if (region.kind !== TASK_REGION.READY) return;
    copyWithToast(descriptionMarkdown(region.task), TASK_COPIED_NOTE);
  };

  const unreadTabs: readonly StripTab[] = input.unseenAgents.map((agent) => agentTab(agent));

  const runTaskMove = useSteadyDoor(({ taskId, workspaceId, quiet }: TaskMoveAsk) => {
    if (fixture !== undefined) return Promise.resolve(false);
    const choicesThen = workspaceChoices.current;

    return sendAct(ACT_KIND.TASKS_MOVE, { taskId, workspaceId })
      .catch(taskUnreached)
      .then((answer) => {
        if (!("failure" in answer)) {
          if (openNow.current === taskId && workspaceChoices.current === choicesThen) {
            listWorkspace(answer.workspaceId);
          }

          return true;
        }

        if (quiet !== true) {
          toast({
            replayUnmasked: true,
            words: MOVE_REFUSED_NOTE,
            tone: STATUS_TONE.DANGER,
            failure: {
              surface: FAILURE_SURFACE.TASK_MOVE,
              cause: answer,
              about: { taskId, workspaceId },
            },
          });
        }

        return false;
      });
  });

  const moveTaskOptions = useMemo(() => taskMoveMutation(runTaskMove), [runTaskMove]);
  const { mutateAsync: sendTaskMove } = useMutationCalls(moveTaskOptions);

  const moveTask = (
    taskId: string,
    workspaceId: string,
    told?: { readonly quiet: boolean },
  ): Promise<boolean> => sendTaskMove({ taskId, workspaceId, quiet: told?.quiet === true });

  const historySource = useMemo(
    (): DescriptionHistorySource => ({
      readPage: (taskId, before) => askAct(ACT_KIND.TASKS_REVISIONS, { taskId, before }),
      restore: (taskId, seq) => sendRestore({ taskId, seq }).then(({ restored }) => restored),
    }),
    [sendRestore],
  );

  const historyTaskId = region.kind === TASK_REGION.READY ? region.task.id : undefined;

  const historyShown = shown && historyOpen;
  const historyRead = useHistoryRows(historyShown ? historyTaskId : undefined);
  useHistoryOpenSpan(historyTaskId, historyShown, historyRead);

  const { mutate: retryHistory } = useMutationCalls(historyRetryMutation());

  const onRetryHistory = useCallback(() => {
    if (historyTaskId !== undefined) retryHistory({ taskId: historyTaskId });
  }, [retryHistory, historyTaskId]);

  const heldHistory = useMemo(
    () => ({
      rows: historyRead.rows,
      failed: historyRead.failed,
      pageable: historyRead.pageable,
      onRetry: onRetryHistory,
    }),
    [historyRead.rows, historyRead.failed, historyRead.pageable, onRetryHistory],
  );

  const history = useDescriptionHistory({
    source: historySource,
    taskId: historyTaskId,
    history: heldHistory,
    editedAt: region.kind === TASK_REGION.READY ? region.task.lastEdit?.at : undefined,
    name: region.kind === TASK_REGION.READY ? region.task.name : undefined,
    at: shown && historyOpen ? historyRoute.spot : undefined,
    seek: historySeek?.taskId === historyTaskId ? historySeek?.save : undefined,
    narrow: input.room === SHELL_ROOM.NARROW,
    onMove: historyRoute.onMove,
    onSought: () => setHistorySeek(undefined),
    onRestored: (undo) => sayRestored(toast, undo),
  });

  const openUnpinned = (taskId: string) => {
    setChosen((held) => (held !== undefined && pinOnTask(held.pin, taskId) ? undefined : held));
    select(taskId);
  };

  const arriveAt = (taskId: string, door: () => void, over = false) => {
    let moved = false;
    placeLeave.arrive(
      () => {
        moved = standTaskPlace(taskId, over);
      },
      () => {
        arrivedMove.current = moved;

        try {
          door();
        } finally {
          arrivedMove.current = undefined;
        }
      },
    );
  };

  const linkLanded = useRef<(() => void) | undefined>(undefined);

  const takeLinkLanded = (): (() => void) => {
    const landed = linkLanded.current ?? NOTHING;
    linkLanded.current = undefined;

    return landed;
  };

  const keepLinkLanded = () => {
    const landed = linkLanded.current;

    return (open: () => void) => {
      linkLanded.current = landed;

      try {
        open();
      } finally {
        linkLanded.current = undefined;
      }
    };
  };

  const standLinkedTask = (taskId: string) => {
    if (!standTaskPlace(taskId, true) && !opensTaskPlace) placeLeave.stays();
  };

  const linkArrive = (move: (free: boolean) => void, landed: () => void) => {
    const also = takeLinkLanded();
    placeLeave.arrive(move, () => {
      landed();
      also();
    });
  };

  const openOnDetails = (taskId: string) => {
    openUnpinned(taskId);

    if (sidePanel.fullScreen) sidePanel.onToggleFullScreen();

    if (input.room === SHELL_ROOM.NARROW) sidePanel.onSetOpen(false);
    mainTabs.onShow(taskId, MAIN_TAB.OVERVIEW);
  };

  const { newTask, shown: newTaskShown } = useNewTask({
    workspaceId: listedWorkspace?.id,
    agents,
    modelsRead,
  });

  const openHistory = (
    taskId: string,
    opening: {
      readonly save?: number | undefined;
      readonly spot?: HistorySpot;
      readonly workspace?: string;
    },
  ) => {
    const address = versionHistoryAddressOf(
      { task: listedRows.task, region, workspaces: viewed.workspaces, workspace: listedWorkspace },
      taskId,
      opening.workspace,
    );

    if (address === undefined) return;
    linkArrive(
      () => historyRoute.onOpen(address.workspace, address.task, opening.spot),
      () => {
        if (taskId !== boundFor) select(taskId, true);
        setHistorySeek(opening.save === undefined ? undefined : { taskId, save: opening.save });
      },
    );
  };

  const showTask = (taskId: string) => {
    if (taskId !== viewed.activeTaskId) select(taskId);
    else standTaskPlace(taskId);
  };

  const menus = useTaskMenus({ activeTaskId: viewed.activeTaskId, select, showTask });

  const liveOnTask = (taskId: string, tab: MainTab) => {
    if (isOverviewTab(tab) || tab.kind !== STRIP_TAB_KIND.AGENT) return true;
    const row = listCollections.agents.get(tab.agent);

    return row !== undefined && row.taskId === taskId && row.archivedAt === undefined;
  };

  const showColumnTab = (taskId: string, tab: MainTab) => {
    showTask(taskId);

    if (sidePanel.fullScreen) sidePanel.onToggleFullScreen();
    mainTabs.onShow(taskId, tab, liveOnTask(taskId, tab));
    onKeys(COLUMN.MAIN);
  };

  const showOwnedTab = (taskId: string, tab: SidePanelTab) => {
    const owner = sidePanel.ownerOf(taskId, tab);

    if (owner !== undefined) {
      mainTabs.onShow(taskId, agentTab(owner), liveOnTask(taskId, agentTab(owner)));
    }

    sidePanel.onShow(taskId, tab);
  };

  const showPanelTab = (taskId: string, tab: SidePanelTab) => {
    showTask(taskId);
    showOwnedTab(taskId, tab);
    onKeys(COLUMN.SIDE);
  };

  const standingTask = () => (!overPlan && !historyRoute.open ? viewed.activeTaskId : undefined);

  const showOverview = (place: OverviewPlace) => {
    if (sidePanel.fullScreen) sidePanel.onToggleFullScreen();
    onKeys(COLUMN.MAIN);

    if (onTasksTab(place, standingTask()) === ON_STANDING_TASK.OVERVIEW) {
      mainTabs.onChoose(MAIN_TAB.OVERVIEW);

      return;
    }

    showTask(place.taskId);
    mainTabs.onShow(place.taskId, MAIN_TAB.OVERVIEW);
  };

  const linkPanelTab = (place: TaskTabPlace, tab: SidePanelTab) => {
    if (onTasksTab(place, standingTask()) === ON_STANDING_TASK.BESIDE) {
      pressTab({ sidePanel, mainTabs, onKeys }, { kind: TAB_PRESS.PANEL, tab });
    } else showPanelTab(place.taskId, tab);

    setBesideAsked({ taskId: place.taskId, navigation: navigations.current });
  };

  const agentPullRequestOf = useAgentPullRequestAddress();

  const linkedHome = (workspace: string) => {
    const home = workspaceOfSlug(viewed.workspaces, workspace);

    return {
      id: home?.id ?? listedWorkspace?.id,
      list: () => {
        if (home !== undefined && home.id !== listedWorkspace?.id) chooseListed(home.id);
      },
    };
  };

  const showSource = (taskId: string, source: RevisionSource) => {
    showColumnTab(taskId, agentTab(source.agentId));
  };

  const showMention = (mention: DescriptionMention) => {
    const anchor = mention.kind === MENTION_KIND.SECTION ? mention.anchor : undefined;

    if (anchor === undefined) {
      openOnDetails(mention.taskId);

      return;
    }

    showOverview({ kind: LINK_DESTINATION.SECTION, taskId: mention.taskId, anchor });
    sectionAsks.current += 1;
    setSectionReveal({ taskId: mention.taskId, reveal: { anchor, ask: sectionAsks.current } });
  };

  showMissingTask.current = (taskId) => showMention({ kind: MENTION_KIND.TASK, taskId });

  const openAgentPage = (agentId: string, home?: string) => {
    const standing = input.agentView.agentId === agentId ? input.agentView.workspace : undefined;
    const listed = listedWorkspace === undefined ? undefined : stepOf(listedWorkspace);
    const workspace = standing ?? (home === "" ? undefined : home) ?? listed;

    if (workspace === undefined) return;
    input.agentView.onOpen(agentId, workspace);
    linkedHome(workspace).list();
  };

  const inboxIn = (workspaceId: string | undefined): string | undefined => {
    const shown = viewed.workspaces.find((each) => each.id === workspaceId) ?? listedWorkspace;

    return shown === undefined ? undefined : stepOf(shown);
  };

  const standInbox = (
    workspace: string | undefined,
    chosen: InboxChoice | undefined,
    landed: () => void = NOTHING,
  ) => {
    if (workspace === undefined) return;
    linkArrive(
      () => {
        if (chosen === undefined) routedInbox.onOpen(workspace);
        else routedInbox.onGoTo(chosen, workspace);
      },
      () => {
        landed();

        if (chosen !== undefined) routedInbox.onHold(chosen);
      },
    );
  };

  const revealThread = (pullRequest: NumberedAddress, thread: ThreadAsked) =>
    setThreadReveal((last) => ({
      pullRequest,
      threadId: thread.threadId,
      view: thread.view,
      ask: (last?.ask ?? 0) + 1,
    }));

  const revealMessage = (place: AgentPlaceOf<typeof LINK_DESTINATION.MESSAGE>, thread = false) => {
    messageAsks.current += 1;
    setMessageReveal({
      agentId: place.agentId,
      messageId: place.messageId,
      ask: messageAsks.current,
      ...(thread ? { thread } : undefined),
    });
  };

  const onAgentPullRequest = (
    agentId: string,
    then: (pullRequest: NumberedAddress | undefined) => void,
  ) => {
    const { agents, agentPullRequests, paging } = listCollections;
    const answer = () => then(agentPullRequestOf(agentId));
    const shown = () => paging.complete() || agents.get(agentId) !== undefined;

    if (agentPullRequests.isReady() && shown()) {
      answer();

      return;
    }

    const current = linkRead();
    const opening = keepLinkLanded();

    const landed = () => {
      if (current()) opening(answer);
    };

    agentPullRequests.onFirstReady(() => {
      if (shown()) landed();
      else paging.landed({ agentIds: [agentId], agentsOfTasks: [] }, landed);
    });
  };

  const openOnTask = (taskId: string, place: AgentPlace) => {
    const column = agentTab(place.agentId);
    const sideOf = (tab: SidePanelTab) => ({ tab, link: stripTabLink(tab, { taskId: taskId }) });

    switch (place.kind) {
      case LINK_DESTINATION.WORKER: {
        const tab = subagentTab(place.callId, { agent: place.agentId, task: "" });
        linkOnTask({ taskId: taskId, column, side: sideOf(tab) }, () => {
          showColumnTab(taskId, column);
          linkPanelTab({ ...place, taskId }, tab);
        });

        return;
      }

      case LINK_DESTINATION.CHANGES:
        onAgentPullRequest(place.agentId, (pullRequest) => {
          if (pullRequest === undefined) {
            linkOnTask({ taskId: taskId, column }, () => showColumnTab(taskId, column));

            return;
          }

          const tab = changesTab(pullRequest);
          linkOnTask({ taskId: taskId, side: sideOf(tab) }, () =>
            linkPanelTab({ ...place, taskId }, tab),
          );
        });

        return;

      case LINK_DESTINATION.PULL_REQUEST_THREAD:
        onAgentPullRequest(place.agentId, (pullRequest) => {
          if (pullRequest === undefined) {
            linkOnTask({ taskId: taskId, column }, () => showColumnTab(taskId, column));

            return;
          }

          const tab = changesTab(pullRequest);
          linkOnTask({ taskId: taskId, side: sideOf(tab) }, () => {
            sidePanel.onPullRequestView(tab, place.view);
            linkPanelTab({ ...place, taskId }, tab);
            revealThread(pullRequest, place);
          });
        });

        return;

      case LINK_DESTINATION.AGENT:
        linkOnTask({ taskId: taskId, column }, () => showColumnTab(taskId, column));

        return;
      case LINK_DESTINATION.MESSAGE:
        linkOnTask({ taskId: taskId, column }, () => {
          showColumnTab(taskId, column);
          revealMessage(place);
        });

        return;
    }
  };

  const openLink = (link: ReadLink, landed?: () => void) => {
    const number = taskNumberOf(link.place);

    if (number === undefined) {
      openLinked(link, landed);

      return;
    }

    const home = workspaceOfSlug(viewed.workspaces, link.workspace);

    const listed = listCollections.tasks.toArray.find(
      (task) => task.workspaceId === home?.id && taskLinkStep(task) === String(number),
    );

    if (listed !== undefined) {
      openLinked({ ...link, place: withTaskId(link.place, listed.id) }, landed);

      return;
    }

    navigations.current += 1;
    const current = linkRead();

    const opened = (taskId: string | undefined) => {
      if (!current()) return;
      openLinked(
        taskId === undefined ? link : { ...link, place: withTaskId(link.place, taskId) },
        landed,
      );
    };

    queryClient.fetchQuery(taskByNumberQueryOptions(link.workspace, number)).then(
      (found) => opened("taskId" in found ? found.taskId : undefined),
      () => opened(undefined),
    );
  };

  const openFoundAgent = (agent: AgentSummary, place: AgentPlace, home: string) => {
    if (agent.taskId !== null) {
      openOnTask(agent.taskId, place);

      return;
    }

    linkArrive(
      () => openAgentPage(agent.id, home),
      () => {
        if (place.kind === LINK_DESTINATION.MESSAGE) revealMessage(place);
      },
    );
  };

  const openAgentsPage = (agentId: string, pageId: string, home: string) => {
    const onAgent = (agent: AgentSummary | undefined) => {
      const taskId = agent?.taskId ?? null;

      if (taskId === null) {
        linkArrive(
          () => openAgentPage(agentId, home),
          () => setAgentPageAsked({ agentId, pageId }),
        );

        return;
      }

      const onTask = { kind: LINK_DESTINATION.PAGE, taskId, pageId } as const;
      const tab = pageTab(pageId);
      linkOnTask({ taskId, side: { tab, link: onTask } }, () => linkPanelTab(onTask, tab));
    };

    const listed = listedAgentIn(listCollections, agentId);

    if (listed !== undefined) {
      onAgent(listed);

      return;
    }

    const current = linkRead();
    const opening = keepLinkLanded();
    readAgentById(queryClient, agentId).then((agent) => {
      if (current()) opening(() => onAgent(agent));
    });
  };

  const openAgentPlace = (place: AgentPlace, home: string) => {
    const open = viewed.activeTaskId;
    const listed = listedAgentIn(listCollections, place.agentId);

    if (place.taskId !== undefined) openOnTask(place.taskId, place);
    else if (open !== undefined && agents.agentIds?.includes(place.agentId))
      openOnTask(open, place);
    else if (listed !== undefined) openFoundAgent(listed, place, home);
    else {
      const current = linkRead();
      const opening = keepLinkLanded();
      readAgentById(queryClient, place.agentId).then((agent) => {
        if (!current()) return;
        opening(() => {
          if (agent === undefined) linkArrive(() => openAgentPage(place.agentId, home), NOTHING);
          else openFoundAgent(agent, place, home);
        });
      });
    }
  };

  const openInboxItemOn = (
    workspace: string,
    place: InboxItemPlace,
    taskId: string | undefined,
  ) => {
    const holder = taskId === undefined ? undefined : listedRows.task(taskId);

    const linked = linkedHome(holder?.workspaceId ?? workspace);

    const chosen: InboxChoice =
      taskId === undefined
        ? { itemId: place.itemId, opened: true }
        : {
            taskId: taskId,
            ...("agentId" in place ? { itemAgentId: place.agentId } : undefined),
            itemId: place.itemId,
            opened: true,
          };

    standInbox(inboxIn(linked.id), chosen, linked.list);
  };

  const openInboxItemById = (place: InboxItemPlace) => {
    const standing = inboxView?.chosen;
    const asked = standing !== undefined && ("taskId" in standing || standing.opened === true);

    if (inboxView?.standingIn !== undefined && asked && standing.itemId === place.itemId) {
      standInbox(inboxView.standingIn, { ...standing, opened: true });

      if ("taskId" in standing) return;
    }

    const kept = keptItemHome(queryClient, place.itemId);

    const keptHome =
      kept === undefined
        ? undefined
        : kept.taskId === null
          ? listedAgentIn(listCollections, kept.agentId)?.workspaceId
          : listedRows.task(kept.taskId)?.workspaceId;

    if (kept !== undefined && keptHome !== undefined) {
      const found = {
        kind: LINK_DESTINATION.INBOX_ITEM,
        agentId: kept.agentId,
        itemId: place.itemId,
      };

      openInboxItemOn(keptHome, found, kept.taskId ?? undefined);

      return;
    }

    const current = linkRead();
    const opening = keepLinkLanded();
    readInboxItemHome(queryClient, place.itemId).then((home) => {
      if (!current()) return;
      opening(() => {
        if (home === undefined) {
          standInbox(inboxIn(listedWorkspace?.id), {
            itemId: place.itemId,
            opened: true,
          });

          return;
        }

        const found = {
          kind: LINK_DESTINATION.INBOX_ITEM,
          agentId: home.agentId,
          itemId: place.itemId,
        };

        openInboxItemOn(home.workspaceId, found, home.taskId ?? undefined);
      });
    });
  };

  const openInboxItem = (workspace: string, place: InboxItemPlace) => {
    const open = viewed.activeTaskId;
    const listed = "agentId" in place ? listedAgentIn(listCollections, place.agentId) : undefined;

    if ("taskId" in place) openInboxItemOn(workspace, place, place.taskId);
    else if (!("agentId" in place)) openInboxItemById(place);
    else if (open !== undefined && agents.agentIds?.includes(place.agentId))
      openInboxItemOn(workspace, place, open);
    else if (listed !== undefined) openInboxItemOn(workspace, place, listed.taskId ?? undefined);
    else {
      const current = linkRead();
      const opening = keepLinkLanded();
      readAgentById(queryClient, place.agentId).then((agent) => {
        if (!current()) return;
        opening(() => openInboxItemOn(workspace, place, agent?.taskId ?? undefined));
      });
    }
  };

  const openBoard = (home: Pick<Workspace, "id" | "slug"> | undefined) => {
    const shown = home ?? listedWorkspace;

    if (shown === undefined) return;
    routedBoard.onOpen(stepOf(shown));
  };

  const openPerson = (
    userId: string,
    name: string | undefined,
    home: Pick<Workspace, "id" | "slug"> | undefined,
    machineId?: string,
  ) => {
    const shown = home ?? listedWorkspace;

    if (shown === undefined) return;
    linkArrive(
      () => routedPerson.onOpen(userId, name, stepOf(shown), machineId),
      () => {
        navigations.current += 1;

        if (shown.id !== listedWorkspace?.id) chooseListed(shown.id);
      },
    );
  };

  const openAutomations = (to: AutomationsPlace, workspace: string) => {
    const linked = linkedHome(workspace);
    const shown = viewed.workspaces.find((each) => each.id === linked.id) ?? listedWorkspace;

    if (shown === undefined) return;

    if (routedAutomations.standsAt(to, stepOf(shown))) {
      routedAutomations.onOpen(to, stepOf(shown));
      linked.list();
      takeLinkLanded()();

      return;
    }

    linkArrive(() => routedAutomations.onOpen(to, stepOf(shown)), linked.list);
  };

  const goHome = () => leaveTask();

  const linkingTo = (step: LinkStep, open: () => void) => {
    linking.current = step;

    try {
      open();
    } finally {
      linking.current = undefined;
    }
  };

  const linkOnTask = (step: LinkStep, open: () => void) =>
    linkArrive(
      (free) => {
        if (free) linkingTo(step, () => standLinkedTask(step.taskId));
        else standLinkedTask(step.taskId);
      },
      () => linkingTo(step, open),
    );

  const arriveOnMention = (mention: DescriptionMention) =>
    arriveAt(mention.taskId, () => showMention(mention));

  const openRouted = ({ declared, link }: RoutedLink) => {
    const { workspace, place } = link;

    switch (declared) {
      case LINK_ROUTED_PLACE.COMMENT: {
        if (place.kind !== LINK_DESTINATION.COMMENT) return;
        const { taskId } = place;

        linkOnTask({ taskId: taskId, column: MAIN_TAB.OVERVIEW }, () => {
          showOverview(place);
          commentAsks.current += 1;
          setCommentReveal({ taskId, thread: place.threadId, ask: commentAsks.current });
        });

        return;
      }

      case LINK_ROUTED_PLACE.SECTION: {
        if (place.kind !== LINK_DESTINATION.SECTION) return;
        const { taskId, anchor } = place;
        linkOnTask({ taskId: taskId, column: MAIN_TAB.OVERVIEW }, () =>
          showMention({ kind: MENTION_KIND.SECTION, taskId: taskId, anchor }),
        );

        return;
      }

      case LINK_ROUTED_PLACE.PAGE: {
        if (place.kind !== LINK_DESTINATION.PAGE) return;
        const tab = pageTab(place.pageId);

        if ("agentId" in place) {
          openAgentsPage(place.agentId, place.pageId, workspace);

          return;
        }

        const step = { taskId: place.taskId, side: { tab, link: place } };
        linkOnTask(step, () => linkPanelTab(place, tab));

        return;
      }

      case LINK_ROUTED_PLACE.AGENT:
      case LINK_ROUTED_PLACE.MESSAGE:
      case LINK_ROUTED_PLACE.WORKER:
      case LINK_ROUTED_PLACE.CHANGES:
      case LINK_ROUTED_PLACE.PULL_REQUEST_THREAD:
        if (isAgentPlace(place)) openAgentPlace(place, workspace);

        return;
      case LINK_ROUTED_PLACE.HOME:
      case LINK_ROUTED_PLACE.BOARD:
        if (
          viewed.workspaces.length > 0 &&
          workspaceOfSlug(viewed.workspaces, workspace) === undefined
        ) {
          linkArrive(() => input.unknownWorkspaceView.onOpen(workspace), NOTHING);

          return;
        }

        linkArrive(() => {
          if (place.kind === LINK_DESTINATION.HOME) goHome();
          else openBoard(workspaceOfSlug(viewed.workspaces, workspace));
        }, linkedHome(workspace).list);

        return;
      case LINK_ROUTED_PLACE.TASK: {
        if (place.kind !== LINK_DESTINATION.TASK) return;
        const taskId = place.taskId;
        linkArrive(
          () => standLinkedTask(taskId),
          () => showMention({ kind: MENTION_KIND.TASK, taskId }),
        );

        return;
      }

      case LINK_ROUTED_PLACE.VERSION:
        if (place.kind !== LINK_DESTINATION.VERSION) return;
        openHistory(place.taskId, {
          spot: { revision: place.revision, opened: undefined, listed: false },
          workspace,
        });

        return;
      case LINK_ROUTED_PLACE.PERSON: {
        if (place.kind !== LINK_DESTINATION.PERSON) return;
        openPerson(
          place.userId,
          undefined,
          workspaceOfSlug(viewed.workspaces, workspace),
          place.machineId,
        );

        return;
      }

      case LINK_ROUTED_PLACE.INBOX: {
        if (place.kind !== LINK_DESTINATION.INBOX) return;
        const linked = linkedHome(workspace);
        standInbox(inboxIn(linked.id), undefined, linked.list);

        return;
      }

      case LINK_ROUTED_PLACE.INBOX_ITEM:
        if (place.kind === LINK_DESTINATION.INBOX_ITEM) openInboxItem(workspace, place);

        return;
      case LINK_ROUTED_PLACE.AUTOMATIONS:
        openAutomations({ kind: AUTOMATIONS_PAGE.LIST }, workspace);

        return;
      case LINK_ROUTED_PLACE.AUTOMATION:
        if (place.kind !== LINK_DESTINATION.AUTOMATION) return;
        openAutomations(
          { kind: AUTOMATIONS_PAGE.EDIT, automationId: place.automationId },
          workspace,
        );

        return;
      case LINK_ROUTED_PLACE.AUTOMATION_RUN:
        if (place.kind !== LINK_DESTINATION.AUTOMATION_RUN) return;
        openAutomations(
          { kind: AUTOMATIONS_PAGE.EDIT, automationId: place.automationId, runId: place.runId },
          workspace,
        );

        return;
      case LINK_ROUTED_PLACE.ADMIN:
        if (place.kind === LINK_DESTINATION.ADMIN) {
          const view = adminViewOfLink(place);
          linkArrive(() => routedAdmin.onOpen(view), NOTHING);
        }

        return;
    }
  };

  const openLinked = (link: ReadLink, landed: (() => void) | undefined) => {
    navigations.current += 1;
    const listedStep = listedWorkspace === undefined ? undefined : stepOf(listedWorkspace);
    const routed = routedLinkOf(router, link, input.taskView.workspaceNow() ?? listedStep);

    if (routed === undefined) return;
    linkLanded.current = landed;

    try {
      openRouted(routed);
    } finally {
      linkLanded.current = undefined;
    }
  };

  const showFile = (taskId: string, ref: CodeRef, commit: string | undefined) => {
    if (taskId === viewed.activeTaskId) {
      standTaskPlace(taskId);
      sidePanel.onOpenFile(ref, commit);

      return;
    }

    select(taskId);
    setFileFor({ taskId, ref, commit });
  };

  if (fileFor !== undefined && fileFor.taskId !== boundFor) setFileFor(undefined);
  const { onOpenFile } = sidePanel;
  useEffect(() => {
    if (fileFor === undefined || fileFor.taskId !== viewed.activeTaskId) return;
    setFileFor(undefined);
    onOpenFile(fileFor.ref, fileFor.commit);
  }, [fileFor, viewed.activeTaskId, onOpenFile]);

  const openTabs = mainTabs.tabs;
  const { onClose: closeMainTab, onDoze: dozeMainTab } = mainTabs;

  const keepColumnClosed = useCallback(
    (tab: MainTab) => {
      const at = openTabs
        .filter((each) => !isOverviewTab(each))
        .findIndex((each) => sameTab(each, tab));

      const task = viewed.activeTaskId;

      if (task !== undefined && at >= 0 && stripTabReopens(tab)) {
        const closed = { strip: CLOSED_TAB_STRIP.COLUMN, task, tab, at };
        setClosedTabs(withClosedTab(latestClosedTabs(), closed));
      }
    },
    [openTabs, viewed.activeTaskId, setClosedTabs, latestClosedTabs],
  );

  const closeColumnTab = useCallback(
    (tab: MainTab) => {
      keepColumnClosed(tab);
      closeMainTab(tab);
    },
    [keepColumnClosed, closeMainTab],
  );

  const dozeColumnTab = useCallback(
    (tab: MainTab) => {
      keepColumnClosed(tab);

      if (isOverviewTab(tab)) {
        closeMainTab(tab);

        return;
      }

      switch (tab.kind) {
        case STRIP_TAB_KIND.AGENT:
          dozeMainTab(tab);

          return;
        case STRIP_TAB_KIND.DRAFT:
          closeMainTab(tab);

          return;
        default:
          absurd(tab);
      }
    },
    [keepColumnClosed, closeMainTab, dozeMainTab],
  );

  const { strip: panelStrip, files: panelFiles, onClose: closePanelTab } = sidePanel;
  const endTerminal = useEndTerminalTab();

  const closeSidePanelTab = useCallback(
    (tab: SidePanelTab) => {
      if (stripTabEndsSession(tab)) endTerminal(tab);
      const at = panelStrip.findIndex((each) => sameTab(each, tab));
      const task = viewed.activeTaskId;

      if (task !== undefined && at >= 0 && stripTabReopens(tab)) {
        const file =
          !Predicate.isString(tab) && tab.kind === STRIP_TAB_KIND.FILE
            ? panelFiles.find((each) => each.path === tab.file)
            : undefined;

        const closed = { strip: CLOSED_TAB_STRIP.SIDE_PANEL, task, tab, at, file };
        setClosedTabs(withClosedTab(latestClosedTabs(), closed));
      }

      closePanelTab(tab);
    },
    [
      panelStrip,
      panelFiles,
      closePanelTab,
      viewed.activeTaskId,
      setClosedTabs,
      latestClosedTabs,
      endTerminal,
    ],
  );

  const drawsOnAnyTask = (closed: ClosedTab): boolean =>
    closed.strip !== CLOSED_TAB_STRIP.SIDE_PANEL ||
    !Predicate.isString(closed.tab) ||
    DRAWN_KINDS.some((kind) => kind === closed.tab);

  const standsOpen = (closed: ClosedTab): boolean =>
    closed.strip === CLOSED_TAB_STRIP.COLUMN
      ? mainTabs.tabs.some((each) => sameTab(each, closed.tab))
      : inboxView === undefined && sidePanel.strip.some((each) => sameTab(each, closed.tab));

  const drawsAgain = (closed: ClosedTab): boolean =>
    !standsOpen(closed) &&
    stripTabDrawsAgain(closed.tab, {
      openAgents: mainTabs.openAgents,
      taskAgents: agents.heldIds,
      pages: taskPages === undefined ? undefined : pages,
    });

  const reopenable = withUndrawnPassed(closedTabs, viewed.activeTaskId, drawsAgain, drawsOnAnyTask);

  const workingAgents = agents.workingIds ?? NO_IDS;

  const waitingAgents = useMemo(
    () => inboxWaiting.flatMap((task) => task.items.map((item) => item.agentId)),
    [inboxWaiting],
  );

  const awakeAgents = useMemo(
    () => [...new Set([...workingAgents, ...waitingAgents])],
    [workingAgents, waitingAgents],
  );

  const taskOnScreen = stateShown && page === TASKS_PAGE.TASK && !overPlan && !historyRoute.open;
  useTaskOpenSpan(openedTaskId, taskOnScreen, openTaskDocument);

  const pinnedHere = (tab: StripTab) => {
    const pin = stripTabPin(tab);

    if (pin === TAB_PIN.ACCOUNT)
      return taskAgentPins.some((each) => sameTab(agentTab(each.agentId), tab));

    return (
      pin === TAB_PIN.SIDEBAR &&
      viewed.activeTaskId !== undefined &&
      sidePanel.pins.some(
        (each) => "task" in each && each.task === viewed.activeTaskId && sameTab(each.tab, tab),
      )
    );
  };

  useIdleTabs({
    taskId: fixture === undefined ? viewed.activeTaskId : undefined,
    column:
      agents.agentIds === undefined
        ? undefined
        : {
            tabs: mainTabs.tabs,
            shown: taskOnScreen && !sidePanel.fullScreen ? mainTabs.tab : undefined,
            viewedAt: mainTabs.viewedAt,
            onViewedAt: mainTabs.onViewedAt,
            onIdle: dozeColumnTab,
            keeps: (tab) =>
              !stripTabClosesIdle(tab) ||
              pinnedHere(tab) ||
              (!isOverviewTab(tab) &&
                tab.kind === STRIP_TAB_KIND.AGENT &&
                (awakeAgents.includes(tab.agent) || input.unseenAgents.includes(tab.agent))),
          },
    panel:
      inboxView !== undefined
        ? undefined
        : {
            tabs: sidePanel.strip,
            shown: taskOnScreen && sidePanel.open ? sidePanel.tab : undefined,
            viewedAt: sidePanel.viewedAt,
            onViewedAt: sidePanel.onViewedAt,
            onIdle: closeSidePanelTab,
            keeps: (tab) => !stripTabClosesIdle(tab) || pinnedHere(tab),
          },
    awake: awakeAgents,
    onWake: mainTabs.onWake,
  });

  const reopenHere = (closed: ClosedTab) => {
    if (!drawsAgain(closed)) return;
    standTaskPlace(closed.task);

    if (closed.strip === CLOSED_TAB_STRIP.SIDE_PANEL) {
      sidePanel.onReopen(closed.tab, closed.at, closed.file);

      return;
    }

    if (sidePanel.fullScreen) sidePanel.onToggleFullScreen();
    mainTabs.onChoose(closed.tab);
    mainTabs.onMove(closed.tab, closed.at);
  };

  const nextReopened = () => {
    const waiting = latestReopenFor();
    const open = waiting.length === 0 ? viewed.activeTaskId : undefined;
    const stack = withUndrawnPassed(latestClosedTabs(), open, drawsAgain, drawsOnAnyTask);
    const closed = stack.at(-1);

    if (closed === undefined || (waiting.length > 0 && waiting[0]?.task !== closed.task)) return;

    return { waiting, stack, closed };
  };

  const takeClosedTab = () => {
    const next = nextReopened();

    if (next === undefined) return;
    const { waiting, stack, closed } = next;
    setClosedTabs(stack.slice(0, -1));

    if (waiting.length === 0 && closed.task === viewed.activeTaskId) {
      reopenHere(closed);

      return;
    }

    if (waiting.length === 0) select(closed.task);
    setReopenFor([...waiting, closed]);
  };

  const reopenClosedTab = () => {
    const task = nextReopened()?.closed.task;

    if (task !== undefined) arriveAt(task, takeClosedTab);
  };

  useEffect(() => {
    const waiting = latestReopenFor();

    if (waiting.length === 0 || waiting[0]?.task === boundFor) return;
    setReopenFor(NO_CLOSED_TABS);
    setClosedTabs([...latestClosedTabs(), ...waiting.toReversed()]);
  }, [boundFor, latestReopenFor, setReopenFor, latestClosedTabs, setClosedTabs]);
  const reopenNow = useRef(reopenHere);
  reopenNow.current = reopenHere;
  useEffect(() => {
    if (reopenFor.length === 0 || reopenFor[0]?.task !== viewed.activeTaskId) return;
    setReopenFor(NO_CLOSED_TABS);

    for (const closed of reopenFor) reopenNow.current(closed);
  }, [reopenFor, viewed.activeTaskId, setReopenFor]);

  const toggleSidePanel = () => {
    const task = viewed.activeTaskId;

    if (
      sidePanel.open ||
      sidePanel.strip.length > 0 ||
      inboxView !== undefined ||
      task === undefined
    ) {
      sidePanel.onToggle();

      return;
    }

    const stack = latestClosedTabs();

    const at = stack.findLastIndex(
      (closed) =>
        closed.strip === CLOSED_TAB_STRIP.SIDE_PANEL && closed.task === task && drawsAgain(closed),
    );

    const closed = stack[at];

    if (closed !== undefined) {
      setClosedTabs(stack.toSpliced(at, 1));
      reopenHere(closed);

      return;
    }

    const closedKind = sidePanel.closedTabs.findLast((tab) => DRAWN_KINDS.includes(tab));

    if (closedKind === undefined) sidePanel.onToggle();
    else sidePanel.onChoose(closedKind);
  };

  const shutsWhole = sidePanel.fullScreenOnly;
  const paneOver = { routed: routedInbox.open, taskId: boundFor };
  const paneBack = () => backs.pane(paneOver, () => sidePanel.onSetOpen(false));

  const closePane = (tab: SidePanelTab) => {
    const last = sidePanel.strip.length === 1 && sidePanel.strip.some((one) => sameTab(one, tab));
    closeSidePanelTab(tab);

    if (last) paneBack();
  };

  const panelWays = shutsWhole
    ? { onToggle: paneBack, onToggleFullScreen: paneBack, onClose: closePane }
    : { onToggle: toggleSidePanel, onClose: closeSidePanelTab };

  const steady = useSteadyDoors<TasksControl>({
    page,
    shown,
    signedIn,
    me: fixture === undefined ? input.accountId : tasksFixture?.fixtureReader(input.run),
    typedNames: drafts,
    pendingTasks,
    ...(viewed.taskWorkspaces === undefined
      ? undefined
      : { taskWorkspaces: viewed.taskWorkspaces }),
    workspaces: viewed.workspaces,
    workspace: listedWorkspace,
    onChooseWorkspace: chooseWorkspace,
    onStepIn: stepIn,
    onLeftWorkspace: (workspaceId) => {
      const others = viewed.workspaces.filter((each) => each.id !== workspaceId);
      const next = others.find((each) => each.personal === true) ?? others[0];
      navigations.current += 1;

      if (next !== undefined) chooseListed(next.id);
      leaveTask();
    },
    activeTaskId: viewed.activeTaskId,
    hostTaskId: openTaskId,
    taskOnScreen,
    boundFor,
    onPointTask: pointTask,
    listFailed: viewed.listStatus === TASKS_READ.FAILED,
    ...(viewed.listStatus === TASKS_READ.FAILED && viewed.listFailure !== undefined
      ? { listFailure: viewed.listFailure }
      : undefined),
    listRead: viewed.listStatus === TASKS_READ.READY,
    listStanding: taskListStanding(viewed),
    listKept: viewed.listKept === true && viewed.listStatus !== TASKS_READ.READY,
    region,
    copy: { onPress: pressCopy },
    mainTabs: { ...mainTabs, onClose: closeColumnTab },
    sidePanel: { ...sidePanel, ...panelWays },
    unreadTabs,
    pages: taskPages,
    agents,
    history: {
      ...history,
      open: historyOpen,
      onList: () =>
        backs.list(ROUTED_PLACE.VERSION_HISTORY, historyRoute.listAddress, history.onList),
    },
    onOpenHistory: (taskId: string, save?: number) => openHistory(taskId, { save }),
    onSelect: (taskId) => arriveAt(taskId, () => openOnDetails(taskId), true),
    onRestoreTask: (taskId, over) => arriveAt(taskId, () => openUnpinned(taskId), over),
    onStandTask: () => {
      if (boundFor !== undefined) standTaskPlace(boundFor);
    },
    taskView: { taskId: taskRouted },
    onArriveTask: (taskId: string) => {
      if (boundNow(taskId)) return;
      setChosen((held) => (held !== undefined && pinOnTask(held.pin, taskId) ? undefined : held));
      select(taskId);
    },
    onShowAgent: (taskId, agentId) =>
      arriveAt(taskId, () =>
        openOnTask(taskId, { kind: LINK_DESTINATION.AGENT, taskId: taskId, agentId }),
      ),
    onShowColumnTab: (taskId, tab, over) =>
      arriveAt(taskId, () => showColumnTab(taskId, tab), over),
    onShowPanelTab: (taskId, tab, over) => arriveAt(taskId, () => showPanelTab(taskId, tab), over),
    tabKeys,
    onTabKeys: onKeys,
    takeTabKeys: takeKeys,
    inboxShown: shownInbox,
    onThreadsShown: setThreadsShown,
    onThreadsLeft,
    agentThreads,
    managerPages,
    inboxView: {
      onClear: () => backs.list(ROUTED_PLACE.INBOX, routedInbox.listAddress, routedInbox.onClear),
      single: inboxView !== undefined && inboxSingle,
      onSingle: setInboxSingle,
      pages: inboxView === undefined ? undefined : panelPageLines,
      onTaskAgents: inboxTaskAgents.onRead,
    },
    agentView: {
      agentId: agentView?.agentId,
      onOpen: (agentId: string, home?: string) => openAgentPage(agentId, home),
    },
    onOpenPerson: (userId: string, name?: string, workspaceId?: string) => {
      openPerson(
        userId,
        name,
        workspaceId === undefined
          ? undefined
          : viewed.workspaces.find((each) => each.id === workspaceId),
      );
    },
    onAutomationRuns: (shown: boolean) => {
      if (shown) routedAutomations.onRuns(true);
      else {
        const setup = () => routedAutomations.onRuns(false);
        backs.list(ROUTED_PLACE.AUTOMATIONS, routedAutomations.setupAddress, setup);
      }
    },
    onShowFile: (taskId, ref, commit) => arriveAt(taskId, () => showFile(taskId, ref, commit)),
    onShowSource: (taskId, source) => arriveAt(taskId, () => showSource(taskId, source)),
    onShowTask: (taskId) => arriveAt(taskId, () => openOnDetails(taskId)),
    onShowMention: arriveOnMention,
    onOpenLink: (link: ReadLink, landed?: () => void) => openLink(link, landed),
    messageReveal,
    onMessageRevealed: (ask) => setMessageReveal((last) => (last?.ask === ask ? undefined : last)),
    onRevealMessage: revealMessage,
    threadReveal,
    onThreadRevealed: (ask) => setThreadReveal((last) => (last?.ask === ask ? undefined : last)),
    onRevealThread: revealThread,
    sectionReveal,
    commentReveal,
    onCommentRevealed: (ask) => setCommentReveal((last) => (last?.ask === ask ? undefined : last)),
    onSectionRevealed: (ask) =>
      setSectionReveal((last) => (last?.reveal.ask === ask ? undefined : last)),
    onShowInbox: ({
      taskId,
      itemId,
      itemAgentId,
    }: {
      readonly taskId: string;
      readonly itemId?: string;
      readonly itemAgentId?: string;
    }) => {
      const chosen =
        itemId === undefined
          ? undefined
          : itemAgentId === undefined
            ? { taskId, itemId, opened: true as const }
            : { taskId, itemAgentId, itemId, opened: true as const };

      const home = listedRows.task(taskId)?.workspaceId;
      standInbox(inboxIn(home ?? listedWorkspace?.id), chosen);
    },
    onOpenPinnedTab: (pin: SidebarPin) =>
      placeLeave.arrive(
        () => standTaskPlace(pin.task, true),
        () => {
          const { tab } = pin;
          setChosen({ pin, over: openTaskId });

          if (Predicate.isString(tab) || tab.kind !== STRIP_TAB_KIND.AGENT) {
            showPanelTab(pin.task, tab);

            return;
          }

          openOnTask(pin.task, {
            kind: LINK_DESTINATION.AGENT,
            taskId: pin.task,
            agentId: tab.agent,
          });
        },
      ),
    chosenPin: chosenPinOf(chosen, boundFor),
    onReopenClosedTab: reopenable.length === 0 ? undefined : reopenClosedTab,
    ...menus,
    onMoveTask: moveTask,
    moveTask: moveTaskOptions,
    onRetryList: () => refreshTasks(),
    newTask,
    onLeaveTask: () => leaveTask(),
    onGoHome: goHome,
    onLeaveRouted: () => {
      standTaskPlace(boundForNow(), true, true);
    },
    onUnbindTask: unbindTask,
    atHome: homeOpen && boundFor === undefined,
    taskPlaceStands: input.place === undefined || input.place.binding === PLACE_BINDING.TASK,
    typedNamesNow,
    onDraftName: draftName,
    placeLeave,
    agentsCarried,
  });

  return { control: steady, newTaskShown };
}
