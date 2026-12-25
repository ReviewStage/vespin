import { PRODUCT_EVENT, PRODUCT_PLATFORM, type ProductEvent } from "@repo/features/analytics";
import {
  ConfigProvider,
  Context,
  Effect,
  ErrorReporter,
  Layer,
  Path,
  Stream,
  SubscriptionRef,
} from "effect";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import {
  type ActPortDependencies,
  createActPortHandler,
  refusedPlatformProcedures,
  WindowPushes,
} from "../act-port/index.js";
import { AgentNoticeDoors, type AgentNoticeDoorsSurface } from "../agent-notices.js";
import type { AppStateRead, AppStateSnapshot, TaskListRowsWanted } from "../app-state.js";
import {
  AppStateStore,
  createOperatorClient,
  initialAppState,
  linkClientNotices,
  linkNetworkWatch,
  type OperatorClient,
  publishAppStateChanges,
  serviceReachLayer,
} from "../client/index.js";
import { hostAssemblyLayer } from "../compose-host.js";
import type { DuplicateGatewayMethod, DuplicateHostAct } from "../composer.js";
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
  ShutdownSignal,
  StateRoot,
} from "../effect/seams.js";
import { FirstDrawn } from "../first-drawn.js";
import type { LocalStoreBackend } from "../local-copy.js";
import { runModeFor } from "../run-mode.js";
import { effectServiceLayer } from "../service-layer.js";
import { plainCodeLines } from "../task-code-remote.js";
import { localStorageFileSystem } from "../web-store/local-storage-file-system.js";
import { followedAccountSourceLayer } from "./followed-account-source.js";
import type { ShellDoors } from "./shell-port.js";
import type { ShellState } from "./shell-state.js";

const STATE_ROOT = "/app";

const WINDOW = Symbol("the shell's window");

const COUNTED_BY_SHELL: ReadonlySet<ProductEvent["name"]> = new Set([
  PRODUCT_EVENT.APP_LAUNCH,
  PRODUCT_EVENT.APP_DAY_ACTIVE,
  PRODUCT_EVENT.ACCOUNT_SIGN_IN,
  PRODUCT_EVENT.KEPT_SIZE,
]);

const SILENT_DOORS: AgentNoticeDoorsSurface = {
  post: () => undefined,
  badge: () => undefined,
  waitingCount: () => undefined,
  chime: () => undefined,
};

export interface ShellClientOptions {
  readonly shell: SubscriptionRef.SubscriptionRef<ShellState>;
  readonly doors: ShellDoors;
  readonly serviceBaseUrl: string;
  readonly storage: Storage;
  readonly store: Layer.Layer<LocalStoreBackend> | Layer.Layer<never>;
  readonly drawn: Effect.Effect<void>;
  readonly onFocusChanged: (listener: (focused: boolean) => void) => () => void;
  readonly port: MessagePort;
  readonly report: (message: string) => void;
}

export interface ShellClient {
  readonly requestAppState: () => Promise<AppStateRead>;
  readonly pageTaskList: (ask: number) => void;
  readonly wantTaskListRows: (ask: number, wanted: TaskListRowsWanted) => void;
}

export class ShellClientTag extends Context.Service<ShellClientTag, ShellClient>()(
  "@repo/host/ShellClient",
) {}

interface ComposedShellClient extends ShellClient {
  readonly operator: OperatorClient;
}

class ComposedShellClientTag extends Context.Service<ComposedShellClientTag, ComposedShellClient>()(
  "@repo/host/ComposedShellClient",
) {}

function seamLayers(options: ShellClientOptions) {
  const { doors, serviceBaseUrl, report } = options;
  const { run } = SubscriptionRef.getUnsafe(options.shell).slices;

  return Layer.mergeAll(
    Layer.succeed(StateRoot, STATE_ROOT),
    Layer.succeed(FirstDrawn, options.drawn),
    Layer.succeed(RunMode, runModeFor({ capture: false, fixture: false })),
    Layer.succeed(AppIdentity, {
      appVersion: run.appVersion,
      packaged: run.packaged,
      platform: PRODUCT_PLATFORM.DESKTOP,
    }),
    Layer.succeed(PlatformEventCapture, (event) => {
      if (!COUNTED_BY_SHELL.has(event.name)) doors.count(event);
    }),
    Layer.succeed(Environment, ConfigProvider.fromEnv({ env: {} })),
    Layer.succeed(IdSource, { create: () => crypto.randomUUID() }),
    Layer.succeed(ExternalOpener, { open: (url) => doors.openExternal(url) }),
    reporterLayer(report),
    Layer.succeed(ShutdownSignal, { notify: undefined }),
    Layer.succeed(ServiceOrigin, serviceBaseUrl),
    options.store,
  );
}

function portDependencies(
  operator: OperatorClient,
  notices: ActPortDependencies["agents"]["notices"],
  pushes: WindowPushes,
  { doors, serviceBaseUrl }: ShellClientOptions,
): ActPortDependencies {
  const { host, acts } = operator;
  const openExternal = (url: string) => doors.openExternal(url);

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
      reporterOf: () => undefined,
      lastSettings: () => operator.settings(),
      applyLoginItem: () => undefined,
    },
    tasks: {
      acts,
      colorCode: (_language, code) => Effect.succeed(plainCodeLines(code)),
      openExternal,
      serviceBaseUrl,
    },
    workspaces: { openExternal },
  };
}

const composedShellClient = (options: ShellClientOptions) =>
  Layer.effect(
    ComposedShellClientTag,
    Effect.gen(function* () {
      const { shell, doors, port, report } = options;
      const assembly = yield* HostAssemblyTag;
      const services: Context.Context<never> = yield* Effect.context();
      const { slices } = SubscriptionRef.getUnsafe(shell);

      const state = new AppStateStore(
        initialAppState(
          {
            launch: {
              profile: slices.run.profile,
              captureMode: slices.run.captureMode,
              fixtureMode: slices.run.fixtureMode,
            },
            runMode: runModeFor({ capture: false, fixture: false }),
            appVersion: slices.run.appVersion,
            packaged: slices.run.packaged,
            platform: slices.run.platform,
          },
          false,
          slices.run.capabilities,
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
        online: Stream.map(SubscriptionRef.changes(shell), ({ online }) => online),
        regained: operator.host.tasksRegained(),
        report,
      });

      const resync = Effect.runForkWith(services);
      yield* Effect.acquireRelease(
        Effect.sync(() => doors.onWoke(() => void resync(operator.host.tasksResync()))),
        (stop) => Effect.sync(stop),
      );

      const notices = yield* linkClientNotices({
        state,
        host: operator.host,
        acts: operator.acts,
        accountInboxFollow: assembly.accountInboxFollow,
        taskList: assembly.taskListMoves,
        presenter: { openMachineCommandAsk: () => undefined, openPlace: () => undefined },
        onPanelFocusChanged: options.onFocusChanged,
        report,
        remindsLater: true,
      }).pipe(Effect.provideService(AgentNoticeDoors, SILENT_DOORS));

      const pushes = new WindowPushes();

      const document = (): AppStateSnapshot => ({
        ...state.snapshot(),
        ...SubscriptionRef.getUnsafe(shell).slices,
      });

      yield* Effect.forkScoped(
        Stream.runForEach(
          Stream.changes(Stream.map(SubscriptionRef.changes(shell), (told) => told.slices)),
          () => Effect.sync(() => state.touch()),
        ),
      );
      yield* publishAppStateChanges(
        state,
        () => Effect.sync(() => pushes.pushState(WINDOW, document(), state.taskList())),
        report,
      );

      createActPortHandler(
        portDependencies(operator, notices, pushes, options),
        refusedPlatformProcedures(),
      ).upgrade(port, {
        context: () => ({
          actor: { sender: WINDOW, panel: true },
          trusted: true,
          "effect/context": services,
        }),
      });
      port.start();

      return {
        operator,
        requestAppState: async () => {
          const read = document();
          const shown = pushes.readWhole(WINDOW, read, state.taskList());

          return {
            ...read,
            taskList: shown.parts,
            ...(shown.more ? { taskListMore: true as const } : undefined),
            ...(shown.answered > 0 ? { taskListAnswered: shown.answered } : undefined),
          };
        },
        pageTaskList: (ask) => pushes.askPage(WINDOW, ask),
        wantTaskListRows: (ask, wanted) => pushes.wantRows(WINDOW, ask, wanted),
      };
    }),
  );

const reportedFailures = (report: (message: string) => void) =>
  ErrorReporter.layer([
    ErrorReporter.make(({ error, attributes }) =>
      report(`${error.message} ${JSON.stringify(attributes)}`),
    ),
  ]);

export function shellClientLayer(
  options: ShellClientOptions,
): Layer.Layer<ShellClientTag | HostTag, DuplicateGatewayMethod | DuplicateHostAct> {
  const { shell, doors, storage, report } = options;

  const http = FetchHttpClient.layer.pipe(
    Layer.provideMerge(Layer.succeed(FetchHttpClient.Fetch, doors.fetch)),
  );

  const account = followedAccountSourceLayer({
    now: () => SubscriptionRef.getUnsafe(shell).account,
    changes: Stream.changes(
      Stream.map(SubscriptionRef.changes(shell), ({ account: told }) => told),
    ),
  });

  const assembly = Layer.provide(
    hostAssemblyLayer([]),
    Layer.mergeAll(
      Layer.provideMerge(hostKernelLayer, seamLayers(options)),
      localStorageFileSystem(storage),
      Path.layer,
      account,
    ),
  ).pipe(Layer.provideMerge(serviceReachLayer));

  const launched = Layer.unwrap(
    Effect.map(ComposedShellClientTag, ({ operator, ...client }) =>
      Layer.merge(Layer.succeed(ShellClientTag, client), effectServiceLayer(operator, report)).pipe(
        Layer.provideMerge(hostStandingLayer),
      ),
    ),
  );

  return launched.pipe(
    Layer.provideMerge(composedShellClient(options)),
    Layer.provideMerge(assembly),
    Layer.provide(http),
    Layer.provideMerge(reportedFailures(report)),
  );
}
