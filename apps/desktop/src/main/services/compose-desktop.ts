import os from "node:os";
import path from "node:path";
import { init, type PostHog } from "@posthog/electron/main";
import { signedInAccountId } from "@repo/credentials/snapshot";
import { hostVmsWorking, smolvmPlaces } from "@repo/device/daemon";
import { keptNotificationsAnswer } from "@repo/device/node";
import { PRODUCT_EVENT, productSessionCountBucket } from "@repo/features/analytics";
import { CLI_RELEASE } from "@repo/features/cli-release";
import { FEATURE_FLAG } from "@repo/features/feature-flags";
import { workingAgentCount } from "@repo/features/tasks-view";
import { AgentNoticeDoors, type AgentNotices } from "@repo/host/agent-notices";
import { sharesUsageData } from "@repo/host/app-state";
import {
  AppStateStore,
  createOperatorClient,
  initialAppState,
  linkClientNotices,
  linkNetworkWatch,
  type OperatorClient,
  publishAppStateChanges,
} from "@repo/host/client";
import { type ComputerUseStatus, PUSH } from "@repo/host/contract";
import type { HostAssembly } from "@repo/host/effect";
import {
  ALL_CLIENT_CAPABILITIES,
  type DuplicateGatewayMethod,
  type DuplicateHostAct,
  HostAssemblyTag,
  type HostTag,
  hostCapabilities,
  hostStandingLayer,
  layersInOrder,
} from "@repo/host/effect";
import {
  confirmingHold,
  type DesktopQuit,
  LEAVE,
  type Leave,
  leaveGate,
  leaveQuestion,
  reloadGate,
  type UnsavedWorkHolders,
  unsavedWorkHolders,
} from "@repo/host/quit";
import { effectServiceLayer, serviceLayer } from "@repo/host/service-layer";
import type { ColorCode } from "@repo/host/task-code-remote";
import { APP_SETTING_SCHEMA, HOST_CAPABILITY } from "@repo/settings";
import type { NotificationsStatus } from "@repo/settings/settings-controls";
import { Context, Effect, Layer, Stream, SubscriptionRef } from "effect";
import { app, BrowserWindow, net, systemPreferences, type WebContents } from "electron";
import type { RendererClient } from "../../renderer-client";
import { flagEnabledAtLaunch, followAccountInPostHog, openPostHog } from "../feature-flags";
import { registerDesktopIpc } from "../ipc/register-desktop-ipc";
import { moveToApplications } from "../move-to-applications";
import { takeQuietRelaunch } from "../quiet-relaunch";
import { rendererClientLaunch } from "../renderer-client-launch";
import { createElectronUpdaterEngine } from "../update-installer";
import { advertiseHandoff, type Handoff, handoff } from "../window/handoff";
import { type MenuOffers, menuOffers } from "../window/menu-offers";
import { electronNoticeDoors } from "../window/notice-doors";
import { askBeforeLeaving } from "../window/quit-dialog";
import type { DesktopConfig } from "./desktop-config";
import { hostAssemblyLayerFor } from "./host-layer";
import { hostedConnection } from "./hosted-connection";
import { keptStoreProcessLayer } from "./kept-collections";
import { createKeychainService } from "./keychain-service";
import { createNativeNode, type NativeNode } from "./native-node";
import { colorCodeInUtilityProcess } from "./task-code-coloring";
import {
  createTelemetryService,
  followAccountInReports,
  followUsageDataInReports,
  mainErrorReporting,
  type TelemetryService,
} from "./telemetry-service";
import { createUpdateServiceHost, type UpdateServiceHost } from "./update-service-host";
import { createWindowService, type WindowService } from "./window-service";

function desktopClientCapabilities(fixtureMode: boolean) {
  return ALL_CLIENT_CAPABILITIES.filter(
    (capability) =>
      capability !== HOST_CAPABILITY.CLI_INSTALL || fixtureMode || CLI_RELEASE !== undefined,
  );
}

export interface DesktopServices {
  readonly config: DesktopConfig;
  readonly state: AppStateStore;
  readonly telemetry: TelemetryService;
  readonly native: NativeNode;
  readonly updates: UpdateServiceHost;
  readonly operator: OperatorClient;
  readonly windows: WindowService;
  readonly notices: AgentNotices;
  readonly colorCode: ColorCode;
  readonly run: <A>(effect: Effect.Effect<A>) => Promise<A>;
  readonly services: Context.Context<never>;
  readonly unsavedWork: UnsavedWorkHolders<WebContents>;
  readonly menuOffers: MenuOffers;
  readonly handoff: Handoff;
  readonly callService: HostAssembly["callService"];
  readonly rendererClient: RendererClient | undefined;
  readonly switchHeldBy: number;
  readonly tellOnline: (online: boolean) => void;
  readonly askBeforeLeaving: (leave: Leave) => Promise<boolean>;
  readonly computerPermissions: () => Promise<ComputerUseStatus["permissions"] | undefined>;
}

export class DesktopTag extends Context.Service<DesktopTag, DesktopServices>()(
  "@repo/desktop/Desktop",
) {}

class DesktopPostHog extends Context.Service<DesktopPostHog, PostHog | undefined>()(
  "@repo/desktop/PostHog",
) {}

function countSwitchHeld({ switchHeldBy, telemetry }: DesktopServices): void {
  if (switchHeldBy === 0) return;
  telemetry.recordProductEvent(PRODUCT_EVENT.CLIENT_SWITCH_HELD, {
    queued_writes: productSessionCountBucket(switchHeldBy),
  });
}

const launchSteps = (services: DesktopServices): Layer.Layer<HostTag, never, HostAssemblyTag> => {
  const { config, state, telemetry, native, operator, updates, windows } = services;
  const { report } = config;
  const channels = Layer.effectDiscard(Effect.sync(() => registerDesktopIpc(services)));

  const machine = layersInOrder([
    effectServiceLayer(telemetry, report),
    serviceLayer(native, report),
  ]).pipe(Layer.provideMerge(channels));

  const stateBroadcast = Layer.effectDiscard(
    publishAppStateChanges(
      state,
      () =>
        Effect.andThen(
          windows.applyAppearance(),
          Effect.sync(() => {
            windows.publishAppState();
            config.showMenuBar({ capabilities: state.snapshot().run.capabilities });
          }),
        ),
      report,
    ),
  );

  const throughWindows = layersInOrder([
    effectServiceLayer(operator, report),
    Layer.effectDiscard(Effect.sync(() => updates.start())),
    Layer.effectDiscard(Effect.sync(() => countSwitchHeld(services))),
    serviceLayer(windows, report),
  ]).pipe(Layer.provideMerge(hostStandingLayer), Layer.provideMerge(machine));

  return stateBroadcast.pipe(Layer.provideMerge(throughWindows));
};

export function composeDesktop(
  config: DesktopConfig,
  quit: DesktopQuit,
): Layer.Layer<DesktopTag | HostTag, DuplicateGatewayMethod | DuplicateHostAct> {
  const keychain = createKeychainService();

  const hostAssembly = Layer.unwrap(
    Effect.map(DesktopPostHog, (posthog) =>
      hostAssemblyLayerFor({
        config,
        cipher: keychain.cipher,
        accountDatabase: flagEnabledAtLaunch(posthog, FEATURE_FLAG.ACCOUNT_DATABASE, config),
      }),
    ),
  );

  const assembly = Layer.effect(
    DesktopTag,
    Effect.gen(function* () {
      const host = yield* HostAssemblyTag;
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

      const posthog = yield* DesktopPostHog;

      const { client: rendererClient, heldBy: switchHeldBy } = yield* rendererClientLaunch(
        {
          enabled: flagEnabledAtLaunch(posthog, FEATURE_FLAG.DESKTOP_RENDERER_CLIENT, config),
          hostedServiceBaseUrl: config.hostedServiceBaseUrl,
        },
        host.queuedWrites,
      );

      const initial = initialAppState(
        config,
        updateEngine !== undefined,
        hostCapabilities(host.concerns, desktopClientCapabilities(config.launch.fixtureMode)),
      );

      const state = new AppStateStore(
        {
          ...initial,
          run: { ...initial.run, ...(switchHeldBy > 0 && { switchHeld: true }) },
          notifications: { status: notificationsAnswer.status() },
        },
        services,
      );

      const notificationsAnswered = (status: NotificationsStatus) => {
        notificationsAnswer.answered(status);

        if (state.snapshot().notifications.status !== status) {
          state.update({ notifications: { status } });
        }
      };

      yield* followAccountInReports(state);
      yield* followUsageDataInReports(state);

      if (posthog !== undefined) {
        const workspaceShown = yield* host.workspaceShown;

        yield* Effect.forkScoped(
          followAccountInPostHog(
            posthog,
            config,
            Stream.merge(state.changes, workspaceShown).pipe(
              Stream.mapEffect(() =>
                Effect.map(host.shownWorkspace(), (workspaceId) => ({
                  accountId: signedInAccountId(state.snapshot().account),
                  sharing: sharesUsageData(state.snapshot()),
                  workspaceId,
                })),
              ),
            ),
          ),
        );
      }

      const native = createNativeNode({ config, state });

      const operator = createOperatorClient({
        report: config.report,
        gateway: host.gateway,
        acts: host.acts,
        state,
      });

      const telemetry = createTelemetryService({
        config,
        recordEvent: (name, properties) => {
          void run(operator.host.recordEvent(name, properties));
        },
        workingAgents: () => workingAgentCount(host.agentsListed()),
      });

      const windows = createWindowService({
        config,
        state,
        operator,
        run,
        launchStanding: quit.launchStanding,
        notificationsAnswered,
        screenRecording: () =>
          config.platform !== "darwin" ||
          systemPreferences.getMediaAccessStatus("screen") === "granted",
        quietLaunch: takeQuietRelaunch(config.stateRoot, config.appVersion, config.report),
        rendererClient,
      });

      const colorCode = yield* colorCodeInUtilityProcess(config.resourceDirectory);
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

      const handedOff = handoff((activity) => {
        if (config.platform === "darwin") advertiseHandoff(activity);
      });

      yield* Effect.acquireRelease(
        Effect.sync(() => windows.onPanelFocusChanged(() => handedOff.focusMoved())),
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

      const notices = yield* linkClientNotices({
        state,
        host: operator.host,
        acts: operator.acts,
        accountInboxFollow: host.accountInboxFollow,
        taskList: host.taskListMoves,
        presenter: {
          openMachineCommandAsk: () => windows.panels.focusExpanded(),
          openPlace: (place) => {
            windows.panels.focusExpanded();
            windows.panels.broadcast(PUSH.SHOW_LINK, { workspace: "", place });
          },
        },
        onPanelFocusChanged: windows.onPanelFocusChanged,
        report: config.report,
        remindsLater: true,
      }).pipe(Effect.provideService(AgentNoticeDoors, noticeDoors));

      const online = yield* SubscriptionRef.make(net.isOnline());

      if (config.runMode.sendsNetwork) {
        yield* linkNetworkWatch({
          state,
          online: SubscriptionRef.changes(online),
          regained: operator.host.tasksRegained(),
          report: config.report,
        });
      }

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
        engine: updateEngine,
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

      return {
        config,
        state,
        telemetry,
        native,
        updates,
        operator,
        windows,
        notices,
        colorCode,
        run,
        services,
        unsavedWork,
        menuOffers: offers,
        handoff: handedOff,
        callService: host.callService,
        rendererClient,
        switchHeldBy,
        tellOnline: (found) => {
          hostedConnection.networkSaid(found);
          void run(SubscriptionRef.set(online, found));
        },
        askBeforeLeaving: askFirst,
        computerPermissions: () =>
          run(
            host.acts.COMPUTER_USE_STATUS({}).pipe(
              Effect.map((status) => status.permissions),
              Effect.orElseSucceed(() => undefined),
            ),
          ),
      };
    }),
  );

  return Layer.unwrap(Effect.map(DesktopTag, launchSteps)).pipe(
    Layer.provideMerge(assembly),
    Layer.provideMerge(hostAssembly),
    Layer.provide(Layer.effect(DesktopPostHog, openPostHog(config, init))),
    Layer.provide(keptStoreProcessLayer(config)),
    Layer.provideMerge(effectServiceLayer(keychain, config.report)),
    Layer.provideMerge(mainErrorReporting),
  );
}
