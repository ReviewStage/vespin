import { randomUUID } from "node:crypto";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { APP_LINK_CLAIM, APP_LINK_SCHEME, appLinkClaim } from "@repo/features/app-links";
import { LINK_DESTINATION, type ShownLink } from "@repo/features/link-grammar";
import { PAGE_SCHEME } from "@repo/features/page-frame";
import { NO_TASK_LIST, type TaskListParts } from "@repo/features/tasks-view";
import {
  type SharePick,
  type StandingCall,
  sharePickerOfferSchema,
  VOICE_CALL_PRESS,
  VOICE_CALL_STAGE,
  type VoiceCallPress,
} from "@repo/features/voice-wire";
import {
  type AppStateSnapshot,
  type AppWindowFacts,
  withoutPanelReads,
} from "@repo/host/app-state";
import {
  applyThemePreference,
  NativeTheme,
  WINDOW_MATERIAL,
  windowMaterialFor,
} from "@repo/host/appearance";
import type { AppStateStore, OperatorClient } from "@repo/host/client";
import { PUSH } from "@repo/host/contract";
import type { DesktopService } from "@repo/host/desktop-service";
import { sharePicking, systemPickerAnswers } from "@repo/host/share-picking";
import { APP_SETTING_SCHEMA } from "@repo/settings";
import { devBuildBadge } from "@repo/settings/dev-build";
import type { PermissionCoach } from "@repo/settings/mac-permissions";
import type { NotificationsStatus } from "@repo/settings/settings-controls";
import { APP_COMMAND } from "@repo/settings/shortcuts";
import { Effect, Schema } from "effect";
import {
  app,
  type BrowserWindow,
  type IpcMainEvent,
  type IpcMainInvokeEvent,
  nativeImage,
  nativeTheme,
  powerMonitor,
  type Rectangle,
  screen,
  session,
  type WebContents,
} from "electron";
import type { BuildLabelMenu } from "../app-menu";
import { whenPageGone } from "../ipc/page-gone";
import { appBundlePath, appNotificationSettings } from "../native/app-bundle";
import { permissionGuideHelper } from "../native/permission-guide-helper";
import {
  answerDisplayMedia,
  type CapturedSource,
  listShareSources,
} from "../screen-share/display-media";
import { fixtureShareSources } from "../screen-share/fixture-sources";
import { CallWindow } from "../window/call-window";
import { CallWindowPresence } from "../window/call-window-presence";
import { drawDockIconWithBand } from "../window/dock-icon";
import { introduce, MAIN_WINDOW_FILE, takeFirstLaunch } from "../window/introduction";
import { askForNotifications } from "../window/notice-doors";
import { NotificationPrompt } from "../window/notification-prompt";
import { pageResponse } from "../window/page-protocol";
import { PanelManager } from "../window/panel-manager";
import { PermissionCoachWindow } from "../window/permission-coach-window";
import { PermissionGuideWindow } from "../window/permission-guide-window";
import { reportRendererErrors } from "../window/renderer-errors";
import { followResponsiveness } from "../window/renderer-health";
import { trustedSenderOf } from "../window/trusted-sender";
import { grantWindowPermissions } from "../window/window-permissions";
import { windowPushes } from "../window/window-pushes";
import { PanelWindows, zoomFactorOf, zoomSteer } from "../window/zoom";
import type { DesktopConfig } from "./desktop-config";
import { hostedConnection } from "./hosted-connection";
import { reportUnresponsivePanel } from "./telemetry-service";

const DISPLAY_SETTLE_MS = 100;

const isSharePickerOffer = Schema.is(sharePickerOfferSchema);

const COACH_FLOW = {
  GUIDE: "guide",
  NOTIFICATIONS: "notifications",
} as const;

type CoachFlow = (typeof COACH_FLOW)[keyof typeof COACH_FLOW];

export interface WindowServiceDependencies {
  config: DesktopConfig;
  state: AppStateStore;
  operator: OperatorClient;
  run: <A>(effect: Effect.Effect<A>) => Promise<A>;
  launchStanding: () => boolean;
  notificationsAnswered: (status: NotificationsStatus) => void;
  screenRecording: () => Promise<boolean | undefined>;
  quietLaunch: boolean;
}

export interface WindowService extends DesktopService {
  readonly panels: PanelManager;
  publishAppState: () => void;
  applyAppearance: () => Effect.Effect<void>;
  appStateFor: (sender: WebContents) => AppStateSnapshot;
  taskListFor: (sender: WebContents) => TaskListParts;
  panelReady: () => void;
  showSettings: () => void;
  onPanelFocusChanged: (listener: (focused: boolean) => void) => () => void;
  reporterOf: (sender: WebContents) => string;
  tellVoiceCall: (sender: WebContents, call: StandingCall | null) => void;
  pressVoiceCall: (sender: WebContents, press: VoiceCallPress) => boolean;
  pickShare: (sender: WebContents, pick: SharePick) => boolean;
  readonly permissionGuide: PermissionGuideWindow;
  readonly notificationPrompt: NotificationPrompt;
  trustedSender: (event: IpcMainEvent | IpcMainInvokeEvent) => boolean;
  applyLoginItem: (openAtLogin: boolean) => void;
}

export function createWindowService(dependencies: WindowServiceDependencies): WindowService {
  const {
    config,
    state,
    operator,
    run,
    launchStanding,
    notificationsAnswered,
    screenRecording,
    quietLaunch,
  } = dependencies;

  const { runMode } = config;

  const reporters = new WeakMap<WebContents, string>();

  function reporterOf(sender: WebContents): string {
    const held = reporters.get(sender);

    if (held) return held;
    const minted = randomUUID();
    reporters.set(sender, minted);

    return minted;
  }

  const preloadPath = path.join(config.resourceDirectory, "preload.js");
  const rendererHtmlPath = path.join(config.resourceDirectory, "renderer", "index.html");
  const { scenario } = config.launch;
  const rendererSearch = scenario === undefined ? undefined : new URLSearchParams({ scenario });
  const rendererFileUrl = pathToFileURL(rendererHtmlPath).href;

  const rendererUrl =
    rendererSearch === undefined ? rendererFileUrl : `${rendererFileUrl}?${rendererSearch}`;

  const callHtmlPath = path.join(config.resourceDirectory, "renderer", "call.html");
  const callUrl = pathToFileURL(callHtmlPath).href;

  const material = windowMaterialFor(process.getSystemVersion());

  const panels = new PanelManager({
    runMode,
    material,
    instance: config.instance,
    preloadPath,
    rendererHtmlPath,
    rendererSearch: rendererSearch?.toString(),
    rendererUrl,
    zoomFactor: () => zoomFactorOf(state.snapshot().settings?.stored.zoom),
    placementPath: runMode.takesFocus ? path.join(config.stateRoot, MAIN_WINDOW_FILE) : undefined,
    closing: () => !launchStanding(),
    quietFirstShow: quietLaunch,
    introduce: (panel) =>
      takeFirstLaunch(config, state.snapshot().account.status, quietLaunch)
        ? introduce(panel, config)
        : undefined,
    onAllClosed: () => config.quit(),
    onFullScreenChanged: () => publishAppState(),
    followResponsiveness: (window) => {
      void run(followResponsiveness(window, reportUnresponsivePanel));
    },
    onRendererGone: (reason) => config.report(`Panel renderer gone: ${reason}`),
  });

  const callWindow = new CallWindow({
    runMode,
    preloadPath,
    rendererHtmlPath: callHtmlPath,
    rendererUrl: callUrl,
    placementPath: path.join(config.stateRoot, "call-window.json"),
  });

  const guideHtmlPath = path.join(config.resourceDirectory, "renderer", "permission-guide.html");
  const guideUrl = pathToFileURL(guideHtmlPath).href;
  const guideHelper = permissionGuideHelper();
  const coachHtmlPath = path.join(config.resourceDirectory, "renderer", "permission-coach.html");
  const coachUrl = pathToFileURL(coachHtmlPath).href;

  const permissionCoach = new PermissionCoachWindow({
    runMode,
    preloadPath,
    rendererHtmlPath: coachHtmlPath,
    rendererUrl: coachUrl,
  });

  const coaching = new Map<CoachFlow, { coach: PermissionCoach; over: Rectangle }>();

  function coachedBy(flow: CoachFlow) {
    return (coach: PermissionCoach | null, over: Rectangle | undefined): void => {
      if (coach === null || over === undefined) coaching.delete(flow);
      else coaching.set(flow, { coach, over });

      const shown = coaching.get(COACH_FLOW.NOTIFICATIONS) ?? coaching.get(COACH_FLOW.GUIDE);
      state.update({ permissionCoach: shown?.coach ?? null });

      if (shown === undefined) permissionCoach.hide();
      else permissionCoach.showOver(shown.over);
    };
  }

  const permissionGuide = new PermissionGuideWindow({
    runMode,
    preloadPath,
    rendererHtmlPath: guideHtmlPath,
    rendererUrl: guideUrl,
    helper: guideHelper,
    bundlePath: appBundlePath(),
    appIcon: () =>
      nativeImage.createFromPath(path.join(config.resourceDirectory, "icon", "icon-dark.png")),
    openExternal: config.openExternal,
    onCoach: coachedBy(COACH_FLOW.GUIDE),
  });

  const notificationPrompt = new NotificationPrompt({
    helper: guideHelper,
    onCoach: coachedBy(COACH_FLOW.NOTIFICATIONS),
    onAnswered: notificationsAnswered,
    report: config.report,
    openSettings: () => {
      permissionGuide.paneLeft();
      void config.openExternal(appNotificationSettings());
    },
  });

  const callPresence = new CallWindowPresence(callWindow);
  let callHolder: WebContents | undefined;
  const callPagesFollowed = new WeakSet<WebContents>();

  const liveCall = () => {
    const call = state.snapshot().voiceCall;

    return call?.stage === VOICE_CALL_STAGE.LIVE ? call : undefined;
  };

  const callLiveIn = (page: WebContents) => page === callHolder && liveCall() !== undefined;

  const { fixtureMode } = config.launch;

  const fixtureSources = fixtureMode
    ? fixtureShareSources(path.join(config.resourceDirectory, "renderer", "styles.css"))
    : undefined;

  const systemPicker =
    !fixtureMode && systemPickerAnswers(config.platform, process.getSystemVersion());

  const sharePicks = sharePicking<WebContents, CapturedSource>({
    systemPicker,
    screenRecording: async () =>
      fixtureMode || config.platform !== "darwin" || (await screenRecording()) === true,
    list: () =>
      fixtureSources?.list() ?? listShareSources((windows) => guideHelper.owners(windows)),
    agentName: () => liveCall()?.agentName,
    offer: (page, offer) =>
      isSharePickerOffer(offer) && windowPushes.push(page, PUSH.SHARE_PICKER, offer),
    mintId: randomUUID,
  });

  let stopRendererErrors = (): void => undefined;

  const withNativeTheme = Effect.provideService(NativeTheme, nativeTheme);

  const withPanelWindows = Effect.provideService(PanelWindows, {
    standing: () => panels.windows(),
  });

  const steerZoom = zoomSteer();

  const applyAppearance = (): Effect.Effect<void> =>
    Effect.suspend(() => {
      const stored = state.snapshot().settings?.stored;

      return Effect.andThen(
        applyThemePreference(stored?.theme).pipe(withNativeTheme),
        steerZoom(stored?.zoom).pipe(withPanelWindows),
      );
    });

  function windowFactsFor(sender: WebContents): AppWindowFacts {
    return { fullScreen: panels.fullScreen(sender) };
  }

  function sideWindow(sender: WebContents): boolean {
    return callWindow.owns(sender) || permissionGuide.owns(sender) || permissionCoach.owns(sender);
  }

  function appStateFor(sender: WebContents): AppStateSnapshot {
    const document = { ...state.snapshot(), window: windowFactsFor(sender) };

    return sideWindow(sender) ? withoutPanelReads(document) : document;
  }

  function taskListFor(sender: WebContents): TaskListParts {
    return sideWindow(sender) ? NO_TASK_LIST : state.taskList();
  }

  function publishAppState(): void {
    const taskList = state.taskList();

    for (const sender of panels.senders()) {
      windowPushes.pushState(sender, appStateFor(sender), taskList);
    }

    const sides = [callWindow.current(), permissionGuide.current(), permissionCoach.current()];

    for (const side of sides) {
      if (side !== undefined) {
        windowPushes.pushState(side.webContents, appStateFor(side.webContents), NO_TASK_LIST);
      }
    }
  }

  function tellVoiceCall(sender: WebContents, call: StandingCall | null): void {
    if (call === null && callHolder !== sender) return;
    callHolder = call === null ? undefined : sender;

    if (call !== null && !callPagesFollowed.has(sender)) {
      callPagesFollowed.add(sender);
      whenPageGone(sender, () => {
        callPagesFollowed.delete(sender);
        tellVoiceCall(sender, null);
      });
    }

    state.update({ voiceCall: call });
    callWindow.protect(call?.share !== undefined);

    if (call === null) fixtureSources?.close();

    if (call?.stage !== VOICE_CALL_STAGE.LIVE) sharePicks.end();
    callPresence.callChanged(call !== null);
  }

  function pickShare(sender: WebContents, pick: SharePick): boolean {
    return panels.owns(sender) && sharePicks.pick(sender, pick);
  }

  function pressVoiceCall(sender: WebContents, press: VoiceCallPress): boolean {
    if (!callWindow.owns(sender)) return false;
    const holder = callHolder;
    const call = state.snapshot().voiceCall;

    if (holder === undefined || call === null) return true;

    if (press.press !== VOICE_CALL_PRESS.OPEN) {
      windowPushes.push(holder, PUSH.VOICE_CALL_PRESS, press);

      return true;
    }

    const displayId = panels.displayIdFor(holder);

    if (displayId !== undefined) panels.focusIfExpanded(displayId);
    windowPushes.push(holder, PUSH.SHOW_LINK, {
      workspace: "",
      place:
        call.taskId === null
          ? { kind: LINK_DESTINATION.AGENT, agentId: call.agentId }
          : { kind: LINK_DESTINATION.AGENT, taskId: call.taskId, agentId: call.agentId },
    });

    return true;
  }

  const panelFocused = (_event: Electron.Event, window: BrowserWindow) => {
    if (panels.owns(window.webContents)) callPresence.panelFocused(window.webContents);
  };

  const panelBlurred = (_event: Electron.Event, window: BrowserWindow) => {
    if (panels.owns(window.webContents)) callPresence.panelBlurred(window.webContents);
  };

  function showSettings(): void {
    panels.broadcast(PUSH.MENU_COMMAND, APP_COMMAND.SETTINGS);
  }

  function onPanelFocusChanged(listener: (focused: boolean) => void): () => void {
    const focused = (_event: Electron.Event, window: BrowserWindow) => {
      if (panels.owns(window.webContents)) listener(true);
    };

    const blurred = (_event: Electron.Event, window: BrowserWindow) => {
      if (panels.owns(window.webContents)) listener(false);
    };

    app.on("browser-window-focus", focused);
    app.on("browser-window-blur", blurred);

    return () => {
      app.removeListener("browser-window-focus", focused);
      app.removeListener("browser-window-blur", blurred);
    };
  }

  const pendingWaits = new Set<ReturnType<typeof setTimeout>>();

  function afterDelay(delayMs: number, run: () => void): void {
    if (!launchStanding()) return;

    const wait = setTimeout(() => {
      pendingWaits.delete(wait);

      if (!launchStanding()) return;
      run();
    }, delayMs);

    pendingWaits.add(wait);
  }

  function applyLoginItem(openAtLogin: boolean): void {
    if (config.packaged) app.setLoginItemSettings({ openAtLogin });
  }

  function configurePermissions(): void {
    const ownPanel = (webContents: WebContents) => panels.owns(webContents);
    grantWindowPermissions(session.defaultSession, ownPanel, {
      live: callLiveIn,
      ask: sharePicks.ask,
    });
    answerDisplayMedia(session.defaultSession, {
      systemPicker,
      ownPanel,
      live: callLiveIn,
      picking: sharePicks,
    });
  }

  function handleDisplayChange(): void {
    afterDelay(DISPLAY_SETTLE_MS, () => panels.reconcile());
  }

  const handleSecondInstance = (): void => {
    if (!launchStanding()) return;
    panels.reconcile();
    panels.focusExpanded();
  };

  const openAppLink = (link: ShownLink): void => {
    panels.focusExpanded();
    panels.broadcast(PUSH.SHOW_LINK, link);
  };

  const handleActivate = (): void => {
    panels.focusExpanded();
  };

  const wake = (eventName: "resume" | "unlock-screen" | "user-did-become-active") => () => {
    handleDisplayChange();

    if (eventName === "resume") hostedConnection.reconnect();

    if (eventName === "resume") void run(operator.host.terminalWake());

    if (eventName === "resume") void run(operator.acts.HOSTS_PRESENCE_FOLLOW.retry(undefined));

    if (eventName !== "user-did-become-active") void run(operator.host.tasksResync());
  };

  const wakeHandlers = {
    resume: wake("resume"),
    "unlock-screen": wake("unlock-screen"),
    "user-did-become-active": wake("user-did-become-active"),
  } as const;

  return {
    name: "windows",
    panels,
    publishAppState,
    applyAppearance,
    appStateFor,
    taskListFor,
    panelReady: () => config.appLinks.ready(openAppLink),
    showSettings,
    onPanelFocusChanged,
    reporterOf,
    tellVoiceCall,
    pressVoiceCall,
    pickShare,
    permissionGuide,
    notificationPrompt,
    trustedSender: trustedSenderOf([rendererUrl, callUrl, guideUrl, coachUrl]),
    applyLoginItem,
    start: async () => {
      const badge = config.packaged
        ? undefined
        : devBuildBadge({ instance: config.instance, commit: config.commit });

      const bandDockIcon =
        config.packaged && material === WINDOW_MATERIAL.LIQUID_GLASS
          ? undefined
          : drawDockIconWithBand(path.join(config.resourceDirectory, "icon"), badge, config.report);

      const buildLabelMenu = (shown: boolean): BuildLabelMenu => ({
        shown,
        onShow: (next) => {
          if (badge === undefined) return;
          bandDockIcon?.(next ? badge : undefined);
          config.showMenuBar({ buildLabel: buildLabelMenu(next) });
        },
      });

      const settings = await run(operator.ensureSettings());

      if (!launchStanding()) return;
      await run(applyThemePreference(settings?.stored.theme).pipe(withNativeTheme));
      applyLoginItem(settings?.stored.openAtLogin ?? APP_SETTING_SCHEMA.openAtLogin.default);

      if (runMode.observesProviders) askForNotifications();
      session.defaultSession.protocol.handle(PAGE_SCHEME, (request) =>
        run(pageResponse(request.url, operator.host.tasksPage)),
      );

      if (!config.packaged) stopRendererErrors = reportRendererErrors(config.report);

      if (runMode.takesFocus) config.showMenuBar({ developerTools: true });

      if (badge !== undefined) config.showMenuBar({ buildLabel: buildLabelMenu(true) });
      config.showMenuBar({
        panel: {
          isPanel: (window) => panels.windows().some((panel) => panel === window),
          onReopen: (command) => {
            panels.focusExpanded();

            if (command !== undefined) panels.broadcast(PUSH.MENU_COMMAND, command);
          },
        },
      });
      panels.reconcile();
      configurePermissions();

      const linkClaim = appLinkClaim({
        packaged: config.packaged,
        live: runMode.sendsNetwork,
        claimsLinks: config.flavor.claimsLinks,
      });

      if (linkClaim === APP_LINK_CLAIM.CLAIM) app.setAsDefaultProtocolClient(APP_LINK_SCHEME);

      if (linkClaim === APP_LINK_CLAIM.RELEASE) app.removeAsDefaultProtocolClient(APP_LINK_SCHEME);
      app.on("second-instance", handleSecondInstance);
      app.on("activate", handleActivate);
      app.on("browser-window-focus", panelFocused);
      app.on("browser-window-blur", panelBlurred);
      screen.on("display-added", handleDisplayChange);
      screen.on("display-removed", handleDisplayChange);
      screen.on("display-metrics-changed", handleDisplayChange);
      powerMonitor.on("resume", wakeHandlers.resume);
      powerMonitor.on("unlock-screen", wakeHandlers["unlock-screen"]);
      powerMonitor.on("user-did-become-active", wakeHandlers["user-did-become-active"]);
    },
    stop: async () => {
      config.appLinks.close();
      stopRendererErrors();
      app.removeListener("second-instance", handleSecondInstance);
      app.removeListener("activate", handleActivate);
      app.removeListener("browser-window-focus", panelFocused);
      app.removeListener("browser-window-blur", panelBlurred);
      screen.removeListener("display-added", handleDisplayChange);
      screen.removeListener("display-removed", handleDisplayChange);
      screen.removeListener("display-metrics-changed", handleDisplayChange);
      powerMonitor.removeListener("resume", wakeHandlers.resume);
      powerMonitor.removeListener("unlock-screen", wakeHandlers["unlock-screen"]);
      powerMonitor.removeListener("user-did-become-active", wakeHandlers["user-did-become-active"]);

      for (const wait of pendingWaits) clearTimeout(wait);
      pendingWaits.clear();

      if (session.defaultSession.protocol.isProtocolHandled(PAGE_SCHEME)) {
        session.defaultSession.protocol.unhandle(PAGE_SCHEME);
      }

      sharePicks.end();
      fixtureSources?.close();
      callWindow.closeForGood();
      permissionGuide.close();
      notificationPrompt.end();
      permissionCoach.close();
      guideHelper.stop();
    },
  };
}
