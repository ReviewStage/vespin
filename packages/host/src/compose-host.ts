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
import type { TasksView } from "@repo/features/tasks-view";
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
  type WorkspaceExperiment,
} from "@repo/settings";
import type { SettingsUpdateResult } from "@repo/settings/wire";
import { entityPool } from "@repo/sync";
import { Effect, Layer, Option, PubSub, Stream } from "effect";
import * as FileSystem from "effect/FileSystem";
import * as HttpClient from "effect/http/HttpClient";
import * as Path from "effect/Path";
import type { ChildProcessSpawner } from "effect/process";
import { experimentInAnyWorkspace, workspaceExperimentChoices } from "./app-state-reads.js";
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
import { DrawsGaps, ReadsThreadsApart } from "./draws-gaps.js";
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
import { type ExperimentOn, heldKeptDrawnWhen, NO_TURNING } from "./held-kept.js";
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
import { LocalStoreBackend, type LocalStoreBackendSeam, localCopy } from "./local-copy.js";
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
  | ShutdownSignal
  | AccountSource
  | FileSystem.FileSystem
  | Path.Path
  | HttpClient.HttpClient;

/** Whether `experiment` is on in the workspace named among those `workspaces` draws, or in any of them where none is named; off while none is drawn. */
function workspaceExperimentOn(
  workspaces: () => TasksView["workspaces"],
  experiment: WorkspaceExperiment,
): ExperimentOn {
  return (workspaceId) =>
    experimentInAnyWorkspace(
      workspaceId === undefined
        ? workspaces()
        : workspaces().filter((workspace) => workspace.id === workspaceId),
      experiment,
    );
}

function keptModelsOf(settings: SettingsComposer): KeptModels {
  return {
    loaded: (userId) =>
      settings.store.keptModels(userId).pipe(Effect.orElseSucceed(() => undefined)),
    keep: (userId, answer) => Effect.ignore(settings.store.keepModels(userId, answer)),
    forget: () => Effect.void,
    ...NO_TURNING,
  };
}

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

function machineCommandsDevice(
  settings: SettingsComposer,
  ids: ThisMachineDevice,
  host: ThisMacHostSeam,
): MachineCommandsDevice {
  const stored = Effect.map(Effect.orDie(settings.store.snapshot()), (snapshot) => snapshot.stored);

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
  [HOST_PLATFORM_CONCERN.MACHINE_COMMANDS]: ChildProcessSpawner.ChildProcessSpawner;
  [HOST_PLATFORM_CONCERN.THIS_MAC_HOST]: ChildProcessSpawner.ChildProcessSpawner | ThisMacHost;
  [HOST_PLATFORM_CONCERN.TERMINALS]: TerminalSocket;
  [HOST_PLATFORM_CONCERN.PORT_FORWARDS]: LoopbackListener | TerminalSocket;
  [HOST_PLATFORM_CONCERN.MIRRORS]:
    | ChildProcessSpawner.ChildProcessSpawner
    | TerminalSocket
    | MirrorPlatform;
}

const RETIRED_ENTITY_FILE = "entities.sealed";

const forgetRetiredEntityFile = Effect.fn("host/forgetRetiredEntityFile")(function* (
  directory: string,
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const file = path.join(directory, RETIRED_ENTITY_FILE);
  yield* Effect.ignore(fileSystem.remove(file, { force: true }));
  yield* Effect.ignore(fileSystem.remove(`${file}.tmp`, { force: true }));
});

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
          });

    const http = (yield* ServiceCallWatch)(socketAware);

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
    const focus = yield* windowFocus;

    const offlineRefused = offlineRefusedCount((count) =>
      kernel.emit(GATEWAY_EVENT.OFFLINE_REFUSED_CHANGED, carried({ count })),
    );

    const backend: LocalStoreBackendSeam | undefined = Option.isSome(localBackend)
      ? localBackend.value
      : Option.isSome(localDriver)
        ? yield* sqliteBackend(kernel.stateRoot).pipe(
            Effect.provideService(LocalDatabaseDriver, localDriver.value),
            Effect.provideContext(fileSystemContext),
          )
        : undefined;

    // Note that the workspaces are read as a write is asked or a kept read is held, from the tasks' view once it stands, so the integrations, built before it, read them too, and a hold before it stands reads Instant surfaces as off until it turns on (`instantMovedOn`).
    let workspacesNow: () => TasksView["workspaces"] = () => [];
    const instant = workspaceExperimentOn(() => workspacesNow(), EXPERIMENT.INSTANT_SURFACES);

    // Note that a write asked before the workspaces are drawn reads Instant surfaces as off, so it is held in memory alone, as a browser tab held every write before it kept any.
    const local =
      backend !== undefined && kernel.runMode.requiresAccount
        ? yield* localCopy(
            backend,
            backend.queuesKeptBehindExperiment === true ? () => instant() : undefined,
          )
        : undefined;

    const memoryWords = keptWordsInMemory();
    const keptWords = local?.words ?? heardWords(() => memoryWords);
    const listKinds = taskListKinds(TASK_LIST_KEEPING.WHOLE);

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

    // Note that a hold taken before the workspaces are drawn reads Instant surfaces as off, so a read whose kept copy is drawn behind it lays that copy again as it turns on in a workspace (`heldSlice`).
    const instantTurned = yield* PubSub.unbounded<void>();
    /** The workspaces Instant surfaces was on in as they were last drawn, which a sign-out empties. */
    let instantWorkspaces: ReadonlySet<string> = new Set();

    const instantMovedOn = Effect.suspend(() => {
      const was = instantWorkspaces;
      instantWorkspaces = new Set(
        workspacesNow().flatMap((workspace) => (instant(workspace.id) ? [workspace.id] : [])),
      );

      return [...instantWorkspaces].some((workspaceId) => !was.has(workspaceId))
        ? Effect.asVoid(PubSub.publish(instantTurned, undefined))
        : Effect.void;
    });

    // Note that a read keyed by a task or an agent finds its workspace through the task list, so one held before the list stood read Instant surfaces as off and drew nothing kept; it lays its copy as the list stands, where it is on in any workspace.
    const instantListed = Effect.suspend(() =>
      instant() ? Effect.asVoid(PubSub.publish(instantTurned, undefined)) : Effect.void,
    );

    const keptHeldReads =
      local === undefined
        ? undefined
        : {
            ...local.held,
            turnedOn: Effect.map(PubSub.subscribe(instantTurned), Stream.fromSubscription),
          };

    // Note that a sign-out drops the tasks' view, so a held read loaded after it never draws behind the last account's workspaces.
    const held =
      keptHeldReads !== undefined && backend?.heldDrawnBehindExperiment === true
        ? heldKeptDrawnWhen(keptHeldReads, () => instant())
        : keptHeldReads;

    /** Whether Instant surfaces is on in the workspace named, as its parts read what one under it holds. */
    const instantIn = (workspaceId: string) =>
      experimentOn(
        workspaceExperimentChoices(workspacesNow(), workspaceId),
        EXPERIMENT.INSTANT_SURFACES,
      );

    const integrations = yield* served(
      composeIntegrations({
        instant,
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
        held,
        keptPageVersions: held,
        instant,
        keptListDrawn: instantListed,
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
        drawsGaps: yield* DrawsGaps,
        threadsApart: yield* ReadsThreadsApart,
        inboxKeeping: local?.keepsCollections === true ? INBOX_KEEPING.LEAN : INBOX_KEEPING.WHOLE,
        taskListKinds: listKinds,
        keptWords,
        account,
        accountId,
        recordProductEvent: settings.recordProductEvent,
        kept,
        focus,
        keptModels: keptModelsOf(settings),
        held,
        keptManagerThreads: held,
        keptPullRequests: held,
        instantIn,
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
        instantSurfaces: instant,
        pool,
        agentListed,
      }),
    );

    workspacesNow = () => tasks.workspaces.view().workspaces;

    const workspaces = yield* served(
      composeWorkspaces({
        kernel,
        instant,
        held,
        account,
        accountId,
        member,
        kept,
        focus,
        pool,
        githubMoved: integrations.githubMoved,
        modelsMoved: agents.modelsMoved,
        workspacesDrawn: Effect.all([agents.instantMoved, tasks.instantMoved, instantMovedOn], {
          discard: true,
        }),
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
        held,
        instant,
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
        instant,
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
        instant,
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
          composeMachineCommands({
            kernel,
            account,
            accountId,
            focus,
            held,
            instant,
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
          acts: {
            MACHINE_COMMAND_ANSWER: () => Effect.void,
            COMPUTER_USE_STATUS: () =>
              Effect.succeed({ permissions: { screenRecording: false, accessibility: false } }),
            COMPUTER_USE_APPS: () => Effect.succeed({ apps: [] }),
            COMPUTER_USE_APP_ICON: () => Effect.succeed({}),
            COMPUTER_USE_ASK_PERMISSIONS: () => Effect.fail(new ActRefused({})),
            COMPUTER_USE_STATUS_FOLLOW: { hold: () => Effect.void, retry: () => Effect.void },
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
          acts: {
            PORT_FORWARD_SET: () => Effect.fail(new ActRefused({})),
            PORT_SHARE_SET: () => Effect.fail(new ActRefused({})),
          },
          reset: Effect.void,
        };

    const openLocal = Effect.gen(function* () {
      const signedInId = account.signedIn() ? accountId() : undefined;

      if (signedInId === undefined || local === undefined) return;
      const waiting = yield* local.open(signedInId, agents.refused);
      yield* pool.requeue(waiting, [...tasks.queueable, ...agents.queueable]);
    });

    const forgetEntities = Effect.gen(function* () {
      yield* pool.letGoQueued;
      yield* agents.refused.forgotten;
      offlineRefused.clear();
      yield* Effect.provideContext(forgetRetiredEntityFile(kernel.stateRoot), fileSystemContext);

      if (local !== undefined) yield* local.forget;
    });

    const watchGate = yield* GateWatch;
    const passed = (step: GateStep) => Effect.sync(() => watchGate(step));

    const openCapabilities = Effect.gen(function* () {
      if (account.signedIn()) {
        yield* settings.reconcileAccountPreferences();
        yield* account.refreshAccess;
        yield* passed(GATE_STEP.ACCESS);
        yield* openLocal;
        yield* passed(GATE_STEP.LOCAL);

        if (local?.keepsCollections === true) yield* agents.openInbox;

        yield* workspaces.laid;
        yield* accountAsks.laid;
        yield* automations.open;
        yield* passed(GATE_STEP.LAID);
        yield* tasks.open;
        yield* instantListed;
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

    const closeCapabilities = Effect.gen(function* () {
      instantWorkspaces = new Set();
      yield* account.forgetAccess;
      yield* forgetEntities;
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

    const running = (name: HostConcern) => !isPlatformConcern(name) || platform.has(name);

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

    const methods = yield* mergedMethods([
      ...Object.values(concerns).map((concern) => concern.methods),
      bootstrapMethods,
    ]);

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
