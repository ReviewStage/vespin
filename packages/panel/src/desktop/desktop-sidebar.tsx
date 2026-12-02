import type { AccountSnapshot } from "@repo/credentials/snapshot";
import type { ListedAgent } from "@repo/features/agent-wire";
import { ENTITY_KIND } from "@repo/features/entity-kind";
import { GLYPH_STATE } from "@repo/features/glyph-state";
import { managerChatUnread } from "@repo/features/workspace-managers-model";
import { LINK_DESTINATION, type LinkDestination, linkOf } from "@repo/features/link-grammar";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import {
  type DrawnSection,
  placeMemberWrites,
  sectionOfAgent,
  unplaceWrite,
} from "@repo/features/task-sections-model";
import { HELD_STANDING } from "@repo/host/held-read";
import type { UpdateControl } from "@repo/settings/settings-controls";
import { APP_COMMAND, APP_SHORTCUTS } from "@repo/settings/shortcuts";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  commandKeyshortcuts,
  dropBelowStart,
  ERROR_STATE_PLACEMENT,
  ErrorState,
  Fill,
  HoldPress,
  IconButton,
  joinRefs,
  NAV_CURRENT,
  NavItem,
  NOTE_LINE_LOOK,
  NoteLine,
  opensMenu,
  PanePin,
  RESIZE_EDGE_SIDE,
  ResizeEdge,
  type ResizeEdgeHandle,
  reachedKey,
  rovingItemIn,
  ScrollArea,
  Shortcut,
  SidebarPlaces,
  SidebarRule,
  STATUS_TONE,
  TEXT_ELEMENT,
  TEXT_VARIANT,
  Text,
  Tooltip,
  useMenu,
  useResizeEdge,
  useRovingKeys,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { ReplayUnmask } from "@repo/ui/session-replay-marks";
import { useVirtualRuns, VIRTUAL_ROW_KEY_ATTRIBUTE } from "@repo/ui/virtual-rows";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useAppCommand } from "../app-commands.js";
import { useAutomationsPlaceOf } from "../automations-route.js";
import { LinkWorkspaceProvider, openInTabOf } from "../copy-link-item.js";
import { EntityGlyph } from "../entities/entity-glyph.js";
import { ManagerGlyph } from "../tasks/tab-look.js";
import { useChiefOfStaff } from "../tasks/workspace-managers.js";
import { readFailedShown } from "../failure-report.js";
import { useFindOpen } from "../find-in-tab.js";
import { useInboxOn } from "../inbox-on.js";
import { MemberDirectory } from "../member-directory.js";
import {
  endWindowSpan,
  leaveWindowSpan,
  PANEL_SPAN,
  PANEL_SPAN_ATTRIBUTE,
} from "../panel-spans.js";
import { PANEL_TAB, type PanelTab } from "../panel-tabs.js";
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
import { ROUTED_PLACE, useWindowPlaceOf } from "../places/routed-places.js";
import type { NavigationHistory } from "../places/window-history.js";
import { type HistoryPage, type HistoryStep, sameHistoryPage } from "../places/window-steps.js";
import { SHELL_ROOM, type ShellRoom } from "../shell-room.js";
import { stateEndMark } from "../state-glyph.js";
import { useSteadyDoor, useSteadyDoors } from "../steady-door.js";
import { useTaskListCollections } from "../task-list-collections.js";
import { AUTOMATIONS_PAGE } from "../tasks/automations-place.js";
import { useFailedRuns } from "../tasks/use-inbox-slices.js";
import { type Pins, usePins } from "../tasks/use-pin-writes.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";
import { IDLE_TIMEOUT_MS, useWhenIdle } from "../use-when-idle.js";
import { ActionMenu, type MenuAction } from "./action-menu.js";
import { runningRuns } from "./automation-runs-tab.js";
import { useFailedRunsMark } from "./failed-runs.js";
import { type FoldedGroups, useFoldedGroups } from "./folded-groups.js";
import { type HoverPane, useHoverPane } from "./hover-pane.js";
import { MacResourcesButton } from "./mac-resources.js";
import { NewTaskButton } from "./new-task-button.js";
import { PhoneAccount } from "./phone-account.js";
import { PhoneHead } from "./phone-head.js";
import { useInboxViewCount } from "./places-waiting.js";
import { ProductIdentity } from "./product-identity.js";
import { SidebarAgentGroupsContext, standsUnderFold, withNested } from "./sidebar-agent-rows.js";
import { type SidebarAgentLists, useSidebarAgents } from "./sidebar-agents.js";
import {
  SIDEBAR_WIDTH,
  type SidebarCollapse,
  sidebarInSight,
  WINDOW_FRAME,
} from "./sidebar-collapse.js";
import { SidebarFoot } from "./sidebar-foot.js";
import { SidebarInboxRow } from "./sidebar-inbox-row.js";
import {
  MANAGERS_DROP_ZONE,
  OTHER_AGENTS_FOLD,
  OtherAgents,
  SidebarManagers,
  useManagerTops,
} from "./sidebar-managers.js";
import {
  SidebarOpenProvider,
  type SidebarTasksControl,
  useHeldSidebarTasks,
  useSidebarOpen,
} from "./sidebar-open.js";
import { PinnedSection, pinAgentAt } from "./sidebar-pinned.js";
import type { SidebarRunsPlace } from "./sidebar-run.js";
import {
  AgentRowsSkeleton,
  LIST_SKELETON,
  PINNED_DROP_ZONE,
  SidebarSections,
  useSectionDialogs,
  useSectionEdits,
} from "./sidebar-sections.js";
import { useWorkspaceRuns } from "./use-automation-runs.js";
import { WorkspaceSwitcher, WorkspaceSwitcherSkeleton } from "./workspace-switcher.js";

/**
 * What the sidebar leaves the work column beside it, in CSS pixels: the
 * sidebar is dragged no wider than the window less this.
 */
const WORK_RESERVE = 360;

/** What the Automations row's count counts, as a reader hears it after the figure. */
const RUNNING_NOUN = "running";

/** What the reader's Chief of Staff's row is called: its fixed name, never its live title, which a rename's typed words stand in before the service answers, since the places stand unmasked in a session replay. */
const CHIEF_OF_STAFF = "Chief of Staff";

/**
 * The edge of the window's left column, the tasks' sidebar or Settings' page
 * list, which share one width: resizing either resizes both. `onCollapse`
 * folds the column away past its least width; without it, as in Settings,
 * where there is no tasks' sidebar to fold, the drag holds at the bound.
 */
function useSidebarEdge(
  sidebar: SidebarCollapse,
  onToggleCollapsed?: () => void,
): ResizeEdgeHandle {
  return useResizeEdge({
    side: RESIZE_EDGE_SIDE.RIGHT,
    width: sidebar.width,
    bounds: SIDEBAR_WIDTH,
    reserve: () => WORK_RESERVE,
    label: "Resize sidebar",
    onResize: sidebar.onResize,
    onToggleCollapsed,
  });
}

/**
 * Back and forward, at the right of the left column's title-bar row, level
 * with the traffic lights, the way Cursor and Codex keep them: in the
 * column, so they ride its right edge as it is dragged and slide away with
 * it when it folds, after the column's drag strip so they claim their
 * presses back from the window frame. A way with nothing along it is dimmed
 * rather than gone, so neither button moves. The chords are the shell's to
 * offer, since they answer while the column is folded too. Resources stands
 * before them in the desktop app (`mac-resources.tsx`), so it too is in sight
 * only while the column is. A phone draws
 * none: its places bar and each page's own Back are how it moves, and the
 * drawer's head is short of room.
 */
export function HistoryButtons({
  history,
  room,
}: {
  history: NavigationHistory;
  room: ShellRoom;
}): React.JSX.Element | null {
  if (room === SHELL_ROOM.NARROW) return null;

  return (
    <div className="title-bar-controls" data-edge="column">
      <MacResourcesButton />
      <HistoryButton
        label="Back"
        command={APP_COMMAND.BACK}
        icon={<ArrowLeftIcon />}
        able={history.canGoBack}
        onPress={history.onBack}
        steps={history.steps.back}
        onGoTo={history.onGoTo}
      />
      <HistoryButton
        label="Forward"
        command={APP_COMMAND.FORWARD}
        icon={<ArrowRightIcon />}
        able={history.canGoForward}
        onPress={history.onForward}
        steps={history.steps.forward}
        onGoTo={history.onGoTo}
      />
    </div>
  );
}

/** The label of a step the window gave no title. */
const UNNAMED_STEP = "Earlier page";

/**
 * The steps along one way of the history as its button's menu lists them:
 * the nearest first, a page's steps gathered together between rules, each
 * named as the window called it there, with what it showed under it.
 */
function historyGroups(
  steps: readonly HistoryStep[],
  onGoTo: (number: number) => void,
): (readonly MenuAction[])[] {
  const groups: MenuAction[][] = [];
  let page: HistoryPage | undefined;

  for (const step of steps) {
    const item: MenuAction = {
      // Note that a step is keyed by its number, because two steps of one page may be called alike, as a task's Plan and Code are.
      key: step.number,
      label: step.title?.label ?? UNNAMED_STEP,
      detail: step.title?.detail,
      replayMasked: true,
      onSelect: () => onGoTo(step.number),
    };

    if (page !== undefined && sameHistoryPage(step.page, page)) groups.at(-1)?.push(item);
    else groups.push([item]);
    page = step.page;
  }

  return groups;
}

/**
 * Back or Forward: a press takes one step, and a press held (`HoldPress`),
 * a right-click, or the menu key (⇧F10 too) lists the steps along that way, any
 * of which it goes straight to, as a browser's Back and Forward do.
 */
function HistoryButton({
  label,
  command,
  icon,
  able,
  onPress,
  steps,
  onGoTo,
}: {
  label: string;
  command: typeof APP_COMMAND.BACK | typeof APP_COMMAND.FORWARD;
  icon: React.JSX.Element;
  able: boolean;
  onPress: () => void;
  steps: readonly HistoryStep[];
  onGoTo: (number: number) => void;
}): React.JSX.Element {
  const menu = useMenu(able);
  const button = useRef<HTMLButtonElement>(null);

  const openList = () => {
    const element = button.current;

    if (element !== null && steps.length > 0) menu.show(dropBelowStart(element), element);
  };

  return (
    // Note that a right-click opens no list a hold already opened.
    <HoldPress
      mouse
      disabled={!able}
      onHold={openList}
      onKeyDown={(event) => {
        // Note that the list hangs from the button, not from the wrapper this key bubbles to, because the wrapper lays nothing out.
        if (!able || !opensMenu(event)) return;
        event.preventDefault();
        openList();
      }}
      onContextMenu={() => {
        if (menu.open === undefined) openList();
      }}
    >
      <Tooltip label={label} command={command}>
        <IconButton
          ref={button}
          icon={icon}
          label={label}
          disabled={!able}
          aria-haspopup="menu"
          aria-expanded={menu.open !== undefined}
          onClick={onPress}
        />
      </Tooltip>
      {menu.drawn === undefined ? null : (
        <ActionMenu
          label={`${label} history`}
          replayUnmasked
          menu={menu.drawn}
          groups={historyGroups(steps, onGoTo)}
          onClose={menu.close}
        />
      )}
    </HoldPress>
  );
}

/** The tab as the sidebar reads it, the pins and sections beside it (`use-pin-writes.ts`). */
type SidebarTasks = SidebarTasksControl & Pins;

/** What the sidebar is drawn with while it floats, or could. */
interface FloatingSidebar extends HoverPane {
  /** Whether the sidebar is on screen: pinned, or floating over the work. */
  readonly inSight: boolean;
}

/** Where a sidebar opened from away takes the keyboard: the row or glyph it marks, else Search, the first of its places, else, on a phone, which draws no places, the first of its rows, or the first of its bar's controls where its list holds no row to press. */
function sidebarFocus(sidebar: HTMLElement): HTMLElement | null {
  return (
    sidebar.querySelector<HTMLElement>('[aria-current="page"]') ??
    sidebar.querySelector<HTMLElement>(".sidebar-places > button") ??
    sidebar.querySelector<HTMLElement>(".sidebar-section-body button") ??
    sidebar.querySelector<HTMLElement>("button")
  );
}

/**
 * The floating sidebar's doors (`hover-pane.ts`), the pointer leaving a peek
 * for the toggle standing over its head leaving it out. It goes with the
 * sidebar, so a menu's way to Settings or a version history, or any other
 * way off the plans, leaves it away for their return.
 */
function useFloatingSidebar(sidebar: SidebarCollapse): FloatingSidebar {
  const pane = useHoverPane(
    { state: sidebar.overlay, onState: sidebar.onOverlay },
    { focusAt: sidebarFocus, stays: `.title-bar-controls, ${WINDOW_FRAME}` },
  );

  return { ...pane, inSight: sidebarInSight(sidebar) };
}

/**
 * The reader's Chief of Staff's row, heading the places in Home's old seat:
 * their own Manager, never listed among the workspace's (`useChiefOfStaff`),
 * its face its glyph and named by its fixed name, unread as its chat is, and
 * marked while its page stands open. A press opens its chat, from wherever
 * the window stands; until the live list carries it, the workspace's root,
 * which opens on it once it lands (`HomePlace`).
 */
function SidebarChiefOfStaffRow({
  agent,
  current,
  disabled,
  onOpen,
  onOpenInTab,
}: {
  /** The Chief of Staff; none while the live list carries none yet. */
  agent: ListedAgent | undefined;
  current: boolean;
  disabled: boolean;
  onOpen: () => void;
  /** Opens the place in a tab of its own, which a middle-click does; none where the window opens no tabs. */
  onOpenInTab: (() => void) | undefined;
}): React.JSX.Element {
  const icon =
    agent?.face === undefined ? (
      <GLYPH.MANAGER />
    ) : (
      <ManagerGlyph face={agent.face} status={agent.status} />
    );

  return (
    <NavItem
      icon={icon}
      current={current ? NAV_CURRENT.PAGE : undefined}
      unread={agent !== undefined && managerChatUnread(agent)}
      aria-keyshortcuts={commandKeyshortcuts(APP_COMMAND.HOME)}
      shortcut={<Shortcut chord={APP_SHORTCUTS[APP_COMMAND.HOME].chord} />}
      disabled={disabled}
      onClick={onOpen}
      onOpenInTab={onOpenInTab}
    >
      {CHIEF_OF_STAFF}
    </NavItem>
  );
}

/**
 * The Tasks page's row, under the Inbox's. A press opens the listed
 * workspace's tasks as a List or a Board (`tasks-page.tsx`). The page's chunk
 * is read once the signed-in window is idle, or as the pointer comes onto
 * the row, so the first press finds it landed.
 */
function SidebarTasksRow({
  current,
  disabled,
  onOpen,
  onOpenInTab,
  onPreload,
}: {
  current: boolean;
  disabled: boolean;
  onOpen: () => void;
  /** Opens the place in a tab of its own, which a middle-click does; none where the window opens no tabs. */
  onOpenInTab: (() => void) | undefined;
  /** Reads the Board's route ahead of a press, its chunk among it. */
  onPreload: () => void;
}): React.JSX.Element {
  useWhenIdle(() => {
    if (!disabled) onPreload();
  }, IDLE_TIMEOUT_MS.PREFETCH);

  return (
    <NavItem
      icon={<EntityGlyph kind={ENTITY_KIND.BOARD} />}
      current={current ? NAV_CURRENT.PAGE : undefined}
      aria-keyshortcuts={commandKeyshortcuts(APP_COMMAND.TASKS)}
      shortcut={<Shortcut chord={APP_SHORTCUTS[APP_COMMAND.TASKS].chord} />}
      disabled={disabled}
      onPointerEnter={onPreload}
      onClick={onOpen}
      onOpenInTab={onOpenInTab}
    >
      Tasks
    </NavItem>
  );
}

/**
 * The Automations page's row, after the Tasks page's. A press opens the
 * window's Automations page (`automations-page.tsx`). While a run of the
 * account's own automation failed to start since that automation was
 * opened, the row wears the failed mark at its end, where the Inbox's count
 * stands on its row, giving way to the chord as that does.
 * While agents its workspace's automations started still work, it counts
 * them in the working tone beside that mark, as the Runs tab does.
 */
function SidebarAutomationsRow({
  current,
  failed,
  running,
  disabled,
  onOpen,
  onOpenInTab,
}: {
  current: boolean;
  failed: boolean;
  /** How many runs of the listed workspace's automations still have an agent at work. */
  running: number;
  disabled: boolean;
  onOpen: () => void;
  /** Opens the place in a tab of its own, which a middle-click does; none where the window opens no tabs. */
  onOpenInTab: (() => void) | undefined;
}): React.JSX.Element {
  return (
    <NavItem
      icon={<EntityGlyph kind={ENTITY_KIND.AUTOMATIONS} />}
      current={current ? NAV_CURRENT.PAGE : undefined}
      count={{ value: running, noun: RUNNING_NOUN, tone: STATUS_TONE.WORKING }}
      mark={failed ? stateEndMark(GLYPH_STATE.FAILED, false) : undefined}
      aria-keyshortcuts={commandKeyshortcuts(APP_COMMAND.AUTOMATIONS)}
      shortcut={<Shortcut chord={APP_SHORTCUTS[APP_COMMAND.AUTOMATIONS].chord} />}
      disabled={disabled}
      onClick={onOpen}
      onOpenInTab={onOpenInTab}
    >
      Automations
    </NavItem>
  );
}

// Note that the places' rows and the foot are drawn again only as what they show moves,
// handed steady doors (`placeDoors`), because the column is drawn again on
// every step between tasks, which moves none of them.
const HeldChiefOfStaffRow = memo(SidebarChiefOfStaffRow);
const HeldInboxRow = memo(SidebarInboxRow);
const HeldTasksRow = memo(SidebarTasksRow);
const HeldAutomationsRow = memo(SidebarAutomationsRow);
const HeldSidebarFoot = memo(SidebarFoot);

/** The doors of the places the column's rows open, as the window stands now. */
interface PlaceDoors {
  readonly board: BoardDoor;
  readonly admin: AdminDoor;
  readonly automations: AutomationsDoor;
  readonly inbox: InboxDoor;
}

/**
 * Keeps the places' doors (`keep`) as they stand after each move of the
 * window. Note that each follows where the window stands, which moves with
 * every task opened, so this part is drawn again for each, and the column,
 * which only presses them, is not.
 */
function SidebarDoors({
  tasks,
  keep,
}: {
  tasks: SidebarTasksControl;
  keep: (doors: PlaceDoors) => void;
}): null {
  const doors: PlaceDoors = {
    board: useBoardDoor(tasks),
    admin: useAdminDoor(tasks),
    automations: useAutomationsDoor(tasks),
    inbox: useInboxDoor(tasks),
  };

  useLayoutEffect(() => keep(doors));

  return null;
}

/**
 * The agents' rows in the order the column draws them, which ⌥↑ and ⌥↓
 * walk: Pinned's, each section's, Managers', and Other agents', each
 * Manager's agents after it; a folded group's passed by but the agent the
 * window shows, which stands under its fold.
 */
function walkedAgents(
  lists: Pick<SidebarAgentLists, "pinned" | "sections" | "other" | "groups">,
  managers: readonly ListedAgent[],
  folds: FoldedGroups,
): readonly ListedAgent[] {
  const { groups } = lists;

  // Note that a folded group's rows are those its fold leaves standing, as it draws them (`standsUnderFold`).
  const drawn = (tops: readonly ListedAgent[], folded: boolean) =>
    withNested(
      folded ? tops.filter((agent) => standsUnderFold(agent, groups)) : tops,
      groups,
      folded,
    ).map(({ agent }) => agent);

  return [
    ...drawn(
      lists.pinned.map(({ agent }) => agent),
      folds.pinnedFolded,
    ),
    ...lists.sections.flatMap((section) =>
      drawn(
        section.managers.map(({ agent }) => agent),
        folds.sectionFolded(section.section.id),
      ),
    ),
    ...drawn(managers, folds.managersFolded),
    ...drawn(lists.other, folds.folded(OTHER_AGENTS_FOLD)),
  ];
}

/**
 * Moving up and down the sidebar's agents as they read (⌥↑ and ⌥↓), each
 * opening as its row's press does: down from where no agent is shown is the
 * first. The ends go no further. Note that a step is taken from the agent the
 * last press asked for while the window is still bound for its task
 * (`boundFor`), not from the one shown, because presses faster than the task
 * switch's round trip would otherwise each step from the same row; once the
 * agent asked for is shown it is let go, and once the switch is refused the
 * window is bound elsewhere, so the walk steps from the agent shown again. A part of its own, so the agent shown
 * moving draws it and not the column.
 */
function SidebarWalk({
  walked,
  shown,
  onOpen,
}: {
  walked: readonly ListedAgent[];
  /** The agent the window shows, which the walk steps from. */
  shown: string | undefined;
  onOpen: (agent: ListedAgent) => void;
}): null {
  const boundFor = useSidebarOpen((open) => open.tasks.boundFor);
  // The agent the last step asked for, which stands as the walk's place while its task switch is under way.
  const asked = useRef<ListedAgent | undefined>(undefined);

  // Note that the agent asked for is let go once it is shown, so a tab chosen afterward, on its task too, is where the next step starts, and once the window is bound for another task, so a return to its task later never revives it.
  useEffect(() => {
    const pending = asked.current;

    if (pending !== undefined && (pending.id === shown || pending.taskId !== boundFor)) {
      asked.current = undefined;
    }
  }, [shown, boundFor]);

  const pending = asked.current;

  const from =
    pending !== undefined &&
    pending.id !== shown &&
    pending.taskId !== null &&
    pending.taskId === boundFor
      ? pending.id
      : shown;

  const at = walked.findIndex((agent) => agent.id === from);

  const step = (by: number) => {
    const agent = walked[at + by];

    if (agent === undefined) return;
    asked.current = agent;
    onOpen(agent);
  };

  useAppCommand(APP_COMMAND.PREVIOUS_TASK, at > 0 ? () => step(-1) : undefined);
  useAppCommand(APP_COMMAND.NEXT_TASK, at < walked.length - 1 ? () => step(1) : undefined);

  return null;
}

/** What the sidebar is drawn from. */
interface DesktopSidebarProps extends Omit<SidebarColumnProps, "tasks"> {
  tasks: TasksControl;
  /** The plan the window's look names as the shell is drawn (`useTaskLooks`), which its row draws read. */
  watched: string | undefined;
}

/** What the sidebar's column is drawn from: all but the task opening, which only the parts that show it read (`sidebar-open.tsx`). */
interface SidebarColumnProps {
  sidebar: SidebarCollapse;
  tasks: SidebarTasksControl;
  tab: PanelTab;
  onTabChange: (tab: PanelTab) => void;
  account: AccountSnapshot;
  updates: UpdateControl;
  /** Signs the account out, when the account menu's Sign out is pressed. */
  onSignOut: () => Promise<void>;
  /** Hears every press in the sidebar, which a press outside it would put away while it floats. */
  onPressWithin: () => void;
  /** The room the panel's stage gives; narrow, the sidebar is a phone's drawer. Wide where left out. */
  room?: ShellRoom | undefined;
}

/**
 * Times the window's first usable screen: its start to the sidebar's first
 * task list drawn, kept or the service's, saying how many tasks it held,
 * every workspace's, since the workspace chosen may not stand yet. A window
 * whose first read fails is left untimed rather than timed through the
 * developer's Retry, as one opening on the sign-in screen is by the shell
 * that draws it (`desktop-shell.tsx`).
 */
function useFirstUsableSpan(tasks: SidebarTasksControl): void {
  const { listStanding } = tasks;
  const collections = useTaskListCollections();
  // Note that the count is read as the span ends, since the collections hold the list the moment it stands.
  useEffect(() => {
    if (listStanding === HELD_STANDING.NEVER_FAILED) {
      leaveWindowSpan(PANEL_SPAN.WINDOW_FIRST_USABLE);
    } else if (listStanding !== HELD_STANDING.NEVER) {
      endWindowSpan(PANEL_SPAN.WINDOW_FIRST_USABLE, () => ({
        [PANEL_SPAN_ATTRIBUTE.TASK_COUNT]: collections.tasks.size,
      }));
    }
  }, [listStanding, collections]);
}

/**
 * The window's left column, which lists agents, not tasks
 * (`sidebar-agents.ts`): under the places, Pinned, the Managers and agents
 * the reader pinned; the reader's own sections, each holding the Managers
 * and agents put in it; Managers, each with the open agents working under
 * it nested beneath; and Other agents, the open agents under no Manager the
 * reader sees. A task with no agent stands on the Tasks page alone, and a
 * task's own pin or section entry is kept but drawn nowhere.
 *
 * Note that the open agent's row is marked, its page or its tab on its
 * task, for as long as it stays open.
 *
 * On a phone the column is the Agents page (`mobile-bar.tsx`). The bar
 * already holds New task, Search, the Inbox, Tasks, and Automations, and the
 * phone opens on the Inbox rather than Home, so the column leaves those rows
 * to the bar, drawing no page rows.
 * Its workspaces and account sit behind the workspace's tile
 * (`phone-account.tsx`), as on every phone place.
 *
 * Its right edge resizes it, and a drag well past its least width folds it
 * away. Folded, it is inert as well as hidden, so no key reaches a row
 * nobody can see, until it floats open over the work (`sidebar-collapse.ts`).
 * A floating sidebar is put away by a choice in it, by Escape, by a press
 * outside, or once the pointer leaves a peek. It stays for a menu it raised
 * and while a popup raised from it is open, such as Resources' card
 * (`hover-pane.ts`). Opened from away, it takes the keyboard at the row it
 * marks, else at Search, and holds it against Tab; Escape gives the keyboard
 * back where it was. Floating, it has no edge to drag, since only a pinned
 * sidebar is resized.
 */
function SidebarColumn({
  sidebar,
  tasks: control,
  tab,
  onTabChange,
  account,
  updates,
  onSignOut,
  onPressWithin,
  room = SHELL_ROOM.WIDE,
}: SidebarColumnProps): React.JSX.Element {
  // Note that the column's tasks stand while neither the window's nor the pins change, because every row is handed them, and a new one draws every row again.
  const pins = useSteadyDoors(usePins(control.typedNamesNow));
  const tasks: SidebarTasks = useMemo(() => ({ ...control, ...pins }), [control, pins]);
  const onTasks = tab === PANEL_TAB.TASKS;
  // Whether a row of the column is lifted into a drag, while which an empty Pinned stands to take it.
  const [carrying, setCarrying] = useState(false);
  const overlay = useFloatingSidebar(sidebar);
  useFirstUsableSpan(tasks);
  const body = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement | null>(null);
  const runs = useVirtualRuns();
  // Note that the runs draw only the rows near the view, and every row while a find bar stands open over the column.
  const finding = useFindOpen();

  const runsPlace = useMemo(
    (): SidebarRunsPlace => ({ scroller, body, finding, holdRun: runs.hold }),
    [finding, runs.hold],
  );

  // The column's rows, the app's, the pins', and every group's agents, are one Tab stop that ↑↓ walk, a folded group's passed by;
  // a key reaching past the rows drawn goes on to the row it reaches across the runs, in the order they stand, brought in where it is not drawn.
  const roving = useRovingKeys<HTMLDivElement>({
    reach: (from, to) => {
      const box = body.current;

      if (box === null) return false;

      const inHand = from
        ?.closest(`[${VIRTUAL_ROW_KEY_ATTRIBUTE}]`)
        ?.getAttribute(VIRTUAL_ROW_KEY_ATTRIBUTE);

      const key = reachedKey(runs.keys(), inHand ?? undefined, to);

      if (key === undefined) return false;
      const row = box.querySelector(`[${VIRTUAL_ROW_KEY_ATTRIBUTE}="${CSS.escape(key)}"]`);
      const press = row === null ? undefined : rovingItemIn(row);

      if (press !== undefined) {
        press.focus();

        return true;
      }

      return runs.bringIn(key, (drawn) => rovingItemIn(drawn)?.focus());
    },
  });

  const bodyRef = useMemo(() => joinRefs(body, roving.ref), [roving.ref]);
  // Note that the column reads which place stands, not the address, so a move from one task's address to another's draws it nothing.
  const place = useWindowPlaceOf((here) => here.place);
  // Note that the places' doors follow where the window stands, which moves with every task opened, so they are kept by a part of their own (`SidebarDoors`) and the column reads them only as one is pressed.
  const doors = useRef<PlaceDoors | undefined>(undefined);

  const keepDoors = useCallback((kept: PlaceDoors) => {
    doors.current = kept;
  }, []);

  const automationsOpen = useAutomationsPlaceOf((standing) => standing.open);

  // Opening an automation sees its failed run, which the Automations row is marked for until then.
  const automationOpen = useAutomationsPlaceOf(({ open, place: page }) =>
    open && page.kind === AUTOMATIONS_PAGE.EDIT ? page.automationId : undefined,
  );

  const inAdmin = place === ROUTED_PLACE.ADMIN;
  const inInbox = onTasks && !inAdmin && place === ROUTED_PLACE.INBOX;
  const inAutomations = onTasks && automationsOpen;
  const inBoard = onTasks && !inAdmin && place === ROUTED_PLACE.BOARD;
  const inPerson = onTasks && !inAdmin && place === ROUTED_PLACE.PERSON;

  // The workspace's runs, followed while the sidebar stands, as the Runs tab follows them, for the row to count the ones still at work.
  const { read: workspaceRuns } = useWorkspaceRuns(
    tasks.signedIn ? tasks.workspace?.id : undefined,
  );

  const automationsRunning = runningRuns(workspaceRuns);
  const failedRuns = useFailedRuns();

  const automationFailed = useFailedRunsMark(
    failedRuns,
    tasks.workspace?.id,
    onTasks ? automationOpen : undefined,
    sidebar.staged,
  );

  // The window's Inbox, a person's page, the Automations page, the Board, and Admin stand in the task's place, so while one does no task's agent is the one shown.
  const standingIn = inInbox || inAutomations || inBoard || inPerson || inAdmin;
  const inboxCount = useInboxViewCount(tasks);
  const inboxOn = useInboxOn();

  // A press in the list brings the Tasks tab forward from Settings as well as choosing. Note that the row's door
  // moves the window first, which asks while a page holds unsaved work, and the Tasks tab comes forward once it
  // lands, so a move kept at the ask changes nothing (`places/place-leave.ts`'s `arrive`).
  const arriveFor = (door: () => void) =>
    tasks.placeLeave.arrive(door, () => onTabChange(PANEL_TAB.TASKS));

  // Note that New task's card stands over whatever place stands, so it leaves only Settings, which takes the window, for
  // it: the leave is the move, and the card is opened once it lands, so a leave kept at the ask opens no card. The two
  // are asked once, because a page holding unsaved work holds one question (`places/place-leave.ts`'s `arrive`).
  const newTaskOver = (door: () => void) =>
    onTasks ? door() : tasks.placeLeave.arrive(() => onTabChange(PANEL_TAB.TASKS), door);

  const newTask = () => newTaskOver(() => tasks.newTask.onOpen());
  // Note that the Inbox, the Board, and the Automations pages are the router's places, which their navigation stands from wherever the window stands, as Admin's does.
  const openInbox = () => doors.current?.inbox.open();
  const openBoard = () => doors.current?.board.open();
  const openAutomations = () => doors.current?.automations.open();
  const openAdmin = () => doors.current?.admin.open();
  const preloadBoard = () => doors.current?.board.preload();
  const preloadAdmin = () => doors.current?.admin.preload();
  // A Manager stands on no task, so its row opens its own page.
  const openManager = (agentId: string) => arriveFor(() => tasks.agentView.onOpen(agentId));
  // The reader's Chief of Staff heads the places; its row opens its page, or, until the live list carries it, the
  // workspace's root, which opens on it once it lands (`HomePlace`).
  const chief = useChiefOfStaff(
    tasks.workspace?.id,
    tasks.me,
    tasks.signedIn,
    tasks.agentsCarried,
  ).agent;

  const openChief = () =>
    chief === undefined ? arriveFor(() => tasks.onGoHome()) : openManager(chief.id);

  const atChief =
    onTasks && (tasks.atHome || (chief !== undefined && tasks.agentView.agentId === chief.id));

  const { chosen } = overlay;

  // An agent on a task opens its tab there; a Manager, or another agent on no task, opens its own page.
  const openAgent = useSteadyDoor(
    chosen((agent: ListedAgent) => {
      const { taskId } = agent;

      if (taskId === null) openManager(agent.id);
      else arriveFor(() => tasks.onShowAgent(taskId, agent.id));
    }),
  );

  const folds = useFoldedGroups(sidebar.staged);
  // The Managers head's New section button, which the focus goes back to where the naming ends by a key.
  const newSectionButton = useRef<HTMLButtonElement | null>(null);
  const edge = useSidebarEdge(sidebar, sidebar.onToggle);
  // Note that the agent shown is current only while its own place stands on the Tasks tab.
  const marking = onTasks && !standingIn && tasks.taskPlaceStands;
  const sectionsShown = tasks.signedIn && tasks.workspace !== undefined;

  const lists = useSidebarAgents({
    tasks,
    folds,
    marking,
    staged: sidebar.staged,
    sectionsShown,
    onOpen: openAgent,
  });

  const managerTops = useManagerTops(tasks, tasks.taskAgentPins, lists.sectioned);
  const { pinned: pinnedAgents, sections: sectionsDrawn, other, groups } = lists;

  // Note that the walk is derived again only as a list it reads moves, not on every draw of the column.
  const walked = useMemo(
    () =>
      walkedAgents(
        { pinned: pinnedAgents, sections: sectionsDrawn, other, groups },
        managerTops.sorted,
        folds,
      ),
    [pinnedAgents, sectionsDrawn, other, groups, managerTops.sorted, folds],
  );

  const sectionDialogs = useSectionDialogs(tasks, tasks.shown && overlay.inSight);
  const sectionEdits = useSectionEdits();
  const { pinned } = lists;

  // Where an agent let go at the drawn slot `at` in a section lands: among its rows as drawn, the agents nested under a Manager passed by; a folded one takes it on top.
  const sectionSlot = (target: DrawnSection, at: number) => {
    const tops = withNested(
      target.managers.map(({ agent }) => agent),
      lists.groups,
    );

    const slot = folds.sectionFolded(target.section.id)
      ? 0
      : tops.slice(0, at).filter((entry) => entry.depth === 0).length;

    return { order: target.managers.map(({ entry }) => entry), slot };
  };

  // Note that the sidebar draws an agent in one place, so a row dragged into
  // Pinned leaves its section, and one dragged out of Pinned is unpinned and
  // lands where it was let go: in a section, or back under its Manager.
  const dropAgent = (agent: ListedAgent, zone: string, at: number) => {
    const agentId = agent.id;
    const isPinned = pinned.some((each) => each.agent.id === agentId);
    const inSection = sectionOfAgent(tasks.taskSections, agentId) !== undefined;
    const leave = inSection ? [unplaceWrite({ agentId })] : [];

    if (zone === PINNED_DROP_ZONE) {
      if (isPinned) return;
      tasks.onWriteSections(leave);

      const drawn = withNested(
        pinned.map((each) => each.agent),
        lists.groups,
      );

      // Note that a folded Pinned draws only some of its rows, so a row let go on it lands on top.
      pinAgentAt(
        pinned,
        agent,
        folds.pinnedFolded ? 0 : drawn.slice(0, at).filter((entry) => entry.depth === 0).length,
        tasks,
      );

      return;
    }

    if (isPinned) tasks.onPinAgent(agentId, false);

    if (zone === MANAGERS_DROP_ZONE) {
      tasks.onWriteSections(leave);

      return;
    }

    const target = lists.sections.find((drawn) => drawn.section.id === zone);

    if (target === undefined) return;
    const { order, slot } = sectionSlot(target, at);
    tasks.onWriteSections(placeMemberWrites(order, { agentId }, zone, slot, Date.now()));
  };

  const drops = sectionsShown ? { onDropOut: dropAgent, onCarried: setCarrying } : undefined;

  // New section stands on the Managers head while the account keeps sections.
  // Note that a new section is named in place at the foot of the sections, so the sidebar stays standing rather than being put away as a choice puts it.
  const askNewSection = () => {
    const { workspace } = tasks;

    if (workspace !== undefined) sectionEdits.beginCreate(workspace.id, newSectionButton.current);
  };

  const phone = room === SHELL_ROOM.NARROW;

  // Each place opens in a tab of its own on a middle-click, at its address under the listed workspace, where the window opens tabs.
  const listedStep =
    tasks.workspace === undefined ? undefined : (tasks.workspace.slug ?? tasks.workspace.id);

  const inTab = (place: LinkDestination) =>
    listedStep === undefined ? undefined : openInTabOf(linkOf(place, listedStep));

  // The places' doors and the foot's, steady across the column's draws, so their rows hold while what they show does.
  const placeDoors = useSteadyDoors({
    onHome: chosen(openChief),
    onHomeInTab: inTab({ kind: LINK_DESTINATION.HOME }),
    onInbox: chosen(openInbox),
    onInboxInTab: inTab({ kind: LINK_DESTINATION.INBOX }),
    onBoard: chosen(openBoard),
    onBoardInTab: inTab({ kind: LINK_DESTINATION.BOARD }),
    onBoardPreload: preloadBoard,
    onAutomations: chosen(openAutomations),
    onAutomationsInTab: inTab({ kind: LINK_DESTINATION.AUTOMATIONS }),
    onSettings: chosen(() => onTabChange(PANEL_TAB.SETTINGS)),
    onSignOut,
  });

  // The pages' rows, then the rule under them, heading the agents' scroller; on a phone, whose Agents page this tree is, its bar holds the places and Search's Go to the rest (`mobile-bar.tsx`), so none stands.
  const places = phone ? null : (
    <>
      <SidebarPlaces>
        <HeldChiefOfStaffRow
          agent={chief}
          current={atChief}
          disabled={!tasks.signedIn}
          onOpen={placeDoors.onHome}
          onOpenInTab={placeDoors.onHomeInTab}
        />
        {inboxOn ? (
          <HeldInboxRow
            count={inboxCount}
            current={inInbox}
            disabled={!tasks.signedIn}
            onOpen={placeDoors.onInbox}
            onOpenInTab={placeDoors.onInboxInTab}
          />
        ) : null}
        <HeldTasksRow
          current={inBoard}
          disabled={!tasks.signedIn}
          onOpen={placeDoors.onBoard}
          onOpenInTab={placeDoors.onBoardInTab}
          onPreload={placeDoors.onBoardPreload}
        />
        <HeldAutomationsRow
          current={inAutomations}
          failed={automationFailed}
          running={automationsRunning}
          disabled={!tasks.signedIn}
          onOpen={placeDoors.onAutomations}
          onOpenInTab={placeDoors.onAutomationsInTab}
        />
      </SidebarPlaces>
      <SidebarRule />
    </>
  );

  // Note that a list that could not be read is said under the places, since its Retry must never be folded away.
  const listUnread = tasks.listFailed ? (
    <ErrorState
      failure={readFailedShown(FAILURE_SURFACE.TASKS_READ, tasks.listFailure)}
      onRetry={tasks.onRetryList}
      placement={ERROR_STATE_PLACEMENT.ROWS}
    >
      Your agents could not be read.
    </ErrorState>
  ) : null;

  return (
    <PanePin
      ref={overlay.ref}
      className="desktop-sidebar"
      data-row-drop-scope=""
      inert={!overlay.inSight}
      onPin={onPressWithin}
      onPointerLeave={overlay.onPointerLeave}
      onKeyDown={overlay.onKeyDown}
    >
      <SidebarWalk walked={walked} shown={lists.groups.shown} onOpen={openAgent} />
      <SidebarDoors tasks={tasks} keep={keepDoors} />
      {/* The workspace heads the sidebar once one is read, as everything under it is that
          workspace's; its skeleton stands until then, and the app's own head while signed out. A phone heads it as it heads
          every place, the workspace's tile opening its workspaces and account (`phone-account.tsx`). */}
      {phone ? (
        <PhoneHead
          place="sidebar"
          start={
            tasks.signedIn ? (
              <PhoneAccount
                tasks={tasks}
                account={account}
                onSettings={chosen(() => onTabChange(PANEL_TAB.SETTINGS))}
                onSignOut={onSignOut}
              />
            ) : null
          }
          title={
            <Text
              as={TEXT_ELEMENT.H1}
              variant={TEXT_VARIANT.TOOLBAR_TITLE}
              className="ui-toolbar-title"
            >
              Agents
            </Text>
          }
          end={null}
        />
      ) : tasks.signedIn && tasks.workspace !== undefined ? (
        <WorkspaceSwitcher
          tasks={tasks}
          inSight={overlay.inSight}
          newTask={{ onOpen: chosen(newTask) }}
          admin={{ onOpen: chosen(openAdmin), onPreload: preloadAdmin }}
        />
      ) : tasks.signedIn ? (
        // A signed-in account's head holds its workspace's place until the workspace is read, never naming the app as though it were one.
        <WorkspaceSwitcherSkeleton
          tasks={tasks}
          newTask={{ onOpen: chosen(newTask) }}
        />
      ) : (
        // New task stands at the app's head while signed out, so it is never out of reach.
        <ProductIdentity
          end={<NewTaskButton tasks={tasks} onNewTask={chosen(newTask)} />}
        />
      )}

      {/* One scroller for the pages' rows and every group, so a short column still leaves the agents room.
          It reaches the column's end edge and its body pads the rows back in, so the strip its fade keeps
          for the scroll bar stands in the column's inset rather than over the rows' ends. */}
      <ReplayUnmask>
        <Fill className="sidebar-section -my-ring-reach -ms-ring-reach -me-column-inset">
          <ScrollArea ref={scroller}>
            <SidebarAgentGroupsContext value={lists.groups}>
              <div
                {...roving}
                ref={bodyRef}
                className="sidebar-section-body flex min-h-full flex-col p-ring-reach pe-column-inset [&_.sidebar-group+.sidebar-group]:mt-section-gap"
              >
                {places}
                {listUnread}
                {/* Pinned stands once something is pinned, or, while the account keeps sections, as the place a carried row drops in, and goes once neither holds. */}
                {tasks.signedIn && (pinned.length > 0 || (sectionsShown && carrying)) ? (
                  <PinnedSection
                    pinned={pinned}
                    tasks={tasks}
                    folds={folds}
                    inSight={overlay.inSight}
                    runs={runsPlace}
                    onDropOut={drops?.onDropOut}
                    onCarried={setCarrying}
                    carried={carrying}
                  />
                ) : null}
                <SidebarSections
                  sections={lists.sections}
                  workspaceId={sectionsShown ? tasks.workspace?.id : undefined}
                  context={{
                    tasks,
                    dialogs: sectionDialogs,
                    edits: sectionEdits,
                    inSight: overlay.inSight,
                    folded: folds.sectionFolded,
                    onToggle: folds.toggleSection,
                    runs: runsPlace,
                    onDropAgent: dropAgent,
                    onCarried: setCarrying,
                  }}
                />
                {/* Managers stands under Pinned and the sections, each with the agents working under it. */}
                <SidebarManagers
                  tasks={tasks}
                  tops={managerTops}
                  drops={drops}
                  folds={folds}
                  inSight={overlay.inSight}
                  runs={runsPlace}
                  newSection={
                    sectionsShown ? { ref: newSectionButton, onAsk: askNewSection } : undefined
                  }
                  onOpen={chosen(openManager)}
                />
                <OtherAgents
                  agents={lists.other}
                  tasks={tasks}
                  drops={drops}
                  folds={folds}
                  inSight={overlay.inSight}
                  runs={runsPlace}
                />
                {/* A list this device never read is empty until its first read lands, so that it holds none says nothing until then. */}
                {tasks.signedIn && tasks.listStanding === HELD_STANDING.NEVER ? (
                  <AgentRowsSkeleton widths={LIST_SKELETON} />
                ) : null}
                {tasks.signedIn ? null : (
                  <NoteLine look={NOTE_LINE_LOOK.ROWS}>Sign in to start a task.</NoteLine>
                )}
              </div>
            </SidebarAgentGroupsContext>
          </ScrollArea>
        </Fill>

        {phone ? null : (
          <HeldSidebarFoot
            account={account}
            updates={updates}
            shown={overlay.inSight}
            settingsOpen={tab === PANEL_TAB.SETTINGS}
            callDocked={!sidebar.collapsed}
            onSettings={placeDoors.onSettings}
            onSignOut={placeDoors.onSignOut}
          />
        )}
      </ReplayUnmask>
      {sectionDialogs.dialog}
      {/* Last, so the drag strip above the app's head does not take the edge's top from it. */}
      {sidebar.collapsed ? null : <ResizeEdge edge={edge} />}
    </PanePin>
  );
}

/** The column, drawn again only as what it is handed moves (`DesktopSidebar`). */
const HeldSidebarColumn = memo(SidebarColumn);

/**
 * The sidebar, read against the listed workspace's members: a teammate's
 * face on a row, a creator's group's header, and the order of those groups
 * by the names their headers say. Its links are written under that
 * workspace, which is every row's.
 *
 * A memo boundary: the shell drawn again over the same tasks and fold, as a
 * setting that moves draws it, leaves the sidebar and every row of it as
 * they were. Back and Forward stand in the window's title bar
 * (`window-frame.tsx`), so a move of the history draws none of it.
 */
export const DesktopSidebar = memo(function DesktopSidebar({
  tasks,
  watched,
  onTabChange,
  ...column
}: DesktopSidebarProps): React.JSX.Element {
  const { workspace } = tasks;
  // Note that the column is handed the tab held while only the task opening moves, and the window's tab change steady, so an open draws only the parts that show it (`sidebar-open.tsx`).
  const held = useHeldSidebarTasks(tasks);
  const tabChange = useSteadyDoor(onTabChange);

  return (
    <LinkWorkspaceProvider value={workspace?.slug ?? workspace?.id}>
      <MemberDirectory workspace={workspace} readerId={tasks.me}>
        <SidebarOpenProvider tasks={tasks} watched={watched}>
          <HeldSidebarColumn {...column} tasks={held} onTabChange={tabChange} />
        </SidebarOpenProvider>
      </MemberDirectory>
    </LinkWorkspaceProvider>
  );
});
