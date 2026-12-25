import { createORPCClient } from "@orpc/client";
import { type AccountRenewalWindow, type AuthSession, authSessionConsent } from "@repo/credentials";
import { SHARE_TOKEN_LIFETIME_MS } from "@repo/credentials/vault-tokens";
import { GITHUB_INSTALL_LANDING } from "@repo/features";
import {
  PRODUCT_PLATFORM,
  type ProductEvent,
  type ProductLaunchedIn,
  type RecordSurfaceEvent,
} from "@repo/features/analytics";
import { readerZone } from "@repo/features/date-mention";
import { INTEGRATION_LANDING } from "@repo/features/integration-wire";
import { IOS_OAUTH_CALLBACK_URL } from "@repo/features/ios-sign-in-wire";
import { LINK_ORIGIN } from "@repo/features/link-home";
import type { OpenTerminalSocket } from "@repo/features/relay-socket";
import type { TokenVault } from "@repo/host";
import {
  FirstDrawn,
  GateWatch,
  runModeFor,
  ServiceCallWatch,
  type WatchGate,
  type WatchServiceCalls,
} from "@repo/host";
import {
  ACT_PORT_CROSSING,
  type ActPortDependencies,
  type AgentProceduresDependencies,
  createActPortHandler,
  feedbackProcedures,
  inProcessChannel,
  type PlatformActProcedures,
  refusedPlatformProcedures,
  sameProcessLink,
  shellReadProcedures,
  WindowPushes,
} from "@repo/host/act-port";
import { AgentNoticeDoors } from "@repo/host/agent-notices";
import { type AppInboxItems, RUN_PROFILE, type RunProfile } from "@repo/host/app-state";
import type { AppBridge } from "@repo/host/bridge";
import {
  AppStateStore,
  createInProcessBridge,
  createOperatorClient,
  initialAppState,
  linkClientNotices,
  linkNetworkWatch,
  type OperatorClient,
  publishAppStateChanges,
  serviceReachLayer,
} from "@repo/host/client";
import type { ActPortClient } from "@repo/host/contract";
import {
  AppIdentity,
  type DuplicateGatewayMethod,
  type DuplicateHostAct,
  Environment,
  ExternalOpener,
  HOST_PLATFORM_CONCERN,
  type HostAssembly,
  HostAssemblyTag,
  HostOpeningTag,
  type HostTag,
  hostAssemblyLayer,
  hostCapabilities,
  hostKernelLayer,
  hostStandingBesideOpeningLayer,
  IdSource,
  issuedTokenAccountSourceLayer,
  type KeepIssuedToken,
  OAUTH_ACCOUNT_CLIENT,
  oauthVaultAccountSourceLayerFor,
  PlatformEventCapture,
  PlatformMemoryWarnings,
  PlatformRenewalWindow,
  PlatformScreensInProcess,
  PlatformTokenVault,
  RunMode,
  reporterLayer,
  ServiceOrigin,
  ShutdownSignal,
  SignInConsent,
  StateRoot,
  TerminalSocket,
} from "@repo/host/effect";
import type { InboxRowsSource } from "@repo/host/inbox-rows";
import { LocalDatabaseDriver, type LocalDatabaseDriverSeam } from "@repo/host/local-database";
import { effectServiceLayer } from "@repo/host/service-layer";
import { plainCodeLines } from "@repo/host/task-code-remote";
import { ForegroundClock } from "@repo/runtime/effect";
import { Cause, ConfigProvider, Context, Effect, Layer, Path, Queue, Stream } from "effect";
import type * as FileSystem from "effect/FileSystem";
import * as HttpClient from "effect/http/HttpClient";
import type * as FixtureHost from "./fixture-host.js";
import { onLandTasksRead } from "./land-tasks-read-link.js";
import type { FixtureScenario } from "./launch-arguments.js";

const LANDED_THREAD_EVERY = "8 seconds";

const LANDED_THREADS = 12;

const LANDED_CHAT_EVERY = "10 seconds";

const LATE_INBOX_AFTER = "1500 millis";

const LATE_CHAT_AFTER = "10 seconds";

const LANDED_CHAT_MESSAGES = 4;

const LANDED_ROWS_EVERY = "5 seconds";

const LANDED_ROWS = 80;

const FLIPPED_MARKS_EVERY = "3 seconds";

const FLIPPED_MARKS = 40;

export const SERVICE_ORIGIN = process.env.EXPO_PUBLIC_SERVICE_ORIGIN ?? LINK_ORIGIN;

const APP_SCREENS = Symbol("app screens");

type MobileSender = typeof APP_SCREENS;

export interface MobileHost {
  readonly bridge: AppBridge;
  readonly count: RecordSurfaceEvent;
  readonly opened: Effect.Effect<void>;
  readonly acts: ActPortClient;
  readonly inboxRows: InboxRowsSource;
}

export class MobileHostTag extends Context.Service<MobileHostTag, MobileHost>()(
  "@repo/mobile/MobileHost",
) {}

export interface DeviceSeams {
  readonly captureEvent?: (event: ProductEvent) => void;
  readonly launchedIn?: ProductLaunchedIn;
  readonly fileSystem: Layer.Layer<FileSystem.FileSystem>;
  readonly createId: () => string;
  readonly openExternal: (url: string, landing?: string) => Promise<void>;
  readonly openSheet: (url: string, landing: string) => Promise<void>;
  readonly openSocket: OpenTerminalSocket;
  readonly onAppActiveChanged: (listener: (active: boolean) => void) => () => void;
  readonly foregroundClock?: ForegroundClock;
  readonly onNetworkChanged: (listener: (online: boolean) => void) => () => void;
  readonly onMemoryWarning?: (listener: () => void) => () => void;
  readonly tokenVault: TokenVault;
  readonly renewalWindow?: AccountRenewalWindow;
  readonly authSession: AuthSession;
  readonly keepShareToken: KeepIssuedToken;
  readonly setBadgeCount: (count: number) => void;
  readonly localDatabaseDriver?: LocalDatabaseDriverSeam;
  readonly keepLine?: (message: string) => void;
}

export interface MobileHostOptions {
  readonly httpClient: Layer.Layer<HttpClient.HttpClient>;
  readonly watchServiceCalls?: WatchServiceCalls | undefined;
  readonly watchGate?: WatchGate | undefined;
  readonly firstDrawn?: Effect.Effect<void> | undefined;
  readonly fork: (effect: Effect.Effect<void>) => void;
  readonly fixture: RunProfile | undefined;
  readonly fixtureScenario: Partial<FixtureScenario>;
  readonly appVersion: string;
  readonly stateRoot: string;
  readonly device: DeviceSeams;
}

interface ComposedMobile extends Omit<MobileHost, "opened"> {
  readonly operator: OperatorClient;
  readonly state: AppStateStore;
}

class ComposedMobileTag extends Context.Service<ComposedMobileTag, ComposedMobile>()(
  "@repo/mobile/ComposedMobile",
) {}

const report = (message: string): void => {
  console.warn(message);
};

function accountSeams(device: DeviceSeams) {
  return Layer.mergeAll(
    Layer.succeed(PlatformTokenVault, device.tokenVault),
    device.renewalWindow === undefined
      ? Layer.empty
      : Layer.succeed(PlatformRenewalWindow, device.renewalWindow),
    Layer.succeed(SignInConsent, {
      open: authSessionConsent({
        callbackUrl: IOS_OAUTH_CALLBACK_URL,
        session: device.authSession,
      }),
    }),
  );
}

const memoryWarned = (onMemoryWarning: (listener: () => void) => () => void) =>
  Stream.callback<void>((queue) =>
    Effect.acquireRelease(
      Effect.sync(() =>
        onMemoryWarning(() => {
          Queue.offerUnsafe(queue, undefined);
        }),
      ),
      (stop) => Effect.sync(stop),
    ),
  );

function seamLayers(options: MobileHostOptions) {
  const { stateRoot, appVersion, fixture, device } = options;

  return Layer.mergeAll(
    Layer.succeed(StateRoot, stateRoot),
    Layer.succeed(RunMode, runModeFor({ capture: false, fixture: fixture !== undefined })),
    Layer.succeed(AppIdentity, {
      appVersion,
      packaged: true,
      platform: PRODUCT_PLATFORM.IOS,
      deviceZone: readerZone,
      ...(device.launchedIn === undefined ? undefined : { launchedIn: device.launchedIn }),
    }),
    device.captureEvent === undefined
      ? Layer.empty
      : Layer.succeed(PlatformEventCapture, device.captureEvent),
    Layer.succeed(Environment, ConfigProvider.fromEnv({ env: {} })),
    Layer.succeed(IdSource, { create: device.createId }),
    Layer.succeed(ExternalOpener, { open: device.openExternal }),
    reporterLayer((message) => {
      report(message);
      device.keepLine?.(message);
    }),
    Layer.succeed(ShutdownSignal, { notify: undefined }),
    Layer.succeed(ServiceOrigin, SERVICE_ORIGIN),
    Layer.succeed(TerminalSocket, device.openSocket),
    device.localDatabaseDriver === undefined
      ? Layer.empty
      : Layer.succeed(LocalDatabaseDriver, device.localDatabaseDriver),
    device.onMemoryWarning === undefined
      ? Layer.empty
      : Layer.succeed(PlatformMemoryWarnings, memoryWarned(device.onMemoryWarning)),
    Layer.succeed(PlatformScreensInProcess, true),
  );
}

const deviceOnline = (device: DeviceSeams): Stream.Stream<boolean> =>
  Stream.callback<boolean>((queue) =>
    Effect.acquireRelease(
      Effect.sync(() =>
        device.onNetworkChanged((online) => {
          Queue.offerUnsafe(queue, online);
        }),
      ),
      (stop) => Effect.sync(stop),
    ),
  );

function portDependencies(
  operator: OperatorClient,
  notices: AgentProceduresDependencies["notices"],
  reporter: string,
  device: DeviceSeams,
): ActPortDependencies {
  const host = operator.host;
  const { openExternal } = device;

  return {
    account: {
      host,
      acts: operator.acts,
      haltSessionReplay: operator.haltSessionReplay,
      resumeSessionReplay: operator.resumeSessionReplay,
    },
    acts: operator.acts,
    agents: { notices },
    pushes: new WindowPushes(),
    settings: {
      host,
      acts: operator.acts,
      reporterOf: (actor) => (actor.sender === APP_SCREENS ? reporter : undefined),
      lastSettings: () => operator.settings(),
      applyLoginItem: () => {},
    },
    tasks: {
      acts: operator.acts,
      colorCode: (_language, code) => Effect.succeed(plainCodeLines(code)),
      openExternal,
      serviceBaseUrl: SERVICE_ORIGIN,
    },
    workspaces: {
      openExternal: (url, landing) =>
        landing === undefined ? openExternal(url) : device.openSheet(url, landing),
      githubLanding: `${SERVICE_ORIGIN}${GITHUB_INSTALL_LANDING.PATH}`,
      slackLanding: `${SERVICE_ORIGIN}${INTEGRATION_LANDING.PATH}`,
    },
  };
}

const platformProcedures = (
  http: HttpClient.HttpClient,
  shells: Pick<OperatorClient["host"], "terminalList" | "terminalResume">,
): PlatformActProcedures<MobileSender> => ({
  ...refusedPlatformProcedures<MobileSender>(),
  ...feedbackProcedures<MobileSender>(http, SERVICE_ORIGIN),
  ...shellReadProcedures<MobileSender>(shells),
});

const servedActPort = (
  dependencies: ActPortDependencies,
  shells: Pick<OperatorClient["host"], "terminalList" | "terminalResume">,
  services: Context.Context<never>,
  http: HttpClient.HttpClient,
) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      const channel = inProcessChannel();
      createActPortHandler(
        dependencies,
        platformProcedures(http, shells),
        ACT_PORT_CROSSING.SAME_PROCESS,
      ).upgrade(channel.port2, {
        context: () => ({
          actor: { sender: APP_SCREENS, panel: true },
          trusted: true,
          "effect/context": services,
        }),
      });
      channel.port2.start();
      const link = sameProcessLink(channel.port1);
      channel.port1.start();

      return { channel, acts: createORPCClient<ActPortClient>(link) };
    }),
    ({ channel }) =>
      Effect.sync(() => {
        channel.port1.close();
        channel.port2.close();
      }),
  ).pipe(Effect.map(({ acts }) => acts));

const stagedFixture = (
  fixtureHost: Pick<
    typeof FixtureHost,
    | "stageFixture"
    | "landThread"
    | "landManagerMessage"
    | "holdManagerChats"
    | "landManagerChats"
    | "landRows"
    | "flipMarks"
    | "holdTasksRead"
    | "landTasksRead"
    | "storedInboxRows"
    | "storedInboxLaid"
    | "onStoredInboxMoved"
  >,
  state: AppStateStore,
  scenario: Partial<FixtureScenario>,
  fixtureInbox: HostAssembly["fixtureInbox"],
) =>
  Layer.effectDiscard(
    Effect.gen(function* () {
      const { stageFixture, landThread, landManagerMessage } = fixtureHost;
      const landRow = fixtureHost.landRows;

      const inboxStored =
        scenario.inboxStored === true && fixtureInbox !== undefined
          ? yield* fixtureInbox
          : undefined;

      const staged = { ...scenario, inboxStored: inboxStored !== undefined };
      let laid: AppInboxItems | undefined;

      const layStored = Effect.suspend(() => {
        const rows = fixtureHost.storedInboxRows(state);

        if (inboxStored === undefined || rows === undefined || rows === laid) return Effect.void;

        return Effect.andThen(
          inboxStored.lay(rows),
          Effect.sync(() => {
            laid = rows;
            fixtureHost.storedInboxLaid(state);
          }),
        );
      });

      const storedMoved = yield* Queue.unbounded<void>();

      if (inboxStored !== undefined) {
        yield* Effect.acquireRelease(
          Effect.sync(() =>
            fixtureHost.onStoredInboxMoved(state, () => {
              Queue.offerUnsafe(storedMoved, undefined);
            }),
          ),
          (stop) => Effect.sync(stop),
        );
      }

      if (scenario.holdTasksRead) fixtureHost.holdTasksRead(state);

      if (scenario.managerChatLate) fixtureHost.holdManagerChats(state);
      stageFixture(state, staged);

      if (!scenario.inboxLate) yield* layStored;
      yield* publishAppStateChanges(
        state,
        () => Effect.sync(() => stageFixture(state, staged)),
        report,
      );

      if (inboxStored !== undefined) {
        const layReported = Effect.catchCause(layStored, (cause) =>
          Effect.sync(() =>
            report(`The fixture's stored Inbox was not laid: ${Cause.pretty(cause)}`),
          ),
        );

        const followed = Effect.forever(Effect.andThen(Queue.take(storedMoved), layReported));

        yield* Effect.forkScoped(
          scenario.inboxLate
            ? Effect.andThen(Effect.delay(layReported, LATE_INBOX_AFTER), followed)
            : followed,
        );
      }

      if (scenario.landThreads) {
        yield* Effect.forkScoped(
          Effect.sync(() => landThread(state)).pipe(
            Effect.delay(LANDED_THREAD_EVERY),
            Effect.repeat({ times: LANDED_THREADS - 1 }),
          ),
        );
      }

      if (scenario.managerChatLate) {
        yield* Effect.forkScoped(
          Effect.delay(
            Effect.sync(() => fixtureHost.landManagerChats(state)),
            LATE_CHAT_AFTER,
          ),
        );
      }

      if (scenario.landManagerChat) {
        yield* Effect.forkScoped(
          Effect.sync(() => landManagerMessage(state)).pipe(
            Effect.delay(LANDED_CHAT_EVERY),
            Effect.repeat({ times: LANDED_CHAT_MESSAGES - 1 }),
          ),
        );
      }

      if (scenario.landRows) {
        yield* Effect.forkScoped(
          Effect.sync(() => landRow(state)).pipe(
            Effect.delay(LANDED_ROWS_EVERY),
            Effect.repeat({ times: LANDED_ROWS - 1 }),
          ),
        );
      }

      if (scenario.flipMarks) {
        yield* Effect.forkScoped(
          Effect.sync(() => fixtureHost.flipMarks(state)).pipe(
            Effect.delay(FLIPPED_MARKS_EVERY),
            Effect.repeat({ times: FLIPPED_MARKS - 1 }),
          ),
        );
      }

      if (scenario.holdTasksRead) {
        yield* Effect.acquireRelease(
          Effect.sync(() => onLandTasksRead(() => fixtureHost.landTasksRead(state))),
          (stop) => Effect.sync(stop),
        );
      }
    }),
  );

const composedMobile = (options: MobileHostOptions) =>
  Layer.effect(
    ComposedMobileTag,
    Effect.gen(function* () {
      const { fork, appVersion, fixture, device } = options;
      const assembly = yield* HostAssemblyTag;
      const services: Context.Context<never> = yield* Effect.context();
      const runMode = runModeFor({ capture: false, fixture: fixture !== undefined });

      const state = new AppStateStore(
        initialAppState(
          {
            launch: {
              profile: fixture ?? RUN_PROFILE.IDLE,
              captureMode: false,
              fixtureMode: fixture !== undefined,
            },
            runMode,
            appVersion,
            packaged: true,
            platform: PRODUCT_PLATFORM.IOS,
          },
          false,
          hostCapabilities(assembly.concerns, []),
        ),
        services,
      );

      const operator = yield* createOperatorClient({
        report,
        gateway: assembly.gateway,
        acts: assembly.acts,
        state,
      });

      yield* linkNetworkWatch({
        state,
        online: deviceOnline(device),
        regained: operator.host.tasksRegained(),
        report,
      });

      const notices = yield* linkClientNotices({
        state,
        host: operator.host,
        acts: operator.acts,
        accountInboxFollow: assembly.accountInboxFollow,
        taskList: assembly.taskListMoves,
        presenter: { openMachineCommandAsk: () => undefined, openPlace: () => undefined },
        onPanelFocusChanged: device.onAppActiveChanged,
        report,
        remindsLater: false,
      }).pipe(
        Effect.provideService(AgentNoticeDoors, {
          post: () => undefined,
          badge: () => undefined,
          waitingCount: device.setBadgeCount,
          chime: () => undefined,
        }),
      );

      const count: RecordSurfaceEvent = (name, properties) => {
        fork(
          Effect.catchCause(operator.host.recordEvent(name, properties), (cause) =>
            Effect.sync(() => report(`A surface event was not counted: ${Cause.pretty(cause)}`)),
          ),
        );
      };

      const made = yield* createInProcessBridge({
        state,
        windowFacts: () => ({ fullScreen: false }),
        reports: { notifyReady: () => undefined },
        report,
      });

      const acts = yield* servedActPort(
        portDependencies(operator, notices, device.createId(), device),
        operator.host,
        services,
        yield* HttpClient.HttpClient,
      );

      return {
        bridge: made.bridge,
        count,
        acts,
        operator,
        state,
        inboxRows: assembly.inboxRows,
      };
    }),
  );

export function composeMobile(
  options: MobileHostOptions,
): Layer.Layer<MobileHostTag | HostTag, DuplicateGatewayMethod | DuplicateHostAct> {
  const { httpClient, device } = options;

  const assembly = Layer.provide(
    hostAssemblyLayer([HOST_PLATFORM_CONCERN.TERMINALS]),
    Layer.mergeAll(
      Layer.provideMerge(hostKernelLayer, seamLayers(options)),
      device.fileSystem,
      Path.layer,
      httpClient,
      Layer.provide(
        issuedTokenAccountSourceLayer(oauthVaultAccountSourceLayerFor(OAUTH_ACCOUNT_CLIENT.IOS), {
          keep: device.keepShareToken,
          lifetimeMs: SHARE_TOKEN_LIFETIME_MS,
        }),
        accountSeams(device),
      ),
    ),
  ).pipe(Layer.provideMerge(serviceReachLayer));

  const launched = Layer.unwrap(
    Effect.gen(function* () {
      const mobile = yield* ComposedMobileTag;
      const { fixture, fixtureScenario } = options;

      const fixtureHost =
        fixture === undefined
          ? undefined
          : yield* Effect.promise(() => import("./fixture-host.js"));

      const standing = Layer.mergeAll(
        Layer.effect(
          MobileHostTag,
          Effect.map(HostOpeningTag, (opening) => ({
            bridge: mobile.bridge,
            count: mobile.count,
            opened: opening.opened,
            inboxRows: mobile.inboxRows,
            acts:
              fixture === undefined || fixtureHost === undefined
                ? mobile.acts
                : fixtureHost.fixtureActs(mobile.acts, fixture, mobile.state, fixtureScenario),
          })),
        ),
        effectServiceLayer(mobile.operator, report),
      ).pipe(Layer.provideMerge(hostStandingBesideOpeningLayer));

      const { fixtureInbox } = yield* HostAssemblyTag;

      const staged =
        fixtureHost === undefined
          ? Layer.empty
          : stagedFixture(fixtureHost, mobile.state, fixtureScenario, fixtureInbox);

      const opening = Layer.effectDiscard(Effect.flatMap(HostOpeningTag, (held) => held.begin));

      return Layer.provideMerge(opening, Layer.provideMerge(staged, standing));
    }),
  );

  return launched.pipe(
    Layer.provideMerge(composedMobile(options)),
    Layer.provideMerge(assembly),
    Layer.provide(httpClient),
    Layer.provideMerge(
      device.foregroundClock === undefined
        ? Layer.empty
        : Layer.succeed(ForegroundClock, device.foregroundClock),
    ),
    Layer.provideMerge(
      options.watchServiceCalls === undefined
        ? Layer.empty
        : Layer.succeed(ServiceCallWatch, options.watchServiceCalls),
    ),
    Layer.provideMerge(
      options.watchGate === undefined ? Layer.empty : Layer.succeed(GateWatch, options.watchGate),
    ),
    Layer.provideMerge(
      options.firstDrawn === undefined
        ? Layer.empty
        : Layer.succeed(FirstDrawn, options.firstDrawn),
    ),
  );
}
