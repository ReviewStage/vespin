import { ACCOUNT_STATUS, type AccountProvider } from "@repo/credentials/snapshot";
import { PRODUCT_LANDING, type ProductLanding } from "@repo/features/analytics";
import { READING_AUTOMATIONS } from "@repo/features/automation-words";
import { SURFACE_KIND } from "@repo/features/surface-open";
import type { TaskSummary } from "@repo/features/task-wire";
import { TASK_REGION, TASKS_PAGE } from "@repo/features/tasks-model";
import { loadingWords, type SignInFailure } from "@repo/features/words";
import { shareAppState } from "@repo/host/app-state-reads";
import { SETUP_GATE } from "@repo/settings";
import { SETTINGS_VIEW } from "@repo/settings/settings-views";
import { APP_COMMAND, commandKeys } from "@repo/settings/shortcuts";
import {
  BACK_BUTTON_LOOK,
  BackButton,
  CALL_CARD_SURFACE,
  COLLECTION_STATE,
  CollectionPage,
  IconButton,
  joinRefs,
  KeptPane,
  NOT_FOUND_THING,
  NotFound,
  PAGE_FRAME,
  PANE_PIN_ELEMENT,
  PanePin,
  ScrollArea,
  SETTINGS_ROW_MARK_WIDTH,
  SETTINGS_SKELETON_CONTROL,
  SettingsPageSkeleton,
  type SettingsSectionSkeletonLayout,
  SidebarIcon,
  SpinnerRegion,
  TOOLBAR_LOOK,
  Toolbar,
  Tooltip,
  withinReach,
} from "@repo/ui";
import { afterPaint } from "@repo/ui/after-paint";
import { KEY_LAYERS } from "@repo/ui/escape-dismisses";
import { LANDED_FAILURE, LazyBoundary } from "@repo/ui/lazy-boundary";
import { APP_PANEL_TAB, type AppPanelTab } from "@repo/wire/app-settings";
import { Outlet, useMatch } from "@tanstack/react-router";
import {
  Activity,
  createContext,
  Fragment,
  type RefObject,
  startTransition,
  useCallback,
  useContext,
  useDeferredValue,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import { ACTOR_SIZE, actorMarkWidth } from "../actor-ref.js";
import { useAdminView } from "../admin/admin-route.js";
import { AdminCollectionPage, AdminPlaceFrameProvider } from "../admin/chrome/page-header.js";
import { useAppCommand } from "../app-commands.js";
import { appPlatform } from "../app-platform.js";
import { useAutomationsPlace } from "../automations-route.js";
import { useBootGate } from "../boot-funnel.js";
import { CallCardDock } from "../call/standing-call.js";
import { selectDemoRun } from "../demo-run.js";
import { DRAFTS_AND_SENT_WORDS, SEARCH_WORDS } from "../history-titles.js";
import { useInboxView } from "../inbox-route.js";
import { KeptPoolProvider } from "../kept-pool.js";
import { useSetupGate } from "../onboarding/setup-gate.js";
import { leaveWindowSpan, notePlacePage, PANEL_SPAN, PRESS_PAGE } from "../panel-spans.js";
import { PlaceholderScope } from "../placeholder-scope.js";
import {
  useAdminDoor,
  useAutomationsDoor,
  useBoardDoor,
  useDraftsDoor,
  useInboxDoor,
  useSearchDoor,
  useVersionHistoryDoor,
} from "../places/routed-doors.js";
import {
  ROUTED_PLACE,
  type RoutedPlace,
  useRoutesLeft,
  useWindowPlace,
} from "../places/routed-places.js";
import type { NavigationHistory, WindowHistory } from "../places/window-history.js";
import type { SettingsPanelProps } from "../settings/settings-panel.js";
import { type HiddenColumns, hiddenColumns, SHELL_ROOM, type ShellRoom } from "../shell-room.js";
import { SignInGate } from "../sign-in-gate.js";
import { useSteadyDoor } from "../steady-door.js";
import { useNamedTask, useTaskListRows } from "../task-list-collections.js";
import { cardMessageWords } from "../tasks/card-message-words.js";
import { askChiefComposer } from "../tasks/chief-composer.js";
import { ChipCards, type TaskFocus } from "../tasks/chip-cards-place.js";
import { ComposerPoolProvider } from "../tasks/composer-field.js";
import { MentionedAgents } from "../tasks/mentioned-place.js";
import { isOverviewTab } from "../tasks/task-tab-model.js";
import { useTaskLooks } from "../tasks/use-task-looks.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";
import { useChiefOfStaff } from "../tasks/workspace-managers.js";
import { selectAdminAccess, useAppStateSlice } from "../use-app-state.js";
import { usePersonRoute } from "../workspace-routes.js";
import { ADMIN_TITLE, adminFrame } from "./admin-frame.js";
import { AgentPageLoading } from "./agent-page-frame.js";
import {
  AutomationListSkeleton,
  AutomationsActsSkeleton,
  AutomationsToolbar,
} from "./automation-list-frame.js";
import { backPlaceOf } from "./back-place.js";
import { DesktopInbox } from "./desktop-inbox.js";
import type { SettingsStep } from "./desktop-settings.js";
import { DesktopSidebar } from "./desktop-sidebar.js";
import { ChiefOfStaffHomePage, DesktopTasks } from "./desktop-tasks.js";
import { PANE_FLOAT, useFloatDismiss } from "./hover-pane.js";
import { NewWorkspaceOpener, useNewWorkspace } from "./new-workspace.js";
import { OfflineMark } from "./offline-mark.js";
import {
  AGENT_ROUTE_PAGE,
  agentPageLoaded,
  NEW_WORKSPACE_STEPS,
  newWorkspaceStepsLoaded,
  SETUP_STEPS,
  setupStepsLoaded,
} from "./pages-on-demand.js";
import { PersonPageSkeleton } from "./person-frame.js";
import { PhoneBack, PhoneHead, phoneBar, type TaskHeadBack } from "./phone-head.js";
import { PLACE_LIST, PLACE_PAGE, PLACE_SPLIT } from "./place-columns.js";
import { SettingsClose, type SettingsLook, settingsLook } from "./settings-sheet.js";
import { ShellMarks, useShellMarks } from "./shell-marks.js";
import { SidePanelToggle, usePanelToggleRoom } from "./side-panel.js";
import { type SidebarCollapse, WINDOW_FRAME } from "./sidebar-collapse.js";
import { homeTaskCardOf } from "./task-card.js";
import { awayBack } from "./task-pane-switcher.js";
import { TasksPagesHeld } from "./tasks-page-held.js";
import { UpdateNeeded, useUpdateNeeded } from "./update-needed.js";
import { WindowTitleBar, WorkspaceColumn } from "./window-frame.js";
import { useWindowTitle } from "./window-title.js";

const SETTINGS_SURFACES = [SURFACE_KIND.SETTINGS] as const;

const ADMIN_SURFACES = [SURFACE_KIND.ADMIN] as const;

const AUTOMATIONS_SURFACES = [SURFACE_KIND.AUTOMATIONS] as const;

const PERSON_SURFACES = [SURFACE_KIND.PERSON] as const;

const HISTORY_EXIT_PLACE = "description";

const UNKNOWN_WORKSPACE_PHONE_PLACE = "unknown-workspace";

const NOT_FOUND_TITLE = "Not found";

const BACK_TO_HOME = "Back to home";

function VersionHistoryLoading({
  onExit,
  place,
  onList,
  hidden,
}: {
  onExit: () => void;
  place: string;
  onList: () => void;
  hidden: HiddenColumns;
}): React.JSX.Element {
  useAppCommand(APP_COMMAND.EXIT_VERSION_HISTORY, onExit);
  const narrow = hidden.list || hidden.item;

  const exit = (
    <BackButton
      look={narrow ? BACK_BUTTON_LOOK.HEADER : BACK_BUTTON_LOOK.COLUMN}
      label="Back"
      place={place}
      keys={commandKeys(APP_COMMAND.EXIT_VERSION_HISTORY)}
      onBack={onExit}
    />
  );

  return (
    <div className={`desktop-version-history ${PLACE_SPLIT}`}>
      <nav className={`version-log ${PLACE_LIST}`} aria-label="Versions" hidden={hidden.list}>
        {narrow ? (
          <PhoneHead place="version-log" start={exit} title="Version history" end={null} />
        ) : (
          <>
            <div className="desktop-drag-strip" />
            {exit}
          </>
        )}
      </nav>
      <section className={`version-page ${PLACE_PAGE}`} aria-label="Version" hidden={hidden.item}>
        {narrow ? (
          <PhoneHead
            place="version"
            start={
              <BackButton
                label="Versions"
                place="versions"
                onBack={onList}
                keys={commandKeys(APP_COMMAND.BACK)}
              />
            }
            title={null}
            end={null}
          />
        ) : (
          <div className="desktop-drag-strip" />
        )}
      </section>
    </div>
  );
}

const SETTINGS_SKELETON: readonly SettingsSectionSkeletonLayout[] = [
  {
    headed: true,
    rows: [
      {
        described: true,
        mark: actorMarkWidth(ACTOR_SIZE.CARD),
        controls: [SETTINGS_SKELETON_CONTROL.BUTTON],
      },
      {
        described: false,
        mark: SETTINGS_ROW_MARK_WIDTH,
        controls: [SETTINGS_SKELETON_CONTROL.BUTTON],
      },
      { described: false, controls: [SETTINGS_SKELETON_CONTROL.BUTTON] },
    ],
  },
];

function SettingsLoading({
  onExit,
  onList,
  hidden,
  look,
}: {
  onExit: () => void;
  onList: () => void;
  hidden: HiddenColumns;
  look: SettingsLook;
}): React.JSX.Element {
  useAppCommand(APP_COMMAND.EXIT_SETTINGS, onExit);
  const narrow = hidden.list || hidden.item;

  return (
    <div className={`desktop-settings ${look.split}`}>
      <nav
        className={`settings-pages ${look.list}`}
        aria-label="Settings pages"
        hidden={hidden.list}
      >
        {narrow ? (
          <PhoneHead
            place="settings-pages"
            start={null}
            title="Settings"
            end={<SettingsClose onClose={onExit} />}
          />
        ) : (
          <div className="desktop-drag-strip" />
        )}
      </nav>
      <section className={`settings-page ${PLACE_PAGE}`} aria-label="Settings" hidden={hidden.item}>
        <SettingsPageSkeleton
          label={loadingWords("Settings")}
          sections={SETTINGS_SKELETON}
          {...(narrow
            ? {
                lead: (
                  <BackButton
                    label="Settings"
                    place="settings"
                    onBack={onList}
                    keys={commandKeys(APP_COMMAND.BACK)}
                  />
                ),
                look: TOOLBAR_LOOK.PHONE,
              }
            : {})}
        />
      </section>
    </div>
  );
}

export interface DesktopGates {
  accountRequired: boolean;
  signInWait?: AccountProvider | undefined;
  signInFailure?: SignInFailure | undefined;
  lastSignIn?: AccountProvider | undefined;
  onBeginSignIn: (provider: AccountProvider) => void;
  onCancelSignIn: () => void;
}

function SidebarToggle({ sidebar }: { sidebar: SidebarCollapse }): React.JSX.Element {
  const shown = !sidebar.collapsed || sidebar.overlay === PANE_FLOAT.OPEN;
  const label = shown ? "Hide sidebar" : "Show sidebar";
  const away = sidebar.collapsed && sidebar.overlay === PANE_FLOAT.CLOSED;
  useAppCommand(APP_COMMAND.TOGGLE_SIDEBAR, sidebar.onToggle);

  return (
    <Tooltip label={label} keys={commandKeys(APP_COMMAND.TOGGLE_SIDEBAR)} fixedCopy>
      <IconButton
        icon={<SidebarIcon />}
        label={label}
        onClick={sidebar.onToggle}
        onPointerEnter={(event) => {
          if (!away || event.pointerType === "touch") return;
          sidebar.onOverlay(PANE_FLOAT.PEEK);
        }}
      />
    </Tooltip>
  );
}

function leaveFrame(sidebar: SidebarCollapse, event: React.PointerEvent<HTMLElement>): void {
  if (sidebar.overlay !== PANE_FLOAT.PEEK) return;
  const pane = event.currentTarget.closest(".desktop-shell")?.querySelector(".desktop-sidebar");
  const to = event.relatedTarget;

  if (to instanceof Element) {
    if (
      pane?.contains(to) ||
      to.closest(KEY_LAYERS) !== null ||
      to.closest(WINDOW_FRAME) !== null
    ) {
      return;
    }
  } else {
    const box = pane?.getBoundingClientRect();

    const over =
      box !== undefined &&
      event.clientX >= box.left &&
      event.clientX <= box.right &&
      event.clientY >= box.top &&
      event.clientY <= box.bottom;

    if (over) return;
  }

  sidebar.onOverlay(PANE_FLOAT.CLOSED);
}

interface Holder {
  element: HTMLElement;
  tag: string;
  label: string;
  alone: boolean;
}

function labelOf(element: HTMLElement): string {
  return (
    element.getAttribute("aria-label") ??
    element.getAttribute("placeholder") ??
    element.textContent.trim()
  );
}

function calledSo(tag: string, label: string): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>(tag)].filter(
    (each) => labelOf(each) === label && withinReach(each),
  );
}

function holder(): Holder | undefined {
  const element = document.activeElement;

  if (!(element instanceof HTMLElement) || element === document.body) return undefined;
  const tag = element.localName;
  const label = labelOf(element);

  if (label === "") return undefined;

  return { element, tag, label, alone: calledSo(tag, label).length === 1 };
}

function found({ element, tag, label, alone }: Holder): HTMLElement | undefined {
  if (element.isConnected) return element;
  const called = calledSo(tag, label);

  return alone && called.length === 1 ? called[0] : undefined;
}

function useSettingsFocusHolder(inSettings: boolean): RefObject<Holder | undefined> {
  const before = useRef<Holder | undefined>(undefined);
  const was = useRef(false);

  if (inSettings && !was.current) before.current = holder();
  was.current = inSettings;

  return before;
}

function useFocusHandedBack(held: RefObject<Holder | undefined>): void {
  useLayoutEffect(() => {
    const back = held.current === undefined ? undefined : found(held.current);
    held.current = undefined;
    const now = document.activeElement;

    if (now === null || now === document.body) back?.focus({ preventScroll: true });
  }, [held]);
}

function usePlaceCommands(
  pastGate: boolean,
  onTabChange: (tab: AppPanelTab) => void,
  tasks: TasksControl,
  settings: SettingsPanelProps,
  history: NavigationHistory,
): void {
  const board = useBoardDoor(tasks);
  const admin = useAdminDoor(tasks);
  const automations = useAutomationsDoor(tasks);
  const drafts = useDraftsDoor(tasks);
  const inbox = useInboxDoor(tasks);
  const search = useSearchDoor(tasks);

  const overTasks = (door: () => void) =>
    tasks.placeLeave.arrive(door, () => onTabChange(APP_PANEL_TAB.TASKS));

  useAppCommand(APP_COMMAND.BACK, pastGate && history.canGoBack ? history.onBack : undefined);
  useAppCommand(
    APP_COMMAND.FORWARD,
    pastGate && history.canGoForward ? history.onForward : undefined,
  );

  const chief = useChiefOfStaff(
    tasks.workspace?.id,
    tasks.me,
    tasks.signedIn,
    tasks.agentsCarried,
  ).agent;

  const openChief = chief === undefined ? tasks.onGoHome : () => tasks.agentView.onOpen(chief.id);

  useAppCommand(
    APP_COMMAND.NEW_TASK,
    pastGate && tasks.signedIn
      ? () =>
          tasks.placeLeave.arrive(openChief, () => {
            onTabChange(APP_PANEL_TAB.TASKS);
            askChiefComposer();
          })
      : undefined,
  );
  const demo = useAppStateSlice(selectDemoRun) === true;
  useAppCommand(
    APP_COMMAND.SETTINGS,
    pastGate && !demo ? () => onTabChange(APP_PANEL_TAB.SETTINGS) : undefined,
  );
  useAppCommand(
    APP_COMMAND.HOME,
    pastGate && tasks.signedIn ? () => overTasks(openChief) : undefined,
  );
  useAppCommand(
    APP_COMMAND.INBOX,
    pastGate && tasks.signedIn ? () => overTasks(inbox.open) : undefined,
  );
  useAppCommand(
    APP_COMMAND.DRAFTS,
    pastGate && tasks.signedIn && tasks.workspace !== undefined
      ? () => overTasks(drafts.open)
      : undefined,
  );
  useAppCommand(
    APP_COMMAND.SEARCH,
    pastGate && tasks.signedIn && tasks.workspace !== undefined
      ? () => overTasks(search.reopen)
      : undefined,
  );
  useAppCommand(
    APP_COMMAND.TASKS,
    pastGate && tasks.signedIn ? () => overTasks(board.open) : undefined,
  );
  const adminOn = useAppStateSlice(selectAdminAccess) === true;
  useAppCommand(
    APP_COMMAND.ADMIN,
    pastGate && tasks.signedIn && adminOn ? () => admin.open() : undefined,
  );
  useAppCommand(
    APP_COMMAND.AUTOMATIONS,
    pastGate && tasks.signedIn ? () => automations.open() : undefined,
  );
  const { onReopenClosedTab } = tasks;
  useAppCommand(
    APP_COMMAND.REOPEN_CLOSED_TAB,
    pastGate && tasks.signedIn && onReopenClosedTab !== undefined
      ? () => overTasks(onReopenClosedTab)
      : undefined,
  );
  useAppCommand(
    APP_COMMAND.KEYBOARD_SHORTCUTS,
    pastGate ? () => settings.onViewChange(SETTINGS_VIEW.SHORTCUTS) : undefined,
  );
}

function titleSubject(
  tab: AppPanelTab,
  tasks: TasksControl,
  shownTask: Pick<TaskSummary, "name" | "workspaceId"> | undefined,
  place: RoutedPlace | undefined,
  inAutomations: boolean,
): Parameters<typeof useWindowTitle>[0] {
  const { signedIn } = tasks;

  if (tab === APP_PANEL_TAB.SETTINGS)
    return { signedIn, subject: "Settings", workspace: undefined };

  if (place === ROUTED_PLACE.INBOX) {
    return { signedIn, subject: "Inbox", workspace: tasks.workspace };
  }

  if (tasks.agentView.agentId !== undefined) {
    return { signedIn, subject: "Agent", workspace: tasks.workspace };
  }

  if (place === ROUTED_PLACE.PERSON) {
    return { signedIn, subject: "Profile", workspace: tasks.workspace };
  }

  if (place === ROUTED_PLACE.ADMIN) return { signedIn, subject: "Admin", workspace: undefined };

  if (inAutomations) {
    return { signedIn, subject: "Automations", workspace: tasks.workspace };
  }

  if (place === ROUTED_PLACE.BOARD) {
    return { signedIn, subject: "Tasks", workspace: tasks.workspace };
  }

  if (place === ROUTED_PLACE.DRAFTS) {
    return { signedIn, subject: DRAFTS_AND_SENT_WORDS, workspace: tasks.workspace };
  }

  if (place === ROUTED_PLACE.SEARCH) {
    return { signedIn, subject: SEARCH_WORDS, workspace: tasks.workspace };
  }

  if (place === ROUTED_PLACE.UNKNOWN_WORKSPACE)
    return { signedIn, subject: NOT_FOUND_TITLE, workspace: undefined };

  if (shownTask === undefined) return { signedIn, subject: undefined, workspace: tasks.workspace };
  const workspace = tasks.workspaces.find((each) => each.id === shownTask.workspaceId);

  return { signedIn, subject: shownTask.name, workspace };
}

function usePageKept(open: boolean, workspaceId: string | undefined, standing: boolean): boolean {
  const keptFor = useRef<string | undefined>(undefined);

  if (!standing) keptFor.current = undefined;
  else if (open) keptFor.current = workspaceId;

  return standing && keptFor.current !== undefined && keptFor.current === workspaceId;
}

function sameLook(a: readonly unknown[], b: readonly unknown[]): boolean {
  return a.length === b.length && a.every((each, at) => Object.is(each, b[at]));
}

function useCatchUpOnPress(
  area: RefObject<HTMLDivElement | null>,
  behind: boolean,
  onPress: () => void,
): void {
  const press = useEffectEvent(onPress);

  useLayoutEffect(() => {
    const within = area.current;

    if (!behind || within === null) return undefined;
    const catchUp = () => flushSync(() => press());

    within.addEventListener("pointerdown", catchUp, true);
    window.addEventListener("keydown", catchUp, true);

    return () => {
      within.removeEventListener("pointerdown", catchUp, true);
      window.removeEventListener("keydown", catchUp, true);
    };
  }, [area, behind]);
}

function KeptPage({
  shown,
  look,
  chipCards,
  mentionedAgents,
  children,
}: {
  shown: boolean;
  look: readonly unknown[];
  chipCards: React.ComponentProps<typeof ChipCards>["value"];
  mentionedAgents: React.ComponentProps<typeof MentionedAgents>["value"];
  children: React.ReactNode;
}): React.JSX.Element {
  const page = (
    <MentionedAgents value={mentionedAgents}>
      <ChipCards value={chipCards}>{children}</ChipCards>
    </MentionedAgents>
  );

  const held = useRef({ page, look });
  const settled = useDeferredValue(shown);
  const [pressed, setPressed] = useState(false);

  if (!shown && pressed) setPressed(false);

  if (shown && (settled || pressed || !sameLook(held.current.look, look))) {
    held.current = { page, look };
  }

  const behind = shown && held.current.page !== page;
  const area = useRef<HTMLDivElement | null>(null);

  useCatchUpOnPress(area, behind, () => setPressed(true));

  return (
    <Activity mode={shown ? "visible" : "hidden"}>
      <div ref={area} className="contents">
        {held.current.page}
      </div>
    </Activity>
  );
}

const KEPT_PAGES = 8;

const KEPT_PAGE = {
  TASK: "task",
  AGENT: "agent",
} as const;

type KeptPageKind = (typeof KEPT_PAGE)[keyof typeof KEPT_PAGE];

interface KeptPlace {
  readonly kind: KeptPageKind;
  readonly id: string;
}

function useTaskRouted(): boolean {
  return useMatch({ from: "/places/$workspace/task/$taskId", shouldThrow: false }) !== undefined;
}

function useOwnAgentRouted(): string | undefined {
  return useMatch({ from: "/places/$workspace/agent/$agentId/", shouldThrow: false })?.params
    .agentId;
}

function pooledTask(
  tasks: Pick<TasksControl, "page" | "activeTaskId">,
  routed: boolean,
): string | undefined {
  return routed && tasks.page === TASKS_PAGE.TASK ? tasks.activeTaskId : undefined;
}

function samePlace(one: KeptPlace | undefined, other: KeptPlace): boolean {
  return one?.kind === other.kind && one.id === other.id;
}

interface KeptPage {
  readonly handed: TasksControl;
  readonly page: React.JSX.Element;
}

interface PageInSlot extends KeptPage {
  readonly slot: number;
}

class PagesKept {
  readonly #pages = new Map<KeptPageKind, Map<string, PageInSlot>>();
  #recent: readonly KeptPlace[] = [];
  #reader: string | undefined;

  handed(place: KeptPlace, tasks: TasksControl): TasksControl {
    const last = this.#pages.get(place.kind)?.get(place.id)?.handed;

    return shareAppState(last ?? tasks, tasks);
  }

  kept(place: KeptPlace): boolean {
    return this.#pages.get(place.kind)?.has(place.id) === true;
  }

  readBy(reader: string | undefined): void {
    if (reader === this.#reader) return;
    this.#pages.clear();
    this.#recent = [];
    this.#reader = reader;
  }

  draw(place: KeptPlace, kept: KeptPage): void {
    const standing = this.#pages.get(place.kind)?.get(place.id)?.slot;
    const freed = standing === undefined ? this.#freedFor(place) : undefined;
    const slot = standing ?? freed ?? this.#freeSlot(place.kind);
    this.#hold(place, { ...kept, slot });
    const recent = [place, ...this.#recent.filter((each) => !samePlace(each, place))];

    for (const gone of recent.slice(KEPT_PAGES)) this.#pages.get(gone.kind)?.delete(gone.id);

    this.#recent = recent.slice(0, KEPT_PAGES);
  }

  hide(place: KeptPlace, drawn: (handed: TasksControl) => React.JSX.Element): void {
    const standing = this.#pages.get(place.kind)?.get(place.id);

    if (standing === undefined || !standing.handed.shown) return;
    const handed = { ...standing.handed, shown: false };
    this.#hold(place, { handed, page: drawn(handed), slot: standing.slot });
  }

  places(): readonly KeptPlace[] {
    return this.#recent;
  }

  pages(): ReadonlyMap<KeptPageKind, ReadonlyMap<string, PageInSlot>> {
    return this.#pages;
  }

  #freedFor(place: KeptPlace): number | undefined {
    const leaving = this.#recent.length < KEPT_PAGES ? undefined : this.#recent.at(-1);

    return leaving?.kind === place.kind
      ? this.#pages.get(place.kind)?.get(leaving.id)?.slot
      : undefined;
  }

  #freeSlot(kind: KeptPageKind): number {
    const ofKind = this.#pages.get(kind);
    const taken = new Set([...(ofKind?.values() ?? [])].map((each) => each.slot));
    let slot = 0;

    while (taken.has(slot)) slot += 1;

    return slot;
  }

  #hold(place: KeptPlace, kept: PageInSlot): void {
    const ofKind = this.#pages.get(place.kind) ?? new Map<string, PageInSlot>();
    ofKind.set(place.id, kept);
    this.#pages.set(place.kind, ofKind);
  }
}

interface KeptPlaces {
  readonly active: KeptPlace | undefined;
  readonly shown: KeptPlace | undefined;
  readonly settled: boolean;
}

function useKeptPlaces(tasks: TasksControl, kept: PagesKept): KeptPlaces {
  const taskRouted = useTaskRouted();
  const agentId = useOwnAgentRouted();

  if (agentId !== undefined) {
    const place = { kind: KEPT_PAGE.AGENT, id: agentId };

    return { active: place, shown: place, settled: tasks.agentView.agentId === agentId };
  }

  const taskId = pooledTask(tasks, taskRouted);

  if (taskId === undefined) return { active: undefined, shown: undefined, settled: false };
  const active = { kind: KEPT_PAGE.TASK, id: taskId };
  const toward = tasks.taskView.taskId;

  if (toward === undefined) return { active, shown: active, settled: false };
  const towardPlace = { kind: KEPT_PAGE.TASK, id: toward };

  return {
    active,
    shown: kept.kept(towardPlace) ? towardPlace : active,
    settled: toward === taskId,
  };
}

function usePaintedPlace(shown: KeptPlace | undefined): KeptPlace | undefined {
  const [painted, setPainted] = useState(shown);
  const standing = shown === undefined ? painted === undefined : samePlace(painted, shown);
  const kind = shown?.kind;
  const id = shown?.id;

  useLayoutEffect(() => {
    if (standing) return;
    const place = kind === undefined || id === undefined ? undefined : { kind, id };

    return afterPaint(() => startTransition(() => setPainted(place)));
  }, [standing, kind, id]);

  return painted;
}

function useNotedPage(shown: KeptPlace | undefined, kept: PagesKept): void {
  const last = useRef<KeptPlace | undefined>(undefined);
  const standing = useRef<readonly KeptPlace[]>([]);

  useLayoutEffect(() => {
    if (shown !== undefined && !samePlace(last.current, shown)) {
      const held = standing.current.some((place) => samePlace(place, shown));
      notePlacePage(held ? PRESS_PAGE.HELD : PRESS_PAGE.COLD);
    }

    last.current = shown;
    standing.current = kept.places();
  });
}

function usePressedWhileBehind(
  active: KeptPlace | undefined,
  behind: boolean,
  area: RefObject<HTMLDivElement | null>,
): boolean {
  const [pressed, setPressed] = useState<KeptPlace | undefined>(undefined);

  if (pressed !== undefined && (active === undefined || !samePlace(pressed, active))) {
    setPressed(undefined);
  }

  useCatchUpOnPress(area, behind, () => setPressed(active));

  return active !== undefined && samePlace(pressed, active);
}

function KeptPages(): React.JSX.Element {
  const { tasks, room, looks, away, sidebar, mentionedAgents, chipCards, shell } = useShellPlaces();

  const [kept] = useState(() => new PagesKept());
  kept.readBy(tasks.me);
  const { active, shown, settled } = useKeptPlaces(tasks, kept);
  useNotedPage(shown, kept);
  const painted = usePaintedPlace(shown);
  const revealed = active !== undefined && samePlace(shown, active);
  const caughtUp = active !== undefined && settled && samePlace(painted, active);
  const behind = revealed && active !== undefined && kept.kept(active) && !caughtUp;
  const pressed = usePressedWhileBehind(active, behind, shell);

  const drawn = (place: KeptPlace, handed: TasksControl) => (
    <MentionedAgents value={mentionedAgents}>
      <ChipCards value={chipCards}>
        {place.kind === KEPT_PAGE.AGENT ? (
          <LazyBoundary
            key={place.id}
            fallback={<AgentPageLoading away={phoneAway(room, away)} />}
            loaded={agentPageLoaded}
            landedFailure={LANDED_FAILURE.PASSED_UP}
          >
            <AGENT_ROUTE_PAGE
              agentId={place.id}
              tasks={handed}
              held={handed.managerPages}
              away={phoneAway(room, away)}
              staged={sidebar.staged}
            />
          </LazyBoundary>
        ) : (
          <DesktopTasks tasks={handed} looks={looks} room={room} away={phoneAway(room, away)} />
        )}
      </ChipCards>
    </MentionedAgents>
  );

  if (active !== undefined && revealed && (!kept.kept(active) || caughtUp || pressed)) {
    const handed = kept.handed(active, tasks);
    kept.draw(active, { handed, page: drawn(active, handed) });
  }

  for (const place of kept.places()) {
    if (!samePlace(painted, place) && !samePlace(shown, place)) {
      kept.hide(place, (handed) => drawn(place, handed));
    }
  }

  return (
    <KeptPoolProvider value={tasks.shown}>
      {[...kept.pages()].map(([kind, ofKind]) => (
        <Fragment key={kind}>
          {[...ofKind]
            .sort(([, one], [, other]) => one.slot - other.slot)
            .map(([id, { page, slot }]) => (
              <KeptPane
                key={slot}
                holding={id}
                shown={samePlace(shown, { kind, id })}
                answering={samePlace(active, { kind, id })}
              >
                {page}
              </KeptPane>
            ))}
        </Fragment>
      ))}
    </KeptPoolProvider>
  );
}

interface ShellPlacesInput {
  readonly tab: AppPanelTab;
  readonly onTabChange: (tab: AppPanelTab) => void;
  readonly tasks: TasksControl;
  readonly history: WindowHistory;
  readonly sidebar: SidebarCollapse;
  readonly room: ShellRoom;
  readonly settingsStep: SettingsStep;
  readonly settings: SettingsPanelProps;
  readonly shell: RefObject<HTMLDivElement | null>;
  readonly keepOverlay: ReturnType<typeof useFloatDismiss>;
  readonly looks: ReturnType<typeof useTaskLooks>;
  readonly watched: string | undefined;
  readonly mentionedAgents: React.ComponentProps<typeof MentionedAgents>["value"];
  readonly chipCards: React.ComponentProps<typeof ChipCards>["value"];
  readonly phoneBack: React.JSX.Element | null;
  readonly away: { readonly label: string; readonly onPress: () => void };
  readonly descriptionToggle: boolean;
  readonly taskDrawn: boolean;
  readonly inboxKept: boolean;
  readonly tasksPagesHeld: TasksPagesHeld;
  readonly adminAccess: boolean;
  readonly setToggleRoom: ReturnType<typeof usePanelToggleRoom>;
  readonly focusHolder: RefObject<Holder | undefined>;
}

const ShellPlacesContext = createContext<ShellPlacesInput | undefined>(undefined);

export function useShellPlaces(): ShellPlacesInput {
  const places = useContext(ShellPlacesContext);

  if (places === undefined)
    throw new Error("A place of the window is drawn under its shell alone.");

  return places;
}

function useBootLanding(tasks: TasksControl, inboxOpen: boolean): ProductLanding {
  const chief = useChiefOfStaff(
    tasks.workspace?.id,
    tasks.me,
    tasks.signedIn,
    tasks.agentsCarried,
  ).agent;

  if (inboxOpen) return PRODUCT_LANDING.INBOX;

  if (tasks.atHome) return PRODUCT_LANDING.HOME;

  return chief !== undefined && tasks.agentView.agentId === chief.id
    ? PRODUCT_LANDING.CHIEF
    : PRODUCT_LANDING.OTHER;
}

export function DesktopShell({
  gates,
  tab,
  onTabChange,
  tasks,
  history,
  sidebar,
  room,
  settingsStep,
  settings,
}: {
  gates: DesktopGates;
  tab: AppPanelTab;
  onTabChange: (tab: AppPanelTab) => void;
  tasks: TasksControl;
  history: WindowHistory;
  sidebar: SidebarCollapse;
  room: ShellRoom;
  settingsStep: SettingsStep;
  settings: SettingsPanelProps;
}): React.JSX.Element {
  const { account } = settings;
  const shell = useRef<HTMLDivElement>(null);
  const updateNeeded = useUpdateNeeded();

  const gated =
    !updateNeeded && gates.accountRequired && account.status !== ACCOUNT_STATUS.SIGNED_IN;

  const signedInId = account.status === ACCOUNT_STATUS.SIGNED_IN ? account.id : undefined;
  const [finishedHere, setFinishedHere] = useState<string>();
  const setup = useSetupGate(tasks, signedInId, finishedHere === signedInId);

  const beforeApp =
    updateNeeded || gated || (setup === SETUP_GATE.OWED && signedInId !== undefined);

  useEffect(() => {
    if (beforeApp) leaveWindowSpan(PANEL_SPAN.WINDOW_FIRST_USABLE);
  }, [beforeApp]);

  const keptStanding =
    !gated && tasks.signedIn && tab !== APP_PANEL_TAB.SETTINGS && !tasks.history.open;

  const { place } = useWindowPlace();
  const inboxOpen = useInboxView(tasks).open;
  const inAutomations = useAutomationsPlace().open;
  const landing = useBootLanding(tasks, inboxOpen);
  useBootGate({
    gated,
    left: beforeApp && !gated,
    signedIn: account.status === ACCOUNT_STATUS.SIGNED_IN,
    landing,
  });
  const inboxKept = usePageKept(inboxOpen, tasks.workspace?.id, keptStanding);
  const [tasksPagesHeld] = useState(() => new TasksPagesHeld());
  const focusHolder = useSettingsFocusHolder(tab === APP_PANEL_TAB.SETTINGS);
  const keepOverlay = useFloatDismiss({ state: sidebar.overlay, onState: sidebar.onOverlay });
  const setToggleRoom = usePanelToggleRoom();
  const newWorkspace = useNewWorkspace(tasks.placeLeave);
  const founding = !gated && !updateNeeded && newWorkspace.open;
  usePlaceCommands(
    !gated && (updateNeeded || setup === SETUP_GATE.NONE) && !founding,
    onTabChange,
    tasks,
    settings,
    history,
  );
  const adminAccess = useAppStateSlice(selectAdminAccess) === true;

  const { region } = tasks;

  const standingIn =
    inboxOpen ||
    tasks.agentView.agentId !== undefined ||
    place === ROUTED_PLACE.PERSON ||
    inAutomations ||
    place === ROUTED_PLACE.BOARD ||
    place === ROUTED_PLACE.DRAFTS ||
    place === ROUTED_PLACE.SEARCH ||
    place === ROUTED_PLACE.ADMIN ||
    place === ROUTED_PLACE.UNKNOWN_WORKSPACE;

  const shownTask =
    tab === APP_PANEL_TAB.TASKS && !standingIn && region.kind === TASK_REGION.READY
      ? region.task
      : undefined;

  const unreadTask = useNamedTask(
    tab === APP_PANEL_TAB.TASKS &&
      !standingIn &&
      (region.kind === TASK_REGION.READING || region.kind === TASK_REGION.FAILED)
      ? tasks.activeTaskId
      : undefined,
    tasks.typedNames,
  );

  const namedTask = shownTask ?? unreadTask;
  const taskDrawn = region.kind === TASK_REGION.READY || unreadTask !== undefined;

  useWindowTitle(titleSubject(tab, tasks, namedTask, place, inAutomations));

  const listedShown = useNamedTask(shownTask?.id, tasks.typedNames);

  const lookedAt = updateNeeded ? undefined : shownTask;

  const looks = useTaskLooks(
    lookedAt,
    tasks.me,
    shownTask === undefined ? undefined : (listedShown ?? shownTask),
  );

  const mentionedAgents = useMemo(
    () => ({ models: tasks.agents.models, me: tasks.me }),
    [tasks.agents.models, tasks.me],
  );

  const taskRows = useTaskListRows(tasks.typedNames);

  const { onShowAgent, onSelect, me, workspaces, typedNames } = tasks;
  const cardModels = tasks.agents.models;

  const chipCards = useMemo(() => {
    const carded = {
      onShowAgent,
      onSelect,
      me,
      workspaces,
      typedNames,
      agents: { models: cardModels },
    };

    return {
      taskCard: (taskId: string, now: number, focus: TaskFocus | undefined) => {
        const task = taskRows.task(taskId);

        return task === undefined ? undefined : homeTaskCardOf(carded, task, now, focus);
      },
      messageWords: cardMessageWords,
    };
  }, [onShowAgent, onSelect, me, workspaces, typedNames, cardModels, taskRows]);

  const detailsShown = isOverviewTab(tasks.mainTabs.tab) && !tasks.sidePanel.fullScreen;
  const descriptionToggle = tasks.page === TASKS_PAGE.TASK && !standingIn && !detailsShown;
  const behind = history.canGoBack ? history.steps.back[0] : undefined;
  const awayLabel = awayBack(behind).label;
  const awayPress = history.canGoBack ? history.onBack : tasks.onGoHome;
  const away = useMemo(() => ({ label: awayLabel, onPress: awayPress }), [awayLabel, awayPress]);

  const phoneBack = useMemo(
    () => (room === SHELL_ROOM.NARROW ? <PhoneBack back={away} /> : null),
    [room, away],
  );

  const watched = lookedAt?.id;

  const places = useMemo<ShellPlacesInput>(
    () => ({
      tab,
      onTabChange,
      tasks,
      history,
      sidebar,
      room,
      settingsStep,
      settings,
      shell,
      keepOverlay,
      looks,
      watched,
      mentionedAgents,
      chipCards,
      phoneBack,
      away,
      descriptionToggle,
      taskDrawn,
      inboxKept,
      tasksPagesHeld,
      adminAccess,
      setToggleRoom,
      focusHolder,
    }),
    [
      tab,
      onTabChange,
      tasks,
      history,
      sidebar,
      room,
      settingsStep,
      settings,
      shell,
      keepOverlay,
      looks,
      watched,
      mentionedAgents,
      chipCards,
      phoneBack,
      away,
      descriptionToggle,
      taskDrawn,
      inboxKept,
      tasksPagesHeld,
      adminAccess,
      setToggleRoom,
      focusHolder,
    ],
  );

  if (!updateNeeded && setup !== SETUP_GATE.NONE && signedInId !== undefined) {
    return (
      <ScrollArea>
        <div className="desktop-onboarding relative">
          <div className="desktop-drag-strip absolute inset-x-0 top-0" />
          {setup === SETUP_GATE.OWED ? (
            <LazyBoundary
              fallback={<SpinnerRegion delay label={loadingWords("setup")} />}
              loaded={setupStepsLoaded}
              landedFailure={LANDED_FAILURE.PASSED_UP}
            >
              <SETUP_STEPS
                tasks={tasks}
                accountId={signedInId}
                onFinish={() => {
                  setFinishedHere(signedInId);
                  tasks.placeLeave.arrive(tasks.onGoHome, () => onTabChange(APP_PANEL_TAB.TASKS));
                }}
              />
            </LazyBoundary>
          ) : null}
        </div>
      </ScrollArea>
    );
  }

  if (gated) {
    const macAppLink = appPlatform().macAppLink?.();

    return (
      <ScrollArea>
        <div className="desktop-onboarding relative">
          <div className="desktop-drag-strip absolute inset-x-0 top-0" />

          <SignInGate
            account={account}
            {...(gates.signInWait ? { waiting: gates.signInWait } : undefined)}
            {...(gates.signInFailure ? { failure: gates.signInFailure } : undefined)}
            {...(gates.lastSignIn ? { lastUsed: gates.lastSignIn } : undefined)}
            {...(macAppLink === undefined ? undefined : { macAppLink })}
            onBegin={gates.onBeginSignIn}
            onCancel={gates.onCancelSignIn}
          />

          <div className="title-bar-controls">
            <OfflineMark />
          </div>
        </div>
      </ScrollArea>
    );
  }

  if (updateNeeded && tab !== APP_PANEL_TAB.SETTINGS)
    return <UpdateNeeded updates={settings.updates} />;

  if (founding) {
    return (
      <ScrollArea>
        <div className="desktop-onboarding relative">
          <div className="desktop-drag-strip absolute inset-x-0 top-0" />
          <LazyBoundary
            fallback={<SpinnerRegion delay label={loadingWords("setup")} />}
            loaded={newWorkspaceStepsLoaded}
            landedFailure={LANDED_FAILURE.PASSED_UP}
          >
            <NEW_WORKSPACE_STEPS tasks={tasks} onClose={newWorkspace.onClose} />
          </LazyBoundary>
        </div>
      </ScrollArea>
    );
  }

  return (
    <NewWorkspaceOpener value={newWorkspace.onOpen}>
      <ShellPlacesContext value={places}>
        <Outlet />
      </ShellPlacesContext>
    </NewWorkspaceOpener>
  );
}

interface LeftPageHeld {
  readonly places: ShellPlacesInput;
  readonly mentionedAgents: React.ComponentProps<typeof MentionedAgents>["value"];
  readonly chipCards: React.ComponentProps<typeof ChipCards>["value"];
}

function LeftPageHold(drawn: LeftPageHeld): React.JSX.Element {
  const left = useRoutesLeft();
  const held = useRef(drawn);

  if (!left) held.current = drawn;
  const { places, mentionedAgents, chipCards } = held.current;

  return (
    <ShellPlacesContext value={places}>
      <MentionedAgents value={mentionedAgents}>
        <ChipCards value={chipCards}>
          <Outlet />
        </ChipCards>
      </MentionedAgents>
    </ShellPlacesContext>
  );
}

export function ShellPlaces(): React.JSX.Element {
  const places = useShellPlaces();

  const {
    tab,
    onTabChange,
    tasks,
    history,
    sidebar,
    room,
    settings,
    shell,
    keepOverlay,
    mentionedAgents,
    chipCards,
    descriptionToggle,
    taskDrawn,
    setToggleRoom,
    focusHolder,
    inboxKept,
    away,
    watched,
  } = places;

  const { account } = settings;
  useFocusHandedBack(focusHolder);
  const marks = useShellMarks();
  const shellRef = useMemo(() => joinRefs(shell, marks.ref), [shell, marks.ref]);
  const inboxOpen = useInboxView(tasks).open;

  const panelToggle = descriptionToggle && room !== SHELL_ROOM.NARROW;
  const panelStrip = panelToggle && tasks.sidePanel.open && !tasks.sidePanel.fullScreen;

  const phone = room === SHELL_ROOM.NARROW;
  const phoneHome = phone && tasks.atHome;

  const placed = phone
    ? { ...sidebar, collapsed: !phoneHome, overlay: PANE_FLOAT.CLOSED }
    : sidebar;

  const leaveShellFrame = useCallback(
    (event: React.PointerEvent<HTMLElement>) => leaveFrame(sidebar, event),
    [sidebar],
  );

  const chooseWorkspace = useSteadyDoor(tasks.onChooseWorkspace);
  const { me, signedIn, agentsCarried } = tasks;
  const { models } = tasks.agents;

  const waitingFor = useMemo(
    () => ({ me, signedIn, agentsCarried, agents: { models } }),
    [me, signedIn, agentsCarried, models],
  );

  const titleLead = useMemo(
    () => (
      <PanePin as={PANE_PIN_ELEMENT.DIV} className="title-bar-controls" onPin={keepOverlay}>
        <SidebarToggle sidebar={sidebar} />
        {sidebar.collapsed ? <OfflineMark /> : null}
      </PanePin>
    ),
    [keepOverlay, sidebar],
  );

  return (
    <div
      ref={shellRef}
      className="desktop-shell places-shell"
      data-room={room}
      data-sidebar-collapsed={String(placed.collapsed)}
      data-sidebar-overlay={placed.overlay}
      data-panel-toggle={String(panelToggle)}
      data-panel-strip={panelStrip ? "true" : undefined}
    >
      <ComposerPoolProvider>
        <ShellMarks hold={marks.hold}>
          {room === SHELL_ROOM.NARROW ? null : (
            <WorkspaceColumn
              workspaces={tasks.workspaces}
              listed={tasks.workspace?.id}
              waitingFor={waitingFor}
              onChooseWorkspace={chooseWorkspace}
              onPointerLeave={leaveShellFrame}
            />
          )}
          <DesktopSidebar
            sidebar={placed}
            tasks={tasks}
            tab={tab}
            onTabChange={onTabChange}
            account={account}
            updates={settings.updates}
            onSignOut={settings.onSignOut}
            onPressWithin={keepOverlay}
            room={room}
            watched={watched}
          />
          <main className="desktop-main" inert={phoneHome} data-inbox-shown={String(inboxOpen)}>
            <LeftPageHold places={places} mentionedAgents={mentionedAgents} chipCards={chipCards} />
            <KeptPages />
            {inboxOpen || inboxKept ? (
              <KeptPage
                shown={inboxOpen}
                look={[
                  room,
                  tasks.shown,
                  tasks.sidePanel.open,
                  tasks.sidePanel.tab,
                  tasks.sidePanel.fullScreen,
                  tasks.sidePanel.width,
                  tasks.typedNames,
                  tasks.agents.models,
                  tasks.agentsCarried,
                  tasks.listKept,
                  tasks.listRead,
                  tasks.listFailed,
                ]}
                chipCards={chipCards}
                mentionedAgents={mentionedAgents}
              >
                <DesktopInbox tasks={tasks} room={room} away={phoneAway(room, away)} />
              </KeptPage>
            ) : null}
          </main>
          <CallCardDock docked={sidebar.collapsed} surface={CALL_CARD_SURFACE.FLOATING} />
          {sidebar.overlay !== PANE_FLOAT.CLOSED && room === SHELL_ROOM.WIDE ? (
            <div className="sidebar-float-claim" />
          ) : null}
          {sidebar.collapsed &&
          sidebar.overlay === PANE_FLOAT.CLOSED &&
          room === SHELL_ROOM.WIDE ? (
            <div
              className="sidebar-peek-edge"
              data-sidebar-peek-edge=""
              onPointerEnter={() => sidebar.onOverlay(PANE_FLOAT.PEEK)}
            />
          ) : null}
          {phone ? null : (
            <WindowTitleBar
              history={history}
              workspace={tasks.workspace}
              me={tasks.me}
              onPointerLeave={leaveShellFrame}
              lead={titleLead}
            />
          )}
          {panelToggle ? (
            <div ref={setToggleRoom} className="title-bar-controls" data-edge="end">
              <SidePanelToggle
                open={tasks.sidePanel.open}
                fullScreenOnly={tasks.sidePanel.fullScreenOnly}
                toggleAsked={tasks.sidePanel.toggleAsked}
                onToggle={tasks.sidePanel.onToggle}
                inStrip={panelStrip}
                disabled={descriptionToggle && !taskDrawn}
              />
            </div>
          ) : null}
        </ShellMarks>
      </ComposerPoolProvider>
    </div>
  );
}

export function InboxPlace(): null {
  return null;
}

export function AgentPlace(): React.JSX.Element | null {
  return useOwnAgentRouted() === undefined ? <StatePlace /> : null;
}

export function UnknownWorkspacePlace(): React.JSX.Element {
  const { room, tasks } = useShellPlaces();

  return (
    <NotFound
      thing={NOT_FOUND_THING.WORKSPACE}
      bar={
        room === SHELL_ROOM.NARROW
          ? phoneBar({ place: UNKNOWN_WORKSPACE_PHONE_PLACE, start: null, end: null })
          : {}
      }
      action={{ label: BACK_TO_HOME, onClick: tasks.onLeaveRouted }}
    />
  );
}

function phoneAway(room: ShellRoom, away: TaskHeadBack): TaskHeadBack | undefined {
  return room === SHELL_ROOM.NARROW ? away : undefined;
}

export function StatePlace(): React.JSX.Element | null {
  const { tasks, room, looks, away } = useShellPlaces();
  const routed = useTaskRouted();

  if (pooledTask(tasks, routed) !== undefined) return null;

  return <DesktopTasks tasks={tasks} looks={looks} room={room} away={phoneAway(room, away)} />;
}

export function HomePlace(): React.JSX.Element | null {
  const { tasks, room, looks, away } = useShellPlaces();

  if (tasks.boundFor !== undefined) {
    return <DesktopTasks tasks={tasks} looks={looks} room={room} away={phoneAway(room, away)} />;
  }

  if (room === SHELL_ROOM.NARROW) return null;

  return (
    <ChiefOfStaffHomePage tasks={tasks} looks={looks} room={room} away={phoneAway(room, away)} />
  );
}

export function BoardRouteLoading(): React.JSX.Element {
  const { phoneBack } = useShellPlaces();

  return (
    <CollectionPage
      frame={PAGE_FRAME.TOOLBAR}
      label="Tasks"
      toolbar={
        phoneBack === null ? (
          <Toolbar title="Tasks" />
        ) : (
          <PhoneHead place="tasks" start={phoneBack} title="Tasks" end={null} />
        )
      }
      state={COLLECTION_STATE.LOADING}
      loadingLabel="Loading tasks"
    />
  );
}

export function AutomationsRouteLoading(): React.JSX.Element {
  const { room, phoneBack } = useShellPlaces();

  return (
    <PlaceholderScope surfaces={AUTOMATIONS_SURFACES}>
      <CollectionPage
        frame={PAGE_FRAME.TOOLBAR}
        label="Automations"
        toolbar={
          phoneBack === null ? (
            <AutomationsToolbar>
              <AutomationsActsSkeleton />
            </AutomationsToolbar>
          ) : (
            <PhoneHead place="automations" start={phoneBack} title="Automations" end={null} />
          )
        }
        state={COLLECTION_STATE.LOADING}
        loadingLabel={READING_AUTOMATIONS}
        skeleton={<AutomationListSkeleton narrow={room === SHELL_ROOM.NARROW} />}
      />
    </PlaceholderScope>
  );
}

export function PersonRouteLoading(): React.JSX.Element {
  const { name } = usePersonRoute();

  return (
    <PlaceholderScope surfaces={PERSON_SURFACES}>
      <PersonPageSkeleton name={name} />
    </PlaceholderScope>
  );
}

export function AdminRouteLoading(): React.JSX.Element {
  const { tasks, phoneBack } = useShellPlaces();
  const admin = useAdminDoor(tasks);
  const view = useAdminView();

  return (
    <PlaceholderScope surfaces={ADMIN_SURFACES}>
      <AdminPlaceFrameProvider value={adminFrame(phoneBack, view, admin.open, admin.back)}>
        <AdminCollectionPage
          title={ADMIN_TITLE}
          controls={null}
          filters={undefined}
          state={COLLECTION_STATE.LOADING}
          loadingLabel={loadingWords("the dashboard")}
        />
      </AdminPlaceFrameProvider>
    </PlaceholderScope>
  );
}

export function SettingsFrame({
  children,
}: {
  children: (exit: () => void) => React.ReactNode;
}): React.JSX.Element {
  const { history, room, onTabChange } = useShellPlaces();

  const exitSettings =
    history.away === undefined ? () => onTabChange(APP_PANEL_TAB.TASKS) : history.onLeave;

  return (
    <div className="desktop-shell" data-room={room}>
      {children(exitSettings)}
    </div>
  );
}

export function VersionHistoryFrame({
  children,
}: {
  children: (exit: () => void) => React.ReactNode;
}): React.JSX.Element {
  const { tasks, room, mentionedAgents, chipCards } = useShellPlaces();
  const exitHistory = useVersionHistoryDoor(tasks).back;

  return (
    <div className="desktop-shell" data-room={room}>
      <MentionedAgents value={mentionedAgents}>
        <ChipCards value={chipCards}>{children(exitHistory)}</ChipCards>
      </MentionedAgents>
    </div>
  );
}

export function VersionHistoryRouteLoading(): React.JSX.Element {
  const { tasks, history, room } = useShellPlaces();

  return (
    <VersionHistoryFrame>
      {(exit) => (
        <VersionHistoryLoading
          onExit={exit}
          place={backPlaceOf(history, HISTORY_EXIT_PLACE)}
          onList={tasks.history.onList}
          hidden={hiddenColumns(room, tasks.history.listed)}
        />
      )}
    </VersionHistoryFrame>
  );
}

export function SettingsRouteLoading(): React.JSX.Element {
  const { history, room, settingsStep } = useShellPlaces();

  return (
    <PlaceholderScope surfaces={SETTINGS_SURFACES}>
      <SettingsFrame>
        {(exit) => (
          <SettingsLoading
            onExit={exit}
            onList={settingsStep.onList}
            hidden={hiddenColumns(room, settingsStep.listed)}
            look={settingsLook(room, history.away !== undefined)}
          />
        )}
      </SettingsFrame>
    </PlaceholderScope>
  );
}
