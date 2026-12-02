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
import type {
  TaskBlockRequest,
  TaskCreateRelationKind,
  TaskStanding,
  TaskSummary,
} from "@repo/features/task-wire";
import { RENAME_FAILED_NOTE, TASK_REGION, TASKS_PAGE } from "@repo/features/tasks-model";
import { placeOfTaskTarget, TOOL_TARGET, type ToolTarget } from "@repo/features/tool-call-model";
import { readingWords } from "@repo/features/words";
import { taskKey } from "@repo/features/workspace-key";
import { INTRO } from "@repo/settings";
import { APP_COMMAND } from "@repo/settings/shortcuts";
import {
  BackButton,
  EmptyState,
  ERROR_STATE_PLACEMENT,
  ErrorState,
  FailureNote,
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
import { DescriptionCommentsProvider } from "@repo/ui/description-comments";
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
  turnChangesTab,
} from "@repo/ui/tab-strip-model";
import { useInlineRename } from "@repo/ui/use-inline-rename";
import { useMutation } from "@tanstack/react-query";
import { Struct } from "effect";
import { Activity, Fragment, memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAppCommand } from "../app-commands.js";
import { AutomationDirectory } from "../automation-directory.js";
import { LinkWorkspaceProvider } from "../copy-link-item.js";
import { EntityGlyph, TaskStatusGlyph } from "../entities/entity-glyph.js";
import { failureShown, unreadShown } from "../failure-report.js";
import { FIND_PAGE, FindScope, PageFind } from "../find-in-tab.js";
import { MemberDirectory } from "../member-directory.js";
import { PageIntro } from "../page-intro.js";
import { useBackToOr } from "../places/narrow-backs.js";
import { HERE } from "../places/pressed-address.js";
import { useAutomationsDoor, useVersionHistoryDoor } from "../places/routed-doors.js";
import { renameWrite } from "../rename-write.js";
import { SHELL_ROOM, type ShellRoom } from "../shell-room.js";
import { useSteadyDoor } from "../steady-door.js";
import {
  NAMED_ORDER,
  useNamedTask,
  useNamedTasksAtRest,
  useTaskListCollections,
  useTaskNames,
} from "../task-list-collections.js";
import { AgentCard, agentSubject } from "../tasks/agent-ref.js";
import { AgentTabSkeleton } from "../tasks/agent-tab-skeleton.js";
import { AUTOMATIONS_PAGE } from "../tasks/automations-place.js";
import { useChangesPeopleOf } from "../tasks/changes-people.js";
import { startCloudDraft, useCloudBrowserTabs } from "../tasks/cloud-browser-tabs.js";
import {
  DescriptionBody,
  DescriptionBodySkeleton,
  type DescriptionRoom,
  type SectionLinks,
  type TitleRename,
} from "../tasks/description-body.js";
import { CommentFocusScope } from "../tasks/description-comments.js";
import { useDescriptionEdit, useDescriptionRetry } from "../tasks/description-doors.js";
import { keyedItem } from "../tasks/inbox-model.js";
import type { OpenFileLines } from "../tasks/mention-chip.js";
import { peopleOf } from "../tasks/pull-request-card.js";
import { SkillFiles } from "../tasks/skill-chip.js";
import { TAB_KIND } from "../tasks/tab-look.js";
import { COLUMN, pressTab, TAB_PRESS, type TabPressed } from "../tasks/tab-press.js";
import { TaskMentions, useHeldTaskMentions } from "../tasks/task-mentions.js";
import { taskLinkDestination, useOfferTaskRename } from "../tasks/task-menu-items.js";
import type { TaskRelationsDoor } from "../tasks/task-relation-menu.js";
import { TASK_RENAME_TERMS, useTaskRename } from "../tasks/task-rename.js";
import { useRepositoryChooser } from "../tasks/task-repository-menus.js";
import {
  parentOf,
  type TaskRepositoryDoor,
  type TaskStandingDoor,
} from "../tasks/task-standing.js";
import { MAIN_TAB, PULL_REQUEST_VIEW } from "../tasks/task-tab-model.js";
import { TerminalCommands } from "../tasks/terminal-commands.js";
import { agentsNow, useTaskAgentName, useTaskPullRequestsOf } from "../tasks/use-agents.js";
import { useDescriptionComments } from "../tasks/use-description-comments.js";
import { useInboxWaitingTasks } from "../tasks/use-inbox-slices.js";
import { isOverviewTab, type MainTab } from "../tasks/use-main-tabs.js";
import { useNewTaskShown } from "../tasks/use-new-task.js";
import { OpenAddressesHere, openPullRequestsHere, useOpenPlace } from "../tasks/use-open-link.js";
import { usePins } from "../tasks/use-pin-writes.js";
import type { SidePanelTab } from "../tasks/use-side-panel.js";
import { useTaskInbox } from "../tasks/use-task-inbox.js";
import type { TaskLooks } from "../tasks/use-task-looks.js";
import { useTaskRelationWrites } from "../tasks/use-task-relation-writes.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";
import { useWindowAccount } from "../tasks/window-account.js";
import type { MenuEntry } from "./action-menu.js";
import { useAgentDraftDoors, useAgentTerminalDoors } from "./agent-actions.js";
import { AGENTS_SECTION } from "./agent-entries.js";
import { AgentThreads } from "./agent-threads.js";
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
import { DesktopHome } from "./desktop-home.js";
import {
  AgentPane,
  DETAILS_WORDS,
  MainTabBars,
  mainTabLabel,
  newAgentStarts,
  TaskTopbar,
} from "./main-tabs.js";
import { OverviewAgents } from "./overview-agents.js";
import { OverviewHead } from "./overview-head.js";
import { OverviewPages } from "./overview-pages.js";
import {
  PhoneBack,
  PhoneHead,
  PlaceMore,
  phoneBar,
  phoneFindGroups,
  type TaskHeadBack,
} from "./phone-head.js";
import { SHELL_MARK, useShellMark } from "./shell-marks.js";
import {
  listedAgentOf,
  SIDE_PANEL_HOLDER,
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
import { TaskActions, type TaskMenuItems } from "./task-actions.js";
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

/**
 * The work column while Tasks is chosen: the open task's column, its
 * toolbar above, and the side panel beside it, the
 * window's full height, while that is open (or over it, while it fills the
 * window); or, with none open, Home (`desktop-home.tsx`).
 * The task list itself is the sidebar's, and so is moving between tasks: the
 * toolbar offers no way out of the open task, only its actions: Start, which
 * hands the task to a coding agent, and the ⋯ menu, where Copy description and the
 * rest stand. The toolbar is one row, the side panel's bar's height exactly;
 * the task's repository is the sidebar's row's to name, so the toolbar draws
 * the repository chip only while the task has none, and otherwise only the
 * chip's menu, which Change repository opens.
 *
 * A task opens on its agents. Its topbar spans the page, over the column
 * and the side panel: the task's status mark and name, Details, and the
 * task's ⋯ (`main-tabs.tsx`'s `TaskTopbar`). Under it, on one row of the
 * frame, the column's bar holds the agents' tabs, the "+", and the chosen
 * agent's ⋯, and the side panel's its own. Details opens the task's details,
 * its Overview, across the page in place of the column's bar and the side
 * panel, the way back to the agents pinned at its card's top left: its path over its title (its
 * repository, the task it is a child of, and its key), its chips, its
 * relations, its agents, its pages, and its description. A phone heads the task with its own row instead (`TaskHead`).
 *
 * The column holds tabs as the side panel does (`main-tabs.tsx`): the
 * plan's own first, showing its document, then one per coding agent,
 * showing its transcript and its composer at the document's measure, and
 * the draft agent's. A task with no agent's tab to show shows a new
 * agent's draft (`use-main-tabs.ts`), whose composer starts an agent on
 * what is typed. Start and the ⋯ menu are the task's, not an agent's,
 * so only the plan's own tab draws them, while their chords (Copy description,
 * Archive, Permanently delete) answer on every tab. The document stays laid out while an agent's tab is shown,
 * so coming back to it finds it where it was left.
 *
 * ⌘T opens the "+" of the column holding the window's focus, ⌘W closes
 * its chosen tab, and ⌘F finds in that tab (`../find-in-tab.tsx`): the side
 * panel's once the pointer or the focus went into it, or a press opened a
 * tab in it, else this column's, which a panel shut hands them back to. A
 * row, a link, or a chip opens what it names through the window's one door
 * for a press (`../tasks/tab-press.ts`), which hands the keys to the column
 * it opened in, so ⌘W closes the tab it just opened.
 *
 * A skill named in a message to a coding agent, in either column, opens
 * its `SKILL.md` in a File tab of the side panel (`../tasks/skill-chip.tsx`).
 *
 * What is wrong with the task itself, whichever tab is read, is said in one
 * line under the toolbar, over every tab of the column, and under the side
 * panel's bar while the panel covers the column (`task-banner.tsx`): a
 * task whose repository belongs to another of the account's workspaces says
 * which, with the press that moves it there (`stranded-task-banner.tsx`).
 */

/** No thread of an agent's waiting on the developer, one array so an agent with none hands down the same one. */
const NO_WAITING: readonly InboxItem[] = [];

/** No task open: what a task's relation menus offer while none is. */
const NO_TASKS: readonly TaskSummary[] = [];

/** What the task's page says to a reader while the task is read. */
const TASK_LOADING_LABEL = readingWords("the task");

/** The Overview's first-visit card, one element across draws, since the description it stands in is drawn again only for a new one. */
const OVERVIEW_INTRO = <PageIntro intro={INTRO.TASK_OVERVIEW} />;

/**
 * The task's page as it and its placeholder stand it: the column, its
 * toolbar over its body, and what stands beside it, the side panel; the
 * column hidden rather than left out while the panel fills the window.
 */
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
  areaRef?: ((area: HTMLDivElement | null) => void) | undefined;
  columnRef?: ((column: HTMLElement | null) => void) | undefined;
  panelOpen: boolean;
  fullScreen: boolean;
  /** Whether the column stands with no bar of its own, its sheet starting under the topbar: the task's details. */
  barless?: boolean;
  /** The agents' row, across the column and the panel under it alike, whose sheet holds them both. */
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

/** The column's body under its toolbar: what the column shows. */
function TaskBody({ children }: { children: React.ReactNode }): React.JSX.Element {
  return <div className="desktop-description-body relative flex min-h-0 flex-1">{children}</div>;
}

/**
 * The row the task's topbar stands in (desktop.css's `task-topbar`): drawn
 * by the loaded page and its skeleton alike, so the title stands where it
 * will as the task lands; `hidden` on a phone, whose head names the task
 * instead. Where the agents' row stands under it (`tabbed`), a hairline
 * parts the two, and where nothing does, as over the task's details, the
 * sheet's own edge is the only line. While the side panel stands beside the
 * column, the panel's hairline runs up through this row, so the row carries
 * the panel's width (`--task-panel-beside`) for its words to end short of
 * that line.
 */
function TaskTopbarRow({
  hidden,
  tabbed,
  besidePanel,
  children,
}: {
  hidden: boolean;
  /** Whether the agents' row stands under it. */
  tabbed: boolean;
  /** The side panel's width in CSS pixels while it stands beside the column; none while it is shut or fills the window. */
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

/**
 * The row the agents' tabs stand in under the task's topbar, which a task's
 * page tightens under the topbar (desktop.css's `task-tabs`): drawn by the
 * loaded page and its skeleton alike, so the row stands where it will as the
 * task lands; `hidden` where no strip stands, a phone's or the details'.
 */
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

/**
 * The task's page while the task is read, in the shape it lands in and
 * through the frames it lands in: the toolbar empty where it stands, the
 * column standing as an agent's tab does before its transcript lands
 * (`AgentTabSkeleton`), and the
 * side panel at its width where it is open. The column's tab draws the very
 * same placeholder until it lands, so a task opens through one placeholder
 * rather than a chain of them, and nothing moves as the page arrives but
 * what fills it. A task New task is still starting has no transcript yet,
 * so its column's log says the agent is starting instead (`starting`).
 */
function TaskPageSkeleton({
  drawing,
  head,
  starting = false,
}: {
  /** The side panel as it will be drawn, its panel none where it is shut. */
  drawing: SidePanelDrawing;
  /** A phone's head over the page, as the page will be headed once it lands (`TaskWaitHead`); none elsewhere. */
  head?: React.ReactNode;
  /** Whether the task's agent is still being started, before anything of it can be read. */
  starting?: boolean;
}): React.JSX.Element {
  const { panel, ...frame } = drawing;

  return (
    <>
      {head}
      {/* Note that the bars stand empty, never in blocks for the words, tabs, and actions they land with, and a phone, whose page hides them, draws none. */}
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
          // The tabs' row stands as the loaded one does, so nothing moves as the task lands.
          head === undefined ? (
            <TaskTabsRow hidden={false}>
              <Toolbar start={TOOLBAR_INSET.COLUMN} look={TOOLBAR_LOOK.TABS} measure />
            </TaskTabsRow>
          ) : null
        }
        column={
          <TaskBody>
            <Fill className="desktop-task-column">
              <AgentColumn>
                <AgentTabSkeleton label={TASK_LOADING_LABEL} starting={starting} />
              </AgentColumn>
            </Fill>
          </TaskBody>
        }
      >
        {panel === undefined ? null : <SidePanelSkeleton drawing={frame} panel={panel} />}
      </TaskPage>
    </>
  );
}

/**
 * A phone's head over a task that is not drawn yet, or cannot be: its way
 * back, as the task's own head leads (`TaskHead`), and its title a block
 * while it is read, nothing where it cannot be; no ⋯, since a task not
 * drawn offers no menu.
 */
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

/** How wide a phone's head's title stands as a block while the task is read. */
const TASK_TITLE_SKELETON = "50%";

/** The block standing in a phone's head's title while the task is read. */
function TaskTitleSkeleton(): React.JSX.Element {
  return <Skeleton width={TASK_TITLE_SKELETON} />;
}

/** The column showing an agent's tab before its agent lands: its placeholder. */
function AgentColumn({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <Fill as={FILL_ELEMENT.SECTION} className="desktop-agent">
      {children}
    </Fill>
  );
}

/**
 * ⌥⌘C on the description, the toolbar's while a task is drawn: the press itself
 * stands in the ⋯ menu, and what came of it is said in the window's toast.
 * A focused agent's pane or tab offers its transcript's copy over it
 * (`main-tabs.tsx`, `side-panel.tsx`).
 */
function CopyChord({ copy }: { copy: TasksControl["copy"] }): null {
  useAppCommand(APP_COMMAND.COPY_CONTENT, copy.onPress);

  return null;
}

/** ⌘T's offer while a task is drawn: the "+" of the column holding the window's focus. */
function NewTabChord({ onNewTab }: { onNewTab: () => void }): null {
  useAppCommand(APP_COMMAND.NEW_TAB, onNewTab);

  return null;
}

/** What a phone's header's ⋯ acts on, which names its menu ("Agent actions"), by the screen standing. */
const PHONE_THING = {
  [TASK_PANE.OVERVIEW]: "Task",
  [TASK_PANE.AGENT]: "Agent",
  [TASK_PANE.PANEL]: "Tab",
} as const satisfies Record<TaskPane, string>;

/** What stands between the steps of a phone's task path ("ada/relay › AL-42"). */
const PHONE_PATH_STEP = " › ";

/**
 * A task's path as a phone's head names it on Overview, as the description's
 * own path over its title reads: its repository's `owner/name` and its key,
 * each where it has one; none where it has neither.
 */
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

/** What a phone's ⋯ calls opening the task's parent. */
const OPEN_PARENT = "Open parent task";

/**
 * A phone's way to the task's parent, which its path's crumb presses
 * elsewhere: the ⋯'s first item on Overview, by the parent's status mark,
 * naming the parent under its words.
 */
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

/** What a phone's header's ⋯ calls letting a draft go. */
const DISCARD_DRAFT = "Discard draft";

/** A phone's way to let a draft go, which no strip's close stands for there: its tab closes and its words go, as the strip's close does (`main-tabs.tsx`). */
function discardDraftItem(onSelect: () => void): MenuEntry {
  return { label: DISCARD_DRAFT, icon: <GLYPH.DELETE />, onSelect };
}

/**
 * The open task's region: its column, or the state standing in its place.
 * While the task is read, its strip holds one tab-shaped skeleton where the
 * plan's tab will stand, so the row does not move when the task is drawn,
 * and no name is guessed before the read says it; a task that could not be
 * drawn has no tab at all.
 */
/**
 * Whether the task's description is drawn: from the first draw that shows
 * Overview on, and for as long as the same task stands. A task opened on an
 * agent's tab draws none of its description behind it, its head included,
 * so the commit that opens the task mounts only what its first frame shows;
 * one shown once stays drawn while hidden again, so an edit not yet saved
 * and its scroll outlive the switch. Note that another task starts over, so
 * a task shown, left, and come back to while hidden draws nothing.
 */
function useDocumentDrawn(taskId: string | undefined, shown: boolean): boolean {
  const [held, setHeld] = useState({ taskId, drawn: shown });
  const drawn = shown || (held.taskId === taskId && held.drawn);

  if (held.taskId !== taskId || held.drawn !== drawn) setHeld({ taskId, drawn });

  return drawn;
}

function DescriptionDocument({
  tasks,
  looks,
  room,
  away,
}: {
  tasks: TasksControl;
  looks: TaskLooks;
  room: ShellRoom;
  away: TaskHeadBack;
}): React.JSX.Element {
  const collections = useTaskListCollections();
  const { region } = tasks;
  const pins = usePins(tasks.typedNamesNow);
  const account = useWindowAccount();
  // The tab a phone's panel shows past the plan, which its header is named by, and the tab its column shows, whose menu the header's ⋯ offers on the agent's screen (`strip-tabs.tsx`'s `ShownTab`).
  const [shownTab, setShownTab] = useState<ShownTab | undefined>(undefined);
  const [shownAgentTab, setShownAgentTab] = useState<ShownTab | undefined>(undefined);
  const phone = room === SHELL_ROOM.NARROW;
  const drawing = useSidePanelDrawing(tasks.sidePanel);
  const views = useTabViews();
  const inboxTaskId = region.kind === TASK_REGION.READY ? region.task.id : undefined;

  // The task's agents' cloud browser tabs, which a phone's Show browser goes back to, read only on a phone.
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

  // The task's comments are held from its open while it is shown, for its description's margin and list, so its first ready frame marks them.
  // The open task as the list holds it, read by its id, its name as it is being typed.
  const listedActive = useNamedTask(tasks.activeTaskId, tasks.typedNames);

  const commentsTaskId = tasks.shown ? tasks.activeTaskId : undefined;

  const comments = useDescriptionComments(
    useMemo(
      () => (commentsTaskId === undefined ? undefined : { taskId: commentsTaskId }),
      [commentsTaskId],
    ),
  );

  // A link to a comment thread is let go once the task's comments are read,
  // so nothing opens it again. Note that the description has taken it by then,
  // beside its words or, resolved, in its list, since a child's effects run
  // before ours.
  const commentAsk = tasks.commentReveal?.taskId === inboxTaskId ? tasks.commentReveal : undefined;
  const commentsRead = comments?.read === true;
  const { onCommentRevealed } = tasks;
  useEffect(() => {
    if (commentAsk === undefined || inboxTaskId === undefined || !commentsRead) return;
    onCommentRevealed(commentAsk.ask);
  }, [commentAsk, inboxTaskId, commentsRead, onCommentRevealed]);
  const { onArea: setArea, focus, setFocus } = useColumnFocus(tasks.tabKeys, tasks.onTabKeysTaken);
  const [column, setColumn] = useState<HTMLElement | null>(null);
  // The description in the column, whose heading a phone's row picks up once it scrolls away under the row (`useHeadingAway`).
  // Note that each box is handed afresh as it mounts, and the document's for each task, because the document stands only once the task is read, and the heading watched is that task's.
  const [documentBox, setDocumentBox] = useState<HTMLElement | null>(null);
  const headingTask = region.kind === TASK_REGION.READY ? region.task.id : undefined;
  const columnHeld = useMemo(() => ({ current: column }), [column]);

  // The clock the plan's tab's card counts its update back from.
  const now = useMinute();
  const { open: onOpenAutomations } = useAutomationsDoor(tasks);
  const historyDoor = useVersionHistoryDoor(tasks);

  const openAutomation = useCallback(
    (automationId: string) => onOpenAutomations({ kind: AUTOMATIONS_PAGE.EDIT, automationId }),
    [onOpenAutomations],
  );

  // The description is shown while the column is on Overview, with no panel filling the window over it.
  const descriptionShown = isOverviewTab(tasks.mainTabs.tab) && !tasks.sidePanel.fullScreen;
  const { onChoose: chooseColumnTab } = tasks.mainTabs;

  // Overview shown, a panel filling the window over the column giving way, as a row opening a tab of the column does.
  const showOverview = useSteadyDoor(() => {
    if (tasks.sidePanel.fullScreen) tasks.sidePanel.onToggleFullScreen();
    chooseColumnTab(MAIN_TAB.OVERVIEW);
  });

  // A terminal shown hands the keys to the side panel, where it stands; an
  // agent's tab's Show terminal always opens that agent's own.
  const showSide = () => setFocus(COLUMN.SIDE);
  // Show terminal opens an agent's terminal as on every surface that draws it (`agent-actions.tsx`).
  const terminalDoors = useAgentTerminalDoors(tasks.sidePanel, showSide);
  // A refusal is said beside the chip, under the task it was about and no
  // other. Note that it is held above the states with no document, because
  // a task opened from the list is drawn reading before its read lands, and
  // a hook that only the ready page reached would be one more hook than
  // the reading page had, which React refuses by unmounting the window.
  const [refusal, setRefusal] = useState<{ taskId: string; note: string } | undefined>(undefined);
  // The task as the list names it, its owner, agents, and pull requests
  // among it, which its card and its banner read. Held above the states
  // with no document for the same reason.
  // The task as its description was read, which only the description and what it names draw from.
  const read = region.kind === TASK_REGION.READY ? region.task : undefined;

  // The task the page stands on: as read, or, while its description is read, as the list holds it, so its bars, its
  // tabs, and its agents draw at once rather than wait on the description.
  const opened: TaskSummary | undefined =
    read ?? (region.kind === TASK_REGION.READING ? listedActive : undefined);

  // The task renamed is the one the page stands on, so its rename opens while its description is still read.
  const taskId = opened?.id;
  // The description stands in the column only once Overview has shown it (`useDocumentDrawn`).
  const documentDrawn = useDocumentDrawn(taskId, isOverviewTab(tasks.mainTabs.tab));

  // Note that only a phone watches the heading, because its row alone picks it up, and the words it reads off the drawn
  // heading would draw the whole document again for nothing, after the draw that opened the task.
  // The heading is watched again once the description is first drawn, which it was not while another tab stood over it.
  const documentHeld = useMemo(
    () => ({
      current: !phone || headingTask === undefined || !documentDrawn ? null : documentBox,
    }),
    [documentBox, headingTask, phone, documentDrawn],
  );

  const descriptionHeading = useHeadingAway(columnHeld, documentHeld);
  const renaming = useMutation(useTaskRename(tasks.typedNamesNow));
  const rename = useInlineRename(taskId, renameWrite(renaming, TASK_RENAME_TERMS));
  // Note that the title bar's field asks on a mutation of its own, so a name the description's title was refused does not open it over the words being typed there.
  const barRenaming = useMutation(useTaskRename(tasks.typedNamesNow));
  const barRename = useInlineRename(taskId, renameWrite(barRenaming, TASK_RENAME_TERMS));

  // The open task's one rename door, which its title's menu and ⌘K ask: it opens the field over the task's name where the window heads the task, a phone's head or the title bar.
  const beginRename = useSteadyDoor(() => {
    if (room === SHELL_ROOM.NARROW) rename.begin();
    else barRename.begin();
  });

  useOfferTaskRename(taskId, beginRename);

  const listedOpened = useNamedTask(opened?.id, tasks.typedNames);
  const listedOpen = opened === undefined ? undefined : (listedOpened ?? opened);

  const stranded = useStrandedTaskBanner(tasks, listedOpen);

  // The tasks the window lists, which name the workspace's agents an `@` offers after the task's own.
  const taskNames = useTaskNames(tasks.typedNames);

  const openMention = tasks.onShowMention;
  const revealed = tasks.sectionReveal;
  // Note that the open task's agents' rows are read by the parts drawing them, never here, so a step of a turn draws none of the page but them.
  const { mainTabs, sidePanel, agents, agentThreads } = tasks;
  const backToOr = useBackToOr();

  // What a row, a link, or a chip on the page names opens through the window's one door for a press,
  // which hands the keys to the column it opened in, so ⌘W closes the tab it opened (`tab-press.ts`).
  const onPressTab = (pressed: TabPressed) =>
    pressTab({ sidePanel, mainTabs, onKeys: setFocus }, pressed);

  // A file a mention names opens in its tab, its lines at the commit the mention pins them to.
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

  // The agent a run of an automation started, on a run's task alone, whose path leads the task's bar and whose automation's runs its arrows step through (`automation-agent-run.tsx`).
  const run = useTaskRun(agents);
  const runAgent = run.agent;
  const runPlace = useAutomationRunPlace(runAgent);
  const runPullRequest = runPlace === undefined ? undefined : runPullRequestUrl(runPlace);
  const { tab } = mainTabs;

  const home =
    opened === undefined
      ? undefined
      : tasks.workspaces.find((each) => each.id === opened.workspaceId);

  // The slug the task's links are written under, as its ⋯ menu's Copy link to task writes it.
  const workspace =
    opened === undefined ? undefined : taskLinkDestination(tasks.workspaces, opened).workspace;

  // A row that opens a tab of this column, as a coding agent's start in an
  // agent's tab opens the agent's, first has a panel filling the window over it
  // give way, and hands the keys to this column, so ⌘W closes the tab it opened.
  const openColumnTab = (opened: MainTab) => onPressTab({ kind: TAB_PRESS.COLUMN, tab: opened });
  // An agent's tab is in this column, an archived agent's among them, which stands once it is opened.
  const openAgentColumn = (agent: string) => openColumnTab(agentTab(agent));
  // The description stands in the column's Overview, so a row that opens it chooses that tab.
  const openOverview = () => openColumnTab(MAIN_TAB.OVERVIEW);

  // The agents' tab the task's details stand over: the agent's tab they were opened over, or the agents' last, or a new
  // agent's draft where no agent's tab stands, as a task with none opens on, shown in the details' step.
  const showAgents = () => {
    const { returnTab } = mainTabs;

    if (returnTab !== undefined) {
      openColumnTab(returnTab);

      return;
    }

    const [start] = newAgentStarts(mainTabs, agents);

    if (start !== undefined && start.disabled !== true) start.onSelect();
  };

  // The column's agent's card as it stands for `column`: its threads where it shows them, else its transcript.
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

  // ‹ Agents is Back where the step behind is this task on the agent the details were opened over, so Back from there
  // leaves the task rather than opening the details again; else the agents take the details' step (`useBackToOr`).
  const leaveDetails = () => {
    const { returnTab } = mainTabs;

    if (returnTab === undefined || taskId === undefined) {
      showAgents();

      return;
    }

    backToOr({ task: { taskId, column: returnTab, threads: threadsOf(returnTab) } }, showAgents);
  };

  // Details opens the task's details in the column's place, and pressed again goes back to the agents.
  const toggleDetails = () =>
    tab !== undefined && isOverviewTab(tab) ? leaveDetails() : openOverview();

  // The way back to the agents stands pinned in the details' own card; a phone's head is its way back.
  const leaveDetailsDoor = useSteadyDoor(leaveDetails);
  const showAgentsDoor = useSteadyDoor(showAgents);

  const detailsLead = useMemo(
    () =>
      phone ? undefined : (
        <BackButton label={AGENTS_SECTION} place={DETAILS_WORDS.PLACE} onBack={leaveDetailsDoor} />
      ),
    [phone, leaveDetailsDoor],
  );

  // The panel opened over the task's details, as a file a mention names opens it, shows the agents in their step,
  // beside which the panel stands, since the details take the panel's room too.
  const detailsOver = isOverviewTab(tab) && !phone;
  const panelWasOpen = useRef(sidePanel.open);
  useEffect(() => {
    const opened = sidePanel.open && !panelWasOpen.current;
    panelWasOpen.current = sidePanel.open;

    if (opened && detailsOver) showAgentsDoor();
  }, [sidePanel.open, detailsOver, showAgentsDoor]);

  // A row, a link, or a chip that opens a tab of the side panel, a transcript's among them, hands
  // the panel the keys, as a terminal shown does, so ⌘W closes the tab it opened.
  const openPanelTab = (opened: SidePanelTab, place?: PagePlace) =>
    onPressTab({ kind: TAB_PRESS.PANEL, tab: opened, place });

  // A call's row in a transcript opens what the call is about where the
  // window already draws it: an agent or the plan in this column, the
  // thread a call names in the window's Inbox as it stands, where the task's
  // items hold it, posted by the agent whose row it was (`from`), else the
  // window's Inbox narrowed to the task,
  // another task as a link to it opens (`use-open-link.ts`'s `throughWindow`), the rest in the side panel.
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
            ? { kind: LINK_DESTINATION.INBOX, taskId: taskId }
            : { kind: LINK_DESTINATION.INBOX_ITEM, taskId: taskId, itemId },
        );
      }

      case TOOL_TARGET.PAGE:
        return openPanelTab(pageTab(target.page));
      case TOOL_TARGET.TASK:
        // A call that named this very task opens its plan in the column, as one on its own plan does.
        if (target.agent === undefined && target.task === taskId) return openOverview();

        return openPlace?.(placeOfTaskTarget(target));
    }
  };

  // A delegation's row in an agent's transcript opens its worker in the side
  // panel, where every subagent stands; where the worker stands seeds its glyph.
  const openDelegation = (agent: string, callId: string, task: string, status: AgentStatus) => {
    views.onWorkerStatus(callId, status);
    openPanelTab(subagentTab(callId, { agent, task }));
  };

  // An agent's pull request chip opens its pull request in the side panel, beside its tab, in
  // the one Pull request tab for that pull request (`showPullRequest`), on its conversation.
  const openPullRequest = (pullRequest: NumberedAddress) =>
    showPullRequest(
      { ...sidePanel, onOpen: openPanelTab },
      pullRequest,
      PULL_REQUEST_VIEW.CONVERSATION,
    );

  // An agent a mention names wears its tab's tile and hangs its tab's card, read as its tab reads them.
  // An agent the task lists not has no tab here, so a link to it, which names no task, wears what the window reads of it.
  const agentLook = (agentId: string) => {
    const subject = agentSubject(agentsNow(agents), agentId, views.held, false);

    if (subject.agent === undefined) return undefined;

    return { actor: subject.tile, card: <AgentCard subject={subject} models={agents.models} /> };
  };

  // A pull request one of the task's agents opened hangs its Pull request tab's card wherever a link names it.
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
    // A page under an agent's pull request, as its files, is still that pull request, as its press says.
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

  // Note that what the transcripts and the description are handed, and what they
  // read from around them, is held across this page's draws over the same
  // task, because each holds while that does (`AgentPane`, `DescriptionBody`), and
  // the page is drawn again as its column's focus, its side
  // panel's width, and the minute's clock move; only the cards a
  // transcript's rows hang move with the minute. Each door stands across
  // draws and calls the newest closure (`useSteadyDoor`).
  // Note that the column's pane draws its tab's agent alone, so a row it opens is that agent's.
  const openTargetDoor = useSteadyDoor((target: ToolTarget) => openTarget(target, agentOfTab(tab)));
  const openDelegationDoor = useSteadyDoor(openDelegation);
  const openPullRequestDoor = useSteadyDoor(openPullRequest);

  // A page of another task, a subtask's among them, opens beside this one, read on its own task, so the reader stays here.
  const openPageBeside = useSteadyDoor((page: string, place: PagePlace) =>
    openPanelTab(pageTab(page), place),
  );

  const openAgent = useSteadyDoor(openAgentColumn);
  const openAgentTab = useSteadyDoor(openColumnTab);
  const agentLookDoor = useSteadyDoor(agentLook);
  const pullRequestCardDoor = useSteadyDoor(pullRequestCard);
  const openMentionedFileDoor = useSteadyDoor(openMentionedFile);

  // A turn's count of files opens the turn's Changes tab.
  const openTurnChangesDoor = useSteadyDoor((agentId: string, messageId: string) => {
    onPressTab({ kind: TAB_PRESS.PANEL, tab: turnChangesTab(agentId, messageId) });
  });

  const {
    onFork: forkDoor,
    onContinue: continueDoor,
    onSuggest: suggestDoor,
  } = useAgentDraftDoors(agents, false, (draft) => openColumnTab(draftTab(draft)));

  const showHistory = useSteadyDoor((save: number | undefined) => {
    if (opened !== undefined) tasks.onOpenHistory(opened.id, save);
  });

  // The pointer on a way into the history reads its chunk ahead rather than at the press.
  const preloadHistory = useSteadyDoor(() => {
    if (opened !== undefined) historyDoor.preload(opened.id);
  });

  const descriptionEdit = useDescriptionEdit(opened?.id);
  const retryDescription = useDescriptionRetry(tasks.activeTaskId);

  // Note that the plan's title reads its rename's answer, on the same mutation the header's field draws its refusal from.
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

  // The chips send a change through the door the rows use, which says so
  // where the service did not keep it, and the chip goes on drawing the
  // task's own value, which is the one that stands.
  const standingDoor = useStandingDoor(tasks);

  const setStanding = useSteadyDoor(
    opened === undefined
      ? undefined
      : (standing: TaskStanding) => standingDoor.set(opened, standing),
  );

  const openedId = opened?.id;
  const openedRepository = opened?.repository ?? null;
  // The threads each agent posted that wait on the developer, which its tab counts and its box's
  // dock opens in the agent's card, on the next of them (`agent-threads.tsx`); a phone, with no room
  // for the list beside the thread, opens them in the Inbox narrowed to the task.
  const waitingOf = useMemo(() => waitingByAgent(inbox.board.waiting), [inbox.board.waiting]);

  const openWaitingThread = useSteadyDoor((item: InboxItem) => {
    if (openedId === undefined) return;

    if (phone) tasks.onShowInbox({ taskId: openedId, itemId: item.id, itemAgentId: item.agentId });
    else agentThreads.onOpen(openedId, item.agentId, item.id);
  });

  const tabAgent = tab === undefined ? undefined : agentOfTab(tab);
  // The column's agent's name, read of its row alone, so only a rename draws the page again.
  const tabAgentName = useTaskAgentName(agents, tabAgent);

  // The column's agent whose card shows its threads in its transcript's place, which main is told is not on screen.
  const threadsAgent =
    phone ||
    tabAgent === undefined ||
    openedId === undefined ||
    agentThreads.shown(openedId, tabAgent) === undefined
      ? undefined
      : tabAgent;

  const { onThreadsShown } = tasks;
  useEffect(() => {
    onThreadsShown(threadsAgent);

    return () => onThreadsShown(undefined);
  }, [threadsAgent, onThreadsShown]);
  // Note that the dock stands, quiet, while the agent's threads are all settled, the one way into them from its card.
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
  const editAgents = useMemo(() => ({ control: agents, onOpen: openAgent }), [agents, openAgent]);
  // The task's own menu, as the task's page holds it keyed by the task
  // (`TaskActions`), handed up here for the Plan tab's ⋯ and right-click and
  // a phone's header on its Plan view, each reading the newest items as it
  // draws. Note that the page draws `TaskActions` ahead of the panel, so the
  // items stand here by the time the panel's tabs read them.
  const taskMenuHand = useRef<TaskMenuItems | undefined>(undefined);

  const descriptionMenu = useMemo<DocumentMenu>(
    () => ({
      groups: () => taskMenuHand.current?.groups() ?? [],
      get subject() {
        return taskMenuHand.current?.subject;
      },
      get footer() {
        return taskMenuHand.current?.footer;
      },
    }),
    [],
  );

  // The repository crumb's doors (`task-standing.tsx`): a pick is sent
  // through the task's own door, which answers why the service refused it,
  // said under the path of the task it was about and no other. ⌘K's
  // Change repository asks the crumb to open its menu, each ask counted so
  // the same press opens it again: the ask stands until the crumb answers it
  // (`onAsked`), so a crumb drawn again later does not open on an ask already
  // answered, and the description is shown first where the panel hides it, since
  // the crumb stands in the description.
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
  const { repositoryMenu } = tasks;
  const [answeredRequest, setAnsweredRequest] = useState(0);

  const menuRequest =
    repositoryMenu !== undefined &&
    repositoryMenu.taskId === openedId &&
    repositoryMenu.request > answeredRequest
      ? repositoryMenu.request
      : undefined;

  useEffect(() => {
    if (menuRequest === undefined || descriptionShown) return;
    showOverview();
  }, [menuRequest, descriptionShown, showOverview]);
  // Note that the crumb is handed the ask only once the description is in sight, so its menu never opens behind a list.
  const openRequest = descriptionShown ? menuRequest : undefined;

  const repositoryDoor = useMemo<TaskRepositoryDoor | undefined>(
    () =>
      openedId === undefined
        ? undefined
        : {
            chooser: repositories,
            onChoose: chooseRepository,
            openRequest,
            onAsked: setAnsweredRequest,
            note: repositoryNote,
          },
    [openedId, repositories, chooseRepository, openRequest, repositoryNote],
  );

  const workspaceName = home?.name ?? "";
  // The task's path and its add menu name and offer the tasks of its own workspace, and a press on the parent's crumb opens it as a list's row would.
  const openedWorkspace = opened?.workspaceId;
  const { onSelect: selectTask, relationMenu } = tasks;
  const onNewRelatedTask = tasks.newTask.onOpenRelated;
  const { onSetTaskBlock, onSetTaskParent } = relationWrites;

  // Note that the path and the add menu draw no agents, so the tasks are held still while only their agents move.
  const ofWorkspace = useNamedTasksAtRest(
    tasks.typedNames,
    NAMED_ORDER.PINNED_FIRST,
    openedWorkspace,
  );

  // Note that with no task open there is no workspace whose tasks it may relate.
  const blockTasks = openedWorkspace === undefined ? NO_TASKS : ofWorkspace;

  // A task the head names, a crumb or a related row, opens on its plan, as a list's row does.
  const openTask = useSteadyDoor(selectTask);

  const changeBlock = useSteadyDoor(
    openedId === undefined
      ? undefined
      : (change: TaskBlockRequest) => onSetTaskBlock(openedId, change),
  );

  const setParent = useSteadyDoor(openedId === undefined ? undefined : onSetTaskParent);

  const newRelatedTask = useSteadyDoor(
    openedId === undefined
      ? undefined
      : (kind: TaskCreateRelationKind) => onNewRelatedTask(openedId, kind),
  );

  // The task's menus and ⌘K ask the head to open the add menu, each ask counted and answered as the repository chip's is, once the description is in sight.
  const [answeredRelation, setAnsweredRelation] = useState(0);

  const relationPending =
    relationMenu !== undefined &&
    relationMenu.taskId === openedId &&
    relationMenu.request > answeredRelation
      ? relationMenu
      : undefined;

  const relationAsk = descriptionShown ? relationPending : undefined;
  useEffect(() => {
    if (relationPending === undefined || descriptionShown) return;
    showOverview();
  }, [relationPending, descriptionShown, showOverview]);

  const relations = useMemo<TaskRelationsDoor>(
    () => ({
      workspaceName,
      tasks: blockTasks,
      onChange: changeBlock,
      onSetParent: setParent,
      onNewTask: newRelatedTask,
      ask: relationAsk,
      onAsked: setAnsweredRelation,
    }),
    [workspaceName, blockTasks, changeBlock, setParent, newRelatedTask, relationAsk],
  );

  // Note that S opens the status chip only while the description is in sight, never behind an agent's tab or Activity's list.
  const standing = useMemo<TaskStandingDoor>(
    () => ({
      workspaceName,
      onSet: setStanding,
      repository: repositoryDoor,
      tasks: blockTasks,
      onOpenTask: openTask,
      relations,
      inSight: descriptionShown,
      // A phone's bar names the path, and its ⋯ offers the repository and the parent the path's crumbs press (`parentItem`).
      pathless: phone,
    }),
    [
      workspaceName,
      setStanding,
      repositoryDoor,
      blockTasks,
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
            onOpenTurnChanges: openTurnChangesDoor,
            reveal,
            onRevealed: onSectionRevealed,
            agentOf: agentLookDoor,
            pullRequestOf: pullRequestCardDoor,
          },
    [
      workspace,
      openMention,
      openMentionedFileDoor,
      openTurnChangesDoor,
      reveal,
      onSectionRevealed,
      agentLookDoor,
      pullRequestCardDoor,
    ],
  );

  // The task's agents head its description, a row opening its agent in this column as its tab does.
  const planAgents = useMemo(
    () => (
      <OverviewAgents
        agents={agents}
        held={views.held}
        tab={tab}
        // Overview's agents stand open, its list the task's own rather than a fold under the description's head.
        folded={false}
        waiting={waitingOf}
        shown={tasks.shown}
        onOpenAgent={(agentId) => openAgentTab(agentTab(agentId))}
        onOpenPullRequest={openPullRequestDoor}
        // Note that New agent stands on the group's head at every width, as the strip's "+" offers it.
        newAgent={newAgentStarts(mainTabs, agents)[0]}
        phone={
          room === SHELL_ROOM.NARROW
            ? {
                onOpenArchived: openAgent,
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

  // The task's pages stand under its agents, a row opening its page in the side panel and handing
  // the panel the keys, as the panel's "+" row for it does.
  const openPageTab = useSteadyDoor((pageId: string) => {
    // Note that the details take the panel's room too, so a page opened from them shows the agents
    // first, beside which the panel stands, and the panel keeps the keys.
    if (detailsOver) showAgents();
    openPanelTab(pageTab(pageId));
  });

  const { pages } = tasks;

  const planPages = useMemo(
    () =>
      openedId === undefined ? null : (
        <OverviewPages
          pages={pages}
          place={{ taskId: openedId }}
          shown={tasks.shown}
          onOpenPage={openPageTab}
        />
      ),
    [openedId, pages, tasks.shown, openPageTab],
  );

  // The task's sub-tasks and relations stand over its agents, the head keyed once by the
  // task, so another task's groups start as they open and no draft of this one's stands there.
  const descriptionHead = useCallback(
    (room: DescriptionRoom) =>
      // Note that the sub-tasks and relations are the description's to name, so while it is read the agents stand alone.
      read === undefined ? (
        <Fragment key={openedId}>
          {planAgents}
          {planPages}
        </Fragment>
      ) : (
        <OverviewHead
          key={openedId}
          task={read}
          tasks={tasks}
          door={relations}
          room={room}
          agents={planAgents}
          pages={planPages}
          onOpenTask={openTask}
        />
      ),
    [openedId, read, tasks, relations, openTask, planAgents, planPages],
  );

  // A row in a transcript that opens a tab hangs that tab's card, read as
  // the tab reads it, so an agent, a subagent, or a file is previewed alike wherever named.
  const listedCard = listedOpen ?? opened;
  const sideTab = sidePanel.tab;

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
              card: taskCardOf(tasks, listedCard, now),
            },
          }),
    [agents, views.held, tab, sideTab, listedCard, tasks, now],
  );

  // A link anywhere on the task to a pull request one of its agents opened, a chip in the description,
  // a transcript, or an Inbox item, opens that same tab rather than GitHub; a link to any other
  // pull request of the task's repository opens in a Pull request tab by its number, and one to
  // another task's page opens beside the task.
  const openHere = useMemo(
    () =>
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
    [agents, openPullRequestDoor, openPageBeside, openedRepository, openedId, openedWorkspace],
  );

  // What every place on the page that picks or draws a mention reads (`task-mentions.tsx`).
  const mentions = useHeldTaskMentions(
    opened,
    workspace,
    read?.description.body,
    { pages, agents },
    { tasks: taskNames, models: tasks.agents.models },
    {
      onOpenTask: openMention,
      onOpenFile: openMentionedFileDoor,
      onOpenTurnChanges: openTurnChangesDoor,
      agentOf: agentLookDoor,
      pullRequestOf: pullRequestCardDoor,
    },
  );

  // Note that a task the list does not hold, as a link may open, waits on its description, which alone names it.
  if (region.kind === TASK_REGION.READING && opened === undefined) {
    return (
      <TaskPageSkeleton
        drawing={drawing}
        head={phone ? <TaskWaitHead away={away} reading /> : undefined}
      />
    );
  }

  if (
    opened === undefined ||
    workspace === undefined ||
    cards === undefined ||
    mentions === undefined ||
    sectionLinks === undefined
  ) {
    const line =
      region.kind === TASK_REGION.FAILED
        ? "The task could not be read."
        : "Choose a task, or start a new one.";

    // A plan that cannot be drawn offers no menu, so its way out is said here.
    const close = { label: "Close task", onClick: tasks.onLeaveTask };

    // A plan the service would not hand the reader is not there for them, whether it was deleted or never theirs.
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
          {region.kind === TASK_REGION.FAILED ? (
            <ErrorState
              failure={unreadShown(FAILURE_SURFACE.TASK_DOCUMENT_READ)}
              onRetry={retryDescription}
              placement={ERROR_STATE_PLACEMENT.CENTERED}
              exit={close}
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
  // The panel holds the keys while the focus went into it last, or while it
  // fills the window over this column; shut, it hands them back.
  const sideFocused = sidePanel.open && (focus === COLUMN.SIDE || sidePanel.fullScreen);

  // The agent's threads, where its card shows them in its transcript's place.
  const threadsShown =
    threadsAgent === undefined || taskId === undefined
      ? undefined
      : agentThreads.shown(taskId, threadsAgent);

  // ‹ Transcript is Back where the step behind is this agent's transcript, else the transcript takes the threads' step.
  const leaveThreads = (agentId: string) => {
    if (taskId === undefined) return;
    const transcript = { taskId, column: agentTab(agentId), threads: undefined };
    backToOr({ task: transcript }, () => agentThreads.onClose(taskId, agentId));
  };

  const agentThreadsView =
    tabAgent === undefined || threadsShown === undefined || taskId === undefined ? undefined : (
      <AgentThreads
        key={tabAgent}
        agentId={tabAgent}
        holder={taskHolder(listed)}
        tasks={tasks}
        agentsOf={tasks.agents}
        inbox={inbox}
        chosen={threadsShown.itemId}
        shown={tasks.shown && !sidePanel.fullScreen}
        active={tasks.shown && !sideFocused}
        onChoose={(itemId) => agentThreads.onOpen(taskId, tabAgent, itemId)}
        onBack={() => leaveThreads(tabAgent)}
      />
    );

  // The agent a terminal command means from where the developer is: the one
  // whose own tab, Changes tab, or Terminal tab holds the keys, if any.
  const terminalHere = agentOfTab(
    sideFocused && sidePanel.tab !== undefined ? sidePanel.tab : mainTabs.tab,
  );

  // Note that the document stays laid out while another tab of the column is
  // shown, so coming back to Overview finds it where it was left.
  const overviewShown = isOverviewTab(tab);
  // Wider than a phone, the task's details take the whole page, its column and its side panel alike.
  const detailsWide = overviewShown && !phone;

  const documentBody = (
    <Fill
      ref={setDocumentBox}
      as={FILL_ELEMENT.SECTION}
      className="desktop-document @container/description-document [&[hidden]]:hidden"
      role="tabpanel"
      aria-label={task.name}
      hidden={!overviewShown}
    >
      {/* The way back to the agents stays pinned at the card's top left, over the details as they scroll. */}
      {detailsWide ? <div className="task-details-back">{detailsLead}</div> : null}
      {!documentDrawn ? null : read === undefined ? (
        <DescriptionBodySkeleton task={task} standing={standing} head={descriptionHead} />
      ) : (
        <DescriptionBody
          task={read}
          reader={reader}
          agents={editAgents}
          onShowHistory={showHistory}
          onPreloadHistory={preloadHistory}
          edit={descriptionEdit}
          // The title renames as the chip's field does, so a refusal is said beside it.
          onRename={renameDoor}
          onDraftName={draftNameDoor}
          rename={titleRename}
          looks={looks}
          sectionLinks={sectionLinks}
          standing={standing}
          head={descriptionHead}
          intro={OVERVIEW_INTRO}
          titleActions={!phone}
          shown={overviewShown}
        />
      )}
    </Fill>
  );

  const pane = taskPaneOf({ open: sidePanel.open, column: tab });

  // A phone's agent's ⋯ shows its cloud browser: the tab it opened last, or a new one, as the panel's
  // "+" offers either, which a phone draws nowhere.
  const openBrowser = (agentId: string) => {
    const newest = (agentBrowsers ?? [])
      .filter((each) => each.agentId === agentId)
      .toSorted((one, other) => other.createdAt - one.createdAt)[0];

    openPanelTab(
      cloudBrowserTab(newest?.id ?? startCloudDraft(account, { taskId: task.id }, agentId).id),
    );
  };

  // ⌘T on a phone starts New agent at once, since no "+" stands in sight to drop its menu.
  const newAgentOnPhone = () => {
    const [start] = newAgentStarts(mainTabs, agents);

    if (start === undefined || start.disabled === true) return;

    if (sidePanel.open) sidePanel.onToggle();
    start.onSelect();
  };

  // The plan's screen by the task's name, which a phone's Back says from an agent's screen, so the
  // way to the task reads as the task itself; Overview where the task has no name.
  const planLabel = task.name.trim() || TAB_WORDS.OVERVIEW;

  // What the column shows, by name: the agent's or the draft's screen, and where a tab of the panel goes back to.
  const columnLabel =
    tab === undefined || isOverviewTab(tab) ? planLabel : mainTabLabel(tab, tabAgentName);

  const draftShown =
    pane === TASK_PANE.AGENT &&
    tab !== undefined &&
    !isOverviewTab(tab) &&
    tab.kind === STRIP_TAB_KIND.DRAFT
      ? tab
      : undefined;

  // Back leaves the task on Overview, and goes back a screen anywhere else: the panel shuts over
  // the column, and the column goes back to Overview, which lets an empty draft go (`use-main-tabs.ts`),
  // a step back where Overview is the step behind, else Overview in the screen's step (`useBackToOr`).
  const chooseOverview = () => mainTabs.onChoose(MAIN_TAB.OVERVIEW);
  const overview = { column: MAIN_TAB.OVERVIEW, panel: { open: false, tab: undefined } };

  const back =
    pane === TASK_PANE.OVERVIEW
      ? away
      : pane === TASK_PANE.PANEL
        ? screenBack(columnLabel ?? planLabel, sidePanel.onToggle)
        : screenBack(planLabel, () =>
            taskId === undefined
              ? chooseOverview()
              : backToOr({ task: { taskId, ...overview } }, chooseOverview),
          );

  // What the header's ⋯ offers follows what is on screen: the task's own menu on Overview, the
  // agent's on its screen, Discard draft on a draft's, and the tab's on one of the panel's, each
  // agent's item left unnamed, since the header names the agent.
  const parent = parentOf(listed, blockTasks);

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
      // Note that the task's Rename opens the task's name in the title's place on any screen, since the screen hides the description's own title.
      // Note that Overview's description names the task in its own heading, so the row names it only once that heading scrolls away.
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
      // Note that New agent stands before the ⋯ on Overview alone, as the page's Agents "+" starts one; an agent's screen and a tab's offer their own menus.
      newAgent={pane === TASK_PANE.OVERVIEW ? newAgentStarts(mainTabs, agents)[0] : undefined}
      rename={{
        editing: rename.editing,
        onEnd: (end) => {
          void rename.end(end.value);
        },
      }}
      actions={
        <PlaceMore
          thing={PHONE_THING[pane]}
          shown={tasks.shown}
          groups={(opener) => [...phoneFindGroups(), ...shownGroups(opener)]}
          ends={() => (pane === TASK_PANE.OVERVIEW ? descriptionMenu : undefined)}
        />
      }
    />
  ) : null;

  return (
    <LinkWorkspaceProvider value={workspace}>
      <DescriptionCommentsProvider value={comments}>
        <CommentFocusScope
          taskId={inboxTaskId}
          reveal={tasks.commentReveal?.taskId === inboxTaskId ? tasks.commentReveal : undefined}
        >
          <MemberDirectory workspace={home} readerId={tasks.me}>
            <AutomationDirectory workspace={home} wanted={run.any} onOpen={openAutomation}>
              <TaskMentions value={mentions}>
                <OpenAddressesHere value={openHere}>
                  {/* The task's menu, its shortcuts, and the questions its items ask, keyed by the task so none outlives it; drawn ahead of the panel, which reads the items. */}
                  <TaskActions
                    key={task.id}
                    tasks={tasks}
                    task={task}
                    onRename={beginRename}
                    hand={taskMenuHand}
                  />
                  {head}
                  {/* On a phone no bar stands, its head naming the task instead, the bars drawn hidden so the chords they hold still answer. */}
                  <TaskTopbarRow
                    hidden={phone}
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
                      // A run's task says what fired the run after its name, over every tab of the column: a pull request's chip, kept whole, or the firing's words, which give way first.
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
                      // A phone's head offers the task's menu and its details itself (`TaskHead`).
                      details={
                        phone ? undefined : { shown: overviewShown, onToggle: toggleDetails }
                      }
                      descriptionMenu={phone ? undefined : descriptionMenu}
                      rename={phone ? undefined : barRename}
                      shown={tasks.shown}
                      actions={
                        <>
                          {rename.refused || barRename.refused ? (
                            <FailureNote
                              failure={failureShown({
                                surface: FAILURE_SURFACE.TASK_RENAME,
                                cause: FAILURE_CONDITION.REFUSED,
                                refused: true,
                              })}
                            >
                              {RENAME_FAILED_NOTE}
                            </FailureNote>
                          ) : null}
                          {runPlace === undefined ? null : (
                            <AutomationRunSteps
                              place={runPlace}
                              onOpenAgent={(agentId) => openRunAgent(tasks, collections, agentId)}
                            />
                          )}
                          <CopyChord copy={tasks.copy} />
                          {terminalDoors.terminals ? (
                            <TerminalCommands
                              here={terminalHere}
                              agents={agents}
                              sidePanel={sidePanel}
                              onShown={showSide}
                            />
                          ) : null}
                          {/* A version drawn in the description's place is the version's page, which opens no tab. */}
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
                  {/* Note that the column is hidden rather than left out while the
          panel fills the window, and keeps its layout beneath the panel, so
          leaving full screen uncovers it as it was. */}
                  <TaskPage
                    areaRef={setArea}
                    columnRef={setColumn}
                    panelOpen={sidePanel.open && !detailsWide}
                    fullScreen={sidePanel.fullScreen}
                    barless={detailsWide}
                    tabs={
                      <>
                        {/* On a phone no strip stands, its details listing the agents instead, the strip drawn hidden so its shown agent's tab still hands the header's ⋯ its menu (`onShown`); wider, the task's details stand in place of the strip and the panel alike. */}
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
                            keys={!phone && tasks.shown && !sideFocused}
                            shown={tasks.shown}
                            onOpenTerminal={terminalDoors.onOpenTerminal}
                            onOpenLocal={terminalDoors.onOpenLocal}
                            onOpenBrowser={phone ? openBrowser : undefined}
                            onShowShell={terminalDoors.onShowShell}
                            onShown={phone ? setShownAgentTab : undefined}
                            onOpenAgent={openAgentColumn}
                            waiting={waitingOf}
                          />
                        </TaskTabsRow>
                      </>
                    }
                    column={
                      <>
                        {/* The plan's banner is the whole plan's, so it stands over every
            tab of the column, and over the panel's while that fills the window. */}
                        {sidePanel.fullScreen ? null : stranded.banner}
                        {/* A phone's head has no room for the run's words and hides the title row holding them, so they stand over the column there. */}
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
                              // While the agents are read, or a draft opens on a task with none, the
                              // column stands as the tab it will show does before it lands.
                              tab === undefined ? (
                                <AgentColumn>
                                  <AgentTabSkeleton />
                                </AgentColumn>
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
                                onSuggest={suggestDoor}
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
                    {/* Note that the panel stands while its toggle asks for its "+" with
          nothing to show, drawing the menu alone; and that it is hidden under
          `Activity` while the details take the page, rather than left out, so
          the pages it keeps drawn (`kept-pages.ts`) stand as they were left
          when the details are left. */}
                    {drawing.panel !== undefined || sidePanel.toggleAsked ? (
                      <Activity mode={detailsWide ? "hidden" : "visible"}>
                        <SidePanel
                          {...drawing}
                          panel={drawing.panel ?? sidePanel}
                          unread={tasks.unreadTabs}
                          holder={SIDE_PANEL_HOLDER.TASK}
                          taskId={task.id}
                          workspaceId={openedWorkspace}
                          repository={task.repository}
                          pages={tasks.pages}
                          agents={agents}
                          openAgents={mainTabs.openAgents}
                          shownAgent={followedAgent(mainTabs.tab, {
                            shown: tasks.shown,
                            covered: sidePanel.fullScreen,
                          })}
                          views={views}
                          shown={tasks.shown}
                          focused={sideFocused}
                          onOpenTarget={openTarget}
                          banner={stranded.banner}
                          taskOfTab={tasks}
                          activity={phone ? { onShown: setShownTab } : undefined}
                        />
                      </Activity>
                    ) : null}
                    {stranded.dialog}
                    {standingDoor.dialog}
                  </TaskPage>
                </OpenAddressesHere>
              </TaskMentions>
            </AutomationDirectory>
          </MemberDirectory>
        </CommentFocusScope>
      </DescriptionCommentsProvider>
    </LinkWorkspaceProvider>
  );
}

/**
 * The page of a task New task is still starting with its agent, before the
 * service has made either: the task's page in the shape it lands in, with
 * no side panel beside it, since the task lands on its agent alone
 * (`useTasksTab`'s `openAgent`), so Start opens the page at once, its log
 * saying Starting… with no transcript, and the start's answer fills it in,
 * its agent's tab saying how its machine boots from then.
 */
function StartingTaskPage({
  tasks,
  phoneAway,
}: {
  tasks: TasksControl;
  /** A phone's way back, which heads the page as the task's will be (`TaskWaitHead`); none elsewhere. */
  phoneAway: TaskHeadBack | undefined;
}): React.JSX.Element {
  const drawing = { ...useSidePanelDrawing(tasks.sidePanel), panel: undefined };

  return (
    <TaskPageSkeleton
      drawing={drawing}
      head={phoneAway === undefined ? undefined : <TaskWaitHead away={phoneAway} reading />}
      starting
    />
  );
}

/**
 * The page of a task the host has not yet opened, as a link's route waiting
 * on the account's workspaces stands it or a task pressed waits on the host:
 * the task's page in the shape it lands in, as its document's read draws it.
 */
function TaskOpening({
  tasks,
  room = SHELL_ROOM.WIDE,
  away,
}: {
  tasks: TasksControl;
  room?: ShellRoom;
  away?: TaskHeadBack | undefined;
}): React.JSX.Element {
  const drawing = useSidePanelDrawing(tasks.sidePanel);

  const phoneAway =
    room === SHELL_ROOM.NARROW
      ? (away ?? { label: HOME_BACK, onPress: tasks.onGoHome })
      : undefined;

  return (
    <TaskPageSkeleton
      drawing={drawing}
      head={phoneAway === undefined ? undefined : <TaskWaitHead away={phoneAway} reading />}
    />
  );
}

/** What the work column's two places are handed: the Tasks tab and how the column stands. */
interface WorkColumnProps {
  tasks: TasksControl;
  /** The signed-in account's name, which Home greets. */
  accountName?: string | undefined;
  /** Whether a fixture stages the window, whose tasks' looks Home's rows read as staged. */
  staged?: boolean;
  /** The open description's sections changed since the developer last looked, held by the shell across the description's version history. */
  looks: TaskLooks;
  /** The room the panel's stage gives; narrow, a task is headed by one row of its own (`task-pane-switcher.tsx`). */
  room?: ShellRoom;
  /** A phone's way back out of the task, the window's Back; Home where none is handed. */
  away?: TaskHeadBack | undefined;
}

/**
 * A task New task is starting with its agent, which stands as its page until
 * the start answers, wherever it was started; else the page itself
 * (`children`). Note that it reads whether a start is under way itself, so
 * New task moving draws it alone, and the page it hands back, made by its
 * owner's last draw, is not drawn again.
 */
function StartingOr({
  tasks,
  room,
  away,
  children,
}: {
  tasks: TasksControl;
  room: ShellRoom;
  away: TaskHeadBack | undefined;
  children: React.ReactNode;
}): React.ReactNode {
  if (!useNewTaskShown().starting) return children;

  return (
    <StartingTaskPage
      tasks={tasks}
      phoneAway={
        room === SHELL_ROOM.NARROW
          ? (away ?? { label: HOME_BACK, onPress: tasks.onGoHome })
          : undefined
      }
    />
  );
}

/**
 * What of the Tasks tab the task's page reads nothing of: the task the window
 * is bound for, and the task its own place stands on. Both move at the press
 * that opens another task, a round trip before that task opens, while the
 * page still draws the task open, so a page drawn again for them would draw
 * that task again for nothing. Note that nothing under the page may read
 * either, because the page holds the tab it was last drawn with while only
 * these move.
 */
const UNDRAWN_ON_PAGE = ["boundFor", "taskView"] as const satisfies readonly (keyof TasksControl)[];

/** Whether two of the Tasks tab hand the task's page the same, every field but those it reads nothing of the same one. */
function samePageTasks(was: TasksControl, now: TasksControl): boolean {
  if (was === now) return true;
  const undrawn: readonly (keyof TasksControl)[] = UNDRAWN_ON_PAGE;
  const keys = Struct.keys(now);

  if (keys.length !== Object.keys(was).length) return false;

  return keys.every((key) => undrawn.includes(key) || was[key] === now[key]);
}

/** Whether the work column is handed the same, the tab compared as its page reads it (`samePageTasks`). */
function sameWorkColumn(was: WorkColumnProps, now: WorkColumnProps): boolean {
  return (
    was.looks === now.looks &&
    was.room === now.room &&
    was.away === now.away &&
    was.accountName === now.accountName &&
    was.staged === now.staged &&
    samePageTasks(was.tasks, now.tasks)
  );
}

/**
 * The Tasks tab's work column on a task's place: the open task's page, or
 * its page in the shape it lands in while the host opens it.
 *
 * A memo boundary: the shell drawn again over the same tasks, as a setting
 * that moves draws it, leaves the open plan, its transcripts, and its side
 * panel as they were, and so does a press opening another task, until that
 * task opens (`UNDRAWN_ON_PAGE`).
 */
export const DesktopTasks = memo(function DesktopTasks({
  tasks,
  looks,
  room = SHELL_ROOM.WIDE,
  away,
}: WorkColumnProps): React.JSX.Element {
  return (
    <StartingOr tasks={tasks} room={room} away={away}>
      {tasks.page === TASKS_PAGE.HOME ? (
        <TaskOpening tasks={tasks} room={room} away={away} />
      ) : (
        <SkillFiles
          source={tasks.agents.readSkills}
          // Note that a skill's file opens as a file a chip names does, whole, through the window's
          // one door for a press (`tab-press.ts`), so its tab stands on this task though the app never showed it.
          onOpen={(skill) =>
            pressTab(
              { ...tasks, onKeys: tasks.onTabKeys },
              { kind: TAB_PRESS.FILE, ref: { path: skill.path } },
            )
          }
        >
          <DescriptionDocument
            tasks={tasks}
            looks={looks}
            room={room}
            away={away ?? { label: HOME_BACK, onPress: tasks.onGoHome }}
          />
        </SkillFiles>
      )}
    </StartingOr>
  );
}, sameWorkColumn);

/**
 * The Tasks tab's work column on Home, the page of no task bound, whose own
 * composer New task hands the caret rather than opening its dialog over it;
 * a task started from it stands as its page until the start answers.
 */
export const DesktopHomePage = memo(function DesktopHomePage({
  tasks,
  room = SHELL_ROOM.WIDE,
  away,
  accountName,
  staged = false,
}: WorkColumnProps): React.JSX.Element {
  return (
    <StartingOr tasks={tasks} room={room} away={away}>
      <div className="desktop-drag-strip" />
      <PageFind page={FIND_PAGE.HOME} active={tasks.shown}>
        <Fill as={FILL_ELEMENT.SECTION} className="home" aria-label="Home">
          <DesktopHome tasks={tasks} room={room} accountName={accountName} staged={staged} />
        </Fill>
      </PageFind>
    </StartingOr>
  );
});
