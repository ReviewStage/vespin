import type { AccountSnapshot } from "@repo/credentials/snapshot";
import type { ListedAgent } from "@repo/features/agent-wire";
import { ENTITY_KIND } from "@repo/features/entity-kind";
import { LINK_DESTINATION, type LinkDestination, linkOf } from "@repo/features/link-grammar";
import { isPendingManager } from "@repo/features/pending-managers-model";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { OTHER_AGENTS_FOLD } from "@repo/features/sidebar-agents-model";
import { SURFACE_KIND } from "@repo/features/surface-open";
import {
  type DrawnSection,
  placeMemberWrites,
  sectionOfAgent,
  unplaceWrite,
} from "@repo/features/task-sections-model";
import { HELD_STANDING } from "@repo/host/held-read";
import type { UpdateControl } from "@repo/settings/settings-controls";
import { APP_COMMAND } from "@repo/settings/shortcuts";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  dropBelowStart,
  EllipsisIcon,
  ERROR_STATE_PLACEMENT,
  ErrorState,
  Fill,
  HoldPress,
  IconButton,
  joinRefs,
  MENU_HINT_SHOWN,
  NAV_CURRENT,
  NavItem,
  NOTE_LINE_LOOK,
  NoteLine,
  opensMenu,
  PanePin,
  PlaceholderScope,
  RESIZE_EDGE_SIDE,
  ResizeEdge,
  type ResizeEdgeHandle,
  reachedKey,
  rovingItemIn,
  ScrollArea,
  SidebarPlaces,
  SidebarRule,
  Tooltip,
  useMenu,
  useResizeEdge,
  useRovingKeys,
  useScrollKept,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { ReplayUnmask } from "@repo/ui/session-replay-marks";
import { useVirtualRuns, VIRTUAL_ROW_KEY_ATTRIBUTE } from "@repo/ui/virtual-rows";
import { APP_PANEL_TAB, type AppPanelTab } from "@repo/wire/app-settings";
import { domMax, LayoutGroup, LazyMotion, MotionConfig } from "motion/react";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useAppCommand } from "../app-commands.js";
import { useAutomationsPlaceOf } from "../automations-route.js";
import { LinkWorkspaceProvider, openInTabOf } from "../copy-link-item.js";
import { inviteFromDemo } from "../demo-invite.js";
import { selectDemoRun } from "../demo-run.js";
import { EntityGlyph } from "../entities/entity-glyph.js";
import { StepGlyph } from "../entities/step-glyph.js";
import { readFailedShown } from "../failure-report.js";
import { useFindOpen } from "../find-in-tab.js";
import { DRAFTS_AND_SENT_WORDS } from "../history-titles.js";
import { MemberDirectory } from "../member-directory.js";
import {
  endWindowSpan,
  leaveWindowSpan,
  PANEL_SPAN,
  PANEL_SPAN_ATTRIBUTE,
} from "../panel-spans.js";
import {
  type AdminDoor,
  type AutomationsDoor,
  type BoardDoor,
  type DraftsDoor,
  type InboxDoor,
  type SettingsDoor,
  useAdminDoor,
  useAutomationsDoor,
  useBoardDoor,
  useDraftsDoor,
  useInboxDoor,
  useSettingsDoor,
} from "../places/routed-doors.js";
import { ROUTED_PLACE, useWindowPlaceOf } from "../places/routed-places.js";
import type { NavigationHistory } from "../places/window-history.js";
import {
  type HistoryPage,
  type HistoryStep,
  type Place,
  type StepRouting,
  sameHistoryPage,
  useStepRouting,
} from "../places/window-steps.js";
import { SHELL_ROOM, type ShellRoom } from "../shell-room.js";
import { useSteadyDoor, useSteadyDoors } from "../steady-door.js";
import { useTaskListCollections } from "../task-list-collections.js";
import { type Pins, usePins } from "../tasks/use-pin-writes.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";
import { useChiefOfStaff } from "../tasks/workspace-managers.js";
import { useAppStateSlice } from "../use-app-state.js";
import { ActionMenu, type MenuAction } from "./action-menu.js";
import { runningRuns } from "./automation-runs-tab.js";
import { type FoldedGroups, useFoldedGroups } from "./folded-groups.js";
import { type HoverPane, useHoverPane } from "./hover-pane.js";
import { MacResourcesButton } from "./mac-resources.js";
import { PhoneAccount } from "./phone-account.js";
import { PhoneHead } from "./phone-head.js";
import { usePlacePreload } from "./place-preload.js";
import { useInboxViewCount } from "./places-waiting.js";
import { ProductIdentity } from "./product-identity.js";
import { useSectionDialogs } from "./section-dialogs.js";
import { SidebarAgentContexts, standsUnderFold, withNested } from "./sidebar-agent-rows.js";
import { type SidebarAgentLists, useShownAgent, useSidebarAgents } from "./sidebar-agents.js";
import {
  SIDEBAR_WIDTH,
  type SidebarCollapse,
  sidebarInSight,
  WINDOW_FRAME,
} from "./sidebar-collapse.js";
import { SidebarFoot } from "./sidebar-foot.js";
import { SidebarInboxRow } from "./sidebar-inbox-row.js";
import {
  ChiefOfStaffGroup,
  chiefLineage,
  MANAGERS_DROP_ZONE,
  OtherAgents,
  SidebarManagers,
  useManagerTops,
} from "./sidebar-managers.js";
import {
  SidebarOpenProvider,
  type SidebarTasksControl,
  useHeldSidebarTasks,
  useSidebarMarking,
  useSidebarOpen,
} from "./sidebar-open.js";
import { PinnedSection, pinAgentAt } from "./sidebar-pinned.js";
import type { SidebarRunsPlace } from "./sidebar-run.js";
import {
  AgentRowsSkeleton,
  LIST_SKELETON,
  PINNED_DROP_ZONE,
  SidebarSections,
  useSectionEdits,
} from "./sidebar-sections.js";
import { useWorkspaceRuns } from "./use-automation-runs.js";
import { useSidebarOpenSpan } from "./use-sidebar-open-span.js";
import { useWorkspaceDrafts } from "./workspace-drafts.js";
import { WorkspaceSwitcher, WorkspaceSwitcherSkeleton } from "./workspace-switcher.js";

const WORK_RESERVE = 360;

const SIDEBAR_SURFACES = [SURFACE_KIND.SIDEBAR] as const;

const RUNNING_NOUN = "running";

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

const UNNAMED_STEP = "Earlier page";

function historyGroups(
  steps: readonly HistoryStep[],
  routing: (place: Place) => StepRouting,
  onGoTo: (number: number) => void,
): (readonly MenuAction[])[] {
  const groups: MenuAction[][] = [];
  let page: HistoryPage | undefined;

  for (const step of steps) {
    const item: MenuAction = {
      key: step.number,
      icon: <StepGlyph step={{ ...step, ...routing(step.place) }} />,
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
  const routing = useStepRouting();

  const openList = () => {
    const element = button.current;

    if (element !== null && steps.length > 0) menu.show(dropBelowStart(element), element);
  };

  return (
    <HoldPress
      mouse
      disabled={!able}
      onHold={openList}
      onKeyDown={(event) => {
        if (!able || !opensMenu(event)) return;
        event.preventDefault();
        openList();
      }}
      onContextMenu={() => {
        if (menu.open === undefined) openList();
      }}
    >
      <Tooltip label={label} command={command} fixedCopy>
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
          groups={historyGroups(steps, routing, onGoTo)}
          onClose={menu.close}
        />
      )}
    </HoldPress>
  );
}

type SidebarTasks = SidebarTasksControl & Pins;

interface FloatingSidebar extends HoverPane {
  readonly inSight: boolean;
}

function sidebarFocus(sidebar: HTMLElement): HTMLElement | null {
  return (
    sidebar.querySelector<HTMLElement>('[aria-current="page"]') ??
    sidebar.querySelector<HTMLElement>(".sidebar-places > button") ??
    sidebar.querySelector<HTMLElement>(".sidebar-section-body button") ??
    sidebar.querySelector<HTMLElement>("button")
  );
}

function useFloatingSidebar(sidebar: SidebarCollapse): FloatingSidebar {
  const pane = useHoverPane(
    { state: sidebar.overlay, onState: sidebar.onOverlay },
    { focusAt: sidebarFocus, stays: `.title-bar-controls, ${WINDOW_FRAME}` },
  );

  return { ...pane, inSight: sidebarInSight(sidebar) };
}

const MORE_WORDS = {
  ROW: "More",
  MENU: "More places",
  TASKS: "Tasks",
  AUTOMATIONS: "Automations",
} as const;

const DRAFT_NOUN = "draft";

const DRAFTS_NOUN = "drafts";

function SidebarMoreRow({
  inSight,
  workspaceId,
  inDrafts,
  inTasks,
  inAutomations,
  running,
  disabled,
  onDrafts,
  onTasks,
  onAutomations,
  onPreload,
}: {
  inSight: boolean;
  workspaceId: string | undefined;
  inDrafts: boolean;
  inTasks: boolean;
  inAutomations: boolean;
  running: number;
  disabled: boolean;
  onDrafts: () => void;
  onTasks: () => void;
  onAutomations: () => void;
  onPreload: (() => void) | undefined;
}): React.JSX.Element {
  const preload = usePlacePreload(disabled ? undefined : onPreload);
  const menu = useMenu(inSight && !disabled);
  const drafts = useWorkspaceDrafts(workspaceId).length;

  const groups: (readonly MenuAction[])[] = [
    [
      {
        label: DRAFTS_AND_SENT_WORDS,
        icon: <GLYPH.DRAFTS_AND_SENT />,
        count: drafts,
        countWords: `${drafts} ${drafts === 1 ? DRAFT_NOUN : DRAFTS_NOUN}`,
        current: inDrafts,
        command: APP_COMMAND.DRAFTS,
        hintShown: MENU_HINT_SHOWN.ON_HOVER,
        onSelect: onDrafts,
      },
      {
        label: MORE_WORDS.TASKS,
        icon: <EntityGlyph kind={ENTITY_KIND.BOARD} />,
        current: inTasks,
        command: APP_COMMAND.TASKS,
        hintShown: MENU_HINT_SHOWN.ON_HOVER,
        onSelect: onTasks,
      },
      {
        label: MORE_WORDS.AUTOMATIONS,
        icon: <EntityGlyph kind={ENTITY_KIND.AUTOMATIONS} />,
        count: running,
        countWords: `${running} ${RUNNING_NOUN}`,
        current: inAutomations,
        command: APP_COMMAND.AUTOMATIONS,
        hintShown: MENU_HINT_SHOWN.ON_HOVER,
        onSelect: onAutomations,
      },
    ],
  ];

  return (
    <>
      <NavItem
        icon={<EllipsisIcon />}
        current={inDrafts || inTasks || inAutomations ? NAV_CURRENT.PAGE : undefined}
        count={{ value: drafts, noun: DRAFTS_NOUN }}
        disabled={disabled}
        onPointerEnter={preload}
        menu={menu.trigger(dropBelowStart)}
      >
        {MORE_WORDS.ROW}
      </NavItem>
      {menu.drawn === undefined ? null : (
        <ActionMenu
          label={MORE_WORDS.MENU}
          replayUnmasked
          menu={menu.drawn}
          groups={groups}
          onClose={menu.close}
        />
      )}
    </>
  );
}

const HeldInboxRow = memo(SidebarInboxRow);
const HeldMoreRow = memo(SidebarMoreRow);
const HeldSidebarFoot = memo(SidebarFoot);

interface PlaceDoors {
  readonly board: BoardDoor;
  readonly admin: AdminDoor;
  readonly automations: AutomationsDoor;
  readonly inbox: InboxDoor;
  readonly drafts: DraftsDoor;
  readonly settings: SettingsDoor;
}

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
    drafts: useDraftsDoor(tasks),
    settings: useSettingsDoor(tasks),
  };

  useLayoutEffect(() => keep(doors));

  return null;
}

function walkedAgents(
  lists: Pick<SidebarAgentLists, "pinned" | "sections" | "other" | "groups"> & {
    readonly chief: ListedAgent | undefined;
  },
  managers: readonly ListedAgent[],
  folds: FoldedGroups,
): readonly ListedAgent[] {
  const { groups } = lists;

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
    ...drawn(lists.chief === undefined ? [] : [lists.chief], false),
    ...lists.sections.flatMap((section) =>
      drawn(
        section.managers.map(({ agent }) => agent),
        folds.sectionFolded(section.section.id),
      ),
    ),
    ...(lists.chief === undefined ? drawn(managers, folds.managersFolded) : []),
    ...drawn(lists.other, folds.folded(OTHER_AGENTS_FOLD)),
  ].filter((agent) => !isPendingManager(agent));
}

function SidebarWalk({
  walked,
  onOpen,
}: {
  walked: readonly ListedAgent[];
  onOpen: (agent: ListedAgent) => void;
}): null {
  const shown = useShownAgent();
  const boundFor = useSidebarOpen((open) => open.tasks.boundFor);
  const asked = useRef<ListedAgent | undefined>(undefined);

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

interface DesktopSidebarProps extends Omit<SidebarColumnProps, "tasks" | "placeStands"> {
  tasks: TasksControl;
  watched: string | undefined;
}

interface SidebarColumnProps {
  sidebar: SidebarCollapse;
  tasks: SidebarTasksControl;
  placeStands: boolean;
  tab: AppPanelTab;
  onTabChange: (tab: AppPanelTab) => void;
  account: AccountSnapshot;
  updates: UpdateControl;
  onSignOut: () => Promise<void>;
  onPressWithin: () => void;
  room?: ShellRoom | undefined;
}

function useFirstUsableSpan(tasks: SidebarTasksControl): void {
  const { listStanding } = tasks;
  const collections = useTaskListCollections();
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

const GLIDE = { duration: 0.2, ease: "easeOut" } as const;

const STILL = { duration: 0 } as const;

const HeldChiefOfStaff = memo(ChiefOfStaffGroup);

const HeldPinned = memo(PinnedSection);

const HeldSections = memo(SidebarSections);

const HeldManagers = memo(SidebarManagers);

const HeldOtherAgents = memo(OtherAgents);

function SidebarColumn({
  sidebar,
  tasks: control,
  placeStands,
  tab,
  onTabChange,
  account,
  updates,
  onSignOut,
  onPressWithin,
  room = SHELL_ROOM.WIDE,
}: SidebarColumnProps): React.JSX.Element {
  const pins = useSteadyDoors(usePins(control.typedNamesNow));
  const tasks: SidebarTasks = useMemo(() => ({ ...control, ...pins }), [control, pins]);
  const onTasks = tab === APP_PANEL_TAB.TASKS;
  const [carrying, setCarrying] = useState(false);
  const overlay = useFloatingSidebar(sidebar);
  useFirstUsableSpan(tasks);
  const body = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement | null>(null);
  const scrollPlace = useCallback(() => sidebar.scroll, [sidebar.scroll]);
  useScrollKept(scroller, tab === APP_PANEL_TAB.SETTINGS ? undefined : scrollPlace);
  const runs = useVirtualRuns();
  const finding = useFindOpen();

  const runsPlace = useMemo(
    (): SidebarRunsPlace => ({ scroller, body, finding, holdRun: runs.hold }),
    [finding, runs.hold],
  );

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
  const place = useWindowPlaceOf((here) => here.place);
  const doors = useRef<PlaceDoors | undefined>(undefined);

  const keepDoors = useCallback((kept: PlaceDoors) => {
    doors.current = kept;
  }, []);

  const automationsOpen = useAutomationsPlaceOf((standing) => standing.open);

  const inAdmin = place === ROUTED_PLACE.ADMIN;
  const inInbox = onTasks && !inAdmin && place === ROUTED_PLACE.INBOX;
  const inAutomations = onTasks && automationsOpen;
  const inBoard = onTasks && !inAdmin && place === ROUTED_PLACE.BOARD;
  const inPerson = onTasks && !inAdmin && place === ROUTED_PLACE.PERSON;
  const inDrafts = onTasks && !inAdmin && place === ROUTED_PLACE.DRAFTS;

  const { read: workspaceRuns } = useWorkspaceRuns(
    tasks.signedIn ? tasks.workspace?.id : undefined,
  );

  const automationsRunning = runningRuns(workspaceRuns);
  const inSearch = onTasks && !inAdmin && place === ROUTED_PLACE.SEARCH;

  const standingIn =
    inInbox || inAutomations || inBoard || inPerson || inDrafts || inSearch || inAdmin;

  const inboxCount = useInboxViewCount(tasks);

  const arriveFor = (door: () => void, landed?: () => void) =>
    tasks.placeLeave.arrive(door, () => {
      onTabChange(APP_PANEL_TAB.TASKS);
      landed?.();
    });

  const openInbox = () => doors.current?.inbox.open();
  const openDrafts = () => doors.current?.drafts.open();
  const openBoard = () => doors.current?.board.open();
  const openAutomations = () => doors.current?.automations.open();
  const openAdmin = () => doors.current?.admin.open();
  const preloadBoard = () => doors.current?.board.preload();
  const preloadAdmin = () => doors.current?.admin.preload();
  const preloadAutomations = () => doors.current?.automations.preload();

  const preloadMore = () => {
    preloadBoard();
    preloadAutomations();
  };

  const preloadSettings = () => doors.current?.settings.preload();

  const openManager = (agentId: string, home?: string, landed?: () => void) =>
    arriveFor(() => tasks.agentView.onOpen(agentId, home), landed);

  const phone = room === SHELL_ROOM.NARROW;
  const placed = tasks.workspace !== undefined;

  const chief = useChiefOfStaff(
    tasks.workspace?.id,
    tasks.me,
    tasks.signedIn && !phone,
    tasks.agentsCarried,
  ).agent;

  const { chosen } = overlay;

  const openAgent = useSteadyDoor(
    chosen((agent: ListedAgent) => {
      const { taskId } = agent;

      if (taskId === null) openManager(agent.id);
      else arriveFor(() => tasks.onShowAgent(taskId, agent.id));
    }),
  );

  const demo = useAppStateSlice(selectDemoRun) === true;
  const folds = useFoldedGroups(sidebar.staged, demo ? chief?.id : undefined);
  const workspaceId = tasks.workspace?.id;
  const settled = useRef({ folds, inSight: overlay.inSight, workspaceId });

  const still =
    settled.current.folds !== folds ||
    settled.current.inSight !== overlay.inSight ||
    settled.current.workspaceId !== workspaceId;

  useEffect(() => {
    settled.current = { folds, inSight: overlay.inSight, workspaceId };
  });
  const newSectionButton = useRef<HTMLButtonElement | null>(null);
  const edge = useSidebarEdge(sidebar, sidebar.onToggle);
  const marking = onTasks && !standingIn && placeStands;
  useSidebarMarking(marking);
  const sectionsShown = tasks.signedIn && tasks.workspace !== undefined;

  const lists = useSidebarAgents({
    tasks,
    folds,
    sectionsShown,
    chief,
    onOpen: openAgent,
  });

  const managerTops = useManagerTops(tasks, tasks.taskAgentPins, lists.sectioned);

  const groups = useMemo(
    () => chiefLineage(lists.groups, chief, managerTops.sorted, folds),
    [lists.groups, chief, managerTops.sorted, folds],
  );

  const { pinned: pinnedAgents, sections: sectionsDrawn, other } = lists;

  const walked = useMemo(
    () =>
      walkedAgents(
        { chief, pinned: pinnedAgents, sections: sectionsDrawn, other, groups },
        managerTops.sorted.filter((agent) => !isPendingManager(agent)),
        folds,
      ),
    [chief, pinnedAgents, sectionsDrawn, other, groups, managerTops.sorted, folds],
  );

  useSidebarOpenSpan({
    subject: tasks.signedIn ? tasks.me : undefined,
    shown: overlay.inSight,
    standing: tasks.listStanding,
    rows: walked.length,
  });

  const sectionDialogs = useSectionDialogs(tasks, tasks.shown && overlay.inSight);
  const sectionEdits = useSectionEdits();
  const { pinned } = lists;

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

  const dropOut = useSteadyDoor(dropAgent);

  const drops = useMemo(
    () => (sectionsShown ? { onDropOut: dropOut, onCarried: setCarrying } : undefined),
    [sectionsShown, dropOut],
  );

  const askNewSection = useSteadyDoor(() => {
    const { workspace } = tasks;

    if (demo) {
      inviteFromDemo();

      return;
    }

    if (workspace !== undefined) sectionEdits.beginCreate(workspace.id, newSectionButton.current);
  });

  const newSection = useMemo(
    () => (sectionsShown ? { ref: newSectionButton, onAsk: askNewSection } : undefined),
    [sectionsShown, askNewSection],
  );

  const onOpenManager = useSteadyDoor(chosen(openManager));

  const sectionsContext = useMemo(
    () => ({
      tasks,
      dialogs: sectionDialogs,
      edits: sectionEdits,
      inSight: overlay.inSight,
      folded: folds.sectionFolded,
      onToggle: folds.toggleSection,
      runs: runsPlace,
      onDropAgent: dropOut,
      onCarried: setCarrying,
      carrying,
    }),
    [
      tasks,
      sectionDialogs,
      sectionEdits,
      overlay.inSight,
      folds.sectionFolded,
      folds.toggleSection,
      runsPlace,
      dropOut,
      carrying,
    ],
  );

  const listedStep =
    tasks.workspace === undefined ? undefined : (tasks.workspace.slug ?? tasks.workspace.id);

  const inTab = (place: LinkDestination) =>
    listedStep === undefined ? undefined : openInTabOf(linkOf(place, listedStep));

  const placeDoors = useSteadyDoors({
    onInbox: chosen(openInbox),
    onInboxInTab: inTab({ kind: LINK_DESTINATION.INBOX }),
    onDrafts: chosen(openDrafts),
    onBoard: chosen(openBoard),
    onAutomations: chosen(openAutomations),
    onMorePreload: preloadMore,
    onSettings: chosen(() => onTabChange(APP_PANEL_TAB.SETTINGS)),
    onSettingsPreload: preloadSettings,
    onSignOut,
  });

  const places = phone ? null : (
    <>
      <SidebarPlaces>
        <HeldInboxRow
          count={inboxCount.count}
          unread={inboxCount.unread}
          current={inInbox}
          disabled={!tasks.signedIn}
          onOpen={placeDoors.onInbox}
          onOpenInTab={placeDoors.onInboxInTab}
        />
        <HeldMoreRow
          inSight={overlay.inSight}
          workspaceId={tasks.workspace?.id}
          inDrafts={inDrafts}
          onDrafts={placeDoors.onDrafts}
          inTasks={inBoard}
          inAutomations={inAutomations}
          running={automationsRunning}
          disabled={!tasks.signedIn}
          onTasks={placeDoors.onBoard}
          onAutomations={placeDoors.onAutomations}
          onPreload={placed ? placeDoors.onMorePreload : undefined}
        />
      </SidebarPlaces>
      <SidebarRule />
    </>
  );

  const listUnread = tasks.listFailed ? (
    <ErrorState
      failure={readFailedShown(FAILURE_SURFACE.TASKS_READ, tasks.listFailure)}
      onRetry={tasks.onRetryList}
      placement={ERROR_STATE_PLACEMENT.ROWS}
    >
      Couldn't load your agents.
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
      <SidebarWalk walked={walked} onOpen={openAgent} />
      <SidebarDoors tasks={tasks} keep={keepDoors} />
      {phone ? (
        <PhoneHead
          place="sidebar"
          start={
            tasks.signedIn ? (
              <PhoneAccount
                tasks={tasks}
                account={account}
                onSettings={demo ? undefined : chosen(() => onTabChange(APP_PANEL_TAB.SETTINGS))}
                onSignOut={onSignOut}
              />
            ) : null
          }
          title="Agents"
          titleReplayUnmasked
          end={null}
        />
      ) : tasks.signedIn && tasks.workspace !== undefined ? (
        <WorkspaceSwitcher
          tasks={tasks}
          inSight={overlay.inSight}
          admin={{ onOpen: chosen(openAdmin), onPreload: preloadAdmin }}
        />
      ) : tasks.signedIn ? (
        <WorkspaceSwitcherSkeleton />
      ) : (
        <ProductIdentity />
      )}

      <ReplayUnmask>
        <Fill className="sidebar-section -my-ring-reach -ms-ring-reach -me-column-inset">
          <ScrollArea ref={scroller}>
            <SidebarAgentContexts groups={groups}>
              <LazyMotion features={domMax}>
                <MotionConfig reducedMotion="user" transition={still ? STILL : GLIDE}>
                  <LayoutGroup>
                    <div
                      {...roving}
                      ref={bodyRef}
                      className="sidebar-section-body flex min-h-full flex-col p-ring-reach pe-column-inset [&_.sidebar-group+.sidebar-group]:mt-section-gap"
                    >
                      {places}
                      {tasks.signedIn && (pinned.length > 0 || (sectionsShown && carrying)) ? (
                        <HeldPinned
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
                      <HeldChiefOfStaff
                        chief={chief}
                        tasks={tasks}
                        tops={managerTops}
                        drops={drops}
                        inSight={overlay.inSight}
                        runs={runsPlace}
                        newSection={newSection}
                        onOpen={onOpenManager}
                      />
                      {listUnread}
                      <HeldSections
                        sections={lists.sections}
                        workspaceId={sectionsShown ? tasks.workspace?.id : undefined}
                        context={sectionsContext}
                      />
                      {chief === undefined ? (
                        <HeldManagers
                          tasks={tasks}
                          tops={managerTops}
                          drops={drops}
                          folds={folds}
                          inSight={overlay.inSight}
                          runs={runsPlace}
                          newSection={newSection}
                          foldered={lists.sections.length > 0}
                          onOpen={onOpenManager}
                        />
                      ) : null}
                      <HeldOtherAgents
                        agents={lists.other}
                        tasks={tasks}
                        drops={drops}
                        folds={folds}
                        inSight={overlay.inSight}
                        runs={runsPlace}
                      />
                      {tasks.signedIn &&
                      tasks.listStanding === HELD_STANDING.NEVER &&
                      !tasks.listKept ? (
                        <AgentRowsSkeleton widths={LIST_SKELETON} />
                      ) : null}
                      {tasks.signedIn ? null : (
                        <NoteLine look={NOTE_LINE_LOOK.ROWS}>Sign in to start a task.</NoteLine>
                      )}
                    </div>
                  </LayoutGroup>
                </MotionConfig>
              </LazyMotion>
            </SidebarAgentContexts>
          </ScrollArea>
        </Fill>

        {phone ? null : (
          <HeldSidebarFoot
            account={account}
            updates={updates}
            shown={overlay.inSight}
            settingsOpen={tab === APP_PANEL_TAB.SETTINGS}
            callDocked={!sidebar.collapsed}
            workspaceId={tasks.workspace?.id}
            onSettings={demo ? undefined : placeDoors.onSettings}
            onSettingsPreload={placeDoors.onSettingsPreload}
            onSignOut={placeDoors.onSignOut}
          />
        )}
      </ReplayUnmask>
      {sectionDialogs.dialog}
      {sidebar.collapsed ? null : <ResizeEdge edge={edge} />}
    </PanePin>
  );
}

const HeldSidebarColumn = memo(SidebarColumn);

export const DesktopSidebar = memo(function DesktopSidebar({
  tasks,
  watched,
  onTabChange,
  ...column
}: DesktopSidebarProps): React.JSX.Element {
  const { workspace } = tasks;
  const held = useHeldSidebarTasks(tasks);
  const tabChange = useSteadyDoor(onTabChange);

  return (
    <PlaceholderScope surfaces={SIDEBAR_SURFACES}>
      <LinkWorkspaceProvider value={workspace?.slug ?? workspace?.id}>
        <MemberDirectory workspace={workspace} readerId={tasks.me}>
          <SidebarOpenProvider tasks={tasks} watched={watched}>
            <HeldSidebarColumn
              {...column}
              tasks={held}
              placeStands={tasks.taskPlaceStands}
              onTabChange={tabChange}
            />
          </SidebarOpenProvider>
        </MemberDirectory>
      </LinkWorkspaceProvider>
    </PlaceholderScope>
  );
});
