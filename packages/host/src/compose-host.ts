import { ACCOUNT_STATUS, signedInAccountId } from "@repo/credentials/snapshot";
import {
  HOSTED_API_ERROR,
  HostedAdminClient,
  HostedAgentClient,
  HostedAgentPortsClient,
  HostedAutomationClient,
  HostedCustomMcpClient,
  HostedDeviceAgentClient,
  HostedGitHubConnectionClient,
  HostedIntegrationsClient,
  HostedMachineCommandClient,
  HostedMcpClientsClient,
  HostedPullRequestClient,
  HostedTaskClient,
  HostedTerminalClient,
  HostedWorkspaceClient,
  IDEMPOTENCY_KEY,
} from "@repo/features";
import { agentAtWork } from "@repo/features/agent-status";
import {
  AGENT_TRANSCRIPT_READ,
  TRANSCRIPT_HEAD as HEAD_QUERY,
} from "@repo/features/agent-transcript-live";
import { PRODUCT_EVENT } from "@repo/features/analytics";
import {
  CLIENT_PLATFORM,
  type ClientIdentity,
  clientNamedOnService,
} from "@repo/features/client-identity";
import { HostedInstalledSkillClient } from "@repo/features/installed-skill-client";
import { INTEGRATION_LANDING } from "@repo/features/integration-wire";
import { LIVE_POLL, LIVE_SIGNED_OUT } from "@repo/features/live-wire";
import { MACHINE_COMMAND_MODE } from "@repo/features/machine-command-wire";
import { MESSAGE_QUOTES_READ } from "@repo/features/message-quotes-live";
import { MANAGER_THREAD_ROWS_READ, MESSAGES_READ } from "@repo/features/messages-live";
import { agentName } from "@repo/features/model-label";
import { SYNC_SWITCHES, type SyncSwitch } from "@repo/features/sync-families";
import { HELD_REPLY } from "@repo/features/transcript-window";
import {
  GATEWAY_EVENT,
  GATEWAY_METHOD,
  type GatewayMethodTable,
  type GatewayShutdownSteps,
} from "@repo/gateway";
import {
  APP_SETTING_SCHEMA,
  computerUseAppsOf,
  computerUseAppsStored,
  computerUseAppsWith,
} from "@repo/settings";
import type { SettingsUpdateResult } from "@repo/settings/wire";
import { entityPool, QUEUED_ON_RESET } from "@repo/sync";
import {
  Cause,
  Clock,
  Context,
  Deferred,
  Duration,
  Effect,
  Exit,
  Fiber,
  FiberHandle,
  FiberSet,
  Layer,
  Option,
  Stream,
} from "effect";
import * as FileSystem from "effect/FileSystem";
import * as HttpClient from "effect/http/HttpClient";
import * as Path from "effect/Path";
import type { PlatformError } from "effect/PlatformError";
import type { ChildProcessSpawner } from "effect/process";
import { CatchupFallbacks, catchupFallbackCount } from "./catchup-fallbacks.js";
import { composeAccount } from "./compose-account.js";
import { composeAccountAsks } from "./compose-account-asks.js";
import { composeAgents, type KeptModels } from "./compose-agents.js";
import { composeAutomations } from "./compose-automations.js";
import { composeInstalledSkills } from "./compose-installed-skills.js";
import { composeIntegrations } from "./compose-integrations.js";
import { composeMirrors } from "./compose-mirrors.js";
import { composePortForwards, type PortForwardsComposer } from "./compose-port-forwards.js";
import { composeSettings, type SettingsComposer } from "./compose-settings.js";
import { composeTasks } from "./compose-tasks.js";
import { composeTerminals, type TerminalsComposer } from "./compose-terminals.js";
import { composeWorkspaces } from "./compose-workspaces.js";
import type { Composer, DuplicateGatewayMethod, DuplicateHostAct } from "./composer.js";
import type { ComputerUseHelperSeam } from "./computer-use-helper.js";
import { type POOL_ACTS, POOL_FOLLOWS, type VIEW_ACTS } from "./contract/index.js";
import {
  DeviceConcerns,
  type MacComputerUse,
  type MachineCommandsDevice,
} from "./device-concerns.js";
import { mergedActs, mergedMethods } from "./effect/composer.js";
import { type HostAssembly, HostAssemblyTag, hostDrain } from "./effect/host.js";
import { HostKernelTag, HostService } from "./effect/kernel.js";
import {
  type AccountSource,
  AppIdentity,
  ComputerUseHelper,
  type Environment,
  LoopbackListener,
  MirrorPlatform,
  PlatformMemoryWarnings,
  PlatformSuspends,
  Reporter,
  TerminalSocket,
  ThisMacHost,
  type ThisMacHostSeam,
} from "./effect/seams.js";
import { FirstDrawn } from "./first-drawn.js";
import { firstOpenedWarmed } from "./first-opened.js";
import { fixtureInboxStore } from "./fixture-inbox-stored.js";
import { GATE_STEP, type GateStep, GateWatch } from "./gate-watch.js";
import { ActRefused, type HostActTable, liveTold } from "./host-acts.js";
import {
  HOST_CONCERN,
  HOST_PLATFORM_CONCERN,
  type HostConcern,
  type HostPlatformConcern,
  isPlatformConcern,
  NOT_ON_THIS_PLATFORM,
  unavailableConcern,
} from "./host-concerns.js";
import { INBOX_KEEPING, type InboxKeeping } from "./inbox-collections.js";
import { inboxRowsSource } from "./inbox-rows.js";
import { type KeepingSession, keepingSessions } from "./keeping-sessions.js";
import { KEPT_CONTENT_CHARACTERS, keptContent } from "./kept-content.js";
import { type CountKeptOpening, KeptOpenings, keptOpeningCount } from "./kept-openings.js";
import { keptSizeProperties } from "./kept-size-event.js";
import { heardWords, keptWordsInMemory } from "./kept-words.js";
import { shutdownStepsFlushingEvents } from "./lifecycle.js";
import { LiveReadGathering, type LiveReadHub, liveReadHub } from "./live-read-hub.js";
import { liveSocketClient } from "./live-socket.js";
import {
  inboxKeepingOf,
  KEEPS_INBOX,
  LocalStoreBackend,
  type LocalStoreBackendSeam,
  localCopy,
  queuedWritesKept,
} from "./local-copy.js";
import { LocalDatabaseDriver } from "./local-database.js";
import { sqliteBackend } from "./local-sqlite.js";
import { type ManagerThreadsPool, managerThreadsPool } from "./manager-threads-pool.js";
import { messagesParams, messagesPool } from "./messages-pool.js";
import { openAddress } from "./open-address.js";
import { inboxAnswers, outboxLanded } from "./outbox-landed.js";
import {
  OLDER_PAGE,
  type OlderPage,
  POOL_INDEX,
  POOL_KIND,
  type PoolRowsOlder,
} from "./pool-rows.js";
import { heldPoolRows, heldPoolThreads, heldPoolTurns, type TasksHeld } from "./pool-rows-read.js";
import { offlineRefusedCount } from "./queued-writes.js";
import { returnWatch } from "./return-watch.js";
import { createGatewayService } from "./service.js";
import { ServiceCallWatch } from "./service-call-watch.js";
import {
  enrolledHostDeviceId,
  openThisMachineDevice,
  type ThisMachineDevice,
} from "./this-machine-device.js";
import { keepTimeZone } from "./time-zone-keeper.js";
import { turnsPool } from "./turns-pool.js";
import { viewWarming } from "./view-warming.js";
import { windowFocus } from "./window-focus.js";

const HOST_START_ORDER: readonly HostConcern[] = [
  HOST_CONCERN.SETTINGS,
  HOST_CONCERN.ACCOUNT,
  HOST_CONCERN.TASKS,
  HOST_CONCERN.WORKSPACES,
  HOST_CONCERN.AGENTS,
  HOST_CONCERN.ACCOUNT_ASKS,
  HOST_CONCERN.AUTOMATIONS,
  HOST_CONCERN.INTEGRATIONS,
  HOST_CONCERN.INSTALLED_SKILLS,
  HOST_CONCERN.MACHINE_COMMANDS,
  HOST_CONCERN.THIS_MAC_HOST,
  HOST_CONCERN.MIRRORS,
];

type HostAssemblyRequirements =
  | HostKernelTag
  | HostService
  | Reporter
  | Environment
  | AppIdentity
  | AccountSource
  | FileSystem.FileSystem
  | Path.Path
  | HttpClient.HttpClient;

function poolSyncParams(poll: boolean, sync: string | undefined) {
  if (sync === undefined) return undefined;

  return poll || sync === "" ? { sync } : { sync, [LIVE_POLL.HOLD]: LIVE_POLL.UNHELD };
}

function goneWhereNotFound<A extends object>(answer: A) {
  return "failure" in answer
    ? { ...answer, gone: answer.failure === HOSTED_API_ERROR.NOT_FOUND }
    : answer;
}

function keptModelsOf(settings: SettingsComposer): KeptModels {
  return {
    loaded: (key) => settings.store.keptModels(key).pipe(Effect.orElseSucceed(() => undefined)),
    keep: (key, answer) => Effect.ignore(settings.store.keepModels(key, answer)),
    forget: () => Effect.void,
  };
}

function macComputerUse(settings: SettingsComposer, helper: ComputerUseHelperSeam): MacComputerUse {
  const stored = Effect.map(Effect.orDie(settings.store.snapshot()), (snapshot) => snapshot.stored);

  return {
    helper,
    enabled: Effect.map(stored, (values) => values.computerUse),
    allowedApps: Effect.map(stored, (values) => computerUseAppsOf(values.computerUseApps)),
    allowApp: (app) =>
      Effect.map(
        settings.settingsWrite(
          () =>
            Effect.flatMap(stored, (values) =>
              settings.store.set(
                APP_SETTING_SCHEMA.computerUseApps.field,
                computerUseAppsWith(values.computerUseApps, app),
              ),
            ),
          () => Effect.void,
          "Could not save that setting on this system.",
          undefined,
        ),
        (saved) => saved.reason === undefined,
      ),
  };
}

function machineCommandsDevice(
  settings: SettingsComposer,
  ids: ThisMachineDevice,
  host: ThisMacHostSeam,
): MachineCommandsDevice {
  const stored = Effect.map(Effect.orDie(settings.store.snapshot()), (snapshot) => snapshot.stored);

  const written = (write: Effect.Effect<SettingsUpdateResult, PlatformError>) =>
    Effect.map(
      settings.settingsWrite(
        () => write,
        () => Effect.void,
        "Could not save that setting on this system.",
        undefined,
      ),
      (result) => result.reason === undefined,
    );

  return {
    ...ids,
    machine: host.machine,
    usage: host.usage,
    settings: Effect.map(stored, (values) => ({
      commandMode: values.macCommands ?? APP_SETTING_SCHEMA.macCommands.default,
      alwaysAllowedApps: computerUseAppsOf(values.computerUseApps),
      computerUse: values.computerUse,
    })),
    applySettings: (kept) =>
      Effect.gen(function* () {
        const values = yield* stored;
        let landed = true;

        if ((values.macCommands ?? APP_SETTING_SCHEMA.macCommands.default) !== kept.commandMode) {
          landed = yield* written(
            settings.store.set(APP_SETTING_SCHEMA.macCommands.field, kept.commandMode),
          );
        }

        if (kept.computerUse !== undefined && values.computerUse !== kept.computerUse) {
          landed =
            (yield* written(
              settings.store.set(APP_SETTING_SCHEMA.computerUse.field, kept.computerUse),
            )) && landed;
        }

        const apps = computerUseAppsStored(kept.alwaysAllowedApps);

        if (apps !== computerUseAppsStored(computerUseAppsOf(values.computerUseApps))) {
          landed =
            (yield* written(settings.store.set(APP_SETTING_SCHEMA.computerUseApps.field, apps))) &&
            landed;
        }

        return landed;
      }),
  };
}

interface PlatformConcernRequirements {
  [HOST_PLATFORM_CONCERN.MACHINE_COMMANDS]:
    | ChildProcessSpawner.ChildProcessSpawner
    | DeviceConcerns;
  [HOST_PLATFORM_CONCERN.THIS_MAC_HOST]:
    | ChildProcessSpawner.ChildProcessSpawner
    | DeviceConcerns
    | ThisMacHost;
  [HOST_PLATFORM_CONCERN.TERMINALS]: TerminalSocket;
  [HOST_PLATFORM_CONCERN.PORT_FORWARDS]: LoopbackListener | TerminalSocket;
  [HOST_PLATFORM_CONCERN.MIRRORS]:
    | ChildProcessSpawner.ChildProcessSpawner
    | TerminalSocket
    | MirrorPlatform;
}

const RETIRED_ENTITY_FILE = "entities.sealed";

const LIST_LAID_WAIT = Duration.seconds(10);
const OUTBOX_STOOD_WAIT = Duration.seconds(10);
const POOL_MEASURED_EVERY = Duration.minutes(5);

const forgetRetiredEntityFile = Effect.fn("host/forgetRetiredEntityFile")(function* (
  directory: string,
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const file = path.join(directory, RETIRED_ENTITY_FILE);
  yield* Effect.ignore(fileSystem.remove(file, { force: true }));
  yield* Effect.ignore(fileSystem.remove(`${file}.tmp`, { force: true }));
});

const KEPT_OPENS_COUNTED_BY_HOST_ON: ReadonlySet<ClientIdentity["platform"]> = new Set([
  CLIENT_PLATFORM.DESKTOP,
  CLIENT_PLATFORM.WEB,
]);

const BADGE_DRAWN_ON: ReadonlySet<string> = new Set([CLIENT_PLATFORM.DESKTOP, CLIENT_PLATFORM.WEB]);

export function hostAssemblyLayer<const Chosen extends HostPlatformConcern>(
  chosen: readonly Chosen[],
): Layer.Layer<
  HostAssemblyTag,
  DuplicateGatewayMethod | DuplicateHostAct,
  HostAssemblyRequirements | PlatformConcernRequirements[Chosen]
> {
  const platform = new Set<HostPlatformConcern>(chosen);

  const composed = Effect.fnUntraced(function* (liveReads: LiveReadHub) {
    const kernel = yield* HostKernelTag;
    const identity = yield* AppIdentity;
    const hostService = yield* HostService;
    const { report } = yield* Reporter;
    const localDriver = yield* Effect.serviceOption(LocalDatabaseDriver);
    const localBackend = yield* Effect.serviceOption(LocalStoreBackend);
    const memoryWarnings = yield* Effect.serviceOption(PlatformMemoryWarnings);
    const suspends = yield* Effect.serviceOption(PlatformSuspends);
    const fileSystemContext = yield* Effect.context<FileSystem.FileSystem | Path.Path>();
    yield* Effect.provideContext(forgetRetiredEntityFile(kernel.stateRoot), fileSystemContext);

    const settings = yield* composeSettings();
    const account = yield* composeAccount({ settings });

    const focus = yield* windowFocus;

    const openSocket = platform.has(HOST_PLATFORM_CONCERN.TERMINALS)
      ? yield* TerminalSocket
      : undefined;

    const client: ClientIdentity = { platform: identity.platform, version: identity.appVersion };

    const named = clientNamedOnService(
      yield* HttpClient.HttpClient,
      client,
      kernel.hostedServiceBaseUrl,
    );

    const socketAware =
      openSocket === undefined
        ? named
        : yield* liveSocketClient({
            http: named,
            openSocket,
            credential: account.credential,
            serviceBaseUrl: kernel.hostedServiceBaseUrl,
            client,
            stale: yield* focus.socketsStale.heard,
            recordProductEvent: settings.recordProductEvent,
          });

    if (Option.isSome(suspends)) {
      const clock = yield* Clock.Clock;
      const returned = returnWatch(false, () => clock.currentTimeMillisUnsafe());

      yield* Effect.forkScoped(
        Stream.runForEach(suspends.value, (away) =>
          Effect.suspend(() => (returned(away) ? focus.socketsStale.raise : Effect.void)),
        ),
      );
    }

    const http = (yield* ServiceCallWatch)(socketAware);

    const countFallback = catchupFallbackCount(settings.recordProductEvent);

    const countKeptOpening: CountKeptOpening = KEPT_OPENS_COUNTED_BY_HOST_ON.has(identity.platform)
      ? keptOpeningCount(settings.recordProductEvent)
      : () => undefined;

    const served = <A, E, R>(composing: Effect.Effect<A, E, R>) =>
      composing.pipe(
        Effect.provideService(HttpClient.HttpClient, http),
        Effect.provideService(CatchupFallbacks, countFallback),
      );

    const workspaceClient = new HostedWorkspaceClient({
      serviceBaseUrl: kernel.hostedServiceBaseUrl,
      credential: account.credential,
    });

    const agentClient = new HostedAgentClient({
      serviceBaseUrl: kernel.hostedServiceBaseUrl,
      credential: account.credential,
    });

    const agentPortsClient = new HostedAgentPortsClient({
      serviceBaseUrl: kernel.hostedServiceBaseUrl,
      credential: account.credential,
    });

    const pullRequestClient = new HostedPullRequestClient({
      serviceBaseUrl: kernel.hostedServiceBaseUrl,
      credential: account.credential,
    });

    const accountId = () => {
      const signedIn = account.session.snapshot();

      return signedIn.status === ACCOUNT_STATUS.SIGNED_IN ? signedIn.id : undefined;
    };

    const member = () => {
      const signedIn = account.session.snapshot();

      return signedIn.status === ACCOUNT_STATUS.SIGNED_IN && signedIn.id !== undefined
        ? { userId: signedIn.id, name: signedIn.name ?? signedIn.email }
        : undefined;
    };

    const kept = yield* keptContent(KEPT_CONTENT_CHARACTERS);

    const offlineRefused = offlineRefusedCount((count) =>
      kernel.emit(GATEWAY_EVENT.OFFLINE_REFUSED_CHANGED, { count }),
    );

    const backend: LocalStoreBackendSeam | undefined = Option.isSome(localBackend)
      ? localBackend.value
      : Option.isSome(localDriver)
        ? yield* sqliteBackend(kernel.stateRoot).pipe(
            Effect.provideService(LocalDatabaseDriver, localDriver.value),
            Effect.provideContext(fileSystemContext),
          )
        : undefined;

    const local =
      backend !== undefined && kernel.runMode.requiresAccount
        ? yield* localCopy(backend)
        : undefined;

    const memoryWords = keptWordsInMemory();
    const keptWords = local?.words ?? heardWords(() => memoryWords);

    let wordsMoved = 0;

    const wordsUnheard = keptWords.heard(() => {
      wordsMoved += 1;
      kernel.emit(GATEWAY_EVENT.INBOX_WORDS_MOVED, { moved: wordsMoved });
    });

    yield* Effect.addFinalizer(() => Effect.sync(wordsUnheard));

    const composedKeeping = inboxKeepingOf(local?.keepsInbox ?? KEEPS_INBOX.NEVER, false);
    let inboxKeeping: InboxKeeping = composedKeeping;
    const keepsOnceOpened = local?.keepsInbox === KEEPS_INBOX.ONCE_OPENED;
    const keeping = yield* keepingSessions(keepsOnceOpened, () => account.signedIn());

    let outboxStood = yield* Deferred.make<boolean>();

    const outboxWaited = Effect.suspend(() => {
      const waited = outboxStood;

      return Effect.flatMap(
        Effect.timeoutOption(Deferred.await(waited), OUTBOX_STOOD_WAIT),
        (standing) => {
          if (Option.isNone(standing)) return Effect.asVoid(Deferred.succeed(waited, true));

          return standing.value ? Effect.void : Effect.interrupt;
        },
      );
    });

    const outboxBegun = Effect.gen(function* () {
      if (Deferred.isDoneUnsafe(outboxStood)) outboxStood = yield* Deferred.make<boolean>();
      const begun = outboxStood;

      return Effect.asVoid(Deferred.succeed(begun, true));
    });

    const outboxRenewed = Effect.suspend(() => {
      const left = outboxStood;

      return Effect.flatMap(Deferred.make<boolean>(), (next) => {
        outboxStood = next;

        return Deferred.succeed(left, false);
      });
    });

    const pool = yield* entityPool(
      kernel.runMode.requiresAccount
        ? {
            replayedForMs: IDEMPOTENCY_KEY.REPLAYED_FOR_MS,
            replayRefused: Effect.sync(() => offlineRefused.raise()),
            holder: accountId,
            store:
              local === undefined
                ? undefined
                : {
                    ...local.store,
                    stood: Effect.suspend(() =>
                      account.signedIn()
                        ? Effect.andThen(
                            outboxWaited,
                            Effect.suspend(() =>
                              account.signedIn() ? Effect.void : Effect.interrupt,
                            ),
                          )
                        : Effect.void,
                    ),
                  },
            drawn: yield* FirstDrawn,
          }
        : undefined,
    );

    yield* Effect.forkScoped(Effect.forever(Effect.delay(pool.measure, POOL_MEASURED_EVERY)));

    if (Option.isSome(memoryWarnings)) {
      yield* Effect.forkScoped(Stream.runForEach(memoryWarnings.value, () => pool.relieve));
    }

    const held = local?.held;

    const turns = yield* turnsPool({
      pool,
      seal: ({ key, poll, after, cursor, held: reply }) => {
        const userId = accountId();

        if (userId === undefined) return Effect.succeed(LIVE_SIGNED_OUT);

        return Effect.map(
          served(
            agentClient.liveRead(
              AGENT_TRANSCRIPT_READ,
              {
                id: key.agentId,
                userId,
                cursor,
                [HEAD_QUERY.QUERY]: HEAD_QUERY.ASKED,
                [HELD_REPLY.QUERY]: reply,
                ...(key.callId === undefined ? undefined : { call: key.callId }),
              },
              poll ? { after } : undefined,
            ),
          ),
          goneWhereNotFound,
        );
      },
      before: (key, before) =>
        Effect.map(
          served(agentClient.messagesBefore(key.agentId, before, key.callId, true)),
          goneWhereNotFound,
        ),
    });

    let threads: ManagerThreadsPool | undefined;

    const messages = yield* messagesPool({
      pool,
      spared: (agentId) =>
        threads === undefined ? Effect.succeed(new Set<string>()) : threads.spared(agentId),
      seal: ({ key, poll, after, sync, before }) => {
        const userId = accountId();

        if (userId === undefined) return Effect.succeed(LIVE_SIGNED_OUT);

        return Effect.map(
          served(
            agentClient.liveRead(
              MESSAGES_READ,
              {
                ...messagesParams(key),
                userId,
                ...poolSyncParams(poll, sync),
                ...(before === undefined ? undefined : { before }),
              },
              poll ? { after } : undefined,
            ),
          ),
          goneWhereNotFound,
        );
      },
    });

    const threadsPool = yield* managerThreadsPool({
      pool,
      lay: messages.lay,
      messagesStood: messages.stood,
      seal: ({ poll, after, sync, before }) => {
        const userId = accountId();

        if (userId === undefined) return Effect.succeed(LIVE_SIGNED_OUT);

        return served(
          agentClient.liveRead(
            MANAGER_THREAD_ROWS_READ,
            {
              userId,
              ...poolSyncParams(poll, sync),
              ...(before === undefined ? undefined : { before }),
            },
            poll ? { after } : undefined,
          ),
        );
      },
    });

    threads = threadsPool;

    const taskHolds = yield* Deferred.make<TasksHeld>();
    const inboxAnswered = inboxAnswers();

    const poolThreads = yield* heldPoolThreads({
      messages,
      gate: () => !kernel.runMode.requiresAccount || account.signedIn(),
      tell: liveTold(kernel.emit, POOL_FOLLOWS.POOL_THREAD_FOLLOW),
    });

    const poolRows = yield* heldPoolRows({
      pool,
      messages,
      outbox: outboxLanded({
        pool,
        messages,
        answeredInto: () => inboxAnswered.answeredInto(accountId()),
        moved: [inboxAnswered.heard],
      }),
      turns,
      threads: threadsPool,
      tasksHeld: {
        task: (taskId) => Effect.flatMap(Deferred.await(taskHolds), (held) => held.task(taskId)),
        comments: (taskId) =>
          Effect.flatMap(Deferred.await(taskHolds), (held) => held.comments(taskId)),
        pages: (place) => Effect.flatMap(Deferred.await(taskHolds), (held) => held.pages(place)),
        history: (taskId) =>
          Effect.flatMap(Deferred.await(taskHolds), (held) => held.history(taskId)),
      },
      repliesHeld: poolThreads.repliesHeld,
      quotes: {
        seal: ({ agentId, messageId }, poll, userId, after, sync) =>
          served(
            agentClient.liveRead(
              MESSAGE_QUOTES_READ,
              { id: agentId, message: messageId, userId, sync },
              poll ? { after } : undefined,
            ),
          ),
        accountId,
        gate: () => !kernel.runMode.requiresAccount || account.signedIn(),
      },
      accountId,
      gate: () => !kernel.runMode.requiresAccount || account.signedIn(),
      tell: liveTold(kernel.emit, POOL_FOLLOWS.POOL_ROWS_FOLLOW),
    });

    const poolTurns = yield* heldPoolTurns({
      turns,
      gate: () => !kernel.runMode.requiresAccount || account.signedIn(),
      tell: liveTold(kernel.emit, POOL_FOLLOWS.POOL_TURNS_FOLLOW),
    });

    const integrations = yield* served(
      composeIntegrations({
        kernel,
        account,
        accountId,
        focus,
        pool,
        held,
        client: new HostedIntegrationsClient({
          serviceBaseUrl: kernel.hostedServiceBaseUrl,
          credential: account.credential,
        }),
        mcpClients: new HostedMcpClientsClient({
          serviceBaseUrl: kernel.hostedServiceBaseUrl,
          credential: account.credential,
        }),
        customMcp: new HostedCustomMcpClient({
          serviceBaseUrl: kernel.hostedServiceBaseUrl,
          credential: account.credential,
        }),
        openExternal: (url) =>
          Effect.isSuccess(
            openAddress(
              kernel.openExternal,
              url,
              `${kernel.hostedServiceBaseUrl}${INTEGRATION_LANDING.PATH}`,
            ),
          ),
      }),
    );

    const tasks = yield* served(
      composeTasks({
        kernel,
        account,
        accountId,
        member,
        kept,
        focus,
        pool,
        offlineRefused,
        recordProductEvent: settings.recordProductEvent,
        held,
        keptPageVersions: held,
        drafts: local?.drafts,
        client: new HostedTaskClient({
          serviceBaseUrl: kernel.hostedServiceBaseUrl,
          credential: account.credential,
        }),
      }),
    );

    const agentListed = (agentId: string) =>
      tasks.agentsListed()?.find((agent) => agent.id === agentId);

    const tasksListed = (taskIds: readonly string[]) => {
      const named = new Set(taskIds);

      return tasks.snapshot().tasks.filter((task) => named.has(task.id));
    };

    const sandboxOpened = (agentId: string) =>
      Effect.scoped(
        Effect.gen(function* () {
          const drawings = yield* tasks.pullRequestListings;
          const closed = () => agentListed(agentId)?.sandboxOpen === false;

          if (!closed()) return false;
          yield* Stream.runHead(Stream.filter(drawings, () => !closed()));

          return true;
        }),
      );

    const turnEnded = (agentId: string) =>
      Effect.scoped(
        Effect.gen(function* () {
          const drawings = yield* tasks.pullRequestListings;

          const over = () => {
            const status = agentListed(agentId)?.status;

            return status !== undefined && !agentAtWork(status);
          };

          if (over()) return;
          yield* Stream.runHead(Stream.filter(drawings, over));
        }),
      );

    const agents = yield* served(
      composeAgents({
        kernel,
        inboxKeeping: () => inboxKeeping,
        inboxKeepingKnown: keeping.known,
        accountSettingsMoved: Effect.suspend(() => settings.reconcileAccountPreferences()),
        preferenceWorkspace: {
          shown: settings.shownWorkspace,
          moved: settings.workspaceShown,
          rows: settings.preferenceRows,
        },
        retryInboxRows: Effect.suspend(() => {
          const value = accountId();

          return value === undefined
            ? Effect.void
            : Effect.forEach(
                [POOL_INDEX.ATTENTION, POOL_INDEX.WHOLE],
                (index) => {
                  const key = { kind: POOL_KIND.INBOX_THREAD, index, value };

                  return poolRows.held(key) ? poolRows.retry(key) : Effect.void;
                },
                { discard: true },
              );
        }),
        keptWords,
        account,
        accountId,
        recordProductEvent: settings.recordProductEvent,
        kept,
        focus,
        keptModels: keptModelsOf(settings),
        held,
        reader: () => {
          const signedIn = account.session.snapshot();

          return signedIn.status === ACCOUNT_STATUS.SIGNED_IN && signedIn.id !== undefined
            ? { userId: signedIn.id, name: signedIn.name ?? signedIn.email }
            : undefined;
        },
        client: agentClient,
        pullRequests: pullRequestClient,
        ports: agentPortsClient,
        listed: tasks.listed,
        pullRequestListings: tasks.pullRequestListings,
        openedOutside: tasks.openedOutside,
        inboxNamed: tasks.inboxNamed,
        inboxKeptNamed: tasks.inboxKeptNamed,
        coldMarked: tasks.coldMarked,
        tasksListed,
        reaches: tasks.reaches,
        itemHome: (row) =>
          (row.taskId === null ? undefined : tasksListed([row.taskId])[0]?.workspaceId) ??
          agentListed(row.agentId)?.workspaceId,
        taskListMoves: tasks.taskListMoves,
        pool,
        messagesStood: messages.stood,
        inboxAnswered,
        turns,
        agentListed,
        agentsListed: () => tasks.agentsListed() ?? [],
      }),
    );

    const workspaces = yield* served(
      composeWorkspaces({
        kernel,
        held,
        account,
        accountId,
        member,
        kept,
        focus,
        pool,
        githubMoved: integrations.githubMoved,
        recordProductEvent: settings.recordProductEvent,
        tasks: tasks.workspaces,
        client: {
          workspaces: workspaceClient,
          github: new HostedGitHubConnectionClient({
            serviceBaseUrl: kernel.hostedServiceBaseUrl,
            credential: account.credential,
            sessionCredential: account.sessionCredential,
          }),
          admin: new HostedAdminClient({
            serviceBaseUrl: kernel.hostedServiceBaseUrl,
            sessionCredential: account.sessionCredential,
          }),
        },
      }),
    );

    const accountAsks = yield* served(
      composeAccountAsks({
        kernel,
        account,
        accountId,
        focus,
        client: agentClient,
        pool,
        modelsMoved: agents.modelsMoved,
        repositoriesMoved: tasks.repositoriesMoved,
        preferenceRows: settings.preferenceRows,
        held,
        member,
      }),
    );

    const automations = yield* served(
      composeAutomations({
        kernel,
        account,
        accountId,
        pool,
        held,
        client: new HostedAutomationClient({
          serviceBaseUrl: kernel.hostedServiceBaseUrl,
          credential: account.credential,
        }),
      }),
    );

    const installedSkills = yield* served(
      composeInstalledSkills({
        kernel,
        account,
        accountId,
        pool,
        held,
        focus,
        client: new HostedInstalledSkillClient({
          serviceBaseUrl: kernel.hostedServiceBaseUrl,
          credential: account.credential,
        }),
      }),
    );

    const computerHelper = yield* Effect.serviceOption(ComputerUseHelper);
    const thisMac = yield* Effect.serviceOption(ThisMacHost);

    const thisMachineDevice = yield* Option.match(thisMac, {
      onNone: () => Effect.succeed(Option.none<ThisMachineDevice>()),
      onSome: (host) =>
        Effect.asSome(
          openThisMachineDevice({
            stateRoot: kernel.stateRoot,
            hostDeviceId: enrolledHostDeviceId(
              host.stateRoot,
              new URL(kernel.hostedServiceBaseUrl).origin,
            ).pipe(Effect.provideContext(fileSystemContext)),
            createId: kernel.createId,
          }).pipe(Effect.provideContext(fileSystemContext)),
        ),
    });

    const machineCommands = platform.has(HOST_PLATFORM_CONCERN.MACHINE_COMMANDS)
      ? yield* served(
          (yield* DeviceConcerns).machineCommands({
            kernel,
            account,
            accountId,
            focus,
            held,
            mode: Effect.map(
              Effect.orDie(settings.store.snapshot()),
              (snapshot) => snapshot.stored.macCommands ?? APP_SETTING_SCHEMA.macCommands.default,
            ),
            changed: Effect.zipWith(settings.told, account.session.changes, (written, signed) =>
              Stream.merge(written, signed),
            ),
            allowAlways: Effect.map(
              settings.settingsWrite(
                () =>
                  settings.store.set(
                    APP_SETTING_SCHEMA.macCommands.field,
                    MACHINE_COMMAND_MODE.ALWAYS,
                  ),
                () => Effect.void,
                "Could not save that setting on this system.",
                undefined,
              ),
              (saved) => saved.reason === undefined,
            ),
            client: new HostedMachineCommandClient({
              serviceBaseUrl: kernel.hostedServiceBaseUrl,
              credential: account.credential,
            }),
            turnEnded,
            agentName: (agentId) => {
              const agent = agentListed(agentId);

              return agent === undefined ? undefined : agentName(agent);
            },
            ...Option.match(computerHelper, {
              onNone: () => ({}),
              onSome: (helper) => ({ computer: macComputerUse(settings, helper) }),
            }),
            ...Option.match(Option.all([thisMachineDevice, thisMac]), {
              onNone: () => ({}),
              onSome: ([ids, host]) => ({ device: machineCommandsDevice(settings, ids, host) }),
            }),
          }),
        )
      : {
          ...unavailableConcern(HOST_PLATFORM_CONCERN.MACHINE_COMMANDS),
          commandPids: () => [],
          acts: {
            MACHINE_COMMAND_ANSWER: () => Effect.void,
            COMPUTER_USE_STATUS: () =>
              Effect.succeed({ permissions: { screenRecording: false, accessibility: false } }),
            COMPUTER_USE_APPS: () => Effect.succeed({ apps: [] }),
            COMPUTER_USE_APP_ICON: () => Effect.succeed({}),
            COMPUTER_USE_STATUS_FOLLOW: { hold: () => Effect.void, retry: () => Effect.void },
          },
        };

    const thisMacHost = platform.has(HOST_PLATFORM_CONCERN.THIS_MAC_HOST)
      ? yield* served(
          (yield* DeviceConcerns).thisMacHost({
            kernel,
            account,
            accountId,
            keepAwake: Effect.map(
              Effect.orElseSucceed(settings.store.snapshot(), () => undefined),
              (snapshot) => snapshot?.stored.keepAwake ?? APP_SETTING_SCHEMA.keepAwake.default,
            ),
            settingsTold: settings.told,
            ...Option.match(thisMachineDevice, {
              onNone: () => ({}),
              onSome: (ids) => ({ deviceIdFor: ids.idFor }),
            }),
            hostListed: (deviceId) =>
              Effect.map(agentClient.hosts(), (answer) =>
                "failure" in answer
                  ? Option.none()
                  : Option.some(answer.hosts.some((host) => host.id === deviceId)),
              ),
            client: new HostedDeviceAgentClient({
              serviceBaseUrl: kernel.hostedServiceBaseUrl,
              credential: account.credential,
            }),
          }),
        )
      : {
          ...unavailableConcern(HOST_PLATFORM_CONCERN.THIS_MAC_HOST),
          acts: { HOSTS_THIS_MAC_SET: () => Effect.fail(new Error(NOT_ON_THIS_PLATFORM)) },
        };

    const terminals: TerminalsComposer =
      openSocket !== undefined
        ? yield* served(
            composeTerminals({
              kernel,
              account,
              client: new HostedTerminalClient({
                serviceBaseUrl: kernel.hostedServiceBaseUrl,
                credential: account.credential,
              }),
              openSocket,
              sandboxOpened,
            }),
          )
        : { ...unavailableConcern(HOST_PLATFORM_CONCERN.TERMINALS), reset: Effect.void };

    const mirrors = platform.has(HOST_PLATFORM_CONCERN.MIRRORS)
      ? yield* composeMirrors({
          kernel,
          account,
          openSocket: yield* TerminalSocket,
          platform: yield* MirrorPlatform,
          agentListed,
          listDrawn: () => tasks.agentsListed() !== undefined,
          listings: tasks.pullRequestListings,
          recordProductEvent: settings.recordProductEvent,
        })
      : { ...unavailableConcern(HOST_PLATFORM_CONCERN.MIRRORS), reset: Effect.void };

    const portForwards: PortForwardsComposer = platform.has(HOST_PLATFORM_CONCERN.PORT_FORWARDS)
      ? yield* served(
          composePortForwards({
            kernel,
            account,
            client: agentPortsClient,
            openSocket: yield* TerminalSocket,
            listen: yield* LoopbackListener,
          }),
        )
      : {
          ...unavailableConcern(HOST_PLATFORM_CONCERN.PORT_FORWARDS),
          acts: {
            PORT_FORWARD_SET: () => Effect.fail(new ActRefused({})),
            PORT_SHARE_SET: () => Effect.fail(new ActRefused({})),
          },
          reset: Effect.void,
        };

    const firstDrawn = yield* FirstDrawn;

    const listDrawn = Effect.andThen(
      firstDrawn,
      Effect.raceFirst(tasks.listLaid, Effect.sleep(LIST_LAID_WAIT)),
    );

    const warmFirstOpened = Effect.andThen(listDrawn, firstOpenedWarmed(pool));

    let syncApplied: readonly SyncSwitch[] = [];
    let capabilitiesOpened = 0;
    let capabilitiesStopped = 0;

    const publishSyncApplied = (families: readonly SyncSwitch[]) => {
      syncApplied = families;
      kernel.emit(GATEWAY_EVENT.SYNC_APPLIED_CHANGED, { families });
    };

    const openKept = (session: KeepingSession, stand: Effect.Effect<void>, stopped: number) =>
      Effect.gen(function* () {
        const onDisk = local !== undefined && (yield* local.keepsOnDisk);
        const stillSignedIn = () => stopped === capabilitiesStopped;
        const signedInId = account.signedIn() ? accountId() : undefined;

        if (!keeping.current(session) || !stillSignedIn()) return false;
        inboxKeeping = composedKeeping;

        if (signedInId === undefined || local === undefined) return false;
        inboxKeeping = inboxKeepingOf(local.keepsInbox, onDisk);

        const waiting = yield* local
          .open(signedInId, {
            drawn: listDrawn,
            sized: (size) =>
              Effect.sync(() =>
                settings.recordProductEvent(
                  PRODUCT_EVENT.KEPT_SIZE,
                  keptSizeProperties(size, identity.appBuild),
                ),
              ),
            warm: warmFirstOpened,
          })
          .pipe(Effect.provideService(KeptOpenings, countKeptOpening));

        if (waiting === undefined || !stillSignedIn()) return false;
        yield* tasks.draftsOpened;

        if (!stillSignedIn()) return false;
        yield* pool.requeue(waiting, [...tasks.queueable, ...agents.queueable()]);
        yield* stand;

        if (!stillSignedIn()) return false;
        yield* tasks.draftsResent;

        return true;
      });

    const openLocal = (session: KeepingSession, stand: Effect.Effect<void>, stopped: number) =>
      Effect.ensuring(
        openKept(session, stand, stopped),
        Effect.andThen(stand, keeping.opened(session)),
      );

    const openings = yield* FiberSet.make<void>();

    const openingsStopped = Effect.withFiber((current) =>
      Fiber.interruptAll([...openings].filter((running) => running.id !== current.id)),
    );

    const forgetEntities = Effect.gen(function* () {
      yield* outboxRenewed;
      yield* openingsStopped;
      yield* tasks.draftsForgotten;
      yield* Effect.orDie(pool.resetReplica(QUEUED_ON_RESET.DISCARDED));
      yield* agents.refusedForgotten;
      offlineRefused.clear();
      yield* Effect.provideContext(forgetRetiredEntityFile(kernel.stateRoot), fileSystemContext);
    });

    const watchGate = yield* GateWatch;
    const passed = (step: GateStep) => Effect.sync(() => watchGate(step));

    const attentionHeld = yield* FiberHandle.make<never>();

    const holdAttention = Effect.suspend(() => {
      const value = accountId();

      return value === undefined
        ? Effect.void
        : FiberHandle.run(
            attentionHeld,
            Effect.scoped(
              Effect.andThen(
                poolRows.hold({
                  kind: POOL_KIND.INBOX_THREAD,
                  index: POOL_INDEX.ATTENTION,
                  value,
                }),
                Effect.never,
              ),
            ),
          );
    });

    const openCapabilities = Effect.gen(function* () {
      const session = keeping.begun();
      const stand = yield* outboxBegun;
      capabilitiesOpened += 1;
      const opening = capabilitiesOpened;
      const stopped = capabilitiesStopped;

      const opens = Effect.ensuring(
        Effect.gen(function* () {
          if (account.signedIn()) {
            yield* settings.reconcileAccountPreferences();
            yield* account.refreshAccess;
            yield* passed(GATE_STEP.ACCESS);
            const opened = yield* openLocal(session, stand, stopped);
            yield* poolRows.open;
            yield* poolThreads.open;
            yield* poolTurns.open;

            if (opened && opening === capabilitiesOpened) publishSyncApplied(SYNC_SWITCHES);
            yield* passed(GATE_STEP.LOCAL);

            if (inboxKeeping === INBOX_KEEPING.LEAN) {
              yield* agents.openInbox;

              if (BADGE_DRAWN_ON.has(identity.platform)) yield* holdAttention;
            }

            yield* workspaces.laid;
            yield* accountAsks.laid;
            yield* automations.open;
            yield* passed(GATE_STEP.LAID);
            yield* tasks.open;
            yield* passed(GATE_STEP.TASKS);
            yield* workspaces.open;
            yield* passed(GATE_STEP.WORKSPACES);
            yield* agents.open;
            yield* passed(GATE_STEP.AGENTS);
            yield* accountAsks.open;
            yield* integrations.open;
            yield* installedSkills.open;
            yield* passed(GATE_STEP.OPEN);
          }

          yield* settings.emitSettings();
        }),
        stand,
      );

      const exit = yield* Effect.uninterruptibleMask((restore) =>
        Effect.flatMap(FiberSet.run(openings, opens), (running) =>
          restore(Fiber.await(running)).pipe(Effect.onInterrupt(() => Fiber.interrupt(running))),
        ),
      );

      if (Exit.isFailure(exit) && !Cause.hasInterruptsOnly(exit.cause)) yield* exit;
    });

    const warming = yield* viewWarming({
      ...accountAsks.acts,
      ...agents.acts,
      ...installedSkills.acts,
      ...integrations.acts,
      ...tasks.acts,
      ...workspaces.acts,
    });

    const closeCapabilities = Effect.gen(function* () {
      capabilitiesOpened += 1;
      capabilitiesStopped += 1;
      publishSyncApplied([]);
      yield* keeping.departed;
      yield* account.forgetAccess;
      yield* forgetEntities;
      yield* FiberHandle.clear(attentionHeld);
      yield* warming.reset;
      yield* poolRows.end;
      yield* poolThreads.end;
      yield* poolTurns.end;
      yield* workspaces.reset;
      yield* tasks.reset;
      yield* agents.reset;
      yield* messages.forget;
      yield* threadsPool.forget;
      yield* turns.forget;
      yield* accountAsks.reset;
      yield* integrations.reset;
      yield* automations.reset;
      yield* installedSkills.reset;
      yield* terminals.reset;
      yield* mirrors.reset;
      yield* portForwards.reset;
      yield* settings.emitSettings();
    });

    yield* settings.link({
      credential: account.credential,
      readAccountKey: () => account.token.readAccountKey?.() ?? Effect.succeed(undefined),
      confirmAccount: () => account.session.confirmAccount?.() ?? Effect.void,
    });
    yield* tasks.link({ workspacesRefreshed: workspaces.refreshed });
    yield* Deferred.succeed(taskHolds, {
      task: (taskId) => tasks.acts.TASKS_HELD_FOLLOW.hold({ taskId }),
      comments: (taskId) => tasks.acts.TASKS_COMMENTS_FOLLOW.hold({ taskId }),
      pages: (place) => tasks.acts.TASKS_PAGES_FOLLOW.hold(place),
      history: (taskId) => tasks.acts.TASKS_HISTORY_FOLLOW.hold({ taskId }),
    });
    yield* account.link({
      startCapabilities: openCapabilities,
      stopCapabilities: closeCapabilities,
    });

    const concerns = {
      [HOST_CONCERN.SETTINGS]: settings,
      [HOST_CONCERN.ACCOUNT]: account,
      [HOST_CONCERN.TASKS]: tasks,
      [HOST_CONCERN.WORKSPACES]: workspaces,
      [HOST_CONCERN.AGENTS]: agents,
      [HOST_CONCERN.ACCOUNT_ASKS]: accountAsks,
      [HOST_CONCERN.AUTOMATIONS]: automations,
      [HOST_CONCERN.INTEGRATIONS]: integrations,
      [HOST_CONCERN.INSTALLED_SKILLS]: installedSkills,
      [HOST_CONCERN.MACHINE_COMMANDS]: machineCommands,
      [HOST_CONCERN.THIS_MAC_HOST]: thisMacHost,
      [HOST_CONCERN.TERMINALS]: terminals,
      [HOST_CONCERN.PORT_FORWARDS]: portForwards,
      [HOST_CONCERN.MIRRORS]: mirrors,
    } satisfies Readonly<Record<HostConcern, Composer>>;

    const running = (name: HostConcern) => !isPlatformConcern(name) || platform.has(name);

    const bootstrapMethods: GatewayMethodTable = {
      [GATEWAY_METHOD.CLIENT_BOOTSTRAP]: () =>
        Effect.gen(function* () {
          const snapshot = yield* Effect.orDie(settings.store.snapshot());
          const replay = yield* account.sessionReplayState;
          const access = yield* account.accessState;

          return {
            settings: snapshot,
            account: account.snapshot(),
            sessionReplay: replay,
            access: access,
            syncApplied: syncApplied,
          };
        }),
    };

    const methods = yield* mergedMethods([
      ...Object.values(concerns).map((concern) => concern.methods),
      bootstrapMethods,
    ]);

    const olderAnswered = (page: Effect.Effect<OlderPage>) =>
      Effect.flatMap(page, (answered) =>
        answered === OLDER_PAGE.MORE || answered === OLDER_PAGE.DONE
          ? Effect.succeed({ more: answered === OLDER_PAGE.MORE })
          : Effect.fail(new ActRefused({ cause: answered.unread })),
      );

    const olderOf = (key: PoolRowsOlder): Effect.Effect<OlderPage> => {
      switch (key.kind) {
        case POOL_KIND.MANAGER_THREAD:
          return threadsPool.older;
        case POOL_KIND.MESSAGE:
          return messages.older(key.index, key.value);
      }
    };

    const poolActs: HostActTable<typeof POOL_ACTS & typeof POOL_FOLLOWS> = {
      POOL_ROWS_FOLLOW: {
        hold: poolRows.hold,
        now: poolRows.now,
        retry: poolRows.retry,
      },
      POOL_ROWS_OLDER: (key) => olderAnswered(olderOf(key)),
      POOL_THREAD_FOLLOW: {
        hold: poolThreads.hold,
        now: poolThreads.now,
        retry: poolThreads.retry,
      },
      POOL_THREAD_OLDER: (thread) => olderAnswered(messages.olderThread(thread)),
      POOL_TURNS_FOLLOW: { hold: poolTurns.hold, retry: poolTurns.retry },
      POOL_TURNS_OLDER: ({ agentId, call }) =>
        olderAnswered(turns.older({ agentId, callId: call })),
    };

    const viewActs: HostActTable<typeof VIEW_ACTS> = {
      VIEW_WARM: warming.point,
    };

    const acts: HostActTable = yield* mergedActs([
      account.acts,
      agents.acts,
      accountAsks.acts,
      settings.acts,
      thisMacHost.acts,
      automations.acts,
      installedSkills.acts,
      integrations.acts,
      machineCommands.acts,
      portForwards.acts,
      tasks.acts,
      workspaces.acts,
      poolActs,
      viewActs,
    ]);

    const service = createGatewayService({ methods });
    yield* hostService.set(service);

    const drainSteps: GatewayShutdownSteps = yield* shutdownStepsFlushingEvents(
      {
        closeAdmissions: Effect.void,
        cancelActive: Effect.succeed([]),
        awaitSettled: Effect.void,
        persistUnresolved: Effect.succeed(0),
      },
      settings.flushProductEvents,
    );

    const drain = yield* hostDrain(drainSteps, report);

    const assembly: HostAssembly = {
      gateway: service.gateway,
      acts,
      concerns: new Set(Object.values(HOST_CONCERN).filter(running)),
      startOrder: HOST_START_ORDER.flatMap((name) => (running(name) ? [concerns[name]] : [])),
      inboxRows: inboxRowsSource(pool, keptWords, () => local?.inboxThreads()),
      liveReads,
      ...(kernel.runMode.requiresAccount
        ? undefined
        : { fixtureInbox: fixtureInboxStore(pool, keptWords) }),
      armed: Effect.gen(function* () {
        if (account.capabilitiesActive()) yield* openCapabilities;
        yield* Effect.forkScoped(account.session.refreshOnce());

        const { deviceZone } = identity;

        if (deviceZone !== undefined && kernel.runMode.sendsNetwork) {
          yield* Effect.forkScoped(
            keepTimeZone({
              zone: deviceZone,
              account: accountId,
              write: (zone) => served(agentClient.writeTimeZone(zone)),
              focused: focus.heard,
            }),
          );
        }
      }),
      drain,
      accountInboxFollow: agents.accountInboxFollow,
      taskListMoves: tasks.taskListMoves,
      queuedWrites: Effect.gen(function* () {
        if (backend === undefined || !kernel.runMode.requiresAccount) return 0;
        const signedInId = signedInAccountId(yield* Effect.orDie(settings.store.accountSnapshot()));

        return signedInId === undefined ? 0 : yield* queuedWritesKept(backend, signedInId);
      }),
      shownWorkspace: settings.shownWorkspace,
      workspaceShown: settings.workspaceShown,
      agentsListed: tasks.agentsListed,
      commandPids: machineCommands.commandPids,
    };

    return Context.make(HostAssemblyTag, assembly).pipe(
      Context.add(CatchupFallbacks, countFallback),
    );
  });

  const build = Effect.suspend(() => {
    const { hub, gather } = liveReadHub();

    return Effect.provideService(composed(hub), LiveReadGathering, gather);
  });

  const checked: Layer.Layer<
    HostAssemblyTag,
    DuplicateGatewayMethod | DuplicateHostAct,
    HostAssemblyRequirements | PlatformConcernRequirements[HostPlatformConcern]
  > = Layer.effectContext(build);

  // SAFETY: the build asks for a platform concern's own seam only on the
  // branch that composes that concern, so a concern left out of `chosen`
  // never reads what `PlatformConcernRequirements` would have added for it.
  return checked as Layer.Layer<
    HostAssemblyTag,
    DuplicateGatewayMethod | DuplicateHostAct,
    HostAssemblyRequirements | PlatformConcernRequirements[Chosen]
  >;
}
