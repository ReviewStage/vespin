import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import {
  HostedAdminClient,
  HostedAgentClient,
  HostedAgentPortsClient,
  HostedAutomationClient,
  HostedDeviceAgentClient,
  HostedGitHubConnectionClient,
  HostedIntegrationsClient,
  HostedMachineCommandClient,
  HostedMcpClientsClient,
  HostedPullRequestClient,
  HostedTaskClient,
  HostedTerminalClient,
  HostedWorkspaceClient,
} from "@repo/features";
import { AGENT_STATUS } from "@repo/features/agent-wire";
import { type ClientIdentity, clientNamedOnService } from "@repo/features/client-identity";
import { HostedInstalledSkillClient } from "@repo/features/installed-skill-client";
import { INTEGRATION_LANDING } from "@repo/features/integration-wire";
import { MACHINE_COMMAND_MODE } from "@repo/features/machine-command-wire";
import { agentName } from "@repo/features/model-label";
import {
  carried,
  GATEWAY_EVENT,
  GATEWAY_METHOD,
  type GatewayMethodTable,
  type GatewayShutdownSteps,
  NODE_CAPABILITY_STATUS,
} from "@repo/gateway";
import {
  APP_SETTING_SCHEMA,
  computerUseAppsOf,
  computerUseAppsStored,
  computerUseAppsWith,
  EXPERIMENT,
  experimentOn,
  NO_EXPERIMENTS,
} from "@repo/settings";
import type { SettingsUpdateResult } from "@repo/settings/wire";
import { entityPool } from "@repo/sync";
import { Effect, Layer, Option, Stream } from "effect";
import * as FileSystem from "effect/FileSystem";
import * as HttpClient from "effect/http/HttpClient";
import * as Path from "effect/Path";
import type { ChildProcessSpawner } from "effect/process";
import { composeAccount } from "./compose-account.js";
import { composeAccountAsks } from "./compose-account-asks.js";
import { composeAgents, type KeptModels } from "./compose-agents.js";
import { composeAutomations } from "./compose-automations.js";
import { composeInstalledSkills } from "./compose-installed-skills.js";
import { composeIntegrations } from "./compose-integrations.js";
import {
  composeMachineCommands,
  type MacComputerUse,
  type MachineCommandsDevice,
} from "./compose-machine-commands.js";
import { composeMirrors } from "./compose-mirrors.js";
import { composePortForwards, type PortForwardsComposer } from "./compose-port-forwards.js";
import { composeSettings, type SettingsComposer } from "./compose-settings.js";
import { composeTasks } from "./compose-tasks.js";
import { composeTerminals, type TerminalsComposer } from "./compose-terminals.js";
import { composeThisMacHost } from "./compose-this-mac-host.js";
import { composeWorkspaces } from "./compose-workspaces.js";
import type { Composer, DuplicateGatewayMethod, DuplicateHostAct } from "./composer.js";
import type { ComputerUseHelperSeam } from "./computer-use-helper.js";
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
  Reporter,
  ShutdownSignal,
  TerminalSocket,
  ThisMacHost,
  type ThisMacHostSeam,
} from "./effect/seams.js";
import { GATE_STEP, type GateStep, GateWatch } from "./gate-watch.js";
import { ActRefused, type HostActTable } from "./host-acts.js";
import {
  HOST_CONCERN,
  HOST_PLATFORM_CONCERN,
  type HostConcern,
  type HostPlatformConcern,
  isPlatformConcern,
  NOT_ON_THIS_PLATFORM,
  unavailableConcern,
} from "./host-concerns.js";
import { INBOX_KEEPING } from "./inbox-collections.js";
import { inboxRowsSource } from "./inbox-rows.js";
import { KEPT_CONTENT_CHARACTERS, keptContent } from "./kept-content.js";
import { heardWords, keptWordsInMemory } from "./kept-words.js";
import { shutdownStepsFlushingEvents } from "./lifecycle.js";
import { liveSocketClient } from "./live-socket.js";
import { LocalStoreBackend, localCopy } from "./local-copy.js";
import { LocalDatabaseDriver } from "./local-database.js";
import { sqliteBackend } from "./local-sqlite.js";
import { HOST_NODE_CAPABILITY } from "./node-capabilities.js";
import { offlineRefusedCount } from "./queued-writes.js";
import { createGatewayService } from "./service.js";
import { ServiceCallWatch } from "./service-call-watch.js";
import { TASK_LIST_KEEPING, taskListKinds } from "./task-list-collections.js";
import { taskListRowsSource } from "./task-list-kept-rows.js";
import {
  enrolledHostDeviceId,
  openThisMachineDevice,
  type ThisMachineDevice,
} from "./this-machine-device.js";
import { keepTimeZone } from "./time-zone-keeper.js";
import { windowFocus } from "./window-focus.js";

/**
 * The order the launch has to keep: the account is read before anything
 * gated on it. The quit is this order reversed.
 */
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

/** What every assembly asks for, whichever platform concerns it was built with. */
type HostAssemblyRequirements =
  | HostKernelTag
  | HostService
  | Reporter
  | Environment
  | AppIdentity
  | ShutdownSignal
  | AccountSource
  | FileSystem.FileSystem
  | Path.Path
  | HttpClient.HttpClient;

/**
 * The models the settings store keeps for the account signed in, as the
 * agents' composer reads and keeps them. Note that a store that cannot be
 * read or written keeps nothing, since the service's answer is drawn either
 * way and only a launch's first frame goes without it.
 */
function keptModelsOf(settings: SettingsComposer): KeptModels {
  return {
    loaded: (userId) =>
      settings.store.keptModels(userId).pipe(Effect.orElseSucceed(() => undefined)),
    keep: (userId, answer) => Effect.ignore(settings.store.keepModels(userId, answer)),
    // Note that the models are the account's own, which no refusal takes away, and the settings file lets them go at sign-out.
    forget: () => Effect.void,
  };
}

/**
 * Actions on apps as the Mac's commands take them: through the helper, under
 * the account's Computer use and This Mac's switch, and with the apps
 * answered Always allow for, which an app's Always allow adds to.
 */
function macComputerUse(settings: SettingsComposer, helper: ComputerUseHelperSeam): MacComputerUse {
  const stored = Effect.map(Effect.orDie(settings.store.snapshot()), (snapshot) => snapshot.stored);

  return {
    helper,
    offered: Effect.map(
      Effect.orElseSucceed(settings.store.snapshot(), () => ({ experiments: NO_EXPERIMENTS })),
      (snapshot) => experimentOn(snapshot.experiments, EXPERIMENT.COMPUTER_USE),
    ),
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

/**
 * This Mac as a device of the accounts signed in on it, as the Mac's
 * commands join it: the ids this install keeps, the machine as its host
 * names it, and Settings' say over commands and apps, its command mode,
 * its switch for apps, and the apps allowed without asking, which the
 * service's is written over.
 */
function machineCommandsDevice(
  settings: SettingsComposer,
  ids: ThisMachineDevice,
  host: ThisMacHostSeam,
): MachineCommandsDevice {
  const stored = Effect.map(Effect.orDie(settings.store.snapshot()), (snapshot) => snapshot.stored);

  /** One setting written, answering whether it landed: a write Settings refused answers its reason. */
  const written = (write: Effect.Effect<SettingsUpdateResult, unknown>) =>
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

        // Note that a service that holds no switch for apps yet names none, which leaves this Mac's for it to carry up.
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

/** What each platform concern adds to the assembly's requirements when it is chosen. */
interface PlatformConcernRequirements {
  [HOST_PLATFORM_CONCERN.MACHINE_COMMANDS]: ChildProcessSpawner.ChildProcessSpawner;
  [HOST_PLATFORM_CONCERN.THIS_MAC_HOST]: ChildProcessSpawner.ChildProcessSpawner | ThisMacHost;
  [HOST_PLATFORM_CONCERN.TERMINALS]: TerminalSocket;
  [HOST_PLATFORM_CONCERN.PORT_FORWARDS]: LoopbackListener | TerminalSocket;
  [HOST_PLATFORM_CONCERN.MIRRORS]:
    | ChildProcessSpawner.ChildProcessSpawner
    | TerminalSocket
    | MirrorPlatform;
}

/** The file an older build kept the account's lists and queues in, beside the settings file. */
const RETIRED_ENTITY_FILE = "entities.sealed";

/**
 * Deletes the file an older build kept the account's lists and queues in,
 * and a temporary file a cut-off write left beside it, unread: a release
 * before this one imported its queues into the local database.
 */
const forgetRetiredEntityFile = Effect.fn("host/forgetRetiredEntityFile")(function* (
  directory: string,
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const file = path.join(directory, RETIRED_ENTITY_FILE);
  yield* Effect.ignore(fileSystem.remove(file, { force: true }));
  yield* Effect.ignore(fileSystem.remove(`${file}.tmp`, { force: true }));
});

/**
 * Every concern constructed, linked, and merged, with nothing yet begun: the
 * composers in the launch's order, the arming that follows the last of them,
 * and the drain. A method or an act two concerns claim fails this build, so
 * which concern answers each is checked before anything starts.
 *
 * The platform concerns are the ones `chosen` names. One left out is never
 * started, adds nothing to the layer's requirements, and answers each of its
 * methods with a refusal (`host-concerns.ts`).
 */
export function hostAssemblyLayer<const Chosen extends HostPlatformConcern>(
  chosen: readonly Chosen[],
): Layer.Layer<
  HostAssemblyTag,
  DuplicateGatewayMethod | DuplicateHostAct,
  HostAssemblyRequirements | PlatformConcernRequirements[Chosen]
> {
  const platform = new Set<HostPlatformConcern>(chosen);

  const build = Effect.gen(function* () {
    const kernel = yield* HostKernelTag;
    const identity = yield* AppIdentity;
    const hostService = yield* HostService;
    const shutdownSignal = yield* ShutdownSignal;
    const { report } = yield* Reporter;
    const localDriver = yield* Effect.serviceOption(LocalDatabaseDriver);
    const localBackend = yield* Effect.serviceOption(LocalStoreBackend);
    const fileSystemContext = yield* Effect.context<FileSystem.FileSystem | Path.Path>();
    yield* Effect.provideContext(forgetRetiredEntityFile(kernel.stateRoot), fileSystemContext);

    const settings = yield* composeSettings();
    const account = yield* composeAccount({ settings });

    // Note that the socket a live read goes over is opened as a terminal's
    // is, so it stands where the assembly has the terminals concern's seam.
    const openSocket = platform.has(HOST_PLATFORM_CONCERN.TERMINALS)
      ? yield* TerminalSocket
      : undefined;

    // Every call to the service names this build (`client-identity.ts`), the socket's upgrade among them.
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
          });

    // Note that the device's watch wraps the socket's client rather than the HTTP beneath it, since a live read the socket answers never reaches that.
    const http = (yield* ServiceCallWatch)(socketAware);

    /** A composer built over the client with each live read on one socket (`live-socket.ts`), which it captures for every call it makes. */
    const served = <A, E, R>(composing: Effect.Effect<A, E, R>) =>
      Effect.provideService(composing, HttpClient.HttpClient, http);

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

    /** The account signed in now, by its id, which every live read names. */
    const accountId = () => {
      const signedIn = account.session.snapshot();

      return signedIn.status === ACCOUNT_STATUS.SIGNED_IN ? signedIn.id : undefined;
    };

    /** The account signed in now as a member is named, by its id and its name, or its email where it names itself none. */
    const member = () => {
      const signedIn = account.session.snapshot();

      return signedIn.status === ACCOUNT_STATUS.SIGNED_IN && signedIn.id !== undefined
        ? { userId: signedIn.id, name: signedIn.name ?? signedIn.email }
        : undefined;
    };

    /** Content read under a key it never changes under, kept in this process for the account signed in until the agents' reset lets it go at a sign-out. */
    const kept = yield* keptContent(KEPT_CONTENT_CHARACTERS);
    /** A window coming forward, raised by the workspaces' refresh it already sends and heard by every read the host asks again on focus. */
    const focus = yield* windowFocus;

    /** The changes made offline the service refused as they were sent again, told to the windows each time the count moves. */
    const offlineRefused = offlineRefusedCount((count) =>
      kernel.emit(GATEWAY_EVENT.OFFLINE_REFUSED_CHANGED, carried({ count })),
    );

    /**
     * The signed-in account's local store (`local-copy.ts`), which every
     * kept list draws from at the gate opening and writes as it answers: only
     * where the platform keeps one and the run needs an account, so a
     * fixture run keeps none. The Mac and the iPhone keep it in SQLite over
     * their driver, the only place the pool's waiting writes and the
     * messages refused are kept; a browser tab keeps its kept lists in its
     * own backend (`LocalStoreBackend`, IndexedDB) and those two in memory.
     */
    const backend = Option.isSome(localBackend)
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

    /** The words the kept Inbox messages say, as the follow writes them and a search reads them: the local copy's, or one held in memory where none stands, the same store for both. */
    const memoryWords = keptWordsInMemory();
    const keptWords = local?.words ?? heardWords(() => memoryWords);
    // Note that the task list's plans and agents stand in memory on every platform until the iPhone's screens read them where they are kept on disk.
    const listKinds = taskListKinds(TASK_LIST_KEEPING.WHOLE);

    /**
     * Every row the composers' reads hold, once, and the writes drawn over
     * them (`@repo/sync`). Where the run needs an account, a row write
     * that may wait for the service is sent under a key of the host's own
     * minting and waits while the service does not answer: kept on disk
     * in the local database where the host has one (`openLocal`), and in a
     * browser tab for the tab's life alone, and sent again only as the
     * account that asked it. A fixture run keeps none waiting.
     */
    const pool = yield* entityPool(
      kernel.runMode.requiresAccount
        ? {
            mintKey: kernel.createId,
            replayRefused: Effect.sync(() => offlineRefused.raise()),
            holder: accountId,
            store: local?.store,
          }
        : undefined,
    );

    // Note that the integrations stand before the tasks, which ask GitHub's standing of them again once a GitHub connect or disconnect answers.
    const integrations = yield* served(
      composeIntegrations({
        kernel,
        account,
        accountId,
        focus,
        pool,
        held: local?.held,
        client: new HostedIntegrationsClient({
          serviceBaseUrl: kernel.hostedServiceBaseUrl,
          credential: account.credential,
        }),
        mcpClients: new HostedMcpClientsClient({
          serviceBaseUrl: kernel.hostedServiceBaseUrl,
          credential: account.credential,
        }),
        // Note that a refusal's reason is not reported, because it may carry the address, and that a sign-in names the page it lands on, where the iOS app's sheet closes.
        openExternal: (url) =>
          Effect.map(
            kernel.nodes.invoke(HOST_NODE_CAPABILITY.OPEN_EXTERNAL, {
              url,
              landing: `${kernel.hostedServiceBaseUrl}${INTEGRATION_LANDING.PATH}`,
            }),
            (result) => result.status === NODE_CAPABILITY_STATUS.OK,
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
        taskListKinds: listKinds,
        held: local?.held,
        client: new HostedTaskClient({
          serviceBaseUrl: kernel.hostedServiceBaseUrl,
          credential: account.credential,
        }),
      }),
    );

    /** An agent as the task list holds it now; none where it lists no such agent. */
    const agentListed = (agentId: string) =>
      tasks.agentsListed()?.find((agent) => agent.id === agentId);

    /** The tasks of `taskIds` the task list holds now, as it sums them up; none before it is drawn. */
    const tasksListed = (taskIds: readonly string[]) => {
      const named = new Set(taskIds);

      return tasks.snapshot().tasks.filter((task) => named.has(task.id));
    };

    /** Waits until the task list says an agent's sandbox stands open, answering whether it waited: false at once where it already says so, or does not know. */
    const sandboxOpened = (agentId: string) =>
      Effect.scoped(
        Effect.gen(function* () {
          // Note that each drawing of the list is listened to before the list is read, so one drawn between the two is not missed.
          const drawings = yield* tasks.pullRequestListings;
          const closed = () => agentListed(agentId)?.sandboxOpen === false;

          if (!closed()) return false;
          yield* Stream.runHead(Stream.filter(drawings, () => !closed()));

          return true;
        }),
      );

    /** Waits until the task list says an agent's turn is over: ended, failed, or stopped. An agent it does not list is waited on, since a cursor put away early is worse than one the helper's own clock puts away. */
    const turnEnded = (agentId: string) =>
      Effect.scoped(
        Effect.gen(function* () {
          // Note that each drawing of the list is listened to before the list is read, so one drawn between the two is not missed.
          const drawings = yield* tasks.pullRequestListings;

          const over = () => {
            const status = agentListed(agentId)?.status;

            return (
              status !== undefined &&
              status !== AGENT_STATUS.RUNNING &&
              status !== AGENT_STATUS.STARTING
            );
          };

          if (over()) return;
          yield* Stream.runHead(Stream.filter(drawings, over));
        }),
      );

    const agents = yield* served(
      composeAgents({
        kernel,
        // Note that a platform keeping collections on disk keeps the Inbox lean beside its messages, whether or not the account's database opened, so its screens read one path.
        inboxKeeping: local?.keepsCollections === true ? INBOX_KEEPING.LEAN : INBOX_KEEPING.WHOLE,
        taskListKinds: listKinds,
        keptWords,
        account,
        accountId,
        recordProductEvent: settings.recordProductEvent,
        kept,
        focus,
        keptModels: keptModelsOf(settings),
        held: local?.held,
        // Note that only a platform keeping collections on disk, the phone, keeps the Manager threads page, since its screens read the read's standing and the desktop's panel does not yet.
        keptManagerThreads: local?.keepsCollections === true ? local.held : undefined,
        // Note that only a platform keeping collections on disk, the iPhone, keeps the pull requests' parts, since the panel draws a kept read as the service's answer.
        keptPullRequests: local?.keepsCollections === true ? local.held : undefined,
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
        coldMarked: tasks.coldMarked,
        tasksListed,
        pool,
        agentListed,
      }),
    );

    const workspaces = yield* served(
      composeWorkspaces({
        kernel,
        account,
        accountId,
        member,
        kept,
        focus,
        pool,
        githubMoved: integrations.githubMoved,
        modelsMoved: agents.modelsMoved,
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
        held: local?.held,
      }),
    );

    const automations = yield* served(
      composeAutomations({
        kernel,
        account,
        accountId,
        pool,
        held: local?.held,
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
        held: local?.held,
        client: new HostedInstalledSkillClient({
          serviceBaseUrl: kernel.hostedServiceBaseUrl,
          credential: account.credential,
        }),
      }),
    );

    // Note that the helper is optional, so the Mac's commands stand where this process ships none.
    const computerHelper = yield* Effect.serviceOption(ComputerUseHelper);
    // Note that this install is a device only where it can say which machine it is, which This Mac's host names; else its commands are claimed as the account alone.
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
          composeMachineCommands({
            kernel,
            account,
            accountId,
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
          // Note that a host without the Mac commands holds no ask, so an answer finds none waiting and is answered all the same, as the Gateway's refusal of its method was.
          acts: {
            MACHINE_COMMAND_ANSWER: () => Effect.void,
            COMPUTER_USE_STATUS: () =>
              Effect.succeed({ permissions: { screenRecording: false, accessibility: false } }),
            COMPUTER_USE_APPS: () => Effect.succeed({ apps: [] }),
            COMPUTER_USE_APP_ICON: () => Effect.succeed({}),
            COMPUTER_USE_ASK_PERMISSIONS: () => Effect.fail(new ActRefused({})),
          },
        };

    const thisMacHost = platform.has(HOST_PLATFORM_CONCERN.THIS_MAC_HOST)
      ? yield* served(
          composeThisMacHost({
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
          // Note that a host without This Mac refuses its set, which the act draws as unanswered, as the Gateway's refusal of its method was.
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
      : unavailableConcern(HOST_PLATFORM_CONCERN.MIRRORS);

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
          // Note that a host without the port forwards refuses its set in the act's own sentence, as the platform's refusal of its kind was.
          acts: {
            PORT_FORWARD_SET: () => Effect.fail(new ActRefused({})),
            PORT_SHARE_SET: () => Effect.fail(new ActRefused({})),
          },
          reset: Effect.void,
        };

    /**
     * The signed-in account's local store opened where the host has one,
     * with its refused messages and its waiting writes laid back before any
     * read draws, so the first answer draws under them. A host whose store
     * keeps no queues, or that has none, keeps them in memory alone.
     */
    const openLocal = Effect.gen(function* () {
      const signedInId = account.signedIn() ? accountId() : undefined;

      if (signedInId === undefined || local === undefined) return;
      const waiting = yield* local.open(signedInId, agents.refused);
      yield* pool.requeue(waiting, [...tasks.queueable, ...agents.queueable]);
    });

    /** The account's queues let go and its local store and any file an older build kept deleted, as a sign-out does. */
    const forgetEntities = Effect.gen(function* () {
      yield* pool.letGoQueued;
      yield* agents.refused.forgotten;
      offlineRefused.clear();
      yield* Effect.provideContext(forgetRetiredEntityFile(kernel.stateRoot), fileSystemContext);

      if (local !== undefined) yield* local.forget;
    });

    // Note that the device hears each step of the gate's opening end, so a launch that never stood can say which step it still waited on.
    const watchGate = yield* GateWatch;
    const passed = (step: GateStep) => Effect.sync(() => watchGate(step));

    /**
     * The account gate opening, which is what a sign-in runs and what a launch
     * behind an account already signed in runs: the preferences reconciled,
     * the account's access read, and its lists kept on disk opened.
     */
    const openCapabilities = Effect.gen(function* () {
      if (account.signedIn()) {
        yield* settings.reconcileAccountPreferences();
        yield* account.refreshAccess;
        yield* passed(GATE_STEP.ACCESS);
        yield* openLocal;
        yield* passed(GATE_STEP.LOCAL);

        // Note that where the platform keeps the Inbox on disk, as the iPhone does, its follow opens first, so its kept rows draw and its catch-up goes out behind no other concern, a step that never ends among them; a host keeping it whole opens it with the agents, after the tasks its kept holders are written from.
        if (local?.keepsCollections === true) yield* agents.openInbox;

        // Note that the small kept lists are laid before the task list stands, which reads every kept task, so the switcher, the sidebar, Search, and the Tasks tab's view draw from the device rather than waiting on it.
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
    });

    /** The gate closing: what a sign-out means. */
    const closeCapabilities = Effect.gen(function* () {
      yield* account.forgetAccess;
      yield* forgetEntities;
      // Note that the workspaces are let go before the tasks, so no follow of theirs draws on the view the tasks' reset leaves idle.
      yield* workspaces.reset;
      yield* tasks.reset;
      yield* agents.reset;
      yield* accountAsks.reset;
      yield* integrations.reset;
      yield* automations.reset;
      yield* installedSkills.reset;
      yield* terminals.reset;
      yield* portForwards.reset;
      yield* settings.emitSettings();
    });

    // Every edge a composer could not take as a constructor argument, in one
    // list: each is a cycle the concerns genuinely have. The write is the
    // composer's own set-once, so a reader that awaits its links suspends
    // until this has run rather than reading nothing.
    yield* settings.link({
      credential: account.credential,
      readAccountKey: () => account.token.readAccountKey?.() ?? Effect.succeed(undefined),
      confirmAccount: () => account.session.confirmAccount?.() ?? Effect.void,
    });
    yield* tasks.link({ workspacesRefreshed: workspaces.refreshed });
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

    // Note that the platform concerns are the only ones a host may leave out.
    const running = (name: HostConcern) => !isPlatformConcern(name) || platform.has(name);

    /**
     * The one method no composer can own: it reads several of them at once,
     * so giving it to any would hand that composer references to the others,
     * which is the coupling the split exists to remove.
     */
    const bootstrapMethods: GatewayMethodTable = {
      [GATEWAY_METHOD.SHUTDOWN]: () =>
        Effect.sync(() => {
          shutdownSignal.notify?.();

          return { accepted: true };
        }),
      [GATEWAY_METHOD.CLIENT_BOOTSTRAP]: () =>
        Effect.gen(function* () {
          const snapshot = yield* Effect.orDie(settings.store.snapshot());
          const replay = yield* account.sessionReplayState;
          const access = yield* account.accessState;

          return {
            settings: carried(snapshot),
            account: carried(account.snapshot()),
            sessionReplay: carried(replay),
            access: carried(access),
          };
        }),
    };

    // Note that the host's own methods are folded with the composers', so a composer claiming one fails the build as two composers claiming one do.
    const methods = yield* mergedMethods([
      ...Object.values(concerns).map((concern) => concern.methods),
      bootstrapMethods,
    ]);

    // Note that a platform concern left out stands in its composer's place, so its refusing acts are that composer's one claim, never a second.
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
    ]);

    const service = createGatewayService({ nodes: kernel.nodes, methods });
    yield* hostService.set(service);

    /**
     * The explicit quit's steps. The Gateway has no door to close, since the
     * one client is this process, so the step that closed it now only begins
     * the counted events' flush. No run of this Mac's own is under way to
     * cancel, settle, or count: every ask is the service's, so the drain
     * cancels nothing and counts nothing unresolved.
     */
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
      nodes: kernel.nodes,
      concerns: new Set(Object.values(HOST_CONCERN).filter(running)),
      startOrder: HOST_START_ORDER.flatMap((name) => (running(name) ? [concerns[name]] : [])),
      inboxRows: inboxRowsSource(pool, keptWords),
      taskListRows: taskListRowsSource(pool, listKinds),
      /**
       * The launch's own arming: where the account's capabilities already
       * stand open, the launch opens the gate exactly as a sign-in does; and
       * the device's zone, where the launch names one and may reach the
       * service, named to it from now on (`time-zone-keeper.ts`).
       */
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
      taskListMoves: tasks.taskListMoves,
      agentsListed: tasks.agentsListed,
    };

    return assembly;
  });

  // Note that the build is checked against every platform concern's seam
  // first, so a requirement a composer gains is never dropped from `R`.
  const checked: Layer.Layer<
    HostAssemblyTag,
    DuplicateGatewayMethod | DuplicateHostAct,
    HostAssemblyRequirements | PlatformConcernRequirements[HostPlatformConcern]
  > = Layer.effect(HostAssemblyTag, build);

  // SAFETY: the build asks for a platform concern's own seam only on the
  // branch that composes that concern, so a concern left out of `chosen`
  // never reads what `PlatformConcernRequirements` would have added for it.
  return checked as Layer.Layer<
    HostAssemblyTag,
    DuplicateGatewayMethod | DuplicateHostAct,
    HostAssemblyRequirements | PlatformConcernRequirements[Chosen]
  >;
}
