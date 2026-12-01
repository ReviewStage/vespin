import { CLI_RELEASE } from "@repo/features/cli-release";
import { workingAgentCount } from "@repo/features/tasks-view";
import { AgentNoticeDoors, type AgentNotices } from "@repo/host/agent-notices";
import {
  AppStateStore,
  createOperatorClient,
  initialAppState,
  linkClientNotices,
  linkNetworkWatch,
  type OperatorClient,
  publishAppStateChanges,
} from "@repo/host/client";
import { PUSH } from "@repo/host/contract";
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
import { HOST_CAPABILITY, NO_EXPERIMENTS } from "@repo/settings";
import { Context, Effect, Layer, SubscriptionRef } from "effect";
import { app, BrowserWindow, net, type WebContents } from "electron";
import { buildForEndToEnd } from "../bootstrap";
import { registerDesktopIpc } from "../ipc/register-desktop-ipc";
import { moveToApplications } from "../move-to-applications";
import { createElectronUpdaterEngine } from "../update-installer";
import { advertiseHandoff, type Handoff, handoff } from "../window/handoff";
import { type MenuOffers, menuOffers } from "../window/menu-offers";
import { electronNoticeDoors } from "../window/notice-doors";
import { askBeforeLeaving } from "../window/quit-dialog";
import type { DesktopConfig } from "./desktop-config";
import { hostAssemblyLayerFor } from "./host-layer";
import { hostedConnection } from "./hosted-connection";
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

/**
 * Every capability the desktop answers itself, but Install command-line tool
 * in a live run before this build names a release of the command
 * (`CLI_RELEASE`): until then the install script has none to install, so the
 * row offers the npm command alone, as a browser tab does. Note that a
 * fixture run keeps it, because its settings fixture answers the install
 * with a staged one rather than running the script.
 */
function desktopClientCapabilities(fixtureMode: boolean) {
  return ALL_CLIENT_CAPABILITIES.filter(
    (capability) =>
      capability !== HOST_CAPABILITY.CLI_INSTALL || fixtureMode || CLI_RELEASE !== undefined,
  );
}

/**
 * The composition, as the bridge registration reads it. The keychain and the
 * host are not named here because nothing outside reaches them: the cipher is
 * the host's, the server is the operator's, and the drain is one of the steps
 * the scope's close runs.
 */
export interface DesktopServices {
  readonly config: DesktopConfig;
  /**
   * Everything main keeps of what the host tells it and what this machine
   * answers for itself, in one document. Every window's bootstrap is read
   * from it and every push to a window leaves from it.
   */
  readonly state: AppStateStore;
  readonly telemetry: TelemetryService;
  readonly native: NativeNode;
  readonly updates: UpdateServiceHost;
  readonly operator: OperatorClient;
  readonly windows: WindowService;
  /** Where every coding-agent answer is noted, for the unseen dots and the counts. */
  readonly notices: AgentNotices;
  /**
   * A transcript's fenced block colored in a process of its own, spawned the
   * first time one is asked for and killed with the launch's scope, so the
   * tokenizer never holds this process's event loop.
   */
  readonly colorCode: ColorCode;
  /**
   * Every act's Effect, run here rather than under a context of its own: the
   * desktop's own `ManagedRuntime` is what `main.ts` disposes, and these are
   * that runtime's own services, read back out of the fiber that is building
   * this layer rather than assembled apart from it. A defect in one is
   * reported to Sentry, since many of them are begun and never awaited.
   */
  readonly run: <A>(effect: Effect.Effect<A>) => Promise<A>;
  /**
   * The same services as they stand, handed to the act port as oRPC's
   * `effect/context`, so a procedure's effect runs on them as `run` would
   * run it rather than on a runtime of oRPC's own.
   */
  readonly services: Context.Context<never>;
  /** Which panels say they hold unsaved work, as each tells it. */
  readonly unsavedWork: UnsavedWorkHolders<WebContents>;
  /** Which commands each panel offers the menu bar, as each tells it. */
  readonly menuOffers: MenuOffers;
  /** What each panel shows, as each tells it, the focused one's handed off to the member's iPhone. */
  readonly handoff: Handoff;
  /** Whether the machine has a network, as any window tells it. */
  readonly tellOnline: (online: boolean) => void;
  /**
   * Asks before a way out of the app while something would be lost, answering
   * whether to go on: the one sheet the quit, Restart to update, and Sign
   * out each ask through.
   */
  readonly askBeforeLeaving: (leave: Leave) => Promise<boolean>;
}

/** The desktop client as it stands once every step of the launch has run. */
export class DesktopTag extends Context.Service<DesktopTag, DesktopServices>()(
  "@repo/desktop/Desktop",
) {}

/**
 * The steps of the launch, in the order it has to keep, each one built into
 * the same scope so the quit is this list closed in reverse.
 *
 * The channels come first: a window that loaded before its channels were
 * registered would meet an unhandled invoke. Then what this machine itself
 * answers, so nothing that draws waits on it; then the host, whose standing
 * layer is what the operator's attach rides behind and what the drain
 * registers its last finalizer in, so the close runs the drain before any
 * composer stops; then the operator, which is what carries the bootstrap
 * every later decision is made from; then the updater, which reads and spends
 * the last-run-version mark, so a standup that failed or was quit must not
 * have spent it; then the windows, which are what a bootstrap that never
 * arrived must not be drawn over, and which read the updater's snapshot in
 * their own bootstrap. The updater's own scope is not one of these steps —
 * `createUpdateServiceHost` already forked its fibers into the assembly's own
 * scope and registered its stop as that scope's finalizer — only the one
 * `start()` call the version mark's ordering still needs is here.
 */
const launchSteps = (services: DesktopServices): Layer.Layer<HostTag, never, HostAssemblyTag> => {
  const { config, state, telemetry, native, operator, updates, windows } = services;
  const { report } = config;
  const channels = Layer.effectDiscard(Effect.sync(() => registerDesktopIpc(services)));

  const machine = layersInOrder([
    effectServiceLayer(telemetry, report),
    serviceLayer(native, report),
  ]).pipe(Layer.provideMerge(channels));

  // The one place the document becomes a push. Every window reads its state
  // on one channel, so what a window is told and what `app:state-request`
  // answers it are the same document read twice, and a window's own write is
  // not raced against a broadcast: the version it is handed only ever rises.
  // Forked after the windows service has started, so nothing publishes to a
  // window that is not yet there to receive it.
  const stateBroadcast = Layer.effectDiscard(
    publishAppStateChanges(
      state,
      () =>
        // The theme and the zoom are steered first, so a window handed new
        // settings already draws under the appearance they name.
        Effect.andThen(
          windows.applyAppearance(),
          Effect.sync(() => {
            windows.publishAppState();
            // A gated feature's menu items follow the account's experiments and the platform's capabilities as the windows' surfaces do;
            // a workspace experiment's follow the focused window's own workspace, as the commands it offers say (`app-menu.ts`).
            const held = state.snapshot();
            config.showMenuBar({
              experiments: held.settings?.experiments ?? NO_EXPERIMENTS,
              capabilities: held.run.capabilities,
            });
          }),
        ),
      report,
    ),
  );

  const throughWindows = layersInOrder([
    effectServiceLayer(operator, report),
    Layer.effectDiscard(Effect.sync(() => updates.start())),
    serviceLayer(windows, report),
  ]).pipe(Layer.provideMerge(hostStandingLayer), Layer.provideMerge(machine));

  return stateBroadcast.pipe(Layer.provideMerge(throughWindows));
};

/**
 * The desktop client, composed once and started once. Constructing performs
 * no side effect and reads no fact of the process the launch has not already
 * established: every `app` read is in the config `main` was handed, so the
 * launch's order is the order this layer builds in rather than the order
 * these modules happened to be evaluated in.
 *
 * The client is one operator over the Gateway and one node offering this
 * machine's capabilities back; the host it operates is built into the same
 * scope, which is why disposing the one runtime is the whole quit.
 */
export function composeDesktop(
  config: DesktopConfig,
  quit: DesktopQuit,
): Layer.Layer<DesktopTag | HostTag, DuplicateGatewayMethod | DuplicateHostAct> {
  const keychain = createKeychainService();
  const hostAssembly = hostAssemblyLayerFor({ config, cipher: keychain.cipher });

  const assembly = Layer.effect(
    DesktopTag,
    Effect.gen(function* () {
      const host = yield* HostAssemblyTag;
      const services: Context.Context<never> = yield* Effect.context();

      const run = <A>(effect: Effect.Effect<A>): Promise<A> =>
        Effect.runPromiseWith(services)(Effect.withErrorReporting(effect, { defectsOnly: true }));

      // Nothing to install without a signed build, a network, and the platform
      // Squirrel serves; the row says so rather than offering a press that could
      // not land, and the document says so from its first version. An
      // end-to-end build has none either, since its feed is on github.com and
      // that run reaches nothing off loopback.
      const updateEngine =
        config.packaged &&
        config.runMode.sendsNetwork &&
        config.platform === "darwin" &&
        !buildForEndToEnd()
          ? createElectronUpdaterEngine()
          : undefined;

      const state = new AppStateStore(
        initialAppState(
          config,
          updateEngine !== undefined,
          hostCapabilities(host.concerns, desktopClientCapabilities(config.launch.fixtureMode)),
        ),
        services,
      );

      // Every report main sends names the account signed in, from its first document on.
      yield* followAccountInReports(state);
      // And sends only while the device shares usage data, as the document says it does now.
      yield* followUsageDataInReports(state);
      const native = createNativeNode({ config, state });

      const operator = yield* createOperatorClient({
        report: config.report,
        gateway: host.gateway,
        acts: host.acts,
        nodes: host.nodes,
        node: native.capabilities,
        state,
      });

      const telemetry = createTelemetryService({
        config,
        // A counted event is begun rather than waited on: nothing the windows
        // do turns on it, and the host counts it whatever this act answers.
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
      });

      const colorCode = yield* colorCodeInUtilityProcess(config.resourceDirectory);
      // A quit, a restart to update, and a sign-out ask first while a panel holds unsaved work.
      const unsavedWork = unsavedWorkHolders<WebContents>((sender) => sender.isDestroyed());
      // The menu bar dims the commands the focused panel offers none of, drawn again as the focus moves and as the app comes forward.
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

      // The focused panel's thread, task, agent, or pull request is handed off to the member's iPhone, advertised again as the focus moves.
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

      // ⌘R reloads the window chosen over, asking first, as a sheet on that
      // window, while its page holds edits that haven't saved.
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

      // A command ask's notification clicked brings the window forward, where its prompt stands; a
      // notification of news, on the place it names, which opens as an app link's place does, under
      // the workspace the window stands in.
      const noticeDoors = electronNoticeDoors({
        onAnswered: (status) => {
          if (state.snapshot().notifications.status !== status) {
            state.update({ notifications: { status } });
          }
        },
        panels: windows.panels,
        report: config.report,
      });

      const notices = yield* linkClientNotices({
        state,
        host: operator.host,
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
      }).pipe(Effect.provideService(AgentNoticeDoors, noticeDoors));

      // The network as main reads it once at launch, then as its windows tell it,
      // since Electron announces no change of it to the main process.
      const online = yield* SubscriptionRef.make(net.isOnline());

      // A run that sends nothing, a fixture's or a capture's, is never offline.
      if (config.runMode.sendsNetwork) {
        yield* linkNetworkWatch({
          state,
          online: SubscriptionRef.changes(online),
          regained: operator.host.tasksRegained(),
          report: config.report,
        });
      }

      const updates = yield* createUpdateServiceHost({
        config,
        recordProductEvent: telemetry.recordProductEvent,
        engine: updateEngine,
        beforeRestart: quit.teardown,
        askBeforeRestart: () => askFirst(LEAVE.RESTART),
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
        tellOnline: (found) => {
          // A connection that outlived the network going may be dead without a word (`networkSaid`).
          hostedConnection.networkSaid(found);
          void run(SubscriptionRef.set(online, found));
        },
        askBeforeLeaving: askFirst,
      };
    }),
  );

  return Layer.unwrap(Effect.map(DesktopTag, launchSteps)).pipe(
    Layer.provideMerge(assembly),
    Layer.provideMerge(hostAssembly),
    // The keychain is the one service nothing else is built over: the host
    // takes its cipher as a seam, so it is constructed before the assembly
    // and begins before it.
    Layer.provideMerge(effectServiceLayer(keychain, config.report)),
    // Sentry's reporter stands beneath everything, so every fiber the launch
    // forks and every act `run` begins reports through it.
    Layer.provideMerge(mainErrorReporting),
  );
}
