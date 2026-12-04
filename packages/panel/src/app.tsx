import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { PRODUCT_SURFACE_EVENT } from "@repo/features/analytics";
import { FEEDBACK_KIND, type FeedbackKind } from "@repo/features/feedback";
import {
  type AccountLink,
  LINK_DESTINATION,
  type NumberedAddress,
  type ReadLink,
  readLink,
} from "@repo/features/link-grammar";
import type { ModelProvider } from "@repo/features/models-wire";
import { IDLE_TASKS_VIEW } from "@repo/features/tasks-view";
import { ACT_KIND } from "@repo/host/acts";
import { type AppStateSnapshot, RUN_PROFILE } from "@repo/host/app-state";
import { APP_SETTING_SCHEMA, type Experiment, type HostCapability } from "@repo/settings";
import {
  agentKeyLink,
  SETTINGS_VIEW,
  type SettingsLink,
  type SettingsSubPage,
  type SettingsView,
} from "@repo/settings/settings-views";
import { APP_COMMAND } from "@repo/settings/shortcuts";
import { Announcer, cssCustomProperties, TimeTicks } from "@repo/ui";
import { playCompletionSound } from "@repo/ui/completion-sound";
import { useLinkOpener } from "@repo/ui/held-link";
import { LINK_ROUTE, linkRoute } from "@repo/ui/link-route";
import { changesTab } from "@repo/ui/tab-strip-model";
import { eq, useLiveQuery } from "@tanstack/react-db";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import {
  type ComponentProps,
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { actMutation } from "./act-mutations.js";
import { useAdminRoute } from "./admin/admin-route.js";
import { adminViewOfLink } from "./admin/routing.js";
import { useAgentRoute } from "./agent-route.js";
import { appBridge } from "./app-bridge.js";
import { useAppCommand, useAppKeymap, useMenuCommands, useMenuOffers } from "./app-commands.js";
import { appPlatform } from "./app-platform.js";
import { type SettingsDoors, useSettingsPanel, useShownUpdate } from "./app-settings.js";
import { useAutomationsRoute } from "./automations-route.js";
import { useBillingShown, useOpenTaskBilling } from "./billing.js";
import { StandingCallProvider } from "./call/standing-call.js";
import { useDraftsOwner } from "./composer-drafts.js";
import { ServiceReachedByWindow } from "./connection.js";
import { CommandPalette } from "./desktop/command-palette.js";
import { DesktopShell } from "./desktop/desktop-shell.js";
import { ListedAutomations } from "./desktop/listed-automations.js";
import { SidebarPinnedContext, useSidebarCollapse } from "./desktop/sidebar-collapse.js";
import { TabSwitcher } from "./desktop/tab-switcher.js";
import { useWorkspaceKeys } from "./desktop/workspace-keys.js";
import { useExpiredServerToasts } from "./expired-server-toasts.js";
import { FeedbackDialog } from "./feedback-dialog.js";
import { GitHubConnectProvider } from "./github-connect.js";
import { useHandoff } from "./handoff.js";
import { stepTitle } from "./history-titles.js";
import { useInboxRoute } from "./inbox-route.js";
import { useKeyboardModality } from "./keyboard-modality.js";
import { useLastSignIn } from "./last-sign-in.js";
import { LinkMenu } from "./link-menu.js";
import { useCopyLink } from "./links-at-hand.js";
import { MachineAskCard } from "./machine-ask-card.js";
import { MachineCommandAskDialog } from "./machine-command-ask.js";
import { useMutationCalls } from "./mutation-calls.js";
import { useOfflineRefusedToast } from "./offline-refused-toast.js";
import { OpenFeedbackProvider } from "./open-feedback.js";
import { OpenSettingsProvider } from "./open-settings.js";
import { OpenAiKeyProvider } from "./openai-key.js";
import { PANEL_TAB, type PanelTab } from "./panel-tabs.js";
import { OpenPersonProvider, PreloadPersonProvider } from "./person-door.js";
import { forgetPictures } from "./picture-query.js";
import { useHistoryRows } from "./places/history-rows.js";
import { useLinkDestinationLandings } from "./places/link-landings.js";
import { useLinkReads } from "./places/link-reads.js";
import { useBackToOr, useNarrowBacks } from "./places/narrow-backs.js";
import { usePlaceArrivals, usePlaceBinding } from "./places/place-binding.js";
import { type ShellLeaveAsk, usePlaceLeave } from "./places/place-leave.js";
import { useAdminDoor, useAutomationsDoor, usePersonDoor } from "./places/routed-doors.js";
import { RoutedExitsProvider, useRoutedExits } from "./places/routed-exits.js";
import { ROUTED_PLACE } from "./places/routed-places.js";
import {
  type TaskVisits,
  useHistoryMouseButtons,
  useRoutedStanding,
  useWindowHistory,
} from "./places/window-history.js";
import { forgetAccountReads } from "./query-keys.js";
import { useOpenHostConnect } from "./settings/host-connect-dialog.js";
import { settingsRowsInput, shownSettingsView, shownWorkspace } from "./settings/settings-rows.js";
import { type SettingsRoute, useSettingsRoute } from "./settings-link.js";
import { landOnSettingsRow } from "./settings-search.js";
import { SHELL_ROOM } from "./shell-room.js";
import { useSoundClipLoaded } from "./sound-clip.js";
import { ShellRoomContext, useStageRoom } from "./stage-room.js";
import { useSteadyDoor } from "./steady-door.js";
import { useTaskListCollections } from "./task-list-collections.js";
import { useTaskRoute } from "./task-route.js";
import { MessageRevealProvider } from "./tasks/message-links.js";
import { type RepositoryRemedyDoors, RepositoryRemedyProvider } from "./tasks/repository-remedy.js";
import { openRepositoryOnGitHub } from "./tasks/task-repository-menus.js";
import { loadedTasksFixture, useTasksFixtureLanded } from "./tasks/tasks-fixture-loader.js";
import { ThreadRevealProvider } from "./tasks/thread-reveal.js";
import {
  useDescriptionWordsOwner,
  useDescriptionWordsUnsaved,
} from "./tasks/use-description-editing.js";
import { NewTaskShownContext } from "./tasks/use-new-task.js";
import { ListedPullRequests, OpenLinkProvider } from "./tasks/use-open-link.js";
import { useOpenWorkspaceGitHub } from "./tasks/use-task-relation-writes.js";
import { useTasksTab } from "./tasks/use-tasks-tab.js";
import { useTerminalsOwner } from "./tasks/use-terminal-session.js";
import { WindowAccountContext, windowAccountOf } from "./tasks/window-account.js";
import { ToastHost, useToastsOwner } from "./toast.js";
import { forgetUndo, redoLast, undoLast, useUndoWaits } from "./undo-stack.js";
import { useReadyToast, useUpdatedToast } from "./update-toast.js";
import { useAccountGitHub } from "./use-account-github.js";
import { useActiveBeat } from "./use-active-beat.js";
import {
  appStateQuery,
  selectAccount,
  selectAdminAccess,
  selectAdminAccessPending,
  selectAppSettingsView,
  selectRun,
  selectSessionReplay,
  selectSettingsHeld,
  selectSharesUsageData,
  selectTasks,
  useAppStateSlice,
} from "./use-app-state.js";
import { useSignIn } from "./use-sign-in.js";
import { usePrefetchBundles, useSessionReplay } from "./use-startup-work.js";
import { useVisualViewport } from "./use-visual-viewport.js";
import { useVersionHistoryRoute } from "./version-history-route.js";
import { ViewingAs } from "./viewing-as.js";
import { VoiceCallProvider } from "./voice-call.js";
import { useWindowEscape } from "./window-escape.js";
import { useWindowFullScreen } from "./window-full-screen.js";
import { useWindowZoom } from "./window-zoom.js";
import { useExperimentsIn } from "./workspace-experiments.js";
import { useHomeRoute, useRoutedViews, useUnknownWorkspaceRoute } from "./workspace-routes.js";
import { useWorkspacesRead } from "./workspaces-read.js";

/** No agent ended unseen, as the document reads before main has answered. */
const NO_UNSEEN_AGENTS: readonly string[] = [];

/** A door's landing that does nothing more than its move. */
const NOTHING_MORE = (): void => undefined;

/** No platform capability, as the document reads before main has answered. */
const NO_CAPABILITIES: readonly HostCapability[] = [];

/** The run the Tasks tab reads before main has answered: a plain one, no fixture staged. */
const IDLE_RUN = { fixtureMode: false, profile: RUN_PROFILE.IDLE } as const;

/** Whether this is a fixture run, which the window waits on its synthetic tasks for. */
const selectFixtureMode = (state: AppStateSnapshot): boolean => state.run.fixtureMode === true;

/** The agents main says ended unseen. */
const selectUnseenAgents = (state: AppStateSnapshot): readonly string[] => state.agents.unseen;

/** Whether this window stands in full screen. */
const selectFullScreen = (state: AppStateSnapshot): boolean => state.window.fullScreen;

/** The stored zoom, which the zoom keys step from. */
const selectZoom = (state: AppStateSnapshot) => selectAppSettingsView(state)?.zoom;

/** Tells the shell the ask standing while a page holds unsaved work, or nothing once none does. */
const tellShellUnsavedWork = (ask: ShellLeaveAsk | undefined): void => {
  appPlatform().unsavedWork?.(ask);
};

/**
 * The shell, handed Settings as the document holds it. It is read here
 * rather than by the window, so a setting that moves draws the shell again
 * over the same tasks, whose columns hold (`DesktopSidebar`, `DesktopTasks`),
 * and leaves the window as it was.
 */
function SettingsShell({
  doors,
  ...shell
}: Omit<ComponentProps<typeof DesktopShell>, "settings"> & {
  doors: SettingsDoors;
}): React.JSX.Element | null {
  const settings = useSettingsPanel(doors);

  // Note that there is none only before the first read, which the window draws nothing over.
  if (settings === undefined) return null;

  return <DesktopShell {...shell} settings={settings} />;
}

/** ⌘K, handed the rows its search finds on the shell's terms. */
function SettingsPalette({
  doors,
  ...palette
}: Omit<ComponentProps<typeof CommandPalette>, "settings"> & {
  doors: SettingsDoors;
}): React.JSX.Element {
  const settings = useSettingsPanel(doors);

  // Whether Billing stands for the workspace Settings shows, so the search finds its page and sections as the sidebar lists them.
  const billing = useBillingShown(
    settings?.workspace ? shownWorkspace(settings.workspace) : undefined,
  );

  return (
    <CommandPalette
      {...palette}
      settings={{
        rows: settings === undefined ? undefined : settingsRowsInput({ ...settings, billing }),
        capabilities: settings?.capabilities ?? NO_CAPABILITIES,
        onViewChange: doors.onViewChange,
      }}
    />
  );
}

/**
 * The toast an update arrived with. Note that it reads the update where
 * nothing else is drawn for it, because the update moves with each step of
 * its download.
 */
function UpdatedToast(): null {
  useUpdatedToast(useShownUpdate());

  return null;
}

/** The toast a release downloaded and waiting on its restart is said in, with Restart. */
function ReadyToast(): null {
  useReadyToast();

  return null;
}

/** The toast that says the changes made offline the service refused once it answered again. */
function OfflineRefusedToast(): null {
  useOfflineRefusedToast();

  return null;
}

/** The toasts that say each MCP server whose sign-in expired, until it is reconnected. */
function ExpiredServerToasts(): null {
  useExpiredServerToasts();

  return null;
}

/**
 * What the window says over whatever it shows, none of it handed anything:
 * its toasts and the notices said in them, its live regions, the asks held
 * for an answer, and the link menu. Note that it is held (`memo`), because
 * the window is drawn again on every step between tasks, which none of it
 * reads, and the toast standing is a few dozen parts of its own.
 */
const WindowNotices = memo(function WindowNotices(): React.JSX.Element {
  return (
    <>
      {/* The window's passing notice: the thank-you after a note lands, what came of a change made from a menu, and an update arrived. */}
      <ToastHost />
      {/* The window's one pair of live regions, which the panel's live words are read aloud through. */}
      <Announcer />
      {/* A command an agent asks to run on this Mac, while main holds it for an answer. */}
      <MachineCommandAskDialog />
      {/* An ask another of the developer's machines holds for an agent, over the window whatever it shows. */}
      <MachineAskCard />
      {/* The menu a right-click on any link in the window hangs. */}
      <LinkMenu />
      <UpdatedToast />
      <ReadyToast />
      <OfflineRefusedToast />
      <ExpiredServerToasts />
    </>
  );
});

/**
 * The window, drawn once a fixture run's synthetic tasks have landed. They are
 * imported apart from the bundle every launch parses, and drawn from the first
 * frame so that a capture, and the history entry the window's first place
 * writes, never see the tasks arrive after the rest.
 */
export function App(): React.JSX.Element {
  const fixtureMode = useQuery({ ...appStateQuery, select: selectFixtureMode }).data === true;
  const landed = useTasksFixtureLanded(fixtureMode);
  const account = useAppStateSlice(selectAccount);
  const accountKey = windowAccountOf(account);

  // Note that the account's key is read above the window, because every message box's Dictate reads it, and every terminal and cloud Browser tab is held under it.
  // The window's ticks run here, once, for as long as it stands.
  return (
    <TimeTicks>
      <OpenAiKeyProvider account={accountKey}>
        <WindowAccountContext value={accountKey}>
          {landed ? (
            <RoutedExitsProvider>
              <AppWindow />
            </RoutedExitsProvider>
          ) : null}
        </WindowAccountContext>
      </OpenAiKeyProvider>
    </TimeTicks>
  );
}

/**
 * Says a capture run on the body as well as on the stage, so a hint, a menu,
 * the palette, or a toast drawn at the body's end beside the stage holds
 * still too (base.css). Note that the body says it rather than being asked
 * with `:has()` whether the stage does, because a `:has()` on the body is
 * checked again, by a walk of the whole window, whenever an element is added
 * anywhere in it.
 */
function useCaptureOnBody(capture: boolean): void {
  useLayoutEffect(() => {
    if (!capture) return undefined;
    document.body.setAttribute("data-capture", "true");

    return () => document.body.removeAttribute("data-capture");
  }, [capture]);
}

function AppWindow(): React.JSX.Element {
  const { mutateAsync: updateSetting } = useMutationCalls(actMutation(ACT_KIND.SETTING_UPDATE));
  const { mutateAsync: sendSignOut } = useMutationCalls(actMutation(ACT_KIND.ACCOUNT_SIGN_OUT));

  const { mutateAsync: requestMicrophoneAccess } = useMutationCalls(
    actMutation(ACT_KIND.MICROPHONE_REQUEST),
  );

  // What main holds, each slice read on its own, so the window is drawn again
  // for a slice it draws from and for no other: a setting that moves draws
  // Settings and ⌘K, which read their own (`app-settings.ts`), and leaves the
  // window, and the tasks it holds, as they were.
  const account = useAppStateSlice(selectAccount);
  const run = useQuery({ ...appStateQuery, select: selectRun }).data;
  const planning = useQuery({ ...appStateQuery, select: selectTasks }).data;
  const taskListCollections = useTaskListCollections();

  const unseenAgents =
    useQuery({ ...appStateQuery, select: selectUnseenAgents }).data ?? NO_UNSEEN_AGENTS;

  const settingsHeld = useQuery({ ...appStateQuery, select: selectSettingsHeld }).data === true;
  // A picture, and each read keyed by no account, is read as the account signed in, so the window lets go of every one it read once that account changes, and of every write it would undo, which is its presser's own.
  const accountKey = windowAccountOf(account);
  const queryClient = useQueryClient();
  useEffect(() => {
    void forgetPictures(queryClient);
    void forgetAccountReads(queryClient);
    forgetUndo();
  }, [queryClient, accountKey]);
  // A terminal is its account's: another account signing in detaches the last one's, whose shells run on, and that account finds them again.
  useTerminalsOwner(accountKey);
  // So are the toasts: another account signing in empties the stack.
  useToastsOwner(accountKey);
  // A draft is its account's: the window reads the unsent words of the one signed in alone.
  useDraftsOwner(account?.status === ACCOUNT_STATUS.SIGNED_IN ? account : undefined);
  // So are the description words a task was left with: another account signing in lets go of them.
  useDescriptionWordsOwner();
  // A fixture run's profile may open the window on a page of Settings, or on Admin, at launch (`tasks-fixture.ts`).
  const [launched] = useState(() => loadedTasksFixture()?.fixturePlace(run ?? IDLE_RUN));
  // Settings and Admin are the router's places (`panel-router.tsx`), read from where it stands and moved by navigation;
  // Settings is the tab the window stands on while it stands, the Tasks tab otherwise.
  const settingsRoute = useRef<SettingsRoute | undefined>(undefined);
  const routedHere = useRoutedStanding();
  const tab = routedHere?.place === ROUTED_PLACE.SETTINGS ? PANEL_TAB.SETTINGS : PANEL_TAB.TASKS;
  // Leaves the routed place standing for the place the window's state says, or keeps it standing after all, once the history is read below.
  const routedExits = useRoutedExits();
  /** The note being written to the people who make the app, while its dialog stands. */
  const [feedbackKind, setFeedbackKind] = useState<FeedbackKind>();
  /** The experiment that note is about, where an experiment's row opened it. */
  const [feedbackAbout, setFeedbackAbout] = useState<Experiment>();

  const openFeedbackAbout = useCallback((about: Experiment) => {
    setFeedbackAbout(about);
    setFeedbackKind(FEEDBACK_KIND.FEEDBACK);
  }, []);

  // The editor and markdown-parser prefetches start once the renderer is idle, not beside the first interactions; so does session replay, below.
  usePrefetchBundles();
  // Note that the tab switch asks first while a page holds unsaved work, because Settings takes the window and the page with it.
  // The shell hears the ask too, and whether a description holds words not saved, which no page's ask
  // covers, so its own ways out of the page and the app ask first.
  const placeLeave = usePlaceLeave(tellShellUnsavedWork);
  const descriptionWordsUnsaved = useDescriptionWordsUnsaved();
  useEffect(() => {
    appPlatform().unsavedDescriptionWords?.(descriptionWordsUnsaved);
  }, [descriptionWordsUnsaved]);
  const { arrive } = placeLeave;

  /**
   * Opens Settings at the place a link names (`settings-link.ts`), and once
   * the move lands, counts the tab changed where Settings was not standing,
   * does what `landed` does, and looks for the link's section, so a move kept
   * at a page's leave ask changes nothing.
   */
  const goSettings = useCallback(
    (link: SettingsLink, landed: () => void = NOTHING_MORE) => {
      const route = settingsRoute.current;

      if (route === undefined) return;
      const entering = !route.standing;
      arrive(
        () => route.open(link),
        () => {
          if (entering) {
            appPlatform().recordSurfaceEvent(PRODUCT_SURFACE_EVENT.PANEL_TAB_CHANGE, {
              panel_tab: PANEL_TAB.SETTINGS,
            });
          }

          landed();

          if (link.section !== undefined) landOnSettingsRow(link.section);
        },
      );
    },
    [arrive],
  );

  // The Tasks tab counted as brought forward over a place standing beside its own.
  const countTasksTab = useCallback(() => {
    appPlatform().recordSurfaceEvent(PRODUCT_SURFACE_EVENT.PANEL_TAB_CHANGE, {
      panel_tab: PANEL_TAB.TASKS,
    });
  }, []);

  // Note that Home and the task's own place are the Tasks tab's own places, of no task bound and of the task bound, so neither is a routed place the tab leaves.
  const routedStanding =
    routedHere !== undefined &&
    routedHere.place !== ROUTED_PLACE.HOME &&
    routedHere.place !== ROUTED_PLACE.TASK;

  // Arriving at Settings is arriving at its page list and its first page, Profile; the Tasks tab is the place the window's
  // state says, which a routed place standing is left for by the router's move there, held by its blocker as a routed
  // place's close is (`places/routed-doors.ts`), and counted once it lands. Note that a door pressed with the tab moves
  // first and brings the tab forward once it lands (`desktop-sidebar.tsx`'s `arriveFor`), so the leave is made only where
  // the window still stands where this press found it and the door did not ask for the place standing, which moves
  // nothing (`PlaceLeave.stayed`): a door that moved the window, or kept the place, is where the press goes, and the tab
  // forward there is only counted. Note that `PanelTab` and the counted tab are the same union: both are
  // `APP_PANEL_TAB`'s own set, which `PanelTab` aliases.
  const { history: routerHistory } = useRouter();
  const { stayed } = placeLeave;

  const changeTab = useCallback(
    (next: PanelTab) => {
      if (next === PANEL_TAB.SETTINGS) {
        goSettings({ page: SETTINGS_VIEW.ACCOUNT, listed: true });

        return;
      }

      if (!routedStanding) return;
      const from = routedHere.address;
      const kept = stayed();
      arrive(() => {
        if (!kept && routerHistory.location.href === from) routedExits.leave();
      }, countTasksTab);
    },
    [
      arrive,
      stayed,
      goSettings,
      routedStanding,
      routedHere,
      routerHistory,
      routedExits,
      countTasksTab,
    ],
  );

  /**
   * Opens Settings at the place a link names: the workspace it names, which
   * the Workspace page shows while Settings stays open; its page; and its
   * section, which is looked for once drawn and given up on by itself.
   */
  // Note that the link is one move, so its page, workspace, and section all wait on the ask it makes.
  const openSettings = useCallback((link: SettingsLink) => goSettings(link), [goSettings]);
  // A pairing's link opens Settings › Hosts with its code, for the page to ask over itself.
  const openHostConnect = useOpenHostConnect();

  const openAccountLink = useSteadyDoor(({ place }: AccountLink) => {
    // Note that the code is handed only once the move lands, so a page kept for a draft is not asked over later.
    goSettings({ page: SETTINGS_VIEW.HOSTS }, () => openHostConnect(place.code));
  });

  const openIntegrations = useCallback(
    () => openSettings({ page: SETTINGS_VIEW.INTEGRATIONS }),
    [openSettings],
  );

  const openApiKeys = useCallback(
    (provider: ModelProvider | undefined) => openSettings(agentKeyLink(provider)),
    [openSettings],
  );

  /** True while sign-in stands between the app and anything to watch: the gate is then what the window shows. */
  const accountGated =
    run?.accountRequired === true && account?.status !== ACCOUNT_STATUS.SIGNED_IN;

  const signIn = useSignIn();
  const lastSignIn = useLastSignIn(account, run?.fixtureMode === true);

  // The menu bar's Help item opens the same dialog Settings' buttons do; its head turns the note into a feature suggestion.
  useAppCommand(APP_COMMAND.SEND_FEEDBACK, () => {
    setFeedbackAbout(undefined);
    setFeedbackKind(FEEDBACK_KIND.FEEDBACK);
  });

  // ⌘Z and ⇧⌘Z take back and put back the reader's last row write, offered
  // only while one waits, so a field's typing, or nothing to undo, falls
  // through to the menu bar's Edit items.
  const undo = useUndoWaits();
  useAppCommand(APP_COMMAND.UNDO, undo.undoes ? () => void undoLast() : undefined);
  useAppCommand(APP_COMMAND.REDO, undo.redoes ? () => void redoLast() : undefined);

  // ⌘+, ⌘−, and ⌘0 write the same setting Settings' Zoom pop-up does.
  useWindowZoom(useQuery({ ...appStateQuery, select: selectZoom }).data, (zoom) =>
    updateSetting({ field: APP_SETTING_SCHEMA.zoom.field, value: zoom }),
  );
  // In full screen the sidebar's toggle stands where the hidden traffic lights were.
  useWindowFullScreen(useQuery({ ...appStateQuery, select: selectFullScreen }).data);

  const signOut = useCallback(async () => {
    await sendSignOut();
  }, [sendSignOut]);

  // The room the stage's width gives, on the desktop the window's: whether
  // the panel stands as one pane (`shell-room.ts`), and whether the sidebar
  // folds. Only crossing a line draws the shell again, never a pixel's drag.
  const stage = useStageRoom();
  const room = stage.room;
  // The workspace the sidebar lists, by its address's slug, which Admin opens under; read as it is pressed, since the tasks are built below.
  const listedSlug = useRef<string | undefined>(undefined);
  const adminView = useAdminRoute({ listedSlug: () => listedSlug.current });
  const agentView = useAgentRoute();
  const automationsView = useAutomationsRoute({ narrow: room === SHELL_ROOM.NARROW });
  const versionHistoryView = useVersionHistoryRoute({ narrow: room === SHELL_ROOM.NARROW });
  const unknownWorkspaceView = useUnknownWorkspaceRoute();
  const inboxView = useInboxRoute();
  const homeView = useHomeRoute({ listed: () => listedSlug.current });
  const taskView = useTaskRoute();
  const arrivals = usePlaceArrivals();
  const linkReads = useLinkReads();
  // The history's door for a link's step on a task's own place, made after the tab it is handed to, read as a link opens.
  const visitTask = useRef<TaskVisits["onVisitTask"]>(() => false);
  const openTaskStep = useRef<TaskVisits["onOpenTask"]>(() => false);
  const startStands = useRef<TaskVisits["onStartStands"]>(() => undefined);
  const leaveStart = useRef<TaskVisits["onLeaveStart"]>(() => false);

  const { control: tasks, newTaskShown } = useTasksTab({
    tasks: planning ?? IDLE_TASKS_VIEW,
    run: run ?? IDLE_RUN,
    signedIn: account?.status === ACCOUNT_STATUS.SIGNED_IN,
    account: account?.status === ACCOUNT_STATUS.SIGNED_IN ? account.email : undefined,
    accountId: account?.status === ACCOUNT_STATUS.SIGNED_IN ? account.id : undefined,
    shown: tab === PANEL_TAB.TASKS,
    unseenAgents,
    onOpenSettings: openSettings,
    onOpenIntegrations: openIntegrations,
    onOpenApiKeys: openApiKeys,
    placeLeave,
    room,
    agentView,
    unknownWorkspaceView,
    homeView,
    taskView,
    place: routedHere?.place,
    arrivals,
    linkReads,
    visitTask: (at, step) => visitTask.current(at, step),
    openTask: (at, taskId) => openTaskStep.current(at, taskId),
    startStands: () => startStands.current(),
    leaveStart: () => leaveStart.current(),
  });

  // Note that a workspace an older service named no slug for is named in its address by its id (`workspace-routes.ts`).
  listedSlug.current =
    tasks.workspace === undefined ? undefined : (tasks.workspace.slug ?? tasks.workspace.id);
  // An account leaving, signed out, deleted, or switched, takes the window's place with it, so the
  // next account lands on Home rather than on the Settings page the last one left from. Note that
  // the leave passes the guard, because the unsaved work it would ask about was the account's that left. Note that Home is
  // the router's move from wherever the window stands, a routed place among them, so it is the one move made.
  const placeOwner = useRef(accountKey);
  const { pass: leavePast } = placeLeave;
  const { onGoHome } = tasks;
  useEffect(() => {
    const owner = placeOwner.current;
    placeOwner.current = accountKey;

    if (owner === undefined || owner === accountKey) return;
    leavePast(onGoHome);
  }, [accountKey, leavePast, onGoHome]);
  // Session replay starts once the renderer is idle, where the device shares usage data, filed under the workspace the sidebar lists.
  useSessionReplay(
    run,
    useQuery({ ...appStateQuery, select: selectSessionReplay }).data,
    useQuery({ ...appStateQuery, select: selectSharesUsageData }).data,
    tasks.workspace?.id,
  );

  // Settings as the router stands it: its page, its list, and the workspace its address names, else the sidebar's.
  const settingsPlace = useSettingsRoute({
    workspaces: tasks.workspaces,
    listedId: tasks.workspace?.id,
  });

  settingsRoute.current = settingsPlace;
  // The page Settings shows, which a link to one the platform does not offer leaves on Profile.
  const experiments = useExperimentsIn(settingsPlace.workspaceId);

  const billing = useBillingShown(
    tasks.workspaces.find((each) => each.id === settingsPlace.workspaceId),
  );

  const shownView = shownSettingsView(
    settingsPlace.view,
    run?.capabilities ?? NO_CAPABILITIES,
    experiments,
    billing,
  );

  // A page chosen from outside Settings, as ⌘K chooses one, is a move the router's blocker holds while a page holds unsaved
  // work, as entering Settings is; one turned within Settings leaves no page, so it asks nothing.
  const chooseSettingsView = useSteadyDoor((view: SettingsView, sub?: SettingsSubPage) =>
    goSettings(sub === undefined ? { page: view } : { page: view, sub }),
  );

  // Note that a page of the page's own stands only while its page is the one shown, never over the Profile a fallback shows.
  const shownSub = shownView === settingsPlace.view ? settingsPlace.sub : undefined;

  const backToOr = useBackToOr();

  // A page of the shown page's own opened by its row, a step of its own; and its ‹, the window's Back where its page is the
  // step behind, else its page standing in its step's place, as every ‹ goes (`places/narrow-backs.ts`).
  const chooseSettingsSub = useSteadyDoor((sub: SettingsSubPage | undefined) => {
    if (sub !== undefined) {
      goSettings({ page: shownView, sub });

      return;
    }

    const { pageAddress } = settingsPlace;

    if (pageAddress === undefined) return;
    backToOr({ address: pageAddress }, settingsPlace.up);
  });

  // The links the window can copy now: ⌥⌘C copies the first, and ⌘K offers each (`links-at-hand.ts`).
  const copyLink = useCopyLink(
    tasks,
    settingsPlace.standing
      ? {
          view: shownView,
          sub: shownSub,
          workspace: tasks.workspaces.find((each) => each.id === settingsPlace.workspaceId),
          listed: settingsPlace.listed,
        }
      : undefined,
    !accountGated,
    room,
    adminView.open ? adminView.view : undefined,
    routedHere?.place,
  );

  // What the window shows is handed off to the member's iPhone, as the phone's own screen for it would be (`handoff.ts`).
  // Note that the task list is walked as it stands at the draw, and only where a task is handed off, never copied whole,
  // because the window draws on every press and a copy of every task the list holds took milliseconds of each.
  useHandoff(() => (accountGated ? [] : copyLink.linksAt(false).map(({ link }) => link)), {
    tasks: { [Symbol.iterator]: () => taskListCollections.tasks.values() },
    workspaces: tasks.workspaces,
  });

  // A fixture run's profile opens the window on its place once, as a link to it would; an Automations page once its workspace is listed, whose address it stands under.
  const launchedOnce = useRef(false);
  const listedForLaunch = tasks.workspace !== undefined;
  const openAutomations = useAutomationsDoor(tasks).open;
  const openAdmin = useAdminDoor(tasks).open;
  useEffect(() => {
    if (launchedOnce.current || launched === undefined) return;

    if ("automations" in launched && !listedForLaunch) return;
    launchedOnce.current = true;

    if ("settings" in launched) goSettings(launched.settings);
    else if ("admin" in launched) adminView.onOpen();
    else openAutomations(launched.automations);
  }, [launched, goSettings, adminView, listedForLaunch, openAutomations]);

  // An app link, handed by the system or pressed in the window, opens where its place stands (`@repo/ui/link-route`).
  // A pull request a listed task's lines name opens in its Pull request tab on that task wherever it is pressed (`use-open-link.ts`).
  // Note that only the pull requests of a task the list holds are, joined on the task's id.
  const { data: listedTasks } = useLiveQuery((q) =>
    q
      .from({ listed: taskListCollections.taskPullRequests })
      .join(
        { task: taskListCollections.tasks },
        ({ listed, task }) => eq(listed.taskId, task.id),
        "inner",
      )
      .select(({ listed }) => ({ taskId: listed.taskId, pullRequests: listed.pullRequests })),
  );

  // A pull request a listed task's lines name opens in its Pull request tab on that task, on its conversation.
  const openListedPullRequest = useSteadyDoor((taskId: string, pullRequest: NumberedAddress) =>
    tasks.onShowPanelTab(taskId, changesTab(pullRequest)),
  );

  // An Admin link opens while the account's access is still being read, the
  // place waiting on it, and never for an account that is no admin
  // (`link-route.ts`).
  const adminOn = useQuery({ ...appStateQuery, select: selectAdminAccess }).data === true;

  const adminPending =
    useQuery({ ...appStateQuery, select: selectAdminAccessPending }).data ?? true;

  // The account's workspaces, which a link's slug is read against, are read once some are listed, as every account holds
  // its own workspace, or once their read failed.
  const workspacesUnread = tasks.workspaces.length === 0 && !tasks.listFailed;

  // Note that the door stands across draws, so every part that reads it (`useOpenLink`), each section of the open description among them, holds while the window is drawn again.
  const openAppLink = useSteadyDoor((link: ReadLink) => {
    const route = linkRoute(link, {
      workspaces: tasks.workspaces,
      adminOn: adminOn || adminPending,
    });

    if (route.kind === LINK_ROUTE.NOT_PERMITTED) return;
    const { place } = link;

    if (route.kind === LINK_ROUTE.SETTINGS) {
      openSettings(route.settings);
    } else if (place.kind === LINK_DESTINATION.ADMIN) {
      // Admin is the router's place, which its link opens as a navigation from wherever the window stands.
      openAdmin(adminViewOfLink(place));
    } else {
      // Note that the link's own move leaves the routed place standing, its door going over it, so the window only counts
      // the Tasks tab brought forward once that move lands, where a place other than one standing in the task's place, the
      // Inbox, an agent's page, and a workspace not there, stood.
      const inTaskPlace =
        routedHere?.place === ROUTED_PLACE.INBOX ||
        routedHere?.place === ROUTED_PLACE.AGENT ||
        routedHere?.place === ROUTED_PLACE.UNKNOWN_WORKSPACE;

      tasks.onOpenLink(link, routedStanding && !inTaskPlace ? countTasksTab : undefined);
    }
  });

  // An app link the system handed the app opens once sign-in no longer stands in the way, and
  // the account's workspaces are read, since a link's slug is read against them (every account
  // holds its own workspace, so none read means none read yet).
  const openLink = useLinkOpener(accountGated || workspacesUnread, openAppLink);
  // A link of the account's own names no workspace, so it waits on the sign-in alone.
  const openAccount = useLinkOpener(accountGated, openAccountLink);
  useEffect(
    () =>
      appBridge().onShowLink((link) => ("workspace" in link ? openLink(link) : openAccount(link))),
    [openLink, openAccount],
  );
  // Throwaway: a changelog picture opens on the agent page its profile names.
  useEffect(() => {
    const target = (globalThis as { shotLink?: string }).shotLink;
    if (target === undefined) return;
    const timer = setTimeout(() => {
      const link = readLink(target);
      if (link !== undefined && "workspace" in link) openLink(link);
    }, 2500);

    return () => clearTimeout(timer);
  }, [openLink]);
  // A chime main heard news for plays here, in the one window it was pushed to (`agent-notices.ts`'s `heard`).
  useEffect(() => appBridge().onChime(playCompletionSound), []);
  // The account's own clip is held by the player wherever it plays, the web tab's notices included, as a sound it chose (`sound-clip.ts`).
  useSoundClipLoaded();
  // A link place loaded at its own address, or landed on with no step saved, is read by its route and opened as its link is (`places/link-places.ts`).
  useLinkDestinationLandings(openLink);
  // Where the window has stood, for back and forward, from the moment it
  // knows where it stands: past sign-in, with the account's workspaces read,
  // so a link loaded waits on its own place rather than standing anywhere
  // first.
  const known = run !== undefined && !accountGated && !workspacesUnread;
  const routedViews = useRoutedViews();
  const backs = useNarrowBacks(room === SHELL_ROOM.NARROW);
  // The task list's rows the history names and reaches, read by id, so a delivery moving any other task draws none of it again.
  const historyRows = useHistoryRows();

  const history = useWindowHistory({
    known,
    link: copyLink.placed,
    title: stepTitle(routedHere?.place, tasks, historyRows, routedViews),
    routed: routedHere,
    automations: automationsView,
    versionHistory: versionHistoryView,
    inbox: inboxView,
    room,
    rows: historyRows,
    tasks,
  });

  routedExits.leave = tasks.onLeaveRouted;
  // The narrow rooms' ways back read the history as they are pressed (`places/narrow-backs.ts`).
  routedExits.behind = history.behind;
  // Note that a door asking for the place already standing tells the leave guard its move stays, so a Leave of it keeps the page's ask.
  routedExits.stay = placeLeave.stays;
  visitTask.current = history.onVisitTask;
  openTaskStep.current = history.onOpenTask;
  startStands.current = history.onStartStands;
  leaveStart.current = history.onLeaveStart;
  // The place standing and the task the host binds follow each other, each on the other's edge (`places/place-binding.ts`).
  usePlaceBinding({
    known,
    place: routedHere?.place,
    task: tasks.taskView.taskId,
    page: routedHere?.place === ROUTED_PLACE.TASK ? undefined : routedHere?.address,
    bound: tasks.boundFor,
    onUnbind: tasks.onUnbindTask,
    onSelect: tasks.onArriveTask,
    // Note that the binding's move follows the host, which no page's ask is about, so it passes the guard, as the history's
    // write it was did.
    onToBound: () => placeLeave.pass(tasks.onLeaveRouted),
    onToUnbound: homeView.onOpen,
  });
  // The sidebar folds only where it is drawn: Settings keeps its page list,
  // and the sign-in gate draws no sidebar at all. It folds by the room the
  // stage has, which on the desktop is the window's.
  const sidebar = useSidebarCollapse(run?.fixtureMode === true, stage.compact);

  // Rings and keyboard-only hints follow focus the keyboard actually moved.
  useKeyboardModality();
  // The member's use of the window holds their phone's pushes while they are here.
  useActiveBeat(account?.status === ACCOUNT_STATUS.SIGNED_IN);
  // The stage, its dialogs, and its viewers fit what can be seen of the window,
  // above a phone's keyboard.
  useVisualViewport();

  /**
   * The report that the window has painted, made once, on the first snapshot
   * that carries settings.
   */
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current || !settingsHeld) return;
    opened.current = true;
    appBridge().notifyReady();
  }, [settingsHeld]);

  // Escape closes the nearest thing open, a sign-in waiting on the browser first (`window-escape.ts`).
  useWindowEscape(signIn.signInWait === undefined ? undefined : signIn.cancelSignIn);

  // The window's shortcuts, from the keys and from the menu bar alike.
  useAppKeymap(true);
  useMenuCommands(true);
  useMenuOffers();
  // ⌃1 through ⌃9 switch to the workspaces the workspace menu lists, past the sign-in, on a desktop app.
  useWorkspaceKeys(tasks, !accountGated);
  useHistoryMouseButtons(history, true);

  // The doors the window hands every page are held across draws, each part that reads one holding while it does.
  // Note that the request is the one dictation makes, and answers once macOS has, which is how Allow knows to stop waiting; the answer also arrives as the microphone's status.
  const requestMicrophone = useCallback(
    () =>
      requestMicrophoneAccess().then(
        () => undefined,
        () => undefined,
      ),
    [requestMicrophoneAccess],
  );

  const leftWorkspace = useSteadyDoor((workspaceId: string) => {
    tasks.onLeftWorkspace(workspaceId);
    changeTab(PANEL_TAB.TASKS);
  });

  const workspacesRead = useWorkspacesRead();

  // The Workspace page shows the workspace the sidebar lists, or one a link named.
  const workspace = useMemo(
    () => ({
      workspaces: tasks.workspaces,
      workspaceId: settingsPlace.workspaceId,
      // A leave closes Settings onto the Tasks tab, whose Home the tab turns to.
      onLeft: leftWorkspace,
      // Note that the workspaces are followed apart from the tasks, so a task list that read says nothing of them.
      listFailed: workspacesRead.failed,
      onRetryList: workspacesRead.onRetry,
    }),
    [
      tasks.workspaces,
      settingsPlace.workspaceId,
      leftWorkspace,
      workspacesRead.failed,
      workspacesRead.onRetry,
    ],
  );

  // What Settings and ⌘K answer through; the settings themselves they read where they draw them.
  const settingsDoors = useMemo<SettingsDoors>(
    () => ({
      view: shownView,
      onViewChange: chooseSettingsView,
      sub: shownSub,
      onSubChange: chooseSettingsSub,
      onSignOut: signOut,
      onRequestMicrophone: requestMicrophone,
      workspace,
    }),
    [
      shownView,
      chooseSettingsView,
      shownSub,
      chooseSettingsSub,
      signOut,
      requestMicrophone,
      workspace,
    ],
  );

  const openWorkspaceGitHub = useOpenWorkspaceGitHub(openSettings);
  const openBilling = useOpenTaskBilling(openSettings);

  // A remedy under a refused start or message mends the task's repository through the Tasks tab's doors.
  const repositoryRemedies = useMemo<RepositoryRemedyDoors>(
    () => ({
      openWorkspaceGitHub,
      openGitHub: openRepositoryOnGitHub,
      chooseRepository: tasks.onChangeRepository,
      moveTask: tasks.onMoveTask,
      openBilling,
    }),
    [openWorkspaceGitHub, tasks.onChangeRepository, tasks.onMoveTask, openBilling],
  );

  const gitHubConnect = useAccountGitHub();

  const messageReveal = useMemo(
    () => ({ reveal: tasks.messageReveal, onRevealed: tasks.onMessageRevealed }),
    [tasks.messageReveal, tasks.onMessageRevealed],
  );

  const threadReveal = useMemo(
    () => ({ reveal: tasks.threadReveal, onRevealed: tasks.onThreadRevealed }),
    [tasks.threadReveal, tasks.onThreadRevealed],
  );

  // A person pressed anywhere in the window opens their page on the Plans tab, in the workspace the place named them in.
  // Note that a person's page is the router's place, whose navigation stands it from wherever the window stands, Settings among them.
  const openPerson = useSteadyDoor((userId: string, name?: string, workspaceId?: string) =>
    tasks.onOpenPerson(userId, name, workspaceId),
  );

  const personDoor = usePersonDoor(tasks);

  const preloadPerson = useSteadyDoor((userId: string, workspaceId?: string) =>
    personDoor.preload(userId, workspaceId),
  );

  const gates = useMemo(
    () => ({
      accountRequired: run?.accountRequired === true,
      signInWait: signIn.signInWait,
      signInFailure: signIn.signInFailure,
      lastSignIn,
      onBeginSignIn: signIn.beginSignIn,
      onCancelSignIn: signIn.cancelSignIn,
    }),
    [
      run?.accountRequired,
      signIn.signInWait,
      signIn.signInFailure,
      lastSignIn,
      signIn.beginSignIn,
      signIn.cancelSignIn,
    ],
  );

  // A narrow room's page of Settings is a step after its list, which its way back steps back to (`places/narrow-backs.ts`).
  const settingsBack = useSteadyDoor(() =>
    backs.list(ROUTED_PLACE.SETTINGS, settingsPlace.listAddress, settingsPlace.list),
  );

  const settingsStep = useMemo(
    () => ({ listed: settingsPlace.listed, onList: settingsBack }),
    [settingsPlace.listed, settingsBack],
  );

  // Nothing is drawn over a state the window has not been told, nor over a
  // runtime that could not answer for the settings every row reads.
  // The body says a capture run as the stage does, for what is drawn at the body's end beside the stage (base.css).
  useCaptureOnBody(run?.captureMode === true);

  if (run === undefined || !settingsHeld) return <div />;

  return (
    <OpenSettingsProvider value={openSettings}>
      {/* What of New task moves, read where it is drawn, so a press of New task draws its readers alone. */}
      <NewTaskShownContext value={newTaskShown}>
        {/* The window's one voice call, which outlives switching tabs and tasks. */}
        <VoiceCallProvider>
          <OpenLinkProvider value={openAppLink}>
            <ListedPullRequests tasks={listedTasks} onOpen={openListedPullRequest}>
              <OpenPersonProvider value={openPerson}>
                <PreloadPersonProvider value={preloadPerson}>
                  <OpenFeedbackProvider value={openFeedbackAbout}>
                    <RepositoryRemedyProvider value={repositoryRemedies}>
                      <GitHubConnectProvider value={gitHubConnect}>
                        <ListedAutomations tasks={tasks}>
                          {/* A maintainer's sign-in as the member, said above the stage on the web. */}
                          <ViewingAs />
                          {/* A failure offers no Retry while the app does not reach the service, and a read that failed for it says nothing beside the Offline mark; its reads start again once it does. */}
                          <ServiceReachedByWindow>
                            <div
                              ref={stage.ref}
                              className="app-stage"
                              data-capture={String(run.captureMode)}
                              // The panel is drawn as an ordinary app window's content; desktop.css
                              // lays it out.
                              data-surface="desktop"
                              // The sidebar's width lays out the shell and Settings' page list.
                              style={cssCustomProperties({
                                "--sidebar-width": `${sidebar.width}px`,
                              })}
                            >
                              {/* The window's content. */}
                              <ShellRoomContext value={room}>
                                <div className="desktop-stage">
                                  <MessageRevealProvider value={messageReveal}>
                                    <ThreadRevealProvider value={threadReveal}>
                                      {/* The window's call as its card draws it, docked wherever the window is not on the call's agent. */}
                                      <StandingCallProvider
                                        onShowAgent={tasks.onShowAgent}
                                        onOpenOwnAgent={tasks.agentView.onOpen}
                                      >
                                        <SidebarPinnedContext value={!sidebar.collapsed}>
                                          <SettingsShell
                                            gates={gates}
                                            tab={tab}
                                            onTabChange={changeTab}
                                            tasks={tasks}
                                            history={history}
                                            sidebar={sidebar}
                                            room={room}
                                            settingsStep={settingsStep}
                                            doors={settingsDoors}
                                          />
                                        </SidebarPinnedContext>
                                      </StandingCallProvider>
                                    </ThreadRevealProvider>
                                  </MessageRevealProvider>
                                </div>
                              </ShellRoomContext>
                              {/* A note to the people who make the app, written in a dialog over the
          window. */}
                              <FeedbackDialog
                                kind={feedbackKind}
                                about={feedbackAbout}
                                account={account}
                                onKind={setFeedbackKind}
                                onClose={() => setFeedbackKind(undefined)}
                              />
                              <WindowNotices />
                              {/* The plans, the open plan's agents and files, every command the
          window can run now, and the settings, behind ⌘K, past the sign-in
          alone. */}
                              {/* In the stage's room, which a phone draws as its Search tab's page. */}
                              <ShellRoomContext value={room}>
                                <SettingsPalette
                                  available={!accountGated}
                                  tab={tab}
                                  onTabChange={changeTab}
                                  tasks={tasks}
                                  links={copyLink}
                                  doors={settingsDoors}
                                />
                              </ShellRoomContext>
                              {/* The screens stood on last, Back's steps across every task, behind ⌃Tab, on a desktop app past the sign-in; in the stage's room, which names a phone's places as it stands them. */}
                              <ShellRoomContext value={room}>
                                <TabSwitcher
                                  available={!accountGated}
                                  steps={history}
                                  tasks={tasks}
                                />
                              </ShellRoomContext>
                            </div>
                          </ServiceReachedByWindow>
                        </ListedAutomations>
                      </GitHubConnectProvider>
                    </RepositoryRemedyProvider>
                  </OpenFeedbackProvider>
                </PreloadPersonProvider>
              </OpenPersonProvider>
            </ListedPullRequests>
          </OpenLinkProvider>
        </VoiceCallProvider>
      </NewTaskShownContext>
    </OpenSettingsProvider>
  );
}
