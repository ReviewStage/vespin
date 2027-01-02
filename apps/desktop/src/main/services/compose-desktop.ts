import os from "node:os";
import path from "node:path";
import { init } from "@posthog/electron/main";
import { signedInAccountId } from "@repo/credentials/snapshot";
import { hostVmsWorking, smolvmPlaces } from "@repo/device/daemon";
import { keptNotificationsAnswer } from "@repo/device/node";
import { PRODUCT_EVENT } from "@repo/features/analytics";
import { FEATURE_FLAG } from "@repo/features/feature-flags";
import { sharesUsageData } from "@repo/host/app-state";
import { PUSH } from "@repo/host/contract";
import { stallClockMs } from "@repo/host/main-stall";
import {
  confirmingHold,
  type DesktopQuit,
  LEAVE,
  leaveGate,
  leaveQuestion,
  reloadGate,
  type UnsavedWorkHolders,
  unsavedWorkHolders,
} from "@repo/host/quit";
import { APP_SETTING_SCHEMA } from "@repo/settings";
import type { NotificationsStatus } from "@repo/settings/settings-controls";
import * as Sentry from "@sentry/electron/main";
import { Context, Effect, Layer, Stream } from "effect";
import {
  app,
  BrowserWindow,
  dialog,
  MessageChannelMain,
  net,
  powerMonitor,
  systemPreferences,
  type WebContents,
} from "electron";
import type { HostFacts } from "../../host/host-contract";
import { followAccountInReports } from "../../process-sentry";
import { flagEnabledAtLaunch, postHogLayer } from "../feature-flags";
import { registerDesktopIpc } from "../ipc/register-desktop-ipc";
import { reloadLinedWindows } from "../ipc/window-lines";
import { moveToApplications } from "../move-to-applications";
import { nativeDirectory } from "../native/native-helper";
import { takeQuietRelaunch } from "../quiet-relaunch";
import { createElectronUpdaterEngine } from "../update-installer";
import { advertiseHandoff, type Handoff, handoff } from "../window/handoff";
import { type MenuOffers, menuOffers } from "../window/menu-offers";
import { electronNoticeDoors } from "../window/notice-doors";
import { askBeforeLeaving } from "../window/quit-dialog";
import { askReloadPanel } from "../window/reload-dialog";
import { windowPushes } from "../window/window-pushes";
import type { DesktopConfig } from "./desktop-config";
import { type HostLink, hostInMain, hostInUtilityProcess, hostLink } from "./desktop-host-link";
import { keychain } from "./keychain-service";
import { launchSteps } from "./launch-steps";
import { watchLaunchGate } from "./launch-trace";
import { mainLoopStalls, mainSleeps } from "./main-loop-stalls";
import { createNativeNode, type NativeNode } from "./native-node";
import { initialShellSlices, ShellStore } from "./shell-store";
import {
  createTelemetryService,
  followUsageDataInReports,
  mainErrorReporting,
  mainSentryTracer,
  type TelemetryService,
} from "./telemetry-service";
import { timedUpdater } from "./update-metrics";
import { createUpdateServiceHost, type UpdateServiceHost } from "./update-service-host";
import { utilityScripts } from "./utility-scripts";
import { timeWakes } from "./wake-metrics";
import { createWindowService, type WindowService } from "./window-service";

const ANSWERS_AT_ONCE = "0";

export interface DesktopServices {
  readonly config: DesktopConfig;
  readonly state: ShellStore;
  readonly telemetry: TelemetryService;
  readonly native: NativeNode;
  readonly updates: UpdateServiceHost;
  readonly windows: WindowService;
  readonly host: HostLink;
  readonly run: <A>(effect: Effect.Effect<A>) => Promise<A>;
  readonly services: Context.Context<never>;
  readonly unsavedWork: UnsavedWorkHolders<WebContents>;
  readonly menuOffers: MenuOffers;
  readonly handoff: Handoff;
  readonly tellOnline: (online: boolean) => void;
}

export class DesktopTag extends Context.Service<DesktopTag, DesktopServices>()(
  "@repo/desktop/Desktop",
) {}

const launchLayer = (services: DesktopServices): Layer.Layer<never> => {
  const { config, state, telemetry, native, updates, windows, host } = services;

  const appearance = Stream.runForEach(state.changes, ({ run }) =>
    Effect.andThen(
      windows.applyAppearance(),
      Effect.sync(() => {
        if (run !== undefined) config.showMenuBar({ capabilities: run.capabilities });
      }),
    ),
  );

  const postHogMembers = state.changes.pipe(
    Stream.map((held) => ({
      accountId: signedInAccountId(held.account),
      sharing: sharesUsageData(held),
      workspaceId: held.workspaceId,
    })),
  );

  return launchSteps({
    registerIpc: () => registerDesktopIpc(services),
    telemetry,
    native,
    windows,
    host,
    postHog: postHogLayer(config, init, postHogMembers),
    updates,
    appearance,
    report: config.report,
  });
};

export function composeDesktop(config: DesktopConfig, quit: DesktopQuit): Layer.Layer<DesktopTag> {
  const assembly = Layer.effect(
    DesktopTag,
    Effect.gen(function* () {
      const services: Context.Context<never> = yield* Effect.context();

      const run = <A>(effect: Effect.Effect<A>): Promise<A> =>
        Effect.runPromiseWith(services)(Effect.withErrorReporting(effect, { defectsOnly: true }));

      const updateEngine =
        config.packaged &&
        config.flavor.updates &&
        config.runMode.sendsNetwork &&
        config.platform === "darwin"
          ? createElectronUpdaterEngine()
          : undefined;

      const notificationsAnswer = keptNotificationsAnswer({
        directory: () => config.stateRoot,
        report: config.report,
      });

      let link: HostLink | undefined;

      const askHost: HostLink["tell"] = (say) => link?.tell(say);

      const state = new ShellStore(
        initialShellSlices({
          appVersion: config.appVersion,
          installSupported: updateEngine !== undefined,
          notifications: notificationsAnswer.status(),
        }),
        services,
        (moved) => askHost((host) => host.shell(moved)),
      );

      const notificationsAnswered = (status: NotificationsStatus) => {
        notificationsAnswer.answered(status);

        if (state.snapshot().notifications.status !== status) {
          state.update({ notifications: { status } });
        }
      };

      yield* followAccountInReports(Sentry, state.changes);
      yield* followUsageDataInReports(state);

      const native = createNativeNode({ config, state });

      const telemetry = createTelemetryService({
        config,
        recordEvent: (name, properties) => {
          askHost((host) => host.recordEvent({ name, properties }));
        },
        workingAgents: Effect.orElseSucceed(
          Effect.tryPromise(async () => link?.answers().workingAgents() ?? 0),
          () => 0,
        ),
      });

      const windows = createWindowService({
        config,
        state,
        host: {
          fullScreen: (id, fullScreen) => askHost((host) => host.windowMoved({ id, fullScreen })),
          suspended: (suspended) => askHost((host) => host.suspended(suspended)),
          woke: (woken) => askHost((host) => host.woke(woken)),
          tasksPage: (page) =>
            Effect.promise(async () => {
              if (link === undefined) throw new Error("The host is not open yet");

              return link.answers().tasksPage(page);
            }),
        },
        run,
        recordProductEvent: telemetry.recordProductEvent,
        launchStanding: quit.launchStanding,
        notificationsAnswered,
        screenRecording: () =>
          config.platform !== "darwin" ||
          systemPreferences.getMediaAccessStatus("screen") === "granted",
        quietLaunch: takeQuietRelaunch(config.stateRoot, config.appVersion, config.report),
      });

      yield* timeWakes({
        power: powerMonitor,
        windowAnswers: () =>
          windows.panels.primaryPanel()?.webContents.executeJavaScript(ANSWERS_AT_ONCE),
        metrics: Sentry.metrics,
        appVersion: config.appVersion,
      });

      windowPushes.through({
        push: (windowId, event) => askHost((host) => host.push({ windowId, event })),
        held: (id, held) => askHost((host) => host.windowMoved({ id, held })),
      });

      const unsavedWork = unsavedWorkHolders<WebContents>((sender) => sender.isDestroyed());
      const offers = menuOffers(config.showMenuBar);
      yield* Effect.acquireRelease(
        Effect.sync(() => {
          const stop = windows.onPanelFocusChanged((focused) => offers.focusMoved(focused));
          const cameForward = () => offers.focusMoved(false);
          app.on("did-become-active", cameForward);

          return () => {
            stop();
            app.removeListener("did-become-active", cameForward);
          };
        }),
        (stop) => Effect.sync(stop),
      );

      let focused = false;
      let online = net.isOnline();

      const handedOff = handoff((activity) => {
        if (config.platform === "darwin") advertiseHandoff(activity);
      });

      yield* Effect.acquireRelease(
        Effect.sync(() =>
          windows.onPanelFocusChanged((next) => {
            focused = next;
            handedOff.focusMoved();
            askHost((host) => host.focused(next));
          }),
        ),
        (stop) => Effect.sync(stop),
      );
      const atStake = () => ({ unsavedWork: unsavedWork.holding() });

      const askFirst = leaveGate({
        atStake,
        ask: (question) => askBeforeLeaving(windows.panels.primaryPanel(), question),
      });

      const askBeforeReload = reloadGate<BrowserWindow>({
        holds: (window) => unsavedWork.holds(window.webContents),
        ask: askBeforeLeaving,
      });

      config.showMenuBar({
        reload: {
          onReload: (window) => {
            if (!(window instanceof BrowserWindow)) return;
            void askBeforeReload(window).then((reload) => {
              if (reload && !window.isDestroyed()) window.webContents.reload();
            });
          },
        },
      });
      quit.holdWhile(
        confirmingHold({
          standing: () => leaveQuestion(LEAVE.QUIT, atStake()) !== undefined,
          confirm: () => askFirst(LEAVE.QUIT),
          again: () => config.quit(),
        }),
      );

      const noticeDoors = electronNoticeDoors({
        onAnswered: notificationsAnswered,
        panels: windows.panels,
        report: config.report,
      });

      let vmsRunning = false;

      if (updateEngine !== undefined) {
        const { socket } = smolvmPlaces(path.join(os.homedir(), config.flavor.host.stateFolder));

        yield* Effect.forkScoped(
          Stream.runForEach(hostVmsWorking(socket), (working) =>
            Effect.sync(() => {
              vmsRunning = working;
            }),
          ),
        );
      }

      const updates = yield* createUpdateServiceHost({
        config,
        recordProductEvent: telemetry.recordProductEvent,
        updater:
          updateEngine === undefined
            ? undefined
            : timedUpdater(updateEngine, {
                sentry: Sentry,
                sleeps: mainSleeps,
                now: stallClockMs,
                appVersion: config.appVersion,
              }),
        beforeRestart: quit.teardown,
        askBeforeRestart: () => askFirst(LEAVE.RESTART),
        relaunch: () => {
          app.relaunch();
          app.quit();
        },
        idleRestart: () => ({
          enabled:
            state.snapshot().settings?.stored.installUpdates ??
            APP_SETTING_SCHEMA.installUpdates.default,
          atStake: leaveQuestion(LEAVE.RESTART, atStake()) !== undefined,
          vmsRunning,
        }),
        state,
        showSettings: () => {
          windows.panels.focusExpanded();
          windows.showSettings();
        },
        moveToApplications,
      });

      const facts: HostFacts = {
        stateRoot: config.stateRoot,
        ...(config.instance !== undefined && { instance: config.instance }),
        runMode: config.runMode,
        appVersion: config.appVersion,
        ...(config.commit !== undefined && { commit: config.commit }),
        packaged: config.packaged,
        flavor: config.flavor,
        platform: config.platform,
        resourceDirectory: config.resourceDirectory,
        hostedServiceBaseUrl: config.hostedServiceBaseUrl,
        launch: config.launch,
        nativeDirectory: nativeDirectory(),
        translated: app.runningUnderARM64Translation,
        installSupported: updateEngine !== undefined,
        accountDatabase: flagEnabledAtLaunch(FEATURE_FLAG.ACCOUNT_DATABASE, config),
      };

      const inMain = hostInMain({
        scripts: utilityScripts(config.resourceDirectory),
        loopStalls: mainLoopStalls,
        sleeps: mainSleeps,
        tracer: mainSentryTracer,
        errorReporting: mainErrorReporting,
        followReports: () => Effect.void,
      });

      const host = yield* hostLink({
        ...(flagEnabledAtLaunch(FEATURE_FLAG.DESKTOP_HOST_PROCESS, config)
          ? { run: hostInUtilityProcess(config.resourceDirectory), runAtFailedLaunch: inMain }
          : { run: inMain }),
        channel: () => new MessageChannelMain(),
        now: Date.now,
        opening: () => ({ facts, shell: state.slices(), online, focused }),
        main: {
          ...keychain,
          report: ({ message, attributes }) => config.report(message, attributes),
          openExternal: config.openExternal,
          loginItemStatus: (serviceName) =>
            app.getLoginItemSettings({ type: "agentService", serviceName }).status,
          setLoginItem: (item) => app.setLoginItemSettings({ type: "agentService", ...item }),
          inApplications: () => config.platform === "darwin" && app.isInApplicationsFolder(),
          postNotice: ({ id, title, body }) => {
            const ended = (clicked: boolean) => () =>
              askHost((answers) => answers.noticeEnded({ id, clicked }));

            noticeDoors.post({ title, body, onClick: ended(true), onGone: ended(false) });
          },
          badge: noticeDoors.badge,
          chime: noticeDoors.chime,
          focusPanels: () => windows.panels.focusExpanded(),
          showPlace: (place) => {
            windows.panels.focusExpanded();
            windows.panels.broadcast(PUSH.SHOW_LINK, { workspace: "", place });
          },
          askBeforeSignOut: () => askFirst(LEAVE.SIGN_OUT),
          openAtLogin: windows.applyLoginItem,
          follow: (moved) => state.follow(moved),
          gatePassed: watchLaunchGate,
        },
        onLost: (lost) => {
          config.report(lost.message);
          Sentry.captureException(lost);
        },
        onLossSettled: (recovered) =>
          telemetry.recordProductEvent(PRODUCT_EVENT.HOST_PROCESS_LOST, { recovered }),
        onRestarted: () => reloadLinedWindows(),
        onGaveUp: () => {
          const window = windows.panels.primaryPanel();

          if (window === undefined) {
            config.quit();

            return;
          }

          void askReloadPanel(window, { app, dialog }).then((again) => {
            if (again) host.restart();
            else config.quit();
          });
        },
      });

      link = host;

      return {
        config,
        state,
        telemetry,
        native,
        updates,
        windows,
        host,
        run,
        services,
        unsavedWork,
        menuOffers: offers,
        handoff: handedOff,
        tellOnline: (found) => {
          online = found;
          askHost((answers) => answers.online(found));
        },
      };
    }),
  );

  return Layer.unwrap(Effect.map(DesktopTag, launchLayer)).pipe(
    Layer.provideMerge(assembly),
    Layer.provideMerge(mainErrorReporting),
  );
}
