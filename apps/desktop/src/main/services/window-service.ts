import { randomUUID } from "node:crypto";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { RecordProductEvent } from "@repo/features/analytics";
import { APP_LINK_CLAIM, APP_LINK_SCHEME, appLinkClaim } from "@repo/features/app-links";
import { agentPlace, type ShownLink } from "@repo/features/link-grammar";
import { PAGE_SCHEME } from "@repo/features/page-frame";
import type { TasksPageAnswer, TasksPageParams } from "@repo/features/tasks-view";
import {
  type SharePick,
  type StandingCall,
  VOICE_CALL_PRESS,
  VOICE_CALL_STAGE,
  type VoiceCallPress,
} from "@repo/features/voice-wire";
import {
  applyThemePreference,
  NativeTheme,
  WINDOW_MATERIAL,
  windowMaterialFor,
} from "@repo/host/appearance";
import { PUSH } from "@repo/host/contract";
import type { DesktopService } from "@repo/host/desktop-service";
import { stallClockMs } from "@repo/host/main-stall";
import { sharePicking, systemPickerAnswers } from "@repo/host/share-picking";
import { APP_SETTING_SCHEMA } from "@repo/settings";
import { devBuildBadge } from "@repo/settings/dev-build";
import type { PermissionCoach } from "@repo/settings/mac-permissions";
import type { NotificationsStatus } from "@repo/settings/settings-controls";
import { APP_COMMAND } from "@repo/settings/shortcuts";
import { Effect } from "effect";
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
import { FIXTURE_SHARE_SOURCES } from "../screen-share/fixture-sources";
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
import type { ShellStore } from "./shell-store";
import { reportRendererGone, reportUnresponsivePanel } from "./telemetry-service";

const DISPLAY_SETTLE_MS = 100;

const COACH_FLOW = {
  GUIDE: "guide",
  NOTIFICATIONS: "notifications",
} as const;

type CoachFlow = (typeof COACH_FLOW)[keyof typeof COACH_FLOW];

interface WindowHost {
  readonly fullScreen: (windowId: number, fullScreen: boolean) => void;
  readonly suspended: (suspended: { readonly at: number }) => void;
  readonly woke: (woken: { readonly slept: boolean }) => void;
  readonly tasksPage: (page: TasksPageParams) => Effect.Effect<TasksPageAnswer>;
}

export interface WindowServiceDependencies {
  config: DesktopConfig;
  state: ShellStore;
  host: WindowHost;
  run: <A>(effect: Effect.Effect<A>) => Promise<A>;
  recordProductEvent: RecordProductEvent;
  launchStanding: () => boolean;
  notificationsAnswered: (status: NotificationsStatus) => void;
  screenRecording: () => boolean;
  quietLaunch: boolean;
}

export interface WindowService extends DesktopService {
  readonly panels: PanelManager;
  openPanel: () => void;
  applyAppearance: () => Effect.Effect<void>;
  panelReady: () => void;
  showSettings: () => void;
  onPanelFocusChanged: (listener: (focused: boolean) => void) => () => void;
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
    host,
    run,
    recordProductEvent,
    launchStanding,
    notificationsAnswered,
    screenRecording,
    quietLaunch,
  } = dependencies;

  const { runMode } = config;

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
        ? introduce(panel, config, reportRendererGone)
        : undefined,
    onAllClosed: () => config.quit(),
    onFullScreenChanged: () => {
      for (const sender of panels.senders()) host.fullScreen(sender.id, panels.fullScreen(sender));
    },
    followResponsiveness: (window) => {
      void run(followResponsiveness(window, reportUnresponsivePanel(recordProductEvent)));
    },
    onRendererGone: (reason) => config.report(`Panel renderer gone: ${reason}`),
    reportRendererGone,
  });

  const callWindow = new CallWindow({
    runMode,
    reportRendererGone,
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
    reportRendererGone,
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
    reportRendererGone,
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

  const systemPicker =
    !fixtureMode && systemPickerAnswers(config.platform, process.getSystemVersion());

  const sharePicks = sharePicking<WebContents, CapturedSource>({
    systemPicker,
    screenRecording: () => Promise.resolve(fixtureMode || screenRecording()),
    list: fixtureMode
      ? () => Promise.resolve(FIXTURE_SHARE_SOURCES)
      : () => listShareSources((windows) => guideHelper.owners(windows)),
    agentName: () => liveCall()?.agentName,
    offer: (page, offer) => {
      if (page.isDestroyed()) return false;
      windowPushes.push(page, PUSH.SHARE_PICKER, offer);

      return true;
    },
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

    if (call?.stage !== VOICE_CALL_STAGE.LIVE) sharePicks.end();
    callPresence.callChanged(call !== null);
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
      place: agentPlace(call.agentId, call.taskId),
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
    grantWindowPermissions(session.defaultSession, (webContents) => panels.owns(webContents), {
      live: callLiveIn,
      ask: sharePicks.ask,
    });
    answerDisplayMedia(session.defaultSession, systemPicker, sharePicks);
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

  const handleUnlock = (): void => {
    handleDisplayChange();
    host.woke({ slept: false });
  };

  const handleSuspend = (): void => host.suspended({ at: stallClockMs() });

  const handleResume = (): void => {
    handleDisplayChange();
    host.woke({ slept: true });
  };

  return {
    name: "windows",
    panels,
    applyAppearance,
    panelReady: () => config.appLinks.ready(openAppLink),
    showSettings,
    onPanelFocusChanged,
    tellVoiceCall,
    pressVoiceCall,
    pickShare: sharePicks.pick,
    permissionGuide,
    notificationPrompt,
    trustedSender: trustedSenderOf([rendererUrl, callUrl, guideUrl, coachUrl]),
    applyLoginItem,
    openPanel: () => {
      if (!config.packaged) stopRendererErrors = reportRendererErrors(config.report);
      configurePermissions();
      session.defaultSession.protocol.handle(PAGE_SCHEME, (request) =>
        run(pageResponse(request.url, host.tasksPage)),
      );
      panels.open();
    },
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

      await run(applyAppearance());
      applyLoginItem(
        state.snapshot().settings?.stored.openAtLogin ?? APP_SETTING_SCHEMA.openAtLogin.default,
      );

      if (runMode.observesProviders) askForNotifications();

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
      powerMonitor.on("suspend", handleSuspend);
      powerMonitor.on("resume", handleResume);
      powerMonitor.on("unlock-screen", handleUnlock);
      powerMonitor.on("user-did-become-active", handleDisplayChange);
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
      powerMonitor.removeListener("suspend", handleSuspend);
      powerMonitor.removeListener("resume", handleResume);
      powerMonitor.removeListener("unlock-screen", handleUnlock);
      powerMonitor.removeListener("user-did-become-active", handleDisplayChange);

      for (const wait of pendingWaits) clearTimeout(wait);
      pendingWaits.clear();

      if (session.defaultSession.protocol.isProtocolHandled(PAGE_SCHEME)) {
        session.defaultSession.protocol.unhandle(PAGE_SCHEME);
      }

      sharePicks.end();
      const callWindowClosed = callWindow.closeForGood();
      permissionGuide.close();
      notificationPrompt.end();
      permissionCoach.close();
      guideHelper.stop();
      await callWindowClosed;
    },
  };
}
