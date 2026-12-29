import { PRODUCT_PLATFORM } from "@repo/features/analytics";
import { readerZone } from "@repo/features/date-mention";
import { feedbackDelivery } from "@repo/features/feedback";
import type { LinkDestination } from "@repo/features/link-grammar";
import { transfer } from "comlink";
import { Cause, ConfigProvider, Context, Effect, Layer, Path, type Scope, Stream } from "effect";
import * as HttpClient from "effect/http/HttpClient";
import {
  type ActPortDependencies,
  actPortFor,
  createActPortHandler,
  type PlatformActProcedures,
  refusedPlatformProcedures,
  type TerminalPortSeam,
  terminalProcedures,
  type WindowPushes,
} from "../act-port/index.js";
import {
  type AgentNotice,
  AgentNoticeDoors,
  type AgentNoticeDoorsSurface,
  type AgentNotices,
} from "../agent-notices.js";
import { type AppStateSnapshot, RUN_PROFILE, type RunProfile } from "../app-state.js";
import {
  AppStateStore,
  createOperatorClient,
  initialAppState,
  linkClientNotices,
  linkNetworkWatch,
  linkSessionReload,
  type OperatorClient,
  serviceReachLayer,
} from "../client/index.js";
import { hostAssemblyLayer } from "../compose-host.js";
import type { DuplicateGatewayMethod, DuplicateHostAct } from "../composer.js";
import { CONTACT_MAILTO, WINDOW_SURFACE_ACT_KIND } from "../contract/index.js";
import { type CookieSessionDoor, cookieAccountSourceLayer } from "../cookie-account-source.js";
import { HostAssemblyTag, type HostTag, hostStandingLayer } from "../effect/host.js";
import { hostKernelLayer } from "../effect/kernel.js";
import {
  AppIdentity,
  Environment,
  ExternalOpener,
  IdSource,
  PlatformEventCapture,
  RunMode,
  reporterLayer,
  ServiceOrigin,
  SettingsChangedElsewhere,
  StateRoot,
  TerminalSocket,
} from "../effect/seams.js";
import { FirstDrawn } from "../first-drawn.js";
import type { FixtureStage } from "../fixture-stage.js";
import { HOST_PLATFORM_CONCERN, hostCapabilities } from "../host-concerns.js";
import { runModeFor } from "../run-mode.js";
import { effectServiceLayer } from "../service-layer.js";
import { highlightSnippet } from "../task-code.js";
import { openTerminalSocketOver } from "../web-socket-terminal.js";
import { localStorageFileSystem } from "../web-store/local-storage-file-system.js";
import { webStoreLayer } from "../web-store/web-store-layer.js";
import { type HostPage, type PageHeard, toldStream } from "./page.js";

const STATE_ROOT = "/app";

const RUN_PLATFORM = { WEB: "web" } as const;

export const PAGE = Symbol("the tab's page");

type PageSender = typeof PAGE;

export interface WebHostRun {
  readonly origin: string;
  readonly appVersion: string;
  readonly fixture?:
    | { readonly profile: RunProfile; readonly stage?: FixtureStage | undefined }
    | undefined;
}

export interface WebHostOptions {
  readonly run: WebHostRun;
  readonly page: HostPage;
  readonly heard: PageHeard;
  readonly storage: Storage;
  readonly httpClient: Layer.Layer<HttpClient.HttpClient>;
  readonly fork: (effect: Effect.Effect<void>) => void;
  readonly openPlace: (place: LinkDestination) => void;
  readonly report: (message: string) => void;
}

export interface WebClient {
  readonly state: AppStateStore;
  readonly operator: OperatorClient;
  readonly snapshot: () => AppStateSnapshot;
  readonly servesActs: (
    port: MessagePort,
    pushes: WindowPushes,
  ) => Effect.Effect<void, never, Scope.Scope>;
}

export class WebClientTag extends Context.Service<WebClientTag, WebClient>()(
  "@repo/host/WebClient",
) {}

function cookieDoor(page: HostPage, heard: PageHeard): CookieSessionDoor {
  return {
    currentAddress: Effect.promise(async () => page.currentAddress()),
    navigate: (url, signingIn) => Effect.promise(async () => page.leaveFor(url, signingIn)),
    returnedFromSignIn: Effect.promise(async () => page.takeSignInLeft()),
    revisits: toldStream(heard.revisited),
  };
}

function seamLayers({ run, page, heard, storage, report }: WebHostOptions) {
  return Layer.mergeAll(
    Layer.succeed(StateRoot, STATE_ROOT),
    Layer.succeed(FirstDrawn, Stream.runDrain(Stream.take(toldStream(heard.drawn), 1))),
    Layer.succeed(RunMode, runModeFor({ capture: false, fixture: run.fixture !== undefined })),
    Layer.succeed(AppIdentity, {
      appVersion: run.appVersion,
      packaged: true,
      platform: PRODUCT_PLATFORM.WEB,
      deviceZone: readerZone,
    }),
    Layer.succeed(PlatformEventCapture, (event) => void page.count(event)),
    Layer.succeed(Environment, ConfigProvider.fromEnv({ env: {} })),
    Layer.succeed(IdSource, { create: () => crypto.randomUUID() }),
    Layer.succeed(ExternalOpener, { open: async (url, _landing, press) => page.open(url, press) }),
    reporterLayer(report),
    Layer.succeed(ServiceOrigin, run.origin),
    Layer.succeed(
      TerminalSocket,
      openTerminalSocketOver((url) => new WebSocket(url)),
    ),
    Layer.succeed(SettingsChangedElsewhere, toldStream(heard.filesChanged)),
    run.fixture === undefined ? webStoreLayer(storage) : Layer.empty,
  );
}

function pageTerminalPorts(page: HostPage): TerminalPortSeam<PageSender> {
  return {
    open: (_sender, ticket) => {
      const { port1, port2 } = new MessageChannel();
      void page.attachTerminal(ticket, transfer(port2, [port2]));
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
}

function platformProcedures(
  { page, run, fork }: WebHostOptions,
  operator: OperatorClient,
  http: HttpClient.HttpClient,
): PlatformActProcedures<PageSender> {
  const port = actPortFor<PageSender>();
  const feedback = feedbackDelivery({ baseUrl: run.origin });
  const KIND = WINDOW_SURFACE_ACT_KIND;

  return {
    ...refusedPlatformProcedures<PageSender>(),
    ...terminalProcedures<PageSender>({
      host: operator.host,
      ports: pageTerminalPorts(page),
      createId: () => crypto.randomUUID(),
      fork,
    }),
    [KIND.WINDOW_COPY_TEXT]: port[KIND.WINDOW_COPY_TEXT].handler(({ input }) =>
      page.copyText(input.words),
    ),
    [KIND.WINDOW_COPY_IMAGE]: port[KIND.WINDOW_COPY_IMAGE].handler(({ input }) =>
      page.copyImage(input.png),
    ),
    [KIND.WINDOW_COPY_RICH]: port[KIND.WINDOW_COPY_RICH].handler(({ input }) =>
      page.copyRich(input),
    ),
    [KIND.WINDOW_SAVE_FILE]: port[KIND.WINDOW_SAVE_FILE].handler(({ input }) =>
      page.saveFile(input),
    ),
    [KIND.WINDOW_FOCUS_PANEL]: port[KIND.WINDOW_FOCUS_PANEL].handler(() => page.focus()),
    [KIND.CONTACT_EMAIL]: port[KIND.CONTACT_EMAIL].handler(() => page.openMail(CONTACT_MAILTO)),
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
  { page, run }: WebHostOptions,
  { host, acts, ...operator }: OperatorClient,
  notices: AgentNotices,
  reporter: string,
  pushes: WindowPushes,
): ActPortDependencies {
  const openExternal = async (url: string, _landing?: string, press?: string) =>
    page.open(url, press);

  return {
    account: {
      host,
      acts,
      haltSessionReplay: operator.haltSessionReplay,
      resumeSessionReplay: operator.resumeSessionReplay,
    },
    acts,
    agents: { notices },
    pushes,
    settings: {
      host,
      acts,
      reporterOf: (actor) => (actor.sender === PAGE ? reporter : undefined),
      lastSettings: () => operator.settings(),
      applyLoginItem: () => {},
    },
    tasks: { acts, colorCode: highlightSnippet, openExternal, serviceBaseUrl: run.origin },
    workspaces: { openExternal },
  };
}

function noticeDoors(page: HostPage, heard: PageHeard): AgentNoticeDoorsSurface {
  const clicks = new Map<number, AgentNotice["onClick"]>();
  let posted = 0;

  heard.noticeClicked.onTold((id) => {
    clicks.get(id)?.();
    clicks.delete(id);
  });

  return {
    post: ({ title, body, onClick }) => {
      const id = ++posted;
      clicks.set(id, onClick);
      void page.notice({ id, title, body });
    },
    badge: (badge) => void page.badge(badge),
    waitingCount: () => undefined,
    chime: (sound) => void page.chime(sound),
  };
}

const webClientLayer = (options: WebHostOptions) =>
  Layer.effect(
    WebClientTag,
    Effect.gen(function* () {
      const { run, page, heard, fork, openPlace, report } = options;
      const { fixture } = run;
      const assembly = yield* HostAssemblyTag;
      const http = yield* HttpClient.HttpClient;
      const services: Context.Context<never> = yield* Effect.context();

      const state = new AppStateStore(
        initialAppState(
          {
            launch: {
              profile: fixture?.profile ?? RUN_PROFILE.IDLE,
              ...(fixture?.stage === undefined ? undefined : { fixtureStage: fixture.stage }),
              captureMode: false,
              fixtureMode: fixture !== undefined,
            },
            runMode: runModeFor({ capture: false, fixture: fixture !== undefined }),
            appVersion: run.appVersion,
            packaged: true,
            platform: RUN_PLATFORM.WEB,
          },
          false,
          hostCapabilities(assembly.concerns, []),
        ),
        services,
      );

      const operator = createOperatorClient({
        report,
        gateway: assembly.gateway,
        acts: assembly.acts,
        state,
      });

      yield* linkNetworkWatch({
        state,
        online: toldStream(heard.online),
        regained: operator.host.tasksRegained(),
        report,
      });
      yield* linkSessionReload({ state, reload: () => void page.reload() });
      yield* Effect.forkScoped(
        Stream.runForEach(
          Stream.changes(Stream.map(state.changes, ({ network }) => network.updateNeeded === true)),
          (needed) => (needed ? Effect.promise(async () => page.askUpdate()) : Effect.void),
        ),
      );

      const listening = <Value>(
        told: { readonly onTold: (listener: (value: Value) => void) => () => void },
        listener: (value: Value) => void,
      ) =>
        Effect.acquireRelease(
          Effect.sync(() => told.onTold(listener)),
          (stop) => Effect.sync(stop),
        );

      yield* listening(heard.notifications, (status) => {
        if (state.snapshot().notifications.status !== status) {
          state.update({ notifications: { status } });
        }
      });

      yield* listening(heard.surfaceEvent, (event) => {
        if (fixture !== undefined) return;
        fork(
          Effect.catchCause(event(operator.host), (cause) =>
            Effect.sync(() => report(`A surface event was not counted: ${Cause.pretty(cause)}`)),
          ),
        );
      });

      const notices = yield* linkClientNotices({
        state,
        host: operator.host,
        acts: operator.acts,
        accountInboxFollow: assembly.accountInboxFollow,
        taskList: assembly.taskListMoves,
        presenter: { openMachineCommandAsk: () => void page.focus(), openPlace },
        onPanelFocusChanged: heard.shown.onTold,
        report,
        remindsLater: true,
      }).pipe(Effect.provideService(AgentNoticeDoors, noticeDoors(page, heard)));

      const reporter = crypto.randomUUID();

      const servesActs: WebClient["servesActs"] = (port, pushes) =>
        Effect.acquireRelease(
          Effect.sync(() => {
            createActPortHandler(
              portDependencies(options, operator, notices, reporter, pushes),
              platformProcedures(options, operator, http),
            ).upgrade(port, {
              context: () => ({
                actor: { sender: PAGE, panel: true },
                trusted: true,
                "effect/context": services,
              }),
            });
            port.start();
          }),
          () => Effect.sync(() => port.close()),
        );

      return {
        state,
        operator,
        snapshot: () => ({
          ...state.snapshot(),
          window: { fullScreen: heard.fullScreen.now() ?? false },
        }),
        servesActs,
      };
    }),
  );

export function webHostLayer<Served>(
  options: WebHostOptions,
  served: Layer.Layer<Served, never, WebClientTag>,
): Layer.Layer<Served | HostTag, DuplicateGatewayMethod | DuplicateHostAct> {
  const { page, heard, storage, httpClient, report } = options;

  const assembly = Layer.provide(
    hostAssemblyLayer([HOST_PLATFORM_CONCERN.TERMINALS]),
    Layer.mergeAll(
      Layer.provideMerge(hostKernelLayer, seamLayers(options)),
      localStorageFileSystem(storage),
      Path.layer,
      httpClient,
      Layer.provide(cookieAccountSourceLayer(cookieDoor(page, heard)), httpClient),
    ),
  ).pipe(Layer.provideMerge(serviceReachLayer));

  const service = Layer.unwrap(
    Effect.map(WebClientTag, ({ operator }) => effectServiceLayer(operator, report)),
  );

  return service.pipe(
    Layer.provideMerge(hostStandingLayer),
    Layer.provideMerge(served),
    Layer.provideMerge(webClientLayer(options)),
    Layer.provideMerge(assembly),
    Layer.provide(httpClient),
  );
}
