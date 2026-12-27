import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { PRODUCT_SURFACE_EVENT } from "@repo/features/analytics";
import { FEEDBACK_KIND, type FeedbackKind, type FeedbackWorkspace } from "@repo/features/feedback";
import {
  type AccountLink,
  LINK_DESTINATION,
  type NumberedAddress,
  type ReadLink,
} from "@repo/features/link-grammar";
import type { ModelProvider } from "@repo/features/models-wire";
import { IDLE_TASKS_VIEW } from "@repo/features/tasks-view";
import { ACT_KIND } from "@repo/host/acts";
import { type AppStateSnapshot, RUN_PROFILE } from "@repo/host/app-state";
import { APP_SETTING_SCHEMA, type HostCapability } from "@repo/settings";
import {
  agentKeyLink,
  SETTINGS_VIEW,
  type SettingsLink,
  type SettingsSubPage,
  type SettingsView,
} from "@repo/settings/settings-views";
import { APP_COMMAND } from "@repo/settings/shortcuts";
import {
  Announcer,
  cssCustomProperties,
  TimeTicks,
  useKeyboardModality,
  useStrayDropGuard,
} from "@repo/ui";
import { useLinkOpener } from "@repo/ui/held-link";
import { changesTab } from "@repo/ui/tab-strip-model";
import { APP_PANEL_TAB, type AppPanelTab } from "@repo/wire/app-settings";
import { eq, useLiveQuery } from "@tanstack/react-db";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import {
  type ComponentProps,
  memo,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { PreferencesWorkspaceProvider } from "./account-choices.js";
import { actMutation } from "./act-mutations.js";
import { ActorAgentCardProvider } from "./actor-agent-card.js";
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
import { playCompletionSound } from "./completion-sound.js";
import { useDraftsOwner } from "./composer-drafts.js";
import { ServiceReachedByWindow } from "./connection.js";
import { DemoStrip } from "./demo-banner.js";
import { DemoInvite } from "./demo-invite.js";
import { CommandPalette } from "./desktop/command-palette.js";
import { DesktopShell } from "./desktop/desktop-shell.js";
import { ListedAutomations } from "./desktop/listed-automations.js";
import {
  type SidebarCollapse,
  SidebarPinnedContext,
  useSidebarCollapse,
} from "./desktop/sidebar-collapse.js";
import { TabSwitcher } from "./desktop/tab-switcher.js";
import { useWorkspaceKeys } from "./desktop/workspace-keys.js";
import { useExpiredServerToasts } from "./expired-server-toasts.js";
import { useEarlyAccessFeatures } from "./feature-flags.js";
import { FeedbackDialog } from "./feedback-dialog.js";
import { type GitHubConnectControl, GitHubConnectProvider } from "./github-connect.js";
import { useInboxRoute } from "./inbox-route.js";
import { IntegrationStatusesProvider } from "./integration-statuses.js";
import { IosAppBar } from "./ios-app-bar.js";
import { useLastSignIn } from "./last-sign-in.js";
import { LinkMenu } from "./link-menu.js";
import { LINK_ROUTE, linkRoute } from "./link-route.js";
import { MachineAskCard } from "./machine-ask-card.js";
import { MachineCommandAskDialog } from "./machine-command-ask.js";
import { useMutationCalls } from "./mutation-calls.js";
import { useOfflineRefusedToast } from "./offline-refused-toast.js";
import {
  type FeedbackFeature,
  OpenConnectionRequestProvider,
  OpenFeedbackProvider,
} from "./open-feedback.js";
import { OpenSettingsProvider } from "./open-settings.js";
import { OpenAiKeyProvider } from "./openai-key.js";
import { OpenPersonProvider, PreloadPersonProvider } from "./person-door.js";
import { forgetHeldUploads } from "./picture-query.js";
import { useLinkDestinationLandings } from "./places/link-landings.js";
import { useLinkReads } from "./places/link-reads.js";
import { useBackToOr, useNarrowBacks } from "./places/narrow-backs.js";
import { usePlaceArrivals, usePlaceBinding } from "./places/place-binding.js";
import { type PlaceLeave, type ShellLeaveAsk, usePlaceLeave } from "./places/place-leave.js";
import { useAdminDoor, useAutomationsDoor, usePersonDoor } from "./places/routed-doors.js";
import { RoutedExitsProvider, useRoutedExits } from "./places/routed-exits.js";
import { ROUTED_PLACE } from "./places/routed-places.js";
import { forgetScreenSnapshots } from "./places/screen-snapshots.js";
import {
  useFollowedHistory,
  useFollowedLinks,
  WindowFollowers,
} from "./places/window-followers.js";
import { type TaskVisits, useRoutedStanding } from "./places/window-history.js";
import { ProposalEditProvider } from "./proposal-edit.js";
import { forgetAccountReads } from "./query-keys.js";
import { useOpenHostConnect } from "./settings/host-connect-dialog.js";
import { settingsRowsInput, shownSettingsView, shownWorkspace } from "./settings/settings-rows.js";
import { type SettingsRoute, useSettingsRoute } from "./settings-link.js";
import { landOnSettingsRow } from "./settings-search.js";
import { SHELL_ROOM } from "./shell-room.js";
import { useSoundClipLoaded } from "./sound-clip.js";
import { ShellRoomContext, type StageRoom, useStageRoom } from "./stage-room.js";
import { useSteadyDoor } from "./steady-door.js";
import { useSwitchHeldToast } from "./switch-held-toast.js";
import { useTaskListCollections } from "./task-list-collections.js";
import { useTaskRoute } from "./task-route.js";
import { AgentHoverCard } from "./tasks/agent-ref.js";
import { ForwardProvider } from "./tasks/forward-message.js";
import { useHandedDropsOwner } from "./tasks/handed-drops.js";
import { MediaCommentsProvider } from "./tasks/media-comments-context.js";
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
import { useToastsOwner } from "./toast.js";
import { ToastHost } from "./toast-host.js";
import { forgetUndo, redoLast, undoLast, useUndoWaits } from "./undo-stack.js";
import { useReadyToast, useUpdatedToast } from "./update-toast.js";
import { useAccountGitHub } from "./use-account-github.js";
import { useActiveBeat } from "./use-active-beat.js";
import {
  appStateIn,
  selectAccount,
  selectAdminAccess,
  selectAdminAccessPending,
  selectAppSettingsView,
  selectFixtureMode,
  selectRun,
  selectSessionReplay,
  selectSharesUsageData,
  selectTasks,
  useAppStateSlice,
} from "./use-app-state.js";
import { useWindowLooked } from "./use-page-visible.js";
import { useSignIn } from "./use-sign-in.js";
import { usePrefetchBundles, useSessionReplay } from "./use-startup-work.js";
import { useVisualViewport } from "./use-visual-viewport.js";
import { useVersionHistoryRoute } from "./version-history-route.js";
import { ViewingAs } from "./viewing-as.js";
import { VoiceCallProvider } from "./voice-call.js";
import { useWindowEscape } from "./window-escape.js";
import { useWindowFullScreen } from "./window-full-screen.js";
import { useWindowZoom } from "./window-zoom.js";
import { useHomeRoute, useUnknownWorkspaceRoute } from "./workspace-routes.js";
import { useWorkspacesRead, type WorkspacesRead } from "./workspaces-read.js";

const NO_UNSEEN_AGENTS: readonly string[] = [];

const NOTHING_MORE = (): void => undefined;

const NO_CAPABILITIES: readonly HostCapability[] = [];

const IDLE_RUN = { fixtureMode: false, profile: RUN_PROFILE.IDLE } as const;

const selectUnseenAgents = (state: AppStateSnapshot): readonly string[] => state.agents.unseen;

const selectFullScreen = (state: AppStateSnapshot): boolean => state.window.fullScreen;

const selectZoom = (state: AppStateSnapshot) => selectAppSettingsView(state)?.zoom;

const tellShellUnsavedWork = (ask: ShellLeaveAsk | undefined): void => {
  appPlatform().unsavedWork?.(ask);
};

function SettingsShell({
  doors,
  ...shell
}: Omit<ComponentProps<typeof DesktopShell>, "settings" | "history"> & {
  doors: SettingsDoors;
}): React.JSX.Element | null {
  const settings = useSettingsPanel(doors);
  const history = useFollowedHistory();

  if (settings === undefined) return null;

  return <DesktopShell {...shell} history={history} settings={settings} />;
}

function FollowedTabSwitcher(
  props: Omit<ComponentProps<typeof TabSwitcher>, "steps">,
): React.JSX.Element | null {
  return <TabSwitcher {...props} steps={useFollowedHistory()} />;
}

function SettingsPalette({
  doors,
  ...palette
}: Omit<ComponentProps<typeof CommandPalette>, "settings" | "links"> & {
  doors: SettingsDoors;
}): React.JSX.Element {
  const settings = useSettingsPanel(doors);
  const links = useFollowedLinks();
  const { data: features } = useEarlyAccessFeatures();

  const billing = useBillingShown(
    settings?.workspace ? shownWorkspace(settings.workspace) : undefined,
  );

  return (
    <CommandPalette
      {...palette}
      links={links}
      settings={{
        rows:
          settings === undefined
            ? undefined
            : settingsRowsInput({ ...settings, billing, features }),
        capabilities: settings?.capabilities ?? NO_CAPABILITIES,
        onViewChange: doors.onViewChange,
      }}
    />
  );
}

function UpdatedToast(): null {
  useUpdatedToast(useShownUpdate());

  return null;
}

function ReadyToast(): null {
  useReadyToast();

  return null;
}

function OfflineRefusedToast(): null {
  useOfflineRefusedToast();

  return null;
}

function SwitchHeldToast(): null {
  useSwitchHeldToast();

  return null;
}

function ExpiredServerToasts(): null {
  useExpiredServerToasts();

  return null;
}

const WindowNotices = memo(function WindowNotices(): React.JSX.Element {
  return (
    <>
      <ToastHost />
      <Announcer />
      <MachineCommandAskDialog />
      <MachineAskCard />
      <LinkMenu />
      <UpdatedToast />
      <ReadyToast />
      <OfflineRefusedToast />
      <SwitchHeldToast />
      <ExpiredServerToasts />
    </>
  );
});

export function App(): React.JSX.Element {
  const fixtureMode = useAppStateSlice(selectFixtureMode) === true;
  const landed = useTasksFixtureLanded(fixtureMode);
  const account = useAppStateSlice(selectAccount);
  const accountKey = windowAccountOf(account);
  const readerId = account?.status === ACCOUNT_STATUS.SIGNED_IN ? account.id : undefined;

  const mediaComments = useMemo(() => ({ doors: { agents: undefined, me: readerId } }), [readerId]);

  useStrayDropGuard();

  return (
    <TimeTicks>
      <WindowAccountContext value={accountKey}>
        <MediaCommentsProvider value={mediaComments}>
          <ActorAgentCardProvider value={AgentHoverCard}>
            {landed ? (
              <RoutedExitsProvider>
                <IntegrationStatusesProvider>
                  <AppWindow />
                </IntegrationStatusesProvider>
              </RoutedExitsProvider>
            ) : null}
          </ActorAgentCardProvider>
        </MediaCommentsProvider>
      </WindowAccountContext>
    </TimeTicks>
  );
}

function useCaptureOnBody(capture: boolean): void {
  useLayoutEffect(() => {
    if (!capture) return undefined;
    document.body.setAttribute("data-capture", "true");

    return () => document.body.removeAttribute("data-capture");
  }, [capture]);
}

interface DrawnTaskInput {
  account: AppStateSnapshot["account"] | undefined;
  run: AppStateSnapshot["run"] | undefined;
  planning: AppStateSnapshot["tasks"] | undefined;
  unseenAgents: readonly string[];
  accountKey: ReturnType<typeof windowAccountOf>;
  settingsRoute: RefObject<SettingsRoute | undefined>;
  feedbackKind: FeedbackKind | undefined;
  feedbackAbout: FeedbackFeature | undefined;
  feedbackWorkspace: FeedbackWorkspace | undefined;
  setFeedbackKind: ComponentProps<typeof FeedbackDialog>["onKind"];
  closeFeedback: () => void;
  openFeedbackAbout: (about: FeedbackFeature) => void;
  openConnectionRequest: (workspace: FeedbackWorkspace | undefined) => void;
  placeLeave: PlaceLeave;
  goSettings: (link: SettingsLink, landed?: () => void) => void;
  countTasksTab: () => void;
  openSettings: (link: SettingsLink) => void;
  openAccountLink: (link: AccountLink) => void;
  openIntegrations: () => void;
  openApiKeys: (provider: ModelProvider | undefined) => void;
  accountGated: boolean;
  signOut: SettingsDoors["onSignOut"];
  stage: StageRoom;
  listedTasks: ComponentProps<typeof ListedPullRequests>["tasks"];
  adminOn: boolean;
  adminPending: boolean;
  sidebar: SidebarCollapse;
  requestMicrophone: SettingsDoors["onRequestMicrophone"];
  workspacesRead: WorkspacesRead;
  openWorkspaceGitHub: RepositoryRemedyDoors["openWorkspaceGitHub"];
  openBilling: RepositoryRemedyDoors["openBilling"];
  gitHubConnect: GitHubConnectControl;
  gates: ComponentProps<typeof DesktopShell>["gates"];
}

function DrawnTask({
  account,
  run,
  planning,
  unseenAgents,
  accountKey,
  settingsRoute,
  feedbackKind,
  feedbackAbout,
  feedbackWorkspace,
  setFeedbackKind,
  closeFeedback,
  openFeedbackAbout,
  openConnectionRequest,
  placeLeave,
  goSettings,
  countTasksTab,
  openSettings,
  openAccountLink,
  openIntegrations,
  openApiKeys,
  accountGated,
  signOut,
  stage,
  listedTasks,
  adminOn,
  adminPending,
  sidebar,
  requestMicrophone,
  workspacesRead,
  openWorkspaceGitHub,
  openBilling,
  gitHubConnect,
  gates,
}: DrawnTaskInput): React.JSX.Element {
  const [launched] = useState(() => loadedTasksFixture()?.fixturePlace(run ?? IDLE_RUN));
  const routedHere = useRoutedStanding();

  const tab =
    routedHere?.place === ROUTED_PLACE.SETTINGS ? APP_PANEL_TAB.SETTINGS : APP_PANEL_TAB.TASKS;

  const routedExits = useRoutedExits();
  const { arrive } = placeLeave;

  const routedStanding =
    routedHere !== undefined &&
    routedHere.place !== ROUTED_PLACE.HOME &&
    routedHere.place !== ROUTED_PLACE.TASK;

  const { history: routerHistory } = useRouter();
  const { stayed } = placeLeave;

  const changeTab = useSteadyDoor((next: AppPanelTab) => {
    if (next === APP_PANEL_TAB.SETTINGS) {
      goSettings({ page: SETTINGS_VIEW.ACCOUNT, listed: true });

      return;
    }

    if (!routedStanding) return;
    const from = routedHere.address;
    const kept = stayed();
    arrive(() => {
      if (!kept && routerHistory.location.href === from) routedExits.leave();
    }, countTasksTab);
  });

  const room = stage.room;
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
  const visitTask = useRef<TaskVisits["onVisitTask"]>(() => false);
  const openTaskStep = useRef<TaskVisits["onOpenTask"]>(() => false);
  const landIn = useRef<TaskVisits["onLandIn"]>(() => false);

  const { control: tasks, newTaskShown } = useTasksTab({
    tasks: planning ?? IDLE_TASKS_VIEW,
    run: run ?? IDLE_RUN,
    signedIn: account?.status === ACCOUNT_STATUS.SIGNED_IN,
    account: account?.status === ACCOUNT_STATUS.SIGNED_IN ? account.email : undefined,
    accountId: account?.status === ACCOUNT_STATUS.SIGNED_IN ? account.id : undefined,
    shown: tab === APP_PANEL_TAB.TASKS,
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
    landIn: (workspaceId) => landIn.current(workspaceId),
  });

  listedSlug.current =
    tasks.workspace === undefined ? undefined : (tasks.workspace.slug ?? tasks.workspace.id);
  const placeOwner = useRef(accountKey);
  const { pass: leavePast } = placeLeave;
  const { onGoHome } = tasks;
  useEffect(() => {
    const owner = placeOwner.current;
    placeOwner.current = accountKey;

    if (owner === undefined || owner === accountKey) return;
    leavePast(onGoHome);
  }, [accountKey, leavePast, onGoHome]);
  useSessionReplay(
    run,
    useAppStateSlice(selectSessionReplay),
    useAppStateSlice(selectSharesUsageData),
    tasks.workspace?.id,
  );

  const settingsPlace = useSettingsRoute({
    workspaces: tasks.workspaces,
    listedId: tasks.workspace?.id,
    narrow: room === SHELL_ROOM.NARROW,
  });

  settingsRoute.current = settingsPlace;
  const shownWorkspaceId = settingsPlace.workspaceId;

  const tellsShownFor =
    run?.fixtureMode === true || account?.status !== ACCOUNT_STATUS.SIGNED_IN
      ? undefined
      : account.email;

  const { mutate: tellWorkspaceShown } = useMutationCalls(
    actMutation(ACT_KIND.SETTINGS_WORKSPACE_SHOW),
  );

  const windowLooked = useWindowLooked();
  const toldShown = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (tellsShownFor === undefined || shownWorkspaceId === undefined) return;

    if (!windowLooked && toldShown.current === tellsShownFor) return;
    toldShown.current = tellsShownFor;
    tellWorkspaceShown({ workspaceId: shownWorkspaceId });
  }, [windowLooked, tellsShownFor, shownWorkspaceId, tellWorkspaceShown]);

  const billing = useBillingShown(
    tasks.workspaces.find((each) => each.id === settingsPlace.workspaceId),
  );

  const shownView = shownSettingsView(
    settingsPlace.view,
    run?.capabilities ?? NO_CAPABILITIES,
    billing,
  );

  const chooseSettingsView = useSteadyDoor((view: SettingsView, sub?: SettingsSubPage) =>
    goSettings(sub === undefined ? { page: view } : { page: view, sub }),
  );

  const shownSub = shownView === settingsPlace.view ? settingsPlace.sub : undefined;

  const backToOr = useBackToOr();

  const chooseSettingsSub = useSteadyDoor((sub: SettingsSubPage | undefined) => {
    if (sub !== undefined) {
      goSettings({ page: shownView, sub });

      return;
    }

    const { pageAddress } = settingsPlace;

    if (pageAddress === undefined) return;
    backToOr({ address: pageAddress }, settingsPlace.up);
  });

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

  const openListedPullRequest = useSteadyDoor((taskId: string, pullRequest: NumberedAddress) =>
    tasks.onShowPanelTab(taskId, changesTab(pullRequest)),
  );

  const workspacesUnread = tasks.workspaces.length === 0 && !tasks.listFailed;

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
      openAdmin(adminViewOfLink(place));
    } else {
      const entersTasks = routedStanding && !routedHere.place.inTaskPlace;

      tasks.onOpenLink(link, entersTasks ? countTasksTab : undefined);
    }
  });

  const openLink = useLinkOpener(accountGated || workspacesUnread, openAppLink);
  const openAccount = useLinkOpener(accountGated, openAccountLink);
  useEffect(
    () =>
      appBridge().onShowLink((link) => ("workspace" in link ? openLink(link) : openAccount(link))),
    [openLink, openAccount],
  );
  useLinkDestinationLandings(openLink);
  const known = run !== undefined && !accountGated && !workspacesUnread;
  const backs = useNarrowBacks(room === SHELL_ROOM.NARROW);
  routedExits.leave = tasks.onLeaveRouted;
  routedExits.stay = placeLeave.stays;
  usePlaceBinding({
    known,
    place: routedHere?.place,
    task: tasks.taskView.taskId,
    page: routedHere?.place === ROUTED_PLACE.TASK ? undefined : routedHere?.address,
    bound: tasks.boundFor,
    onUnbind: tasks.onUnbindTask,
    onSelect: tasks.onArriveTask,
    onToBound: () => placeLeave.pass(tasks.onLeaveRouted),
    onToUnbound: homeView.onOpen,
  });

  useWorkspaceKeys(tasks, !accountGated);

  const leftWorkspace = useSteadyDoor((workspaceId: string) => {
    tasks.onLeftWorkspace(workspaceId);
    changeTab(APP_PANEL_TAB.TASKS);
  });

  const workspace = useMemo(
    () => ({
      workspaces: tasks.workspaces,
      workspaceId: settingsPlace.workspaceId,
      onLeft: leftWorkspace,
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

  const repositoryRemedies = useMemo<RepositoryRemedyDoors>(
    () => ({
      openWorkspaceGitHub,
      openGitHub: openRepositoryOnGitHub,
      moveTask: tasks.onMoveTask,
      openBilling,
    }),
    [openWorkspaceGitHub, tasks.onMoveTask, openBilling],
  );

  const messageReveal = useMemo(
    () => ({ reveal: tasks.messageReveal, onRevealed: tasks.onMessageRevealed }),
    [tasks.messageReveal, tasks.onMessageRevealed],
  );

  const threadReveal = useMemo(
    () => ({ reveal: tasks.threadReveal, onRevealed: tasks.onThreadRevealed }),
    [tasks.threadReveal, tasks.onThreadRevealed],
  );

  const openPerson = useSteadyDoor((userId: string, name?: string, workspaceId?: string) =>
    tasks.onOpenPerson(userId, name, workspaceId),
  );

  const personDoor = usePersonDoor(tasks);

  const preloadPerson = useSteadyDoor((userId: string, workspaceId?: string) =>
    personDoor.preload(userId, workspaceId),
  );

  const settingsBack = useSteadyDoor(() =>
    backs.list(ROUTED_PLACE.SETTINGS, settingsPlace.listAddress, settingsPlace.list),
  );

  const settingsStep = useMemo(
    () => ({ listed: settingsPlace.listed, onList: settingsBack }),
    [settingsPlace.listed, settingsBack],
  );

  const follow = (tree: React.JSX.Element) => (
    <WindowFollowers
      known={known}
      gated={accountGated}
      tasks={tasks}
      room={room}
      routed={routedHere}
      settings={
        settingsPlace.standing
          ? {
              view: shownView,
              sub: shownSub,
              workspace: tasks.workspaces.find((each) => each.id === settingsPlace.workspaceId),
              listed: settingsPlace.listed,
            }
          : undefined
      }
      admin={adminView.open ? adminView.view : undefined}
      automations={automationsView}
      versionHistory={versionHistoryView}
      inbox={inboxView}
      exits={routedExits}
      visits={{ visitTask, openTask: openTaskStep, landIn }}
    >
      {tree}
    </WindowFollowers>
  );

  if (run === undefined) return follow(<div />);

  return follow(
    <OpenSettingsProvider value={openSettings}>
      <PreferencesWorkspaceProvider value={shownWorkspaceId}>
        <OpenAiKeyProvider account={accountKey}>
          <NewTaskShownContext value={newTaskShown}>
            <VoiceCallProvider>
              <OpenLinkProvider value={openAppLink}>
                <ListedPullRequests tasks={listedTasks} onOpen={openListedPullRequest}>
                  <OpenPersonProvider value={openPerson}>
                    <PreloadPersonProvider value={preloadPerson}>
                      <OpenFeedbackProvider value={openFeedbackAbout}>
                        <OpenConnectionRequestProvider value={openConnectionRequest}>
                          <RepositoryRemedyProvider value={repositoryRemedies}>
                            <GitHubConnectProvider value={gitHubConnect}>
                              <ListedAutomations tasks={tasks}>
                                <ProposalEditProvider
                                  tasks={tasks}
                                  openAutomations={openAutomations}
                                >
                                  <ViewingAs />
                                  <DemoStrip />
                                  <DemoInvite />
                                  <IosAppBar />
                                  <ServiceReachedByWindow>
                                    <div
                                      ref={stage.ref}
                                      className="app-stage"
                                      data-capture={String(run.captureMode)}
                                      data-surface="desktop"
                                      style={cssCustomProperties({
                                        "--sidebar-width": `${sidebar.width}px`,
                                      })}
                                    >
                                      <ShellRoomContext value={room}>
                                        <div className="desktop-stage">
                                          <MessageRevealProvider value={messageReveal}>
                                            <ThreadRevealProvider value={threadReveal}>
                                              <StandingCallProvider
                                                onShowAgent={tasks.onShowAgent}
                                                onOpenOwnAgent={tasks.agentView.onOpen}
                                              >
                                                <SidebarPinnedContext value={!sidebar.collapsed}>
                                                  <ForwardProvider readerId={tasks.me}>
                                                    <SettingsShell
                                                      gates={gates}
                                                      tab={tab}
                                                      onTabChange={changeTab}
                                                      tasks={tasks}
                                                      sidebar={sidebar}
                                                      room={room}
                                                      settingsStep={settingsStep}
                                                      doors={settingsDoors}
                                                    />
                                                  </ForwardProvider>
                                                </SidebarPinnedContext>
                                              </StandingCallProvider>
                                            </ThreadRevealProvider>
                                          </MessageRevealProvider>
                                        </div>
                                      </ShellRoomContext>
                                      <FeedbackDialog
                                        kind={feedbackKind}
                                        about={feedbackAbout}
                                        workspace={feedbackWorkspace}
                                        account={account}
                                        onKind={setFeedbackKind}
                                        onClose={closeFeedback}
                                      />
                                      <WindowNotices />
                                      <ShellRoomContext value={room}>
                                        <SettingsPalette
                                          available={!accountGated}
                                          tab={tab}
                                          onTabChange={changeTab}
                                          tasks={tasks}
                                          doors={settingsDoors}
                                        />
                                      </ShellRoomContext>
                                      <ShellRoomContext value={room}>
                                        <FollowedTabSwitcher
                                          available={!accountGated}
                                          tasks={tasks}
                                        />
                                      </ShellRoomContext>
                                    </div>
                                  </ServiceReachedByWindow>
                                </ProposalEditProvider>
                              </ListedAutomations>
                            </GitHubConnectProvider>
                          </RepositoryRemedyProvider>
                        </OpenConnectionRequestProvider>
                      </OpenFeedbackProvider>
                    </PreloadPersonProvider>
                  </OpenPersonProvider>
                </ListedPullRequests>
              </OpenLinkProvider>
            </VoiceCallProvider>
          </NewTaskShownContext>
        </OpenAiKeyProvider>
      </PreferencesWorkspaceProvider>
    </OpenSettingsProvider>,
  );
}

function AppWindow(): React.JSX.Element {
  const { mutateAsync: updateSetting } = useMutationCalls(actMutation(ACT_KIND.SETTING_UPDATE));
  const { mutateAsync: sendSignOut } = useMutationCalls(actMutation(ACT_KIND.ACCOUNT_SIGN_OUT));

  const { mutateAsync: requestMicrophoneAccess } = useMutationCalls(
    actMutation(ACT_KIND.MICROPHONE_REQUEST),
  );

  const account = useAppStateSlice(selectAccount);
  const run = useAppStateSlice(selectRun);
  const planning = useAppStateSlice(selectTasks);
  const taskListCollections = useTaskListCollections();

  const unseenAgents = useAppStateSlice(selectUnseenAgents) ?? NO_UNSEEN_AGENTS;

  const accountKey = windowAccountOf(account);
  const queryClient = useQueryClient();
  useEffect(() => {
    forgetHeldUploads();
    void forgetAccountReads(queryClient);
    forgetUndo();
    forgetScreenSnapshots();
  }, [queryClient, accountKey]);
  useTerminalsOwner(accountKey);
  useHandedDropsOwner(accountKey);
  useToastsOwner(accountKey);
  useDraftsOwner(account?.status === ACCOUNT_STATUS.SIGNED_IN ? account : undefined);
  const fixtureMode = run?.fixtureMode === true;
  useEffect(() => {
    if (!fixtureMode || accountKey === undefined) return;

    void import("./tasks/fixture-drafts.js").then(({ keepFixtureDrafts }) => {
      const state = appStateIn(queryClient);

      if (state !== undefined) keepFixtureDrafts(state);
    });
  }, [queryClient, fixtureMode, accountKey]);
  useDescriptionWordsOwner();
  const settingsRoute = useRef<SettingsRoute | undefined>(undefined);
  const [feedbackKind, setFeedbackKind] = useState<FeedbackKind>();
  const [feedbackAbout, setFeedbackAbout] = useState<FeedbackFeature>();
  const [feedbackWorkspace, setFeedbackWorkspace] = useState<FeedbackWorkspace>();

  const closeFeedback = useCallback(() => setFeedbackKind(undefined), []);

  const openFeedbackAbout = useCallback((about: FeedbackFeature) => {
    setFeedbackAbout(about);
    setFeedbackKind(FEEDBACK_KIND.FEEDBACK);
  }, []);

  const openConnectionRequest = useCallback((workspace: FeedbackWorkspace | undefined) => {
    setFeedbackAbout(undefined);
    setFeedbackWorkspace(workspace);
    setFeedbackKind(FEEDBACK_KIND.CONNECTION);
  }, []);

  usePrefetchBundles();
  const placeLeave = usePlaceLeave(tellShellUnsavedWork);
  const descriptionWordsUnsaved = useDescriptionWordsUnsaved();
  useEffect(() => {
    appPlatform().unsavedDescriptionWords?.(descriptionWordsUnsaved);
  }, [descriptionWordsUnsaved]);
  const { arrive } = placeLeave;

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
              panel_tab: APP_PANEL_TAB.SETTINGS,
            });
          }

          landed();

          if (link.section !== undefined) landOnSettingsRow(link.section);
        },
      );
    },
    [arrive],
  );

  const countTasksTab = useCallback(() => {
    appPlatform().recordSurfaceEvent(PRODUCT_SURFACE_EVENT.PANEL_TAB_CHANGE, {
      panel_tab: APP_PANEL_TAB.TASKS,
    });
  }, []);

  const openSettings = useCallback((link: SettingsLink) => goSettings(link), [goSettings]);
  const openHostConnect = useOpenHostConnect();

  const openAccountLink = useSteadyDoor(({ place }: AccountLink) => {
    goSettings({ page: SETTINGS_VIEW.HOSTS }, () => openHostConnect(place.code));
  });

  const openIntegrations = useCallback(
    () => openSettings({ page: SETTINGS_VIEW.CONNECTED_ACCOUNTS }),
    [openSettings],
  );

  const openApiKeys = useCallback(
    (provider: ModelProvider | undefined) => openSettings(agentKeyLink(provider)),
    [openSettings],
  );

  const accountGated =
    run?.accountRequired === true && account?.status !== ACCOUNT_STATUS.SIGNED_IN;

  const signIn = useSignIn();
  const lastSignIn = useLastSignIn(account, run?.fixtureMode === true);

  useAppCommand(APP_COMMAND.SEND_FEEDBACK, () => {
    setFeedbackAbout(undefined);
    setFeedbackKind(FEEDBACK_KIND.FEEDBACK);
  });

  const undo = useUndoWaits();
  useAppCommand(APP_COMMAND.UNDO, undo.undoes ? () => void undoLast() : undefined);
  useAppCommand(APP_COMMAND.REDO, undo.redoes ? () => void redoLast() : undefined);

  useWindowZoom(useAppStateSlice(selectZoom), (zoom) =>
    updateSetting({ field: APP_SETTING_SCHEMA.zoom.field, value: zoom }),
  );
  useWindowFullScreen(useAppStateSlice(selectFullScreen));

  const signOut = useCallback(async () => {
    await sendSignOut();
  }, [sendSignOut]);

  const stage = useStageRoom();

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

  const adminOn = useAppStateSlice(selectAdminAccess) === true;

  const adminPending = useAppStateSlice(selectAdminAccessPending) ?? true;
  useEffect(() => appBridge().onChime(playCompletionSound), []);
  useSoundClipLoaded();
  const sidebar = useSidebarCollapse(run?.fixtureMode === true, stage.compact);

  useKeyboardModality();
  useActiveBeat(account?.status === ACCOUNT_STATUS.SIGNED_IN);
  useVisualViewport();

  const drawn = run !== undefined;
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current || !drawn) return;
    opened.current = true;
    appBridge().notifyReady();
  }, [drawn]);

  useWindowEscape(signIn.signInWait === undefined ? undefined : signIn.cancelSignIn);

  useAppKeymap(true);
  useMenuCommands(true);
  useMenuOffers();

  const requestMicrophone = useCallback(
    () =>
      requestMicrophoneAccess().then(
        () => undefined,
        () => undefined,
      ),
    [requestMicrophoneAccess],
  );

  const workspacesRead = useWorkspacesRead();

  const openWorkspaceGitHub = useOpenWorkspaceGitHub(openSettings);
  const openBilling = useOpenTaskBilling(openSettings);

  const gitHubConnect = useAccountGitHub();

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

  useCaptureOnBody(run?.captureMode === true);

  return (
    <DrawnTask
      account={account}
      run={run}
      planning={planning}
      unseenAgents={unseenAgents}
      accountKey={accountKey}
      settingsRoute={settingsRoute}
      feedbackKind={feedbackKind}
      feedbackAbout={feedbackAbout}
      feedbackWorkspace={feedbackWorkspace}
      setFeedbackKind={setFeedbackKind}
      closeFeedback={closeFeedback}
      openFeedbackAbout={openFeedbackAbout}
      openConnectionRequest={openConnectionRequest}
      placeLeave={placeLeave}
      goSettings={goSettings}
      countTasksTab={countTasksTab}
      openSettings={openSettings}
      openAccountLink={openAccountLink}
      openIntegrations={openIntegrations}
      openApiKeys={openApiKeys}
      accountGated={accountGated}
      signOut={signOut}
      stage={stage}
      listedTasks={listedTasks}
      adminOn={adminOn}
      adminPending={adminPending}
      sidebar={sidebar}
      requestMicrophone={requestMicrophone}
      workspacesRead={workspacesRead}
      openWorkspaceGitHub={openWorkspaceGitHub}
      openBilling={openBilling}
      gitHubConnect={gitHubConnect}
      gates={gates}
    />
  );
}
