import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import type { ProductEventPropertiesFor } from "@repo/features/analytics";
import type {
  BrowserLivePortOutbound,
  BrowserLivePortTicket,
} from "@repo/features/browser-live-acts";
import { CLI_RELEASE } from "@repo/features/cli-release";
import { deviceAgentCheckoutPaths } from "@repo/features/device-agent-wire";
import type { FeedBadge } from "@repo/features/inbox-feed-model";
import {
  BROWSER_LIVE_PORT_CHANNEL,
  TERMINAL_PORT_CHANNEL,
} from "@repo/features/live-port-channels";
import { workingAgentCount } from "@repo/features/tasks-view";
import type { TerminalPortOutbound, TerminalPortTicket } from "@repo/features/terminal-acts";
import {
  browserLiveProcedures,
  createActPortHandler,
  forwardedPlatformProcedures,
  macShellProcedures,
  terminalProcedures,
  WindowPushes,
} from "@repo/host/act-port";
import { AgentNoticeDoors, type AgentNoticeDoorsSurface } from "@repo/host/agent-notices";
import {
  AppStateStore,
  createOperatorClient,
  initialAppState,
  linkClientNotices,
  linkNetworkWatch,
  publishAppStateChanges,
} from "@repo/host/client";
import {
  ALL_CLIENT_CAPABILITIES,
  HostAssemblyTag,
  hostCapabilities,
  hostStandingLayer,
  type LoopStallsSeam,
  layersInOrder,
} from "@repo/host/effect";
import { actsTimed, IPC_LINK, type IpcAct } from "@repo/host/ipc-metrics";
import type { IpcTimed } from "@repo/host/ipc-timing";
import type { KeptStoreRequest } from "@repo/host/kept-sqlite-remote";
import { type MainSleeps, stallClockMs } from "@repo/host/main-stall";
import { type PortTable, portTable, servePortTable, told } from "@repo/host/port-table";
import { startedEarly } from "@repo/host/process-asking";
import { effectServiceLayer } from "@repo/host/service-layer";
import { taskCodeProcessColoring } from "@repo/host/task-code-remote";
import { HOST_CAPABILITY } from "@repo/settings";
import { keepIdentity } from "@repo/wire";
import {
  Context,
  Deferred,
  Effect,
  Equal,
  Exit,
  Layer,
  ManagedRuntime,
  type Scope,
  Stream,
  SubscriptionRef,
  type Tracer,
} from "effect";
import {
  type FollowedState,
  HOST_POST,
  type HostAnswers,
  type HostFacts,
  type HostPost,
  type MainAnswers,
} from "./host-contract";
import { hostAssemblyLayerFor, KeptStoreProcess } from "./host-layer";
import { HOST_SCRIPT, type SpawnHostScript } from "./host-scripts";
import { type HostWindow, HostWindows, windowPorts } from "./host-windows";
import { hostedConnection } from "./hosted-connection";
import { spawnMacShell } from "./mac-shell";
import type { HostPort } from "./window-line";

export interface HostPlace {
  readonly scripts: SpawnHostScript;
  readonly loopStalls: LoopStallsSeam;
  readonly sleeps: MainSleeps;
  readonly tracer: Tracer.Tracer;
  readonly errorReporting: Layer.Layer<never>;
  readonly followReports: (state: AppStateStore) => Effect.Effect<void, never, Scope.Scope>;
}

type Opening = Omit<Extract<HostPost, { readonly kind: typeof HOST_POST.OPEN }>, "kind"> & {
  readonly place: HostPlace;
  readonly main: PortTable<MainAnswers>;
  readonly drawn: Deferred.Deferred<void>;
};

interface StandingDesktopHost {
  readonly windows: HostWindows;
  readonly answers: HostAnswers;
}

class DesktopHostTag extends Context.Service<DesktopHostTag, StandingDesktopHost>()(
  "@repo/desktop/DesktopHost",
) {}

function clientCapabilities(fixtureMode: boolean) {
  return ALL_CLIENT_CAPABILITIES.filter(
    (capability) =>
      capability !== HOST_CAPABILITY.CLI_INSTALL || fixtureMode || CLI_RELEASE !== undefined,
  );
}

const followedByMain = Effect.fnUntraced(function* (
  now: Effect.Effect<FollowedState>,
  moves: Stream.Stream<unknown>,
  main: Pick<PortTable<MainAnswers>, "follow">,
) {
  let followed: FollowedState | undefined;

  const tell = Effect.flatMap(now, (state) => {
    const next = followed === undefined ? state : keepIdentity(followed, state);

    if (next === followed) return Effect.void;
    followed = next;

    return Effect.ignore(Effect.tryPromise(() => main.follow(next)));
  });

  yield* tell;
  yield* Effect.forkScoped(Stream.runForEach(moves, () => tell));
});

function mainNoticeDoors(main: PortTable<MainAnswers>) {
  const clicks = new Map<string, () => void>();
  let shown: FeedBadge | undefined;

  const doors: AgentNoticeDoorsSurface = {
    post: ({ title, body, onClick }) => {
      const id = randomUUID();
      clicks.set(id, onClick);
      told(main.postNotice({ id, title, body }));
    },
    badge: (badge) => {
      if (shown !== undefined && Equal.equals(shown, badge)) return;
      shown = badge;
      told(main.badge(badge));
    },
    waitingCount: () => undefined,
    chime: (sound) => told(main.chime(sound)),
  };

  const ended: HostAnswers["noticeEnded"] = ({ id, clicked }) => {
    const click = clicks.get(id);
    clicks.delete(id);

    if (clicked) click?.();
  };

  return { doors, ended };
}

function panelFocus(focusedNow: boolean) {
  const heard = new Set<(focused: boolean) => void>();
  let focused = focusedNow;

  return {
    follow: (listener: (focused: boolean) => void) => {
      heard.add(listener);

      if (focused) listener(true);

      return () => {
        heard.delete(listener);
      };
    },
    moved: (next: boolean) => {
      focused = next;

      for (const listener of [...heard]) listener(next);
    },
  };
}

const standingHost = Effect.fnUntraced(function* (opening: Opening) {
  const { facts, shell, main, drawn, place } = opening;
  const host = yield* HostAssemblyTag;
  const services: Context.Context<never> = yield* Effect.context();
  const report = (message: string) => told(main.report({ message }));

  const run = <A>(effect: Effect.Effect<A>): Promise<A> =>
    Effect.runPromiseWith(services)(Effect.withErrorReporting(effect, { defectsOnly: true }));

  const state = new AppStateStore(
    {
      ...initialAppState(
        facts,
        facts.installSupported,
        hostCapabilities(host.concerns, clientCapabilities(facts.launch.fixtureMode)),
      ),
      ...shell,
    },
    services,
  );

  yield* place.followReports(state);

  const operator = createOperatorClient({
    report,
    gateway: host.gateway,
    acts: host.acts,
    state,
  });

  const focus = panelFocus(opening.focused);
  const { doors, ended } = mainNoticeDoors(main);

  const notices = yield* linkClientNotices({
    state,
    host: operator.host,
    acts: operator.acts,
    accountInboxFollow: host.accountInboxFollow,
    taskList: host.taskListMoves,
    presenter: {
      openMachineCommandAsk: () => told(main.focusPanels()),
      openPlace: (to) => told(main.showPlace(to)),
    },
    onPanelFocusChanged: focus.follow,
    report,
    remindsLater: true,
  }).pipe(Effect.provideService(AgentNoticeDoors, doors));

  const online = yield* SubscriptionRef.make(opening.online);

  if (facts.runMode.sendsNetwork) {
    yield* linkNetworkWatch({
      state,
      online: SubscriptionRef.changes(online),
      regained: operator.host.tasksRegained(),
      report,
    });
  }

  const terminalPorts = windowPorts<TerminalPortTicket, TerminalPortOutbound>(
    TERMINAL_PORT_CHANNEL,
  );

  const pushes = new WindowPushes<HostWindow>();
  const openExternal = (url: string) => main.openExternal(url);

  const acts = createActPortHandler<HostWindow>(
    {
      account: {
        host: operator.host,
        acts: operator.acts,
        haltSessionReplay: operator.haltSessionReplay,
        resumeSessionReplay: operator.resumeSessionReplay,
        askBeforeSignOut: () => main.askBeforeSignOut(),
      },
      acts: operator.acts,
      agents: { notices },
      pushes,
      settings: {
        host: operator.host,
        acts: operator.acts,
        reporterOf: (actor) => windows.reporterOf(actor),
        lastSettings: () => operator.settings(),
        applyLoginItem: (openAtLogin) => told(main.openAtLogin(openAtLogin)),
      },
      tasks: {
        acts: operator.acts,
        colorCode: yield* taskCodeProcessColoring(place.scripts(HOST_SCRIPT.CODE_COLORING)),
        openExternal,
        serviceBaseUrl: facts.hostedServiceBaseUrl,
      },
      workspaces: { openExternal },
    },
    {
      ...forwardedPlatformProcedures<HostWindow>((window) => window.platform),
      ...browserLiveProcedures<HostWindow>({
        host: operator.host,
        ports: windowPorts<BrowserLivePortTicket, BrowserLivePortOutbound>(
          BROWSER_LIVE_PORT_CHANNEL,
        ),
        createId: randomUUID,
        run,
      }),
      ...macShellProcedures<HostWindow>({
        mirror: (agentId) => operator.host.mirrorEnsure({ agentId }),
        checkout: (agentId, repository, own) =>
          deviceAgentCheckoutPaths(os.homedir(), agentId, repository, own).find((folder) =>
            fs.existsSync(folder),
          ),
        spawn: (folder, cols, rows, command) =>
          spawnMacShell(facts.nativeDirectory, folder, cols, rows, command),
        ports: terminalPorts,
        createId: randomUUID,
        sleep: Effect.sleep,
      }),
      ...terminalProcedures<HostWindow>({
        host: operator.host,
        ports: terminalPorts,
        createId: randomUUID,
        fork: (effect) => void run(effect),
      }),
    },
  );

  const windows = new HostWindows({
    state,
    pushes,
    acts,
    services,
    bootstrapped: () => run(Effect.asVoid(operator.readBootstrap())),
  });

  const answers: HostAnswers = {
    shell: (moved) => state.update(moved),
    online: (found) => {
      hostedConnection.networkSaid(found);
      void run(SubscriptionRef.set(online, found));
    },
    focused: focus.moved,
    suspended: ({ at }) => place.sleeps.suspended(at),
    woke: ({ slept }) => {
      if (slept) {
        place.sleeps.resumed(stallClockMs());
        hostedConnection.reconnect();
        void run(operator.host.terminalWake());
        void run(operator.acts.HOSTS_PRESENCE_FOLLOW.retry(undefined));
      }

      void run(slept ? operator.host.tasksRegained() : operator.host.tasksResync());
    },
    drawn: () => {
      Deferred.doneUnsafe(drawn, Exit.void);
    },
    windowMoved: (moved) => windows.moved(moved),
    windowGone: (id) => windows.gone(id),
    push: ({ windowId, event }) => windows.push(windowId, event),
    noticeEnded: ended,
    recordEvent: ({ name, properties }) =>
      // SAFETY: a product event pairs its name with that name's properties.
      run(operator.host.recordEvent(name, properties as ProductEventPropertiesFor<typeof name>)),
    tasksPage: (page) => run(operator.host.tasksPage(page)),
    computerPermissions: () =>
      run(
        host.acts.COMPUTER_USE_STATUS({}).pipe(
          Effect.map((status) => status.permissions),
          Effect.orElseSucceed(() => undefined),
        ),
      ),
    workingAgents: () => workingAgentCount(host.agentsListed()),
    commandPids: () => host.commandPids(),
  };

  const followed = Effect.map(host.shownWorkspace(), (workspaceId): FollowedState => {
    const { run: facts, account, settings } = state.snapshot();

    return { run: facts, account, settings, workspaceId };
  });

  const workspaceShown = yield* host.workspaceShown;

  const launched = layersInOrder([
    effectServiceLayer(operator, report),
    Layer.effectDiscard(
      Effect.andThen(
        operator.ensureSettings(),
        followedByMain(followed, Stream.merge(state.changes, workspaceShown), main),
      ),
    ),
    Layer.effectDiscard(
      publishAppStateChanges(state, () => Effect.sync(() => windows.publish()), report),
    ),
  ]);

  return { standing: { windows, answers }, launched };
});

class ComposedDesktopHost extends Context.Service<
  ComposedDesktopHost,
  Effect.Success<ReturnType<typeof standingHost>>
>()("@repo/desktop/ComposedDesktopHost") {}

function desktopHostLayer(opening: Opening) {
  const { facts, place } = opening;
  const spawnStore = place.scripts<KeptStoreRequest>(HOST_SCRIPT.KEPT_COLLECTIONS);

  const store = Layer.effect(
    KeptStoreProcess,
    facts.runMode.requiresAccount ? startedEarly(spawnStore) : Effect.succeed(spawnStore),
  );

  const launched = Layer.unwrap(
    Effect.map(ComposedDesktopHost, ({ standing, launched: steps }) =>
      Layer.merge(Layer.succeed(DesktopHostTag, standing), steps).pipe(
        Layer.provideMerge(hostStandingLayer),
      ),
    ),
  );

  return launched.pipe(
    Layer.provide(Layer.effect(ComposedDesktopHost, standingHost(opening))),
    Layer.provide(hostAssemblyLayerFor(opening)),
    Layer.provide(store),
    Layer.provideMerge(place.errorReporting),
  );
}

export type PostToHost = (post: HostPost, ports: readonly HostPort[]) => void;

export function openDesktopHost(placeOf: (facts: HostFacts) => HostPlace): PostToHost {
  const stands = Promise.withResolvers<StandingDesktopHost>();
  let stop = async (): Promise<void> => undefined;

  const open = async (
    post: Extract<HostPost, { readonly kind: typeof HOST_POST.OPEN }>,
    toMain: HostPort,
    toHost: HostPort,
  ): Promise<void> => {
    let timed: IpcTimed<IpcAct> = () => undefined;
    const main = portTable<MainAnswers>(toMain, (...call) => timed(...call));
    const drawn = Deferred.makeUnsafe<void>();

    const runtime = ManagedRuntime.make(
      desktopHostLayer({ ...post, place: placeOf(post.facts), main, drawn }),
    );

    stop = async () => {
      try {
        await runtime.dispose();
      } finally {
        await main.stopped();
      }
    };

    try {
      timed = await runtime.runPromise(actsTimed(IPC_LINK.HOST_TO_MAIN));
      const standing = await runtime.runPromise(DesktopHostTag);
      servePortTable<HostAnswers>(toHost, standing.answers);
      stands.resolve(standing);
      await main.stood({});
    } catch (error) {
      const failed = error instanceof Error ? error : new Error(String(error));
      await main.stood({ failed: { message: failed.message, stack: failed.stack } });
    }
  };

  return (post, ports) => {
    switch (post.kind) {
      case HOST_POST.OPEN: {
        const [toMain, toHost] = ports;

        if (toMain !== undefined && toHost !== undefined) void open(post, toMain, toHost);

        return;
      }

      case HOST_POST.LINE: {
        const [asked, acts, openings, platform] = ports;

        if (
          asked === undefined ||
          acts === undefined ||
          openings === undefined ||
          platform === undefined
        )
          return;

        void stands.promise.then(({ windows }) =>
          windows.connect(post.window, { asked, acts, openings, platform }),
        );

        return;
      }

      case HOST_POST.STOP:
        void stop();
    }
  };
}
