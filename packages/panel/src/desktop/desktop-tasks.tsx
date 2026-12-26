import type { AgentStatus } from "@repo/features/agent-wire";
import { ENTITY_KIND } from "@repo/features/entity-kind";
import { taskHolder, waitingByAgent } from "@repo/features/inbox-list-model";
import type { InboxItem } from "@repo/features/inbox-wire";
import {
  LINK_DESTINATION,
  type NumberedAddress,
  pullRequestAddressOf,
} from "@repo/features/link-grammar";
import type { PagePlace } from "@repo/features/page-wire";
import { FAILURE_CONDITION, FAILURE_SURFACE } from "@repo/features/shown-failure";
import { SURFACE_KIND } from "@repo/features/surface-open";
import type { TaskBlockRequest, TaskStanding, TaskSummary } from "@repo/features/task-wire";
import { RENAME_FAILED_NOTE, TASK_REGION, TASKS_PAGE } from "@repo/features/tasks-model";
import {
  placeOfCommentTarget,
  placeOfTaskTarget,
  TOOL_TARGET,
  type ToolTarget,
} from "@repo/features/tool-call-model";
import { taskKey } from "@repo/features/workspace-key";
import type { Workspace } from "@repo/features/workspace-wire";
import { INTRO } from "@repo/settings";
import { APP_COMMAND } from "@repo/settings/shortcuts";
import {
  EmptyState,
  ERROR_STATE_PLACEMENT,
  ErrorState,
  FILL_ELEMENT,
  Fill,
  NOT_FOUND_THING,
  NotFound,
  Skeleton,
  TOOLBAR_INSET,
  TOOLBAR_LOOK,
  Toolbar,
  useHeadingAway,
  useMinute,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import {
  agentOfTab,
  agentTab,
  cloudBrowserTab,
  draftTab,
  followedAgent,
  pageTab,
  STRIP_TAB_KIND,
  sameTab,
  subagentTab,
  TAB_WORDS,
} from "@repo/ui/tab-strip-model";
import { useInlineRename } from "@repo/ui/use-inline-rename";
import { useMutation } from "@tanstack/react-query";
import { Struct } from "effect";
import {
  Activity,
  Fragment,
  memo,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useAppCommand } from "../app-commands.js";
import { AutomationDirectory } from "../automation-directory.js";
import { LinkWorkspaceProvider } from "../copy-link-item.js";
import { EntityGlyph, TaskStatusGlyph } from "../entities/entity-glyph.js";
import { failureShown, unreadShown } from "../failure-report.js";
import { FindScope } from "../find-in-tab.js";
import { useShownWhileKept } from "../kept-pool.js";
import { MemberDirectory } from "../member-directory.js";
import { PageIntro } from "../page-intro.js";
import { PlaceholderScope } from "../placeholder-scope.js";
import { useBackToOr } from "../places/narrow-backs.js";
import { HERE } from "../places/pressed-address.js";
import { useAutomationsDoor, useVersionHistoryDoor } from "../places/routed-doors.js";
import { renameWrite } from "../rename-write.js";
import { SHELL_ROOM, type ShellRoom } from "../shell-room.js";
import { useSteadyDoor, useSteadyDrawRead } from "../steady-door.js";
import { useNamedTask, useParentTask, useTaskListCollections } from "../task-list-collections.js";
import { AgentCard, agentSubject } from "../tasks/agent-ref.js";
import { AgentViewers } from "../tasks/agent-viewers.js";
import { AUTOMATIONS_PAGE } from "../tasks/automations-place.js";
import { useChangesPeopleOf } from "../tasks/changes-people.js";
import { startCloudDraft, useCloudBrowserTabs } from "../tasks/cloud-browser-tabs.js";
import { CommentFocusScope } from "../tasks/comment-focus.js";
import {
  DescriptionBody,
  type DescriptionRoom,
  ListedDescriptionBody,
  type SectionLinks,
  type TitleRename,
} from "../tasks/description-body.js";
import { DescriptionCommentsProvider } from "../tasks/description-comments-control.js";
import { useDescriptionEdit, useDescriptionRetry } from "../tasks/description-doors.js";
import { useDescriptionOutlineDoor } from "../tasks/description-outline.js";
import { editAgentsOf, useEditAgents } from "../tasks/edit-ref.js";
import type { FeedTasks } from "../tasks/inbox-feed.js";
import { keyedItem } from "../tasks/inbox-model.js";
import { MediaCommentsProvider } from "../tasks/media-comments-context.js";
import type { OpenFileLines } from "../tasks/mention-chip.js";
import { peopleOf } from "../tasks/pull-request-card.js";
import { TaskOrigin } from "../tasks/pull-request-origin.js";
import { SkillFiles } from "../tasks/skill-chip.js";
import { TAB_KIND } from "../tasks/tab-look.js";
import { COLUMN, pressTab, TAB_PRESS, type TabPressed } from "../tasks/tab-press.js";
import { TaskMentions, useHeldTaskMentions } from "../tasks/task-mentions.js";
import { taskLinkDestination, useOfferTaskRename } from "../tasks/task-menu-items.js";
import type { TaskRelationsDoor } from "../tasks/task-relation-menu.js";
import { TASK_RENAME_TERMS, useTaskRename } from "../tasks/task-rename.js";
import { TASK_OPEN_MENU, useRepositoryChooser } from "../tasks/task-repository-menus.js";
import type { TaskRepositoryDoor, TaskStandingDoor } from "../tasks/task-standing.js";
import { isOverviewTab, MAIN_TAB, PULL_REQUEST_VIEW } from "../tasks/task-tab-model.js";
import { agentsNow, useTaskAgentName, useTaskPullRequestsOf } from "../tasks/use-agents.js";
import { useDescriptionComments } from "../tasks/use-description-comments.js";
import { useInboxWaitingTasks } from "../tasks/use-inbox-slices.js";
import type { MainTab } from "../tasks/use-main-tabs.js";
import { OpenAddressesHere, openPullRequestsHere, useOpenPlace } from "../tasks/use-open-link.js";
import { usePins } from "../tasks/use-pin-writes.js";
import type { SidePanelControl, SidePanelTab } from "../tasks/use-side-panel.js";
import { useTaskInbox } from "../tasks/use-task-inbox.js";
import { type TaskLooks, useMarkedUnread } from "../tasks/use-task-looks.js";
import { useTaskRelationWrites } from "../tasks/use-task-relation-writes.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";
import { useWindowAccount } from "../tasks/window-account.js";
import type { MenuEntry } from "./action-menu.js";
import { useAgentDraftDoors, useAgentTerminalDoors } from "./agent-actions.js";
import { ChiefOfStaffHome } from "./agent-page-frame.js";
import { AgentInboxFeed } from "./agent-threads.js";
import {
  AutomationRunSteps,
  automationTrail,
  openRunAgent,
  RunFiringWords,
  RunPullRequestChip,
  runPullRequestUrl,
  TaskRunStrip,
  useAutomationRunPlace,
  useTaskRun,
} from "./automation-agent-run.js";
import {
  AgentPane,
  MainTabBars,
  mainTabLabel,
  newAgentStarts,
  showAgentsColumn,
  TabCallButton,
  TaskTopbar,
} from "./main-tabs.js";
import { OverviewAgents } from "./overview-agents.js";
import { OverviewHead } from "./overview-head.js";
import {
  PhoneBack,
  PhoneHead,
  PlaceMore,
  phoneBar,
  phoneFindGroups,
  type TaskHeadBack,
} from "./phone-head.js";
import type { RelatedTasksControl } from "./related-tasks.js";
import { SHELL_MARK, useShellMark } from "./shell-marks.js";
import {
  listedAgentOf,
  SIDE_PANEL_HOST,
  SidePanel,
  type SidePanelDrawing,
  SidePanelSkeleton,
  showPullRequest,
  taskCards,
  useColumnFocus,
  useSidePanelDrawing,
} from "./side-panel.js";
import { useStrandedTaskBanner } from "./stranded-task-banner.js";
import { type DocumentMenu, type ShownTab, useTabViews } from "./strip-tabs.js";
import { tabCard } from "./tab-card.js";
import { openedTaskOf, useTaskMenuItems, useTaskRowTab, useTaskShortcuts } from "./task-actions.js";
import { taskCardOf } from "./task-card.js";
import {
  HOME_BACK,
  screenBack,
  TASK_PANE,
  TaskHead,
  type TaskPane,
  taskPaneOf,
} from "./task-pane-switcher.js";
import { useStandingDoor } from "./task-row-parts.js";

const TASK_PAGE_SURFACES = [SURFACE_KIND.TASK] as const;

const NO_WAITING: readonly InboxItem[] = [];

const OVERVIEW_INTRO = <PageIntro intro={INTRO.TASK_OVERVIEW} />;

function TaskPage({
  areaRef,
  columnRef,
  panelOpen,
  fullScreen,
  barless = false,
  tabs,
  column,
  children,
}: {
  areaRef?: ((area: HTMLDivElement | null) => (() => void) | undefined) | undefined;
  columnRef?: ((column: HTMLElement | null) => void) | undefined;
  panelOpen: boolean;
  fullScreen: boolean;
  barless?: boolean;
  tabs?: React.ReactNode;
  column: React.ReactNode;
  children?: React.ReactNode;
}): React.JSX.Element {
  useShellMark(SHELL_MARK.TASK_PAGE);

  return (
    <div
      ref={areaRef}
      className="desktop-task relative flex min-h-0 flex-1"
      data-panel-open={String(panelOpen)}
      data-panel-beside={panelOpen && !fullScreen ? "true" : undefined}
      data-barless={barless ? "true" : undefined}
    >
      {tabs}
      <Fill ref={columnRef} className="desktop-task-main" hidden={fullScreen}>
        {column}
      </Fill>
      {children}
    </div>
  );
}

function TaskBody({ children }: { children: React.ReactNode }): React.JSX.Element {
  return <div className="desktop-description-body relative flex min-h-0 flex-1">{children}</div>;
}

function TaskTopbarRow({
  hidden,
  tabbed,
  besidePanel,
  children,
}: {
  hidden: boolean;
  tabbed: boolean;
  besidePanel?: number | undefined;
  children: React.ReactNode;
}): React.JSX.Element {
  const beside =
    besidePanel === undefined ? undefined : { "--task-panel-beside": `${besidePanel}px` };

  return (
    <div
      className={hidden ? "task-topbar" : "task-topbar contents"}
      hidden={hidden}
      data-tabbed={tabbed ? "true" : undefined}
      data-panel-beside={beside === undefined ? undefined : "true"}
      style={beside}
    >
      {children}
    </div>
  );
}

function TaskTabsRow({
  hidden,
  children,
}: {
  hidden: boolean;
  children: React.ReactNode;
}): React.JSX.Element {
  useShellMark(hidden ? undefined : SHELL_MARK.AGENTS_ROW);

  return (
    <div className={hidden ? undefined : "task-tabs contents"} hidden={hidden}>
      {children}
    </div>
  );
}

function TaskPageSkeleton({
  drawing,
  head,
}: {
  drawing: SidePanelDrawing;
  head?: React.ReactNode;
}): React.JSX.Element {
  const { panel, ...frame } = drawing;

  return (
    <>
      {head}
      {head === undefined ? (
        <TaskTopbarRow
          hidden={false}
          tabbed
          besidePanel={panel === undefined || panel.fullScreen ? undefined : panel.width}
        >
          <Toolbar measure />
        </TaskTopbarRow>
      ) : null}
      <TaskPage
        panelOpen={panel !== undefined}
        fullScreen={panel?.fullScreen === true}
        tabs={
          head === undefined ? (
            <TaskTabsRow hidden={false}>
              <Toolbar start={TOOLBAR_INSET.COLUMN} look={TOOLBAR_LOOK.TABS} measure />
            </TaskTabsRow>
          ) : null
        }
        column={
          <TaskBody>
            <Fill className="desktop-task-column">
              <AgentColumn>{null}</AgentColumn>
            </Fill>
          </TaskBody>
        }
      >
        {panel === undefined ? null : <SidePanelSkeleton drawing={frame} panel={panel} />}
      </TaskPage>
    </>
  );
}

function TaskWaitHead({
  away,
  reading,
}: {
  away: TaskHeadBack;
  reading: boolean;
}): React.JSX.Element {
  return (
    <PhoneHead
      place="task"
      start={<PhoneBack back={away} />}
      title={reading ? <TaskTitleSkeleton /> : null}
      end={null}
    />
  );
}

const TASK_TITLE_SKELETON = "50%";

function TaskTitleSkeleton(): React.JSX.Element {
  return <Skeleton width={TASK_TITLE_SKELETON} />;
}

function AgentColumn({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <Fill as={FILL_ELEMENT.SECTION} className="desktop-agent">
      {children}
    </Fill>
  );
}

function CopyChord({ copy }: { copy: TasksControl["copy"] }): null {
  useAppCommand(APP_COMMAND.COPY_CONTENT, copy.onPress);

  return null;
}

function NewTabChord({ onNewTab }: { onNewTab: () => void }): null {
  useAppCommand(APP_COMMAND.NEW_TAB, onNewTab);

  return null;
}

const PHONE_THING = {
  [TASK_PANE.OVERVIEW]: "Task",
  [TASK_PANE.AGENT]: "Agent",
  [TASK_PANE.PANEL]: "Tab",
} as const satisfies Record<TaskPane, string>;

const PHONE_PATH_STEP = " › ";

function phonePath(
  task: { readonly repository?: string | null | undefined; readonly number?: number | undefined },
  workspaceName: string,
): string | undefined {
  const key =
    task.number === undefined || workspaceName === ""
      ? undefined
      : taskKey(workspaceName, task.number);

  const steps = [task.repository ?? undefined, key].filter((step) => step !== undefined);

  return steps.length === 0 ? undefined : steps.join(PHONE_PATH_STEP);
}

const OPEN_PARENT = "Open parent task";

function parentItem(parent: TaskSummary, onOpen: (taskId: string) => void): MenuEntry {
  return {
    label: OPEN_PARENT,
    detail: parent.name,
    icon:
      parent.status === undefined ? (
        <EntityGlyph kind={ENTITY_KIND.PLAN} />
      ) : (
        <TaskStatusGlyph status={parent.status} />
      ),
    onSelect: () => onOpen(parent.id),
  };
}

const DISCARD_DRAFT = "Discard draft";

function discardDraftItem(onSelect: () => void): MenuEntry {
  return { label: DISCARD_DRAFT, icon: <GLYPH.DELETE />, onSelect };
}

function useDocumentDrawn(taskId: string | undefined, shown: boolean): boolean {
  const [held, setHeld] = useState({ taskId, drawn: shown });
  const drawn = shown || (held.taskId === taskId && held.drawn);

  if (held.taskId !== taskId || held.drawn !== drawn) setHeld({ taskId, drawn });

  return drawn;
}

function openedOf(
  region: TasksControl["region"],
  listed: TaskSummary | undefined,
): TaskSummary | undefined {
  switch (region.kind) {
    case TASK_REGION.MISSING:
      return undefined;
    case TASK_REGION.READY:
      return region.task;
    default:
      return listed;
  }
}

function homeOf(
  workspaces: TasksControl["workspaces"],
  opened: TaskSummary | undefined,
): Workspace | undefined {
  return opened === undefined
    ? undefined
    : workspaces.find((each) => each.id === opened.workspaceId);
}

function OpenedTaskMembers({
  tasks,
  children,
}: {
  tasks: Pick<TasksControl, "region" | "activeTaskId" | "typedNames" | "workspaces" | "me">;
  children: ReactNode;
}): React.JSX.Element {
  const opened = openedOf(tasks.region, useNamedTask(tasks.activeTaskId, tasks.typedNames));

  return (
    <MemberDirectory workspace={homeOf(tasks.workspaces, opened)} readerId={tasks.me}>
      {children}
    </MemberDirectory>
  );
}

type DescriptionTasks = FeedTasks &
  RelatedTasksControl &
  Pick<
    TasksControl,
    | "activeTaskId"
    | "agentThreads"
    | "agentsCarried"
    | "commentReveal"
    | "history"
    | "inboxShown"
    | "mainTabs"
    | "onCloseMenu"
    | "onCommentRevealed"
    | "onDraftName"
    | "onLeaveTask"
    | "onSectionRevealed"
    | "onSelect"
    | "onShowInbox"
    | "onThreadsLeft"
    | "onThreadsShown"
    | "openMenu"
    | "placeLeave"
    | "sectionReveal"
    | "sidePanel"
    | "tabKeys"
    | "takeTabKeys"
    | "taskOnScreen"
    | "unreadTabs"
  >;

function DescriptionDocument({
  tasks,
  looks,
  room,
  away,
}: {
  tasks: DescriptionTasks;
  looks: TaskLooks;
  room: ShellRoom;
  away: TaskHeadBack;
}): React.JSX.Element {
  const collections = useTaskListCollections();
  const { region } = tasks;
  const pins = usePins(tasks.typedNamesNow);
  const account = useWindowAccount();
  const [shownTab, setShownTab] = useState<ShownTab | undefined>(undefined);
  const [shownAgentTab, setShownAgentTab] = useState<ShownTab | undefined>(undefined);
  const phone = room === SHELL_ROOM.NARROW;
  const drawing = useSidePanelDrawing(tasks.sidePanel);
  const views = useTabViews();
  const inboxTaskId = region.kind === TASK_REGION.READY ? region.task.id : undefined;

  const agentBrowsers = useCloudBrowserTabs(
    inboxTaskId === undefined ? undefined : { taskId: inboxTaskId },
    phone,
  );

  const inboxWaiting = useInboxWaitingTasks();

  const inbox = useTaskInbox({
    taskId: inboxTaskId,
    shown: tasks.shown,
    onScreen: inboxTaskId !== undefined && tasks.inboxShown === inboxTaskId,
    waiting: inboxWaiting.some((task) => task.taskId === inboxTaskId),
    readerId: tasks.me,
    agents: tasks.agents,
  });

  const listedActive = useNamedTask(tasks.activeTaskId, tasks.typedNames);

  const descriptionShown = isOverviewTab(tasks.mainTabs.tab) && !tasks.sidePanel.fullScreen;

  const commentsTaskId = useShownWhileKept(tasks.shown) ? tasks.activeTaskId : undefined;

  const comments = useDescriptionComments(
    useMemo(
      () => (commentsTaskId === undefined ? undefined : { taskId: commentsTaskId }),
      [commentsTaskId],
    ),
    tasks.taskOnScreen && descriptionShown,
  );

  const commentAsk = tasks.commentReveal?.taskId === inboxTaskId ? tasks.commentReveal : undefined;
  const commentsRead = comments?.read === true;
  const { onCommentRevealed } = tasks;
  useEffect(() => {
    if (commentAsk === undefined || inboxTaskId === undefined || !commentsRead || !tasks.shown)
      return;
    onCommentRevealed(commentAsk.ask);
  }, [commentAsk, inboxTaskId, commentsRead, tasks.shown, onCommentRevealed]);
  const { onArea: setArea, focus, setFocus } = useColumnFocus(tasks.tabKeys, tasks.takeTabKeys);
  const [column, setColumn] = useState<HTMLElement | null>(null);
  const [documentBox, setDocumentBox] = useState<HTMLElement | null>(null);
  const outline = useDescriptionOutlineDoor();
  const headingTask = region.kind === TASK_REGION.READY ? region.task.id : undefined;
  const columnHeld = useMemo(() => ({ current: column }), [column]);

  const now = useMinute();
  const { open: onOpenAutomations } = useAutomationsDoor(tasks);
  const historyDoor = useVersionHistoryDoor(tasks);

  const openAutomation = useCallback(
    (automationId: string) => onOpenAutomations({ kind: AUTOMATIONS_PAGE.EDIT, automationId }),
    [onOpenAutomations],
  );

  const { onChoose: chooseColumnTab } = tasks.mainTabs;

  const showOverview = useSteadyDoor(() => {
    if (tasks.sidePanel.fullScreen) tasks.sidePanel.onToggleFullScreen();
    chooseColumnTab(MAIN_TAB.OVERVIEW);
  });

  const showSide = () => setFocus(COLUMN.SIDE);
  const terminalDoors = useAgentTerminalDoors(tasks.sidePanel, showSide);
  const [refusal, setRefusal] = useState<{ taskId: string; note: string } | undefined>(undefined);
  const read = region.kind === TASK_REGION.READY ? region.task : undefined;

  const opened = openedOf(region, listedActive);

  const taskId = opened?.id;
  const documentDrawn = useDocumentDrawn(taskId, isOverviewTab(tasks.mainTabs.tab));

  const documentHeld = useMemo(
    () => ({
      current: !phone || headingTask === undefined || !documentDrawn ? null : documentBox,
    }),
    [documentBox, headingTask, phone, documentDrawn],
  );

  const descriptionHeading = useHeadingAway(columnHeld, documentHeld);
  const renaming = useMutation(useTaskRename(tasks.typedNamesNow));
  const rename = useInlineRename(taskId, renameWrite(renaming, TASK_RENAME_TERMS));
  const barRenaming = useMutation(useTaskRename(tasks.typedNamesNow));
  const barRename = useInlineRename(taskId, renameWrite(barRenaming, TASK_RENAME_TERMS));

  const beginRename = useSteadyDoor(() => {
    if (room === SHELL_ROOM.NARROW) rename.begin();
    else barRename.begin();
  });

  useOfferTaskRename(taskId, beginRename);

  const listedOpened = useNamedTask(opened?.id, tasks.typedNames);
  const listedOpen = opened === undefined ? undefined : (listedOpened ?? opened);
  const parent = useParentTask(listedOpen, tasks.typedNames);

  const stranded = useStrandedTaskBanner(tasks, listedOpen);

  const openMention = tasks.onShowMention;
  const revealed = tasks.sectionReveal;
  const { mainTabs, sidePanel, agents, agentThreads } = tasks;

  const viewedAgent = phone
    ? undefined
    : followedAgent(mainTabs.tab, { shown: tasks.shown, covered: sidePanel.fullScreen });

  const backToOr = useBackToOr();

  const onPressTab = (pressed: TabPressed) =>
    pressTab({ sidePanel, mainTabs, onKeys: setFocus }, pressed);

  const openMentionedFile = (path: string, lines: OpenFileLines | undefined) =>
    onPressTab(
      lines === undefined
        ? { kind: TAB_PRESS.FILE, ref: { path } }
        : {
            kind: TAB_PRESS.FILE,
            ref: { path, startLine: lines.startLine, endLine: lines.endLine },
            commit: lines.commit,
          },
    );

  const run = useTaskRun(agents);
  const runAgent = run.agent;
  const runPlace = useAutomationRunPlace(runAgent);
  const runPullRequest = runPlace === undefined ? undefined : runPullRequestUrl(runPlace);
  const { tab } = mainTabs;

  const home = homeOf(tasks.workspaces, opened);

  const workspace =
    opened === undefined ? undefined : taskLinkDestination(tasks.workspaces, opened).workspace;

  const openColumnTab = (opened: MainTab) => onPressTab({ kind: TAB_PRESS.COLUMN, tab: opened });
  const openAgentColumn = (agent: string) => openColumnTab(agentTab(agent));
  const openOverview = () => openColumnTab(MAIN_TAB.OVERVIEW);

  const showAgents = () => showAgentsColumn(mainTabs, agents, openColumnTab);

  const threadsOf = (column: MainTab) => {
    const agentId = agentOfTab(column);

    const shown =
      agentId === undefined || taskId === undefined
        ? undefined
        : agentThreads.shown(taskId, agentId);

    return agentId === undefined || shown === undefined
      ? undefined
      : { agentId, itemId: shown.itemId };
  };

  const leaveDetails = () => {
    const { returnTab } = mainTabs;

    if (returnTab === undefined || taskId === undefined) {
      showAgents();

      return;
    }

    backToOr({ task: { taskId, column: returnTab, threads: threadsOf(returnTab) } }, showAgents);
  };

  const toggleDetails = () =>
    tab !== undefined && isOverviewTab(tab) ? leaveDetails() : openOverview();

  const showAgentsDoor = useSteadyDoor(showAgents);

  const detailsOver = isOverviewTab(tab) && !phone;
  const panelWasOpen = useRef(sidePanel.open);
  useEffect(() => {
    const opened = sidePanel.open && !panelWasOpen.current;
    panelWasOpen.current = sidePanel.open;

    if (opened && detailsOver) showAgentsDoor();
  }, [sidePanel.open, detailsOver, showAgentsDoor]);

  const openPanelTab = (opened: SidePanelTab, place?: PagePlace) =>
    onPressTab({ kind: TAB_PRESS.PANEL, tab: opened, place });

  const openPlace = useOpenPlace();

  const openTarget = (target: ToolTarget, from?: string) => {
    switch (target.kind) {
      case TOOL_TARGET.AGENT:
        return openAgentColumn(target.agent);
      case TOOL_TARGET.DESCRIPTION:
        return openOverview();
      case TOOL_TARGET.INBOX: {
        if (taskId === undefined) return;

        const itemId =
          target.item ??
          (target.key === undefined ? undefined : keyedItem(inbox.board, target.key, from)?.id);

        return openPlace?.(
          itemId === undefined
            ? { kind: LINK_DESTINATION.INBOX }
            : { kind: LINK_DESTINATION.INBOX_ITEM, taskId: taskId, itemId },
        );
      }

      case TOOL_TARGET.PAGE:
        return openPanelTab(pageTab(target.page));
      case TOOL_TARGET.TASK:
        if (target.agent === undefined && target.task === taskId) return openOverview();

        return openPlace?.(placeOfTaskTarget(target));
      case TOOL_TARGET.COMMENT:
        return openPlace?.(placeOfCommentTarget(target));
    }
  };

  const openDelegation = (agent: string, callId: string, task: string, status: AgentStatus) => {
    views.onWorkerStatus(callId, status);
    openPanelTab(subagentTab(callId, { agent, task }));
  };

  const openPullRequest = (pullRequest: NumberedAddress) =>
    showPullRequest(
      { ...sidePanel, onOpen: openPanelTab },
      pullRequest,
      PULL_REQUEST_VIEW.CONVERSATION,
    );

  const agentLook = (agentId: string) => {
    const subject = agentSubject(agentsNow(agents), agentId, views.held, false);

    if (subject.agent === undefined) return undefined;

    return { actor: subject.tile, card: <AgentCard subject={subject} models={agents.models} /> };
  };

  const agentPullRequests = useTaskPullRequestsOf(agents);

  const changesPeople = useChangesPeopleOf(
    useMemo(
      () =>
        [...agentPullRequests].flatMap(([agentId, each]) => {
          const address = pullRequestAddressOf(each.url);

          return address === undefined ? [] : [[agentId, address] as const];
        }),
      [agentPullRequests],
    ),
  );

  const pullRequestCard = (url: string) => {
    const address = pullRequestAddressOf(url);
    const held = agentsNow(agents);
    const listed = address === undefined ? undefined : listedAgentOf(held, address);

    if (listed === undefined) return undefined;
    const { pullRequest } = listed;
    const agentId = listed.agent.id;

    const card = tabCard({
      kind: TAB_KIND.CHANGES,
      subject: agentSubject(held, agentId, views.held, false),
      models: agents.models,
      pullRequest,
      people: peopleOf(changesPeople.get(agentId), pullRequest),
      onOpenAgent: () => openAgentColumn(agentId),
    });

    return card ?? undefined;
  };

  const openTargetDoor = useSteadyDoor((target: ToolTarget) => openTarget(target, agentOfTab(tab)));
  const openDelegationDoor = useSteadyDoor(openDelegation);
  const openPullRequestDoor = useSteadyDoor(openPullRequest);

  const openPageBeside = useSteadyDoor((page: string, place: PagePlace) =>
    openPanelTab(pageTab(page), place),
  );

  const openAgent = useSteadyDoor(openAgentColumn);
  const openAgentTab = useSteadyDoor(openColumnTab);
  const agentLookDoor = useSteadyDrawRead(agentLook);
  const pullRequestCardDoor = useSteadyDrawRead(pullRequestCard);
  const openMentionedFileDoor = useSteadyDoor(openMentionedFile);

  const { onFork: forkDoor, onContinue: continueDoor } = useAgentDraftDoors(
    agents,
    false,
    (draft) => openColumnTab(draftTab(draft)),
  );

  const showHistory = useSteadyDoor((save: number | undefined) => {
    if (opened !== undefined) tasks.onOpenHistory(opened.id, save);
  });

  const preloadHistory = useSteadyDoor(() => {
    if (opened !== undefined) historyDoor.preload(opened.id);
  });

  const descriptionEdit = useDescriptionEdit(opened?.id);
  const retryDescription = useDescriptionRetry(tasks.activeTaskId);

  const renameDoor = useSteadyDoor(
    (name: string): Promise<boolean> =>
      taskId === undefined
        ? Promise.resolve(true)
        : renaming.mutateAsync(TASK_RENAME_TERMS.ask(taskId, name)).catch(() => false),
  );

  const titleRename = useMemo<TitleRename>(() => ({ asked: rename.asked }), [rename.asked]);

  const draftNameDoor = useSteadyDoor(
    opened === undefined
      ? undefined
      : (name: string | undefined) => tasks.onDraftName(opened.id, name),
  );

  const standingDoor = useStandingDoor(tasks);

  const setStanding = useSteadyDoor(
    opened === undefined
      ? undefined
      : (standing: TaskStanding) => standingDoor.set(opened, standing),
  );

  const openedId = opened?.id;

  const openedRepository = opened?.repository ?? null;
  const waitingOf = useMemo(() => waitingByAgent(inbox.board.waiting), [inbox.board.waiting]);

  const openWaitingThread = useSteadyDoor((item: InboxItem) => {
    if (openedId === undefined) return;

    if (phone) tasks.onShowInbox({ taskId: openedId, itemId: item.id, itemAgentId: item.agentId });
    else agentThreads.onOpen(openedId, item.agentId, item.id);
  });

  const tabAgent = tab === undefined ? undefined : agentOfTab(tab);
  const tabAgentName = useTaskAgentName(agents, tabAgent);

  const threadsAgent =
    phone ||
    tabAgent === undefined ||
    openedId === undefined ||
    agentThreads.shown(openedId, tabAgent) === undefined
      ? undefined
      : tabAgent;

  const { onThreadsShown, onThreadsLeft, shown: pageShown } = tasks;
  useEffect(() => {
    if (!pageShown || threadsAgent === undefined) return;
    onThreadsShown(threadsAgent);

    return () => onThreadsLeft(threadsAgent);
  }, [pageShown, threadsAgent, onThreadsShown, onThreadsLeft]);
  const { open: boardOpen, settled: boardSettled } = inbox.board;

  const threads = useMemo(() => {
    if (tabAgent === undefined) return undefined;

    const posted = [...boardOpen, ...boardSettled]
      .filter((item) => item.agentId === tabAgent)
      .toSorted((a, b) => b.updatedAt - a.updatedAt);

    const waiting = waitingOf.get(tabAgent) ?? NO_WAITING;

    return posted.length === 0 ? undefined : { waiting, posted, onOpen: openWaitingThread };
  }, [tabAgent, boardOpen, boardSettled, waitingOf, openWaitingThread]);

  const reader = useMemo(() => ({ readerId: tasks.me }), [tasks.me]);
  const editAgents = useEditAgents(agents, openAgent);
  const taskRow = useTaskRowTab(tasks);

  const taskMenu = useTaskMenuItems(taskRow, openedId ?? "", {
    rename: beginRename,
    drawn: openedId !== undefined,
    unread: useMarkedUnread(openedId ?? ""),
    opened: openedTaskOf(tasks),
  });

  const descriptionMenu: DocumentMenu = {
    groups: taskMenu.groups,
    subject: taskMenu.subject,
    footer: taskMenu.footer,
  };

  const relationWrites = useTaskRelationWrites();

  const chooseRepository = useSteadyDoor((repository: string) => {
    if (opened === undefined) return;
    const { id: taskId } = opened;
    setRefusal(undefined);
    relationWrites.onSetRepository(taskId, repository).then(
      (note) => setRefusal(note === undefined ? undefined : { taskId, note }),
      () => undefined,
    );
  });

  const repositoryNote =
    refusal !== undefined && refusal.taskId === openedId ? refusal.note : undefined;

  const repositories = useRepositoryChooser(opened?.workspaceId ?? tasks.workspace?.id);
  const { openMenu, onCloseMenu } = tasks;

  const menuForTask =
    descriptionShown && openMenu !== undefined && openMenu.taskId === openedId
      ? openMenu.kind
      : undefined;

  const repositoryOpen = menuForTask === TASK_OPEN_MENU.REPOSITORY;

  const relationKind =
    menuForTask !== undefined && menuForTask !== TASK_OPEN_MENU.REPOSITORY
      ? menuForTask
      : undefined;

  const repositoryDoor = useMemo<TaskRepositoryDoor | undefined>(
    () =>
      openedId === undefined
        ? undefined
        : {
            chooser: repositories,
            onChoose: chooseRepository,
            open: repositoryOpen,
            onClose: onCloseMenu,
            note: repositoryNote,
          },
    [openedId, repositories, chooseRepository, repositoryOpen, onCloseMenu, repositoryNote],
  );

  const workspaceName = home?.name ?? "";
  const openedWorkspace = opened?.workspaceId;
  const { onSelect: selectTask } = tasks;
  const { onSetTaskBlock, onSetTaskParent } = relationWrites;

  const openTask = useSteadyDoor(selectTask);

  const changeBlock = useSteadyDoor(
    openedId === undefined
      ? undefined
      : (change: TaskBlockRequest) => onSetTaskBlock(openedId, change),
  );

  const setParent = useSteadyDoor(openedId === undefined ? undefined : onSetTaskParent);

  const relations = useMemo<TaskRelationsDoor>(
    () => ({
      workspaceName,
      workspaceId: openedWorkspace,
      typedNames: tasks.typedNames,
      onChange: changeBlock,
      onSetParent: setParent,
      openKind: relationKind,
      onClose: onCloseMenu,
    }),
    [
      workspaceName,
      openedWorkspace,
      tasks.typedNames,
      changeBlock,
      setParent,
      relationKind,
      onCloseMenu,
    ],
  );

  const standing = useMemo<TaskStandingDoor>(
    () => ({
      workspaceName,
      onSet: setStanding,
      repository: repositoryDoor,
      typedNames: tasks.typedNames,
      onOpenTask: openTask,
      relations,
      inSight: descriptionShown,
      pathless: phone,
    }),
    [
      workspaceName,
      setStanding,
      repositoryDoor,
      tasks.typedNames,
      openTask,
      relations,
      descriptionShown,
      phone,
    ],
  );

  const reveal = revealed?.taskId === openedId ? revealed?.reveal : undefined;
  const { onSectionRevealed } = tasks;

  const sectionLinks = useMemo<SectionLinks | undefined>(
    () =>
      workspace === undefined
        ? undefined
        : {
            workspace,
            onOpen: openMention,
            onOpenFile: openMentionedFileDoor,
            reveal,
            onRevealed: onSectionRevealed,
            agentOf: agentLookDoor,
            pullRequestOf: pullRequestCardDoor,
          },
    [
      workspace,
      openMention,
      openMentionedFileDoor,
      reveal,
      onSectionRevealed,
      agentLookDoor,
      pullRequestCardDoor,
    ],
  );

  const planAgents = useMemo(
    () => (
      <OverviewAgents
        agents={agents}
        held={views.held}
        tab={tab}
        folded={false}
        waiting={waitingOf}
        shown={tasks.shown}
        onOpenAgent={(agentId) => openAgentTab(agentTab(agentId))}
        onOpenArchived={openAgent}
        onOpenPullRequest={openPullRequestDoor}
        newAgent={newAgentStarts(mainTabs, agents)[0]}
        phone={
          room === SHELL_ROOM.NARROW
            ? {
                onOpenInbox: () => {
                  if (openedId !== undefined) tasks.onShowInbox({ taskId: openedId });
                },
              }
            : undefined
        }
      />
    ),
    [
      openedId,
      agents,
      views.held,
      tab,
      openAgentTab,
      openPullRequestDoor,
      room,
      mainTabs,
      tasks.shown,
      waitingOf,
      tasks.onShowInbox,
    ],
  );

  const descriptionHead = useCallback(
    (room: DescriptionRoom) =>
      read === undefined ? (
        <Fragment key={openedId}>{planAgents}</Fragment>
      ) : (
        <OverviewHead
          key={openedId}
          task={read}
          tasks={tasks}
          door={relations}
          room={room}
          agents={planAgents}
          onOpenTask={openTask}
        />
      ),
    [openedId, read, tasks, relations, openTask, planAgents],
  );

  const listedCard = listedOpen ?? opened;
  const sideTab = sidePanel.tab;
  const { onShowAgent, onSelect, me, workspaces, typedNames } = tasks;
  const cardModels = tasks.agents.models;

  const cards = useMemo(
    () =>
      listedCard === undefined
        ? undefined
        : taskCards({
            agents,
            held: views.held,
            chosen: (chosen) =>
              sameTab(chosen, tab) || (sideTab !== undefined && sameTab(chosen, sideTab)),
            pages: { taskId: listedCard.id },
            task: {
              name: listedCard.name,
              status: listedCard.status,
              card: taskCardOf(
                {
                  onShowAgent,
                  onSelect,
                  me,
                  workspaces,
                  typedNames,
                  agents: { models: cardModels },
                },
                listedCard,
                now,
              ),
            },
          }),
    [
      agents,
      views.held,
      tab,
      sideTab,
      listedCard,
      onShowAgent,
      onSelect,
      me,
      workspaces,
      typedNames,
      cardModels,
      now,
    ],
  );

  const openHere = useSteadyDoor(
    openPullRequestsHere(
      {
        kind: HERE.TASK,
        taskId: openedId ?? "",
        workspaceId: openedWorkspace,
        repository: openedRepository,
        agentIds: agents.agentIds,
        heldIds: agents.heldIds,
      },
      openPullRequestDoor,
      openPageBeside,
    ),
  );

  const mentions = useHeldTaskMentions(
    opened,
    workspace,
    read?.description.body,
    { agents },
    { typedNames: tasks.typedNames, models: tasks.agents.models },
    {
      onOpenTask: openMention,
      onOpenFile: openMentionedFileDoor,
      agentOf: agentLookDoor,
      pullRequestOf: pullRequestCardDoor,
    },
  );

  const readyTaskId =
    opened === undefined ||
    workspace === undefined ||
    cards === undefined ||
    mentions === undefined ||
    sectionLinks === undefined
      ? undefined
      : opened.id;

  useTaskShortcuts(readyTaskId, taskMenu, tasks.onOpenHistory);

  if (
    opened === undefined ||
    workspace === undefined ||
    cards === undefined ||
    mentions === undefined ||
    sectionLinks === undefined
  ) {
    const line =
      region.kind === TASK_REGION.FAILED
        ? "Couldn't load the task."
        : region.kind === TASK_REGION.READING
          ? undefined
          : "Choose a task, or start a new one.";

    const close = { label: "Close task", onClick: tasks.onLeaveTask };

    if (region.kind === TASK_REGION.MISSING) {
      return (
        <NotFound
          thing={NOT_FOUND_THING.TASK}
          bar={
            phone ? phoneBar({ place: "task", start: <PhoneBack back={away} />, end: null }) : {}
          }
          action={close}
        />
      );
    }

    return (
      <>
        {phone ? <TaskWaitHead away={away} reading={false} /> : <Toolbar />}
        <Fill as={FILL_ELEMENT.SECTION} className="desktop-empty-region">
          {line === undefined ? null : region.kind === TASK_REGION.FAILED ? (
            <ErrorState
              failure={unreadShown(FAILURE_SURFACE.TASK_DOCUMENT_READ)}
              onRetry={retryDescription}
              exit={close}
              placement={ERROR_STATE_PLACEMENT.CENTERED}
            >
              {line}
            </ErrorState>
          ) : (
            <EmptyState>{line}</EmptyState>
          )}
        </Fill>
      </>
    );
  }

  const task = opened;
  const listed = listedOpen ?? task;
  const sideFocused = sidePanel.open && (focus === COLUMN.SIDE || sidePanel.fullScreen);

  const threadsShown =
    threadsAgent === undefined || taskId === undefined
      ? undefined
      : agentThreads.shown(taskId, threadsAgent);

  const leaveThreads = (agentId: string) => {
    if (taskId === undefined) return;
    const transcript = { taskId, column: agentTab(agentId), threads: undefined };
    backToOr({ task: transcript }, () => agentThreads.onClose(taskId, agentId));
  };

  const agentThreadsView =
    tabAgent === undefined || threadsShown === undefined || taskId === undefined ? undefined : (
      <AgentInboxFeed
        key={tabAgent}
        agentId={tabAgent}
        holder={taskHolder(listed)}
        workspaceId={listed.workspaceId}
        tasks={tasks}
        inbox={inbox}
        chosen={threadsShown.itemId}
        shown={tasks.shown && !sidePanel.fullScreen}
        active={tasks.shown && !sideFocused}
        onFeedKeys={() => setFocus(COLUMN.MAIN)}
        onBack={() => leaveThreads(tabAgent)}
      />
    );

  const overviewShown = isOverviewTab(tab);
  const detailsWide = overviewShown && !phone;

  const nameOnlyBar =
    detailsWide &&
    runAgent === undefined &&
    !barRename.editing &&
    !rename.refused &&
    !barRename.refused;

  const documentBody = (
    <Fill
      ref={setDocumentBox}
      as={FILL_ELEMENT.SECTION}
      className="desktop-document @container/description-document [&[hidden]]:hidden"
      role="tabpanel"
      aria-label={task.name}
      hidden={!overviewShown}
    >
      {!documentDrawn ? null : read === undefined ? (
        <ListedDescriptionBody
          task={task}
          standing={standing}
          origin={<TaskOrigin task={task} readerId={reader.readerId} />}
          head={descriptionHead}
          onRetry={region.kind === TASK_REGION.FAILED ? retryDescription : undefined}
        />
      ) : (
        <DescriptionBody
          task={read}
          reader={reader}
          agents={editAgents}
          onShowHistory={showHistory}
          onPreloadHistory={preloadHistory}
          edit={descriptionEdit}
          onRename={renameDoor}
          onDraftName={draftNameDoor}
          rename={titleRename}
          looks={looks}
          sectionLinks={sectionLinks}
          standing={standing}
          origin={<TaskOrigin task={read} readerId={reader.readerId} />}
          head={descriptionHead}
          intro={OVERVIEW_INTRO}
          titleActions={!phone}
          shown={overviewShown}
          outline={outline}
        />
      )}
    </Fill>
  );

  const pane = taskPaneOf({ open: sidePanel.open, column: tab });

  const openBrowser = (agentId: string) => {
    const newest = (agentBrowsers ?? [])
      .filter((each) => each.agentId === agentId)
      .toSorted((one, other) => other.createdAt - one.createdAt)[0];

    openPanelTab(
      cloudBrowserTab(newest?.id ?? startCloudDraft(account, { taskId: task.id }, agentId).id),
    );
  };

  const newAgentOnPhone = () => {
    const [start] = newAgentStarts(mainTabs, agents);

    if (start === undefined || start.disabled === true) return;

    if (sidePanel.open) sidePanel.onToggle();
    start.onSelect();
  };

  const planLabel = task.name.trim() || TAB_WORDS.OVERVIEW;

  const columnLabel =
    tab === undefined || isOverviewTab(tab) ? planLabel : mainTabLabel(tab, tabAgentName);

  const draftShown =
    pane === TASK_PANE.AGENT &&
    tab !== undefined &&
    !isOverviewTab(tab) &&
    tab.kind === STRIP_TAB_KIND.DRAFT
      ? tab
      : undefined;

  const overview = { column: MAIN_TAB.OVERVIEW, panel: { open: false, tab: undefined } };

  const backToDetails = () =>
    taskId === undefined
      ? showOverview()
      : backToOr({ task: { taskId, ...overview } }, showOverview);

  const back =
    pane === TASK_PANE.OVERVIEW
      ? away
      : pane === TASK_PANE.PANEL
        ? screenBack(columnLabel ?? planLabel, sidePanel.onToggle)
        : screenBack(planLabel, backToDetails);

  const shownGroups = (opener: HTMLElement): readonly (readonly MenuEntry[])[] =>
    pane === TASK_PANE.OVERVIEW
      ? [
          ...(parent === undefined ? [] : [[parentItem(parent, openTask)]]),
          ...descriptionMenu.groups(),
        ]
      : draftShown !== undefined
        ? [
            [
              discardDraftItem(() => {
                mainTabs.onClose(draftShown);
                agents.onDiscardDraft(draftShown.draft);
              }),
            ],
          ]
        : ((pane === TASK_PANE.AGENT ? shownAgentTab : shownTab)?.groups(opener) ?? []);

  const head = phone ? (
    <TaskHead
      back={back}
      title={
        rename.editing
          ? (rename.asked ?? task.name)
          : pane === TASK_PANE.PANEL
            ? shownTab?.label
            : pane === TASK_PANE.AGENT
              ? columnLabel
              : undefined
      }
      path={pane === TASK_PANE.OVERVIEW ? phonePath(listed, workspaceName) : undefined}
      pickUp={{ name: descriptionHeading.name, shown: descriptionHeading.away }}
      newAgent={pane === TASK_PANE.OVERVIEW ? newAgentStarts(mainTabs, agents)[0] : undefined}
      rename={{
        editing: rename.editing,
        onEnd: (end) => {
          void rename.end(end.value);
        },
      }}
      actions={
        <>
          {pane === TASK_PANE.AGENT ? (
            <TabCallButton tab={tab} agents={agents} views={views} />
          ) : null}
          <PlaceMore
            thing={PHONE_THING[pane]}
            shown={tasks.shown}
            groups={(opener) => [...phoneFindGroups(), ...shownGroups(opener)]}
            ends={() => (pane === TASK_PANE.OVERVIEW ? descriptionMenu : undefined)}
          />
        </>
      }
    />
  ) : null;

  const mediaComments =
    taskId === undefined
      ? undefined
      : {
          doors: {
            agents: editAgentsOf(agents, (agent) => openAgentColumn(agent)),
            me: agents.me,
          },
        };

  return (
    <LinkWorkspaceProvider value={workspace}>
      <MediaCommentsProvider value={mediaComments}>
        <DescriptionCommentsProvider value={comments}>
          <CommentFocusScope
            taskId={inboxTaskId}
            reveal={tasks.commentReveal?.taskId === inboxTaskId ? tasks.commentReveal : undefined}
          >
            <AutomationDirectory workspace={home} wanted={run.any} onOpen={openAutomation}>
              <TaskMentions value={mentions}>
                <OpenAddressesHere value={openHere}>
                  {taskMenu.dialog}
                  {head}
                  <TaskTopbarRow
                    hidden={phone || nameOnlyBar}
                    tabbed={!phone && !detailsWide}
                    besidePanel={
                      sidePanel.open && !sidePanel.fullScreen && !detailsWide
                        ? sidePanel.width
                        : undefined
                    }
                  >
                    <TaskTopbar
                      task={listed}
                      trail={
                        runAgent === undefined
                          ? undefined
                          : automationTrail(runAgent, task.workspaceId, onOpenAutomations)
                      }
                      tag={
                        runPullRequest === undefined ? undefined : (
                          <RunPullRequestChip url={runPullRequest} />
                        )
                      }
                      detail={
                        runPlace === undefined || runPullRequest !== undefined ? undefined : (
                          <RunFiringWords place={runPlace} />
                        )
                      }
                      details={
                        phone ? undefined : { shown: overviewShown, onToggle: toggleDetails }
                      }
                      descriptionMenu={phone ? undefined : descriptionMenu}
                      rename={phone ? undefined : barRename}
                      shown={tasks.shown}
                      actions={
                        <>
                          {viewedAgent === undefined ? null : (
                            <AgentViewers agentId={viewedAgent} />
                          )}
                          {rename.refused || barRename.refused ? (
                            <ErrorState
                              placement={ERROR_STATE_PLACEMENT.TOOLBAR}
                              failure={failureShown({
                                surface: FAILURE_SURFACE.TASK_RENAME,
                                cause: FAILURE_CONDITION.REFUSED,
                                refused: true,
                              })}
                            >
                              {RENAME_FAILED_NOTE}
                            </ErrorState>
                          ) : null}
                          {runPlace === undefined ? null : (
                            <AutomationRunSteps
                              place={runPlace}
                              onOpenAgent={(agentId) => openRunAgent(tasks, collections, agentId)}
                            />
                          )}
                          <CopyChord copy={tasks.copy} />
                          {tasks.history.viewing === undefined ? (
                            <NewTabChord
                              onNewTab={
                                phone
                                  ? newAgentOnPhone
                                  : sideFocused
                                    ? sidePanel.onNewTab
                                    : mainTabs.onNewTab
                              }
                            />
                          ) : null}
                        </>
                      }
                    />
                  </TaskTopbarRow>
                  <TaskPage
                    areaRef={setArea}
                    columnRef={setColumn}
                    panelOpen={sidePanel.open && !detailsWide}
                    fullScreen={sidePanel.fullScreen}
                    barless={detailsWide}
                    tabs={
                      <TaskTabsRow hidden={phone || detailsWide}>
                        <MainTabBars
                          task={listed}
                          main={mainTabs}
                          agents={agents}
                          unread={tasks.unreadTabs}
                          views={views}
                          pins={{
                            pinned: (agentId) =>
                              pins.taskAgentPins.some((pin) => pin.agentId === agentId),
                            onPin: pins.onPinAgent,
                          }}
                          keys={!phone && !sideFocused}
                          shown={tasks.shown}
                          onOpenLocal={terminalDoors.onOpenLocal}
                          onOpenBrowser={phone ? openBrowser : undefined}
                          onShowShell={terminalDoors.onShowShell}
                          onShown={phone ? setShownAgentTab : undefined}
                          onOpenAgent={openAgentColumn}
                          waiting={waitingOf}
                        />
                      </TaskTabsRow>
                    }
                    column={
                      <>
                        {sidePanel.fullScreen ? null : stranded.banner}
                        {phone && runPlace !== undefined && runAgent !== undefined ? (
                          <TaskRunStrip agents={agents} agentId={runAgent.id} place={runPlace} />
                        ) : null}
                        <TaskBody>
                          <FindScope
                            className="desktop-task-column"
                            active={tasks.shown && !sideFocused}
                            subject={{ task: task.id, tab: tab ?? MAIN_TAB.OVERVIEW }}
                          >
                            {documentBody}
                            {tab === undefined || isOverviewTab(tab) ? (
                              tab === undefined ? (
                                <AgentColumn>{null}</AgentColumn>
                              ) : null
                            ) : (
                              <AgentPane
                                label={mainTabLabel(tab, tabAgentName)}
                                tabbed
                                tab={tab}
                                agents={agents}
                                shown={tasks.shown && !sidePanel.fullScreen}
                                views={views}
                                onOpenDelegation={openDelegationDoor}
                                onOpenPullRequest={openPullRequestDoor}
                                onOpenTarget={openTargetDoor}
                                cards={cards}
                                onFork={forkDoor}
                                onContinue={continueDoor}
                                threads={threads}
                                hidden={agentThreadsView !== undefined}
                              />
                            )}
                            {agentThreadsView}
                          </FindScope>
                        </TaskBody>
                      </>
                    }
                  >
                    {drawing.panel !== undefined || sidePanel.toggleAsked ? (
                      <Activity mode={detailsWide ? "hidden" : "visible"}>
                        <SidePanel
                          {...drawing}
                          panel={drawing.panel ?? sidePanel}
                          host={{
                            kind: SIDE_PANEL_HOST.TASK,
                            taskId: task.id,
                            repository: task.repository,
                            unread: tasks.unreadTabs,
                            openAgents: mainTabs.openAgents,
                            shownAgent: followedAgent(mainTabs.tab, {
                              shown: tasks.shown,
                              covered: sidePanel.fullScreen,
                            }),
                            banner: stranded.banner,
                            activity: phone ? { onShown: setShownTab } : undefined,
                          }}
                          workspaceId={openedWorkspace}
                          agents={agents}
                          views={views}
                          shown={tasks.shown}
                          focused={sideFocused}
                          onOpenTarget={openTarget}
                        />
                      </Activity>
                    ) : null}
                    {stranded.dialog}
                    {standingDoor.dialog}
                  </TaskPage>
                </OpenAddressesHere>
              </TaskMentions>
            </AutomationDirectory>
          </CommentFocusScope>
        </DescriptionCommentsProvider>
      </MediaCommentsProvider>
    </LinkWorkspaceProvider>
  );
}

function TaskOpening({
  sidePanel,
  onGoHome,
  room = SHELL_ROOM.WIDE,
  away,
}: {
  sidePanel: SidePanelControl;
  onGoHome: () => void;
  room?: ShellRoom;
  away?: TaskHeadBack | undefined;
}): React.JSX.Element {
  const drawing = useSidePanelDrawing(sidePanel);

  const phoneAway =
    room === SHELL_ROOM.NARROW ? (away ?? { label: HOME_BACK, onPress: onGoHome }) : undefined;

  return (
    <TaskPageSkeleton
      drawing={drawing}
      head={phoneAway === undefined ? undefined : <TaskWaitHead away={phoneAway} reading />}
    />
  );
}

interface WorkColumnProps {
  tasks: TasksControl;
  looks: TaskLooks;
  room?: ShellRoom;
  away?: TaskHeadBack | undefined;
}

const UNDRAWN_ON_PAGE = ["boundFor", "taskView"] as const satisfies readonly (keyof TasksControl)[];

function samePageTasks(was: TasksControl, now: TasksControl): boolean {
  if (was === now) return true;
  const undrawn: readonly (keyof TasksControl)[] = UNDRAWN_ON_PAGE;
  const keys = Struct.keys(now);

  if (keys.length !== Object.keys(was).length) return false;

  return keys.every((key) => undrawn.includes(key) || was[key] === now[key]);
}

function sameWorkColumn(was: WorkColumnProps, now: WorkColumnProps): boolean {
  return (
    was.looks === now.looks &&
    was.room === now.room &&
    was.away === now.away &&
    samePageTasks(was.tasks, now.tasks)
  );
}

export const DesktopTasks = memo(function DesktopTasks({
  tasks,
  looks,
  room = SHELL_ROOM.WIDE,
  away,
}: WorkColumnProps): React.JSX.Element {
  return (
    <PlaceholderScope surfaces={TASK_PAGE_SURFACES}>
      {tasks.page === TASKS_PAGE.HOME ? (
        <TaskOpening
          sidePanel={tasks.sidePanel}
          onGoHome={tasks.onGoHome}
          room={room}
          away={away}
        />
      ) : (
        <SkillFiles
          source={tasks.agents.readSkills}
          onOpen={(skill) =>
            pressTab(
              { ...tasks, onKeys: tasks.onTabKeys },
              { kind: TAB_PRESS.FILE, ref: { path: skill.path } },
            )
          }
        >
          <OpenedTaskMembers tasks={tasks}>
            <DescriptionDocument
              tasks={tasks}
              looks={looks}
              room={room}
              away={away ?? { label: HOME_BACK, onPress: tasks.onGoHome }}
            />
          </OpenedTaskMembers>
        </SkillFiles>
      )}
    </PlaceholderScope>
  );
}, sameWorkColumn);

export const ChiefOfStaffHomePage = memo(function ChiefOfStaffHomePage({
  tasks,
  away,
}: WorkColumnProps): React.JSX.Element {
  return (
    <>
      <div className="desktop-drag-strip" />
      <ChiefOfStaffHome tasks={tasks} away={away} />
    </>
  );
});
