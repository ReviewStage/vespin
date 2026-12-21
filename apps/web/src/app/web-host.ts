import { PRODUCT_PLATFORM } from "@repo/features/analytics";
import { readerZone } from "@repo/features/date-mention";
import { feedbackDelivery } from "@repo/features/feedback";
import type { LinkPlatform } from "@repo/features/link-open";
import { PAGE_IN_MAC_APP_PATH } from "@repo/features/page-frame";
import { TERMINAL_PORT_CHANNEL } from "@repo/features/terminal-acts";
import { BUILD_TOO_OLD_WORDS } from "@repo/features/words";
import { DrawsGaps, FirstDrawn, ReadsThreadsApart, runModeFor } from "@repo/host";
import {
  type ActPortDependencies,
  type AgentProceduresDependencies,
  actPortFor,
  clientSettingSideEffects,
  createActPortHandler,
  type PlatformActProcedures,
  refusedPlatformProcedures,
  type TerminalPortSeam,
  terminalProcedures,
  WindowPushes,
} from "@repo/host/act-port";
import { AgentNoticeDoors } from "@repo/host/agent-notices";
import { RUN_PROFILE, type RunProfile } from "@repo/host/app-state";
import type { AppBridge } from "@repo/host/bridge";
import {
  AppStateStore,
  createInProcessBridge,
  createOperatorClient,
  initialAppState,
  linkClientNotices,
  linkNetworkWatch,
  linkSessionReload,
  type OperatorClient,
  serviceReachLayer,
} from "@repo/host/client";
import { type ActPortClient, CONTACT_MAILTO, WINDOW_SURFACE_ACT_KIND } from "@repo/host/contract";
import {
  AppIdentity,
  type CookieSessionDoor,
  cookieAccountSourceLayer,
  type DuplicateGatewayMethod,
  type DuplicateHostAct,
  Environment,
  HOST_PLATFORM_CONCERN,
  HostAssemblyTag,
  type HostTag,
  hostAssemblyLayer,
  hostCapabilities,
  hostKernelLayer,
  hostStandingLayer,
  IdSource,
  LocalStoreBackend,
  RunMode,
  reporterLayer,
  ServiceOrigin,
  SettingsChangedElsewhere,
  ShutdownSignal,
  StateRoot,
  TerminalSocket,
} from "@repo/host/effect";
import type { FixtureStage } from "@repo/host/fixture-stage";
import { effectServiceLayer } from "@repo/host/service-layer";
import { DEVICE_KEPT_KINDS } from "@repo/host/sync-switches";
import { highlightSnippet } from "@repo/host/task-code";
import type { AppPlatform } from "@repo/panel/app-platform";
import { inviteFromDemo } from "@repo/panel/demo-invite";
import { isDemoRun } from "@repo/panel/demo-run";
import { openStagedBrowserLive } from "@repo/panel/staged-browser-live";
import type { NotificationsStatus } from "@repo/settings/settings-controls";
import type { RouterHistory } from "@tanstack/react-router";
import {
  Cause,
  ConfigProvider,
  Context,
  Deferred,
  Effect,
  Exit,
  Layer,
  Path,
  Queue,
  Stream,
} from "effect";
import * as HttpClient from "effect/http/HttpClient";
import { type ConnectTabs, connectTabs, tabBrowser } from "./connect-tab";
import {
  FILES_KEY,
  localStorageFileSystem,
  memoryStorage,
  tabStorage,
} from "./local-storage-file-system";
import { type PageLeave, tabLeave } from "./page-leave";
import { failedChunkAnswer, PART_DID_NOT_LOAD, PRELOAD_ERROR, staleBuildTab } from "./stale-build";
import type { WebFixture } from "./web-fixture";
import { usableOpfsDisk } from "./web-kept-collections";
import { storeFreeFor, webLocalStore } from "./web-local-store";
import {
  askTabNotifications,
  onTabShownChanged,
  tabNotificationsStatus,
  webNoticeDoors,
} from "./web-notices";
import {
  copyPng,
  copyRichText,
  copyText,
  downloadText,
  openTab,
  webPlatform,
} from "./web-platform";
import { webDeploymentCommit } from "./web-sentry";
import { openTerminalSocketFromPage } from "./web-terminal-socket";

const STATE_ROOT = "/app";

const RUN_PLATFORM = { WEB: "web" } as const;

type WebSender = Window;

export interface WebHost {
  readonly bridge: AppBridge;
  readonly actPort: MessagePort;
  readonly actPortClient: (client: ActPortClient) => ActPortClient;
  readonly platform: AppPlatform;
}

export class WebHostTag extends Context.Service<WebHostTag, WebHost>()("@repo/web/WebHost") {}

export interface WebHostOptions {
  readonly httpClient: Layer.Layer<HttpClient.HttpClient>;
  readonly fork: (effect: Effect.Effect<void>) => void;
  readonly linkPlatform?: LinkPlatform;
  readonly history: RouterHistory;
  readonly fixture?: WebFixture | undefined;
}

interface ComposedWeb extends WebHost {
  readonly operator: OperatorClient;
}

class ComposedWebTag extends Context.Service<ComposedWebTag, ComposedWeb>()(
  "@repo/web/ComposedWeb",
) {}

const SIGN_IN_LEFT_KEY = "app.host.signInLeft";

function keepSignInLeft(): void {
  try {
    window.sessionStorage.setItem(SIGN_IN_LEFT_KEY, "1");
  } catch {}
}

function takeSignInLeft(): boolean {
  try {
    const left = window.sessionStorage.getItem(SIGN_IN_LEFT_KEY) !== null;
    window.sessionStorage.removeItem(SIGN_IN_LEFT_KEY);

    return left;
  } catch {
    return false;
  }
}

const report = (message: string): void => {
  console.warn(message);
};

function cookieDoor(tab: PageLeave, history: RouterHistory): CookieSessionDoor {
  const shown = Stream.filter(
    Stream.fromEventListener(document, "visibilitychange"),
    () => document.visibilityState === "visible",
  );

  const focused = Stream.fromEventListener(window, "focus");

  return {
    currentAddress: () => history.location.href,
    navigate: (url, signingIn) =>
      Effect.sync(() =>
        tab.leave(() => {
          if (signingIn) keepSignInLeft();
          location.assign(url);
        }),
      ),
    returnedFromSignIn: Effect.sync(takeSignInLeft),
    revisits: Stream.as(Stream.merge(shown, focused), undefined),
  };
}

function filesChangedElsewhere(storage: Storage): Stream.Stream<void> {
  const changed = Stream.filter(
    Stream.fromEventListener<StorageEvent>(window, "storage"),
    (event) => event.storageArea === storage && (event.key === FILES_KEY || event.key === null),
  );

  return Stream.as(changed, undefined);
}

function tabOnline(): Stream.Stream<boolean> {
  return Stream.callback<boolean>((queue) =>
    Effect.acquireRelease(
      Effect.sync(() => {
        const heard = () => {
          Queue.offerUnsafe(queue, navigator.onLine);
        };

        window.addEventListener("online", heard);
        window.addEventListener("offline", heard);
        heard();

        return heard;
      }),
      (heard) =>
        Effect.sync(() => {
          window.removeEventListener("online", heard);
          window.removeEventListener("offline", heard);
        }),
    ),
  );
}

const appVersion = webDeploymentCommit();

function localStoreLayer(storage: Storage): Layer.Layer<LocalStoreBackend> | Layer.Layer<never> {
  if (typeof indexedDB === "undefined") return Layer.empty;
  const locks = "locks" in navigator ? navigator.locks : undefined;

  const disk = usableOpfsDisk(
    "storage" in navigator ? navigator.storage : undefined,
    storage,
    (accountId) => storeFreeFor(locks, accountId),
  );

  return Layer.effect(
    LocalStoreBackend,
    Effect.map(
      Effect.promise(() => disk),
      (usable) =>
        webLocalStore({
          databases: indexedDB,
          keyRange: IDBKeyRange,
          locks,
          kept: DEVICE_KEPT_KINDS,
          disk: usable,
        }),
    ),
  );
}

function settleAfterFrame(drawn: Deferred.Deferred<void>): () => void {
  return () => {
    requestAnimationFrame(() => {
      setTimeout(() => Deferred.doneUnsafe(drawn, Exit.void), 0);
    });
  };
}

function seamLayers(
  storage: Storage,
  fixture: RunProfile | undefined,
  drawn: Deferred.Deferred<void>,
) {
  return Layer.mergeAll(
    Layer.succeed(StateRoot, STATE_ROOT),
    Layer.succeed(FirstDrawn, Deferred.await(drawn)),
    Layer.succeed(DrawsGaps, true),
    Layer.succeed(ReadsThreadsApart, true),
    Layer.succeed(RunMode, runModeFor({ capture: false, fixture: fixture !== undefined })),
    Layer.succeed(AppIdentity, {
      appVersion,
      packaged: true,
      platform: PRODUCT_PLATFORM.WEB,
      deviceZone: readerZone,
    }),
    Layer.succeed(Environment, ConfigProvider.fromEnv({ env: {} })),
    Layer.succeed(IdSource, { create: () => crypto.randomUUID() }),
    reporterLayer(report),
    Layer.succeed(ShutdownSignal, { notify: undefined }),
    Layer.succeed(ServiceOrigin, location.origin),
    Layer.succeed(TerminalSocket, openTerminalSocketFromPage),
    Layer.succeed(SettingsChangedElsewhere, filesChangedElsewhere(storage)),
    fixture === undefined ? localStoreLayer(storage) : Layer.empty,
  );
}

const noticeDoors = Effect.acquireRelease(Effect.sync(webNoticeDoors), (doors) =>
  Effect.sync(() => doors.close()),
);

const pageTerminalPorts: TerminalPortSeam<WebSender> = {
  open: (sender, ticket) => {
    const { port1, port2 } = new MessageChannel();
    sender.postMessage({ channel: TERMINAL_PORT_CHANNEL, ticket }, sender.location.origin, [port2]);
    port1.start();

    return {
      post: (message) => port1.postMessage(message),
      onMessage: (listener) => port1.addEventListener("message", (event) => listener(event.data)),
      onClose: (then) => port1.addEventListener("close", then, { once: true }),
      close: () => port1.close(),
    };
  },
  whenGone: () => undefined,
};

interface PlatformHost {
  readonly operator: OperatorClient;
  readonly fork: WebHostOptions["fork"];
}

function platformProcedures(
  http: HttpClient.HttpClient,
  { operator, fork }: PlatformHost,
): PlatformActProcedures<WebSender> {
  const port = actPortFor<WebSender>();
  const feedback = feedbackDelivery({ baseUrl: location.origin });
  const KIND = WINDOW_SURFACE_ACT_KIND;

  return {
    ...refusedPlatformProcedures<WebSender>(),
    ...terminalProcedures<WebSender>({
      host: operator.host,
      ports: pageTerminalPorts,
      createId: () => crypto.randomUUID(),
      fork,
    }),
    [KIND.WINDOW_COPY_TEXT]: port[KIND.WINDOW_COPY_TEXT].handler(({ input }) =>
      copyText(input.words),
    ),
    [KIND.WINDOW_COPY_IMAGE]: port[KIND.WINDOW_COPY_IMAGE].handler(({ input }) =>
      copyPng(Promise.resolve(input.png)),
    ),
    [KIND.WINDOW_COPY_RICH]: port[KIND.WINDOW_COPY_RICH].handler(({ input }) =>
      copyRichText({
        html: input.html,
        text: input.text,
        png: input.png === undefined ? undefined : Promise.resolve(input.png),
      }),
    ),
    [KIND.WINDOW_SAVE_FILE]: port[KIND.WINDOW_SAVE_FILE].handler(({ input }) =>
      downloadText({ name: input.name, text: input.text }),
    ),
    [KIND.WINDOW_FOCUS_PANEL]: port[KIND.WINDOW_FOCUS_PANEL].handler(() => window.focus()),
    [KIND.CONTACT_EMAIL]: port[KIND.CONTACT_EMAIL].handler(() => location.assign(CONTACT_MAILTO)),
    [KIND.FEEDBACK_SEND]: port[KIND.FEEDBACK_SEND].effect(function* ({ input }) {
      return yield* Effect.provideService(
        feedback.deliver(input.submission),
        HttpClient.HttpClient,
        http,
      );
    }),
  };
}

function portDependencies(
  operator: OperatorClient,
  notices: AgentProceduresDependencies["notices"],
  reporter: string,
  tabs: ConnectTabs,
): ActPortDependencies {
  const host = operator.host;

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
      reporterOf: (actor) => (actor.sender === window ? reporter : undefined),
      lastSettings: () => operator.settings(),
      sideEffects: clientSettingSideEffects({ applyLoginItem: () => {} }),
    },
    tasks: {
      acts: operator.acts,
      colorCode: highlightSnippet,
      openExternal: async (url) => tabs.open(url),
      serviceBaseUrl: location.origin,
    },
    workspaces: { openExternal: async (url) => tabs.open(url) },
  };
}

const servedActPort = (
  dependencies: ActPortDependencies,
  procedures: PlatformActProcedures<WebSender>,
  services: Context.Context<never>,
) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      const channel = new MessageChannel();
      createActPortHandler(dependencies, procedures).upgrade(channel.port2, {
        context: () => ({
          actor: { sender: window, panel: true },
          trusted: true,
          "effect/context": services,
        }),
      });
      channel.port2.start();

      return channel;
    }),
    (channel) =>
      Effect.sync(() => {
        channel.port1.close();
        channel.port2.close();
      }),
  ).pipe(Effect.map((channel) => channel.port1));

const composedWeb = (
  fork: WebHostOptions["fork"],
  tab: PageLeave,
  history: RouterHistory,
  linkPlatform: LinkPlatform | undefined,
  fixture: RunProfile | undefined,
  stage: FixtureStage | undefined,
  drawn: Deferred.Deferred<void>,
) =>
  Layer.effect(
    ComposedWebTag,
    Effect.gen(function* () {
      const assembly = yield* HostAssemblyTag;
      const http = yield* HttpClient.HttpClient;
      const services: Context.Context<never> = yield* Effect.context();

      const publicDemo =
        fixture !== undefined &&
        isDemoRun({ profile: fixture, fixtureMode: true, fixtureStage: stage });

      const state = new AppStateStore(
        initialAppState(
          {
            launch: {
              profile: fixture ?? RUN_PROFILE.IDLE,
              ...(stage === undefined ? undefined : { fixtureStage: stage }),
              captureMode: false,
              fixtureMode: fixture !== undefined,
            },
            runMode: runModeFor({ capture: false, fixture: fixture !== undefined }),
            appVersion,
            packaged: true,
            platform: RUN_PLATFORM.WEB,
          },
          false,
          hostCapabilities(assembly.concerns, []),
        ),
        services,
      );

      const tabs = connectTabs(tabBrowser(openTab, tab.leave, history));
      yield* Effect.acquireRelease(Effect.sync(tabs.listen), (stop) => Effect.sync(stop));

      const operator = yield* createOperatorClient({
        report,
        gateway: assembly.gateway,
        acts: assembly.acts,
        nodes: assembly.nodes,
        node: { openExternal: async (url) => tabs.open(url) },
        state,
      });

      yield* linkNetworkWatch({
        state,
        online: tabOnline(),
        regained: operator.host.tasksRegained(),
        report,
      });
      yield* linkSessionReload({ state, reload: () => location.reload() });
      const askUpdate = failedChunkAnswer(staleBuildTab(tab, BUILD_TOO_OLD_WORDS));
      yield* Effect.forkScoped(
        Stream.runForEach(
          Stream.changes(Stream.map(state.changes, ({ network }) => network.updateNeeded === true)),
          (needed) => (needed ? askUpdate() : Effect.void),
        ),
      );

      const doors = yield* noticeDoors;

      const sayNotifications = (status: NotificationsStatus) => {
        if (state.snapshot().notifications.status !== status) {
          state.update({ notifications: { status } });
        }
      };

      yield* Effect.acquireRelease(
        Effect.sync(() =>
          onTabShownChanged((shown) => {
            if (shown) sayNotifications(tabNotificationsStatus());
          }),
        ),
        (stop) => Effect.sync(stop),
      );

      const askForNotifications = () => {
        void askTabNotifications().then(sayNotifications, () =>
          sayNotifications(tabNotificationsStatus()),
        );
      };

      const notices = yield* linkClientNotices({
        state,
        host: operator.host,
        taskList: assembly.taskListMoves,
        presenter: {
          openMachineCommandAsk: () => window.focus(),
          openPlace: (place) => {
            window.focus();
            made.events.onShowLink({ workspace: "", place });
          },
        },
        onPanelFocusChanged: onTabShownChanged,
        report,
        remindsLater: false,
      }).pipe(Effect.provideService(AgentNoticeDoors, doors));

      const count: AppPlatform["recordSurfaceEvent"] = (name, properties) => {
        if (fixture !== undefined) return;
        fork(
          Effect.catchCause(operator.host.recordEvent(name, properties), (cause) =>
            Effect.sync(() => report(`A surface event was not counted: ${Cause.pretty(cause)}`)),
          ),
        );
      };

      const made = yield* createInProcessBridge({
        state,
        windowFacts: () => ({ fullScreen: document.fullscreenElement !== null }),
        reports: { notifyReady: settleAfterFrame(drawn), recordSurfaceEvent: count },
        report,
      });

      const actPort = yield* servedActPort(
        portDependencies(operator, notices, crypto.randomUUID(), tabs),
        platformProcedures(http, { operator, fork }),
        services,
      );

      const platform = webPlatform(
        {
          recordSurfaceEvent: count,
          unsavedWork: tab.unsavedWork,
          unsavedDescriptionWords: tab.unsavedDescriptionWords,
          askForNotifications,
        },
        linkPlatform,
      );

      return {
        bridge: made.bridge,
        actPort,
        actPortClient: tabs.portClient,
        platform:
          fixture === undefined
            ? platform
            : {
                ...platform,
                applySessionReplay: () => undefined,
                pageFrameUrl: () => new URL(PAGE_IN_MAC_APP_PATH, location.origin).href,
                openBrowserLive: openStagedBrowserLive,
                ...(publicDemo ? { openGitHub: inviteFromDemo } : undefined),
              },
        operator,
      };
    }),
  );

export function composeWeb(
  options: WebHostOptions,
): Layer.Layer<WebHostTag | HostTag, DuplicateGatewayMethod | DuplicateHostAct> {
  const { httpClient, fork, linkPlatform, history } = options;
  const tab = tabLeave();
  const fixture = options.fixture?.profile;
  const storage = fixture === undefined ? tabStorage() : memoryStorage();
  const stage = options.fixture?.stage;
  const drawn = Deferred.makeUnsafe<void>();

  const assembly = Layer.provide(
    hostAssemblyLayer([HOST_PLATFORM_CONCERN.TERMINALS]),
    Layer.mergeAll(
      Layer.provideMerge(hostKernelLayer, seamLayers(storage, fixture, drawn)),
      localStorageFileSystem(storage),
      Path.layer,
      httpClient,
      Layer.provide(cookieAccountSourceLayer(cookieDoor(tab, history)), httpClient),
    ),
  ).pipe(Layer.provideMerge(serviceReachLayer));

  const launched = Layer.unwrap(
    Effect.map(ComposedWebTag, (web) =>
      Layer.mergeAll(
        Layer.succeed(WebHostTag, {
          bridge: web.bridge,
          actPort: web.actPort,
          actPortClient: web.actPortClient,
          platform: web.platform,
        }),
        effectServiceLayer(web.operator, report),
      ).pipe(Layer.provideMerge(hostStandingLayer)),
    ),
  );

  const staleBuild = Layer.effectDiscard(
    Effect.forkScoped(
      Effect.suspend(() =>
        Stream.runForEach(
          Stream.fromEventListener(window, PRELOAD_ERROR),
          failedChunkAnswer(staleBuildTab(tab, PART_DID_NOT_LOAD)),
        ),
      ),
    ),
  );

  return Layer.merge(launched, staleBuild).pipe(
    Layer.provideMerge(composedWeb(fork, tab, history, linkPlatform, fixture, stage, drawn)),
    Layer.provideMerge(assembly),
    Layer.provide(httpClient),
  );
}
