import { ACCOUNT_STATUS, type AccountProvider } from "@repo/credentials/snapshot";
import { READING_AUTOMATIONS } from "@repo/features/automation-words";
import { SURFACE_KIND } from "@repo/features/surface-open";
import type { TaskSummary } from "@repo/features/task-wire";
import { TASK_REGION, TASKS_PAGE } from "@repo/features/tasks-model";
import { loadingWords, type SignInFailure } from "@repo/features/words";
import { shareAppState } from "@repo/host/app-state-reads";
import { SETUP_GATE } from "@repo/settings";
import { SETTINGS_VIEW } from "@repo/settings/settings-views";
import { APP_COMMAND } from "@repo/settings/shortcuts";
import {
  BACK_BUTTON_LOOK,
  BackButton,
  CALL_CARD_SURFACE,
  COLLECTION_STATE,
  CollectionPage,
  DrawerScrim,
  IconButton,
  joinRefs,
  KeptPane,
  NOT_FOUND_THING,
  NotFound,
  PAGE_FRAME,
  PANE_PIN_ELEMENT,
  PanePin,
  PlaceholderScope,
  ScrollArea,
  SETTINGS_ROW_MARK_WIDTH,
  SETTINGS_SKELETON_CONTROL,
  SettingsPageSkeleton,
  type SettingsSectionSkeletonLayout,
  SidebarIcon,
  TOOLBAR_LOOK,
  Toolbar,
  Tooltip,
  useDrawerSwipe,
  withinReach,
} from "@repo/ui";
import { afterPaint } from "@repo/ui/after-paint";
import { LANDED_FAILURE, LazyBoundary } from "@repo/ui/lazy-boundary";
import { ReplayUnmask } from "@repo/ui/session-replay-marks";
import { STRIP_TAB_KIND } from "@repo/ui/tab-strip-model";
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
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import { ACTOR_SIZE, actorMarkWidth } from "../actor-ref.js";
import { useAdminView } from "../admin/admin-route.js";
import { AdminCollectionPage, AdminPlaceFrameProvider } from "../admin/chrome/page-header.js";
import type { AdminView } from "../admin/routing.js";
import { useAppCommand } from "../app-commands.js";
import { appPlatform } from "../app-platform.js";
import { CallAgentShown, CallCardDock } from "../call/standing-call.js";
import { useCoarsePointer } from "../coarse-pointer.js";
import { selectDemoRun } from "../demo-run.js";
import { DRAFTS_AND_SENT_WORDS, SEARCH_WORDS } from "../history-titles.js";
import { KeptPoolProvider } from "../kept-pool.js";
import { NewWorkspaceSteps } from "../onboarding/new-workspace-steps.js";
import { SetupAgentPreview, setupLookAsked } from "../onboarding/setup-agent-preview.js";
import { SetupSteps, useSetupGate } from "../onboarding/setup-steps.js";
import { leaveWindowSpan, PANEL_SPAN } from "../panel-spans.js";
import {
  useAdminDoor,
  useAutomationsDoor,
  useBoardDoor,
  useDraftsDoor,
  useInboxDoor,
  useSearchDoor,
  useVersionHistoryDoor,
} from "../places/routed-doors.js";
import { ROUTED_PLACE, type RoutedPlace, useRoutesLeft } from "../places/routed-places.js";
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
import { selectAdminAccess, selectAdminAccessPending, useAppStateSlice } from "../use-app-state.js";
import { usePersonRoute } from "../workspace-routes.js";
import { ADMIN_TITLE, adminFrame } from "./admin-frame.js";
import { AgentPageLoading } from "./agent-page-frame.js";
import {
  AutomationListSkeleton,
  AutomationsActsSkeleton,
  AutomationsToolbar,
} from "./automation-list-frame.js";
import { awayPlaceOf, backPlaceOf } from "./back-place.js";
import { DesktopInbox } from "./desktop-inbox.js";
import type { SettingsStep } from "./desktop-settings.js";
import { DesktopSidebar } from "./desktop-sidebar.js";
import { ChiefOfStaffHomePage, DesktopTasks } from "./desktop-tasks.js";
import { KEY_LAYERS, PANE_FLOAT, useFloatDismiss } from "./hover-pane.js";
import { MobileBar, mobileBarShown, useBarStanding } from "./mobile-bar.js";
import { NewWorkspaceOpener, useNewWorkspace } from "./new-workspace.js";
import { OfflineMark } from "./offline-mark.js";
import { AGENT_ROUTE_PAGE, agentPageLoaded } from "./pages-on-demand.js";
import { PersonPageSkeleton } from "./person-frame.js";
import { PhoneAccount } from "./phone-account.js";
import { PhoneHead, phoneBar, type TaskHeadBack } from "./phone-head.js";
import { PLACE_LIST, PLACE_PAGE, PLACE_SPLIT } from "./place-columns.js";
import { ShellMarks, useShellMarks } from "./shell-marks.js";
import { SidePanelToggle, usePanelToggleRoom } from "./side-panel.js";
import { type SidebarCollapse, WINDOW_FRAME } from "./sidebar-collapse.js";
import { homeTaskCardOf } from "./task-card.js";
import { awayBack } from "./task-pane-switcher.js";
import { TasksPagesHeld } from "./tasks-page-held.js";
import { UpdateNeeded, useUpdateNeeded } from "./update-needed.js";
import { WindowTitleBar, WorkspaceColumn } from "./window-frame.js";
import { useWindowTitle } from "./window-title.js";

const PERSON_SURFACES = [SURFACE_KIND.PERSON] as const;

function TasksLoading(): React.JSX.Element {
  return (
    <ReplayUnmask>
      <CollectionPage
        frame={PAGE_FRAME.TOOLBAR}
        label="Tasks"
        toolbar={<Toolbar title="Tasks" titleReplayUnmasked />}
        state={COLLECTION_STATE.LOADING}
        loadingLabel="Loading tasks"
      />
    </ReplayUnmask>
  );
}

function AdminLoading({
  room,
  view,
  onOpen,
  onBack,
}: {
  room: ShellRoom;
  view: AdminView;
  onOpen: (view: AdminView) => void;
  onBack: (view: AdminView) => void;
}): React.JSX.Element {
  return (
    <AdminPlaceFrameProvider value={adminFrame(room, view, onOpen, onBack)}>
      <AdminCollectionPage
        title={ADMIN_TITLE}
        controls={null}
        filters={undefined}
        state={COLLECTION_STATE.LOADING}
        loadingLabel={loadingWords("the dashboard")}
      />
    </AdminPlaceFrameProvider>
  );
}

const TASKS_EXIT_PLACE = "tasks";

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
      command={APP_COMMAND.EXIT_VERSION_HISTORY}
      onBack={onExit}
    />
  );

  return (
    <div className={`desktop-version-history ${PLACE_SPLIT}`}>
      <nav className={`version-log ${PLACE_LIST}`} aria-label="Versions" hidden={hidden.list}>
        <ReplayUnmask>
          {narrow ? (
            <PhoneHead
              place="version-log"
              start={exit}
              title="Version history"
              titleReplayUnmasked
              end={null}
            />
          ) : (
            <>
              <div className="desktop-drag-strip" />
              {exit}
            </>
          )}
        </ReplayUnmask>
      </nav>
      <section className={`version-page ${PLACE_PAGE}`} aria-label="Version" hidden={hidden.item}>
        {narrow ? (
          <PhoneHead
            place="version"
            start={<BackButton label="Versions" place="versions" onBack={onList} />}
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

function AutomationsLoading({ room }: { room: ShellRoom }): React.JSX.Element {
  return (
    <CollectionPage
      frame={PAGE_FRAME.TOOLBAR}
      label="Automations"
      toolbar={
        <AutomationsToolbar>
          <AutomationsActsSkeleton />
        </AutomationsToolbar>
      }
      state={COLLECTION_STATE.LOADING}
      loadingLabel={READING_AUTOMATIONS}
      skeleton={<AutomationListSkeleton narrow={room === SHELL_ROOM.NARROW} />}
    />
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
  place,
  onList,
  hidden,
}: {
  onExit: () => void;
  place: string;
  onList: () => void;
  hidden: HiddenColumns;
}): React.JSX.Element {
  useAppCommand(APP_COMMAND.EXIT_SETTINGS, onExit);
  const narrow = hidden.list || hidden.item;

  return (
    <div className={`desktop-settings ${PLACE_SPLIT}`}>
      <nav
        className={`settings-pages ${PLACE_LIST}`}
        aria-label="Settings pages"
        hidden={hidden.list}
      >
        <ReplayUnmask>
          {narrow ? (
            <PhoneHead
              place="settings-pages"
              start={
                <BackButton
                  label="Back"
                  place={place}
                  command={APP_COMMAND.EXIT_SETTINGS}
                  onBack={onExit}
                />
              }
              title="Settings"
              titleReplayUnmasked
              end={null}
            />
          ) : (
            <div className="desktop-drag-strip" />
          )}
        </ReplayUnmask>
      </nav>
      <section className={`settings-page ${PLACE_PAGE}`} aria-label="Settings" hidden={hidden.item}>
        <SettingsPageSkeleton
          label={loadingWords("Settings")}
          sections={SETTINGS_SKELETON}
          {...(narrow
            ? {
                lead: <BackButton label="Settings" place="settings" onBack={onList} />,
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
    <Tooltip label={label} command={APP_COMMAND.TOGGLE_SIDEBAR}>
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

function SidebarChord({ sidebar }: { sidebar: SidebarCollapse }): null {
  useAppCommand(APP_COMMAND.TOGGLE_SIDEBAR, sidebar.onToggle);

  return null;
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
  _tab: AppPanelTab,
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

  useLayoutEffect(() => {
    const within = area.current;

    if (!behind || within === null) return undefined;
    const catchUp = () => flushSync(() => setPressed(true));

    within.addEventListener("pointerdown", catchUp, true);
    window.addEventListener("keydown", catchUp, true);

    return () => {
      within.removeEventListener("pointerdown", catchUp, true);
      window.removeEventListener("keydown", catchUp, true);
    };
  }, [behind]);

  return (
    <Activity mode={shown ? "visible" : "hidden"}>
      <div ref={area} className="contents">
        {held.current.page}
      </div>
    </Activity>
  );
}

const KEPT_PAGES = 3;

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

function pooledTask(tasks: TasksControl, routed: boolean): string | undefined {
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

function usePressedWhileBehind(
  active: KeptPlace | undefined,
  behind: boolean,
  area: RefObject<HTMLDivElement | null>,
): boolean {
  const [pressed, setPressed] = useState<KeptPlace | undefined>(undefined);

  if (pressed !== undefined && (active === undefined || !samePlace(pressed, active))) {
    setPressed(undefined);
  }

  const kind = active?.kind;
  const id = active?.id;

  useLayoutEffect(() => {
    const within = area.current;

    if (!behind || within === null || kind === undefined || id === undefined) return undefined;
    const catchUp = () => flushSync(() => setPressed({ kind, id }));

    within.addEventListener("pointerdown", catchUp, true);
    window.addEventListener("keydown", catchUp, true);

    return () => {
      within.removeEventListener("pointerdown", catchUp, true);
      window.removeEventListener("keydown", catchUp, true);
    };
  }, [behind, kind, id, area]);

  return active !== undefined && samePlace(pressed, active);
}

function KeptPages(): React.JSX.Element {
  const { tasks, room, looks, away, sidebar, phoneAccount, mentionedAgents, chipCards, shell } =
    useShellPlaces();

  const [kept] = useState(() => new PagesKept());
  kept.readBy(tasks.me);
  const { active, shown, settled } = useKeptPlaces(tasks, kept);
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
              phoneStart={phoneAccount}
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
  readonly phoneAccount: React.JSX.Element | null;
  readonly away: { readonly label: string; readonly onPress: () => void };
  readonly descriptionToggle: boolean;
  readonly taskDrawn: boolean;
  readonly standingIn: boolean;
  readonly inboxKept: boolean;
  readonly tasksPagesHeld: TasksPagesHeld;
  readonly adminAccess: boolean;
  readonly adminPending: boolean;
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

  const bar = useBarStanding(tasks);
  const inboxKept = usePageKept(bar.inbox.open, tasks.workspace?.id, keptStanding);
  const [tasksPagesHeld] = useState(() => new TasksPagesHeld());
  const focusHolder = useSettingsFocusHolder(tab === APP_PANEL_TAB.SETTINGS);
  const keepOverlay = useFloatDismiss({ state: sidebar.overlay, onState: sidebar.onOverlay });
  const { place } = bar;
  const inAutomations = bar.automations !== undefined;
  const coarse = useCoarsePointer();
  useDrawerSwipe({
    enabled: room === SHELL_ROOM.NARROW && coarse && !mobileBarShown(room, tasks, bar),
    open: sidebar.overlay === PANE_FLOAT.OPEN,
    stage: shell,
    drawer: () => shell.current?.querySelector<HTMLElement>(":scope > .desktop-sidebar") ?? null,
    onOpen: () => sidebar.onOverlay(PANE_FLOAT.OPEN),
    onClose: () => sidebar.onOverlay(PANE_FLOAT.CLOSED),
  });
  const setToggleRoom = usePanelToggleRoom();
  const newWorkspace = useNewWorkspace(tasks.placeLeave);
  const founding = !gated && !updateNeeded && newWorkspace.open;
  usePlaceCommands(
    !gated && (updateNeeded || setup === SETUP_GATE.NONE) && !founding,
    tab,
    onTabChange,
    tasks,
    settings,
    history,
  );
  const adminAccess = useAppStateSlice(selectAdminAccess) === true;

  const adminPending = useAppStateSlice(selectAdminAccessPending) ?? true;

  const { region } = tasks;

  const standingIn =
    bar.inbox.open ||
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

  const columnTab = tasks.mainTabs.tab;

  const columnAgent =
    standingIn ||
    tasks.history.open ||
    tasks.sidePanel.fullScreen ||
    columnTab === undefined ||
    isOverviewTab(columnTab) ||
    columnTab.kind !== STRIP_TAB_KIND.AGENT
      ? undefined
      : columnTab.agent;

  const agentShown =
    tab === APP_PANEL_TAB.TASKS ? (tasks.agentView.agentId ?? columnAgent) : undefined;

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

  const { onSignOut } = settings;
  const demo = useAppStateSlice(selectDemoRun) === true;

  const phoneAccount = useMemo(
    () =>
      room === SHELL_ROOM.NARROW && tasks.signedIn ? (
        <PhoneAccount
          tasks={tasks}
          account={account}
          onSettings={demo ? undefined : () => onTabChange(APP_PANEL_TAB.SETTINGS)}
          onSignOut={onSignOut}
        />
      ) : null,
    [room, tasks, account, onTabChange, onSignOut, demo],
  );

  const detailsShown = isOverviewTab(tasks.mainTabs.tab) && !tasks.sidePanel.fullScreen;
  const descriptionToggle = tasks.page === TASKS_PAGE.TASK && !standingIn && !detailsShown;
  const behind = history.canGoBack ? history.steps.back[0] : undefined;
  const awayLabel = awayBack(behind).label;
  const awayPress = history.canGoBack ? history.onBack : tasks.onGoHome;
  const away = useMemo(() => ({ label: awayLabel, onPress: awayPress }), [awayLabel, awayPress]);

  const look = setupLookAsked();

  if (look !== undefined) {
    return (
      <ScrollArea>
        <div className="desktop-onboarding relative">
          <div className="desktop-drag-strip absolute inset-x-0 top-0" />
          <SetupAgentPreview look={look} />
        </div>
      </ScrollArea>
    );
  }

  if (!updateNeeded && setup !== SETUP_GATE.NONE && signedInId !== undefined) {
    return (
      <ScrollArea>
        <div className="desktop-onboarding relative">
          <div className="desktop-drag-strip absolute inset-x-0 top-0" />
          {setup === SETUP_GATE.OWED ? (
            <SetupSteps
              tasks={tasks}
              accountId={signedInId}
              onFinish={() => {
                setFinishedHere(signedInId);
                tasks.placeLeave.arrive(tasks.onGoHome, () => onTabChange(APP_PANEL_TAB.TASKS));
              }}
            />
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
          <ReplayUnmask>
            <SignInGate
              account={account}
              {...(gates.signInWait ? { waiting: gates.signInWait } : undefined)}
              {...(gates.signInFailure ? { failure: gates.signInFailure } : undefined)}
              {...(gates.lastSignIn ? { lastUsed: gates.lastSignIn } : undefined)}
              {...(macAppLink === undefined ? undefined : { macAppLink })}
              onBegin={gates.onBeginSignIn}
              onCancel={gates.onCancelSignIn}
            />
          </ReplayUnmask>
          <div className="title-bar-controls">
            <ReplayUnmask>
              <OfflineMark />
            </ReplayUnmask>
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
          <NewWorkspaceSteps tasks={tasks} onClose={newWorkspace.onClose} />
        </div>
      </ScrollArea>
    );
  }

  const places: ShellPlacesInput = {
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
    watched: lookedAt?.id,
    mentionedAgents,
    chipCards,
    phoneAccount,
    away,
    descriptionToggle,
    taskDrawn,
    standingIn,
    inboxKept,
    tasksPagesHeld,
    adminAccess,
    adminPending,
    setToggleRoom,
    focusHolder,
  };

  return (
    <NewWorkspaceOpener value={newWorkspace.onOpen}>
      <ShellPlacesContext value={places}>
        <CallAgentShown value={agentShown}>
          <Outlet />
        </CallAgentShown>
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
    phoneAccount,
    watched,
  } = places;

  const { account } = settings;
  useFocusHandedBack(focusHolder);
  const bar = useBarStanding(tasks);
  const marks = useShellMarks();
  const shellRef = useMemo(() => joinRefs(shell, marks.ref), [shell, marks.ref]);
  const inboxOpen = bar.inbox.open;
  const boardOpen = bar.place === ROUTED_PLACE.BOARD;

  const panelToggle = descriptionToggle && room !== SHELL_ROOM.NARROW;
  const panelStrip = panelToggle && tasks.sidePanel.open && !tasks.sidePanel.fullScreen;

  const drawerOver = room === SHELL_ROOM.NARROW && sidebar.overlay !== PANE_FLOAT.CLOSED;
  const barShown = mobileBarShown(room, tasks, bar);
  const phoneTasks = barShown && boardOpen;

  const placed = phoneTasks
    ? { ...sidebar, collapsed: false, overlay: PANE_FLOAT.CLOSED }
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
        {sidebar.collapsed ? (
          <ReplayUnmask>
            <OfflineMark />
          </ReplayUnmask>
        ) : null}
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
      data-mobile-bar={String(barShown)}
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
          {room === SHELL_ROOM.NARROW ? <DrawerScrim open={drawerOver} /> : null}
          <main
            className="desktop-main"
            inert={drawerOver || phoneTasks}
            data-inbox-shown={String(inboxOpen)}
          >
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
                <DesktopInbox tasks={tasks} room={room} phoneStart={phoneAccount} />
              </KeptPage>
            ) : null}
          </main>
          {barShown ? <MobileBar tasks={tasks} /> : null}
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
          {room === SHELL_ROOM.NARROW ? (
            <SidebarChord sidebar={sidebar} />
          ) : (
            <WindowTitleBar
              history={history}
              workspace={tasks.workspace}
              me={tasks.me}
              onPointerLeave={leaveShellFrame}
              lead={titleLead}
            />
          )}
          {panelToggle ? (
            <div
              ref={setToggleRoom}
              className="title-bar-controls"
              data-edge="end"
              inert={drawerOver}
            >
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
    <ReplayUnmask>
      <NotFound
        replayUnmasked
        thing={NOT_FOUND_THING.WORKSPACE}
        bar={
          room === SHELL_ROOM.NARROW
            ? phoneBar({ place: UNKNOWN_WORKSPACE_PHONE_PLACE, start: null, end: null })
            : {}
        }
        action={{ label: BACK_TO_HOME, onClick: tasks.onLeaveRouted }}
      />
    </ReplayUnmask>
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

export function HomePlace(): React.JSX.Element {
  const { tasks, room, looks, away } = useShellPlaces();

  if (tasks.boundFor !== undefined) {
    return <DesktopTasks tasks={tasks} looks={looks} room={room} away={phoneAway(room, away)} />;
  }

  return (
    <ChiefOfStaffHomePage tasks={tasks} looks={looks} room={room} away={phoneAway(room, away)} />
  );
}

export function BoardRouteLoading(): React.JSX.Element | null {
  const { tasks, room } = useShellPlaces();
  const bar = useBarStanding(tasks);

  if (mobileBarShown(room, tasks, bar)) return null;

  return <TasksLoading />;
}

export function AutomationsRouteLoading(): React.JSX.Element {
  const { room } = useShellPlaces();

  return <AutomationsLoading room={room} />;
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
  const { tasks, room } = useShellPlaces();
  const admin = useAdminDoor(tasks);
  const view = useAdminView();

  return <AdminLoading room={room} view={view} onOpen={admin.open} onBack={admin.back} />;
}

export function SettingsFrame({
  children,
}: {
  children: (exit: () => void) => React.ReactNode;
}): React.JSX.Element {
  const { tasks, history, room, onTabChange } = useShellPlaces();

  const exitSettings =
    history.away === undefined ? () => onTabChange(APP_PANEL_TAB.TASKS) : history.onLeave;

  const settingsBar = room === SHELL_ROOM.NARROW && tasks.signedIn;

  return (
    <div className="desktop-shell" data-room={room} data-mobile-bar={String(settingsBar)}>
      {children(exitSettings)}
      {settingsBar ? (
        <MobileBar tasks={tasks} leave={() => onTabChange(APP_PANEL_TAB.TASKS)} />
      ) : null}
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
    <SettingsFrame>
      {(exit) => (
        <SettingsLoading
          onExit={exit}
          place={awayPlaceOf(history.away, TASKS_EXIT_PLACE)}
          onList={settingsStep.onList}
          hidden={hiddenColumns(room, settingsStep.listed)}
        />
      )}
    </SettingsFrame>
  );
}
