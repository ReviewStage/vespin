import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import type { AccountPreferencesLive } from "@repo/features/account-preferences-live";
import { type AgentTranscriptKey, INBOX_SCOPE_KIND } from "@repo/features/agent-view";
import { AUTOMATION_FOLLOW, type AutomationFollow } from "@repo/features/automation-view";
import type { IntegrationStatusesAnswer } from "@repo/features/integration-live";
import { LIVE_READ } from "@repo/features/live-wire";
import type { ModelsAnswer } from "@repo/features/models-wire";
import type { PullRequestChaptersAnswer } from "@repo/features/pull-request-chapters-wire";
import { IDLE_TASKS_VIEW, type TaskListParts, type TasksView } from "@repo/features/tasks-view";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import {
  type AppAllowedCommandList,
  type AppAutomationReads,
  type AppBrowserTabs,
  type AppDescriptionComments,
  type AppHolderInboxes,
  type AppHostRead,
  type AppInboxFoundPlaces,
  type AppInboxItems,
  type AppInboxSlice,
  type AppIntegrationTools,
  type AppPages,
  type AppProviderKeyList,
  type AppRepositoryLists,
  type AppRepositoryPullRequestHeld,
  type AppRepositoryPullRequestParts,
  type AppSlackChannels,
  type AppState,
  type AppStateDelivery,
  type AppStateSnapshot,
  type AppTokenRepositories,
  type AppTranscript,
  type AppTranscripts,
  type AppWorkspaceIntegrations,
  type AppWorkspaceInvitations,
  type AppWorkspaceMembers,
  type AppWorkspaceTools,
  NO_AGENT_ORIGINS,
  NO_BROWSER_TABS,
  NO_DESCRIPTION_COMMENTS,
  NO_HOLDER_INBOXES,
  NO_INBOX_FOUND,
  NO_KEYS_HELD,
  NO_PAGES,
  NO_TRANSCRIPTS,
  OWN_TRANSCRIPT,
  UNREAD,
} from "@repo/host/app-state";
import { AGENT_ACT_KIND, AUTOMATION_ACT_KIND, INTEGRATION_ACT_KIND } from "@repo/host/contract";
import {
  type ExperimentChoices,
  HOST_CAPABILITY,
  type HostCapability,
  WORKSPACE_EXPERIMENT_LIST,
} from "@repo/settings";
import { MICROPHONE_STATUS } from "@repo/settings/microphone";
import { NOTIFICATIONS_STATUS } from "@repo/settings/settings-controls";
import { appSettingsWire, settingsView } from "@repo/settings/testing";
import { UPDATE_STATUS } from "@repo/settings/update";
import {
  fakeActPort,
  fakeActPortCalls,
  fakeAppBridge,
  fakeAppBridgeCalls,
  heldUntilClosed,
  quietHold,
} from "./app-bridge.js";
import { writeAppState } from "./copy-feedback.js";
import { onOutbox, resetOutbox, withOutbox } from "./outbox.js";

export type ListedAppState = Omit<AppStateSnapshot, "tasks"> & { tasks: WrittenTasksView };

export type WrittenTasksView = TasksView & Partial<TaskListParts>;

const DESKTOP_CAPABILITIES: readonly HostCapability[] = Object.values(HOST_CAPABILITY);

const CASE_WORKSPACES: readonly { readonly id: string; readonly slug?: string }[] = [
  { id: "workspace-personal", slug: "personal" },
  { id: "workspace-1", slug: "acme" },
  { id: "workspace-acme" },
  { id: "workspace-listed", slug: "listed" },
  { id: "workspace-stage", slug: "stage" },
];

function withWorkspaceExperiments(
  view: TasksView,
  experiments: ExperimentChoices,
  listed: boolean,
): TasksView {
  const chosen = WORKSPACE_EXPERIMENT_LIST.filter((experiment) => experiments[experiment] === true);

  if (chosen.length === 0 && !listed) return view;

  const on = chosen.map((experiment) => ({
    experiment,
    on: true,
    changedBy: null,
    changedAt: 0,
  }));

  const unlisted = CASE_WORKSPACES.filter(
    ({ id }) => !view.workspaces.some((listed) => listed.id === id),
  );

  return {
    ...view,
    workspaces: [
      ...view.workspaces.map((listed) => ({ ...listed, experiments: listed.experiments ?? on })),
      ...unlisted.map(({ id, slug }) => ({
        id,
        ...(slug === undefined ? undefined : { slug }),
        name: slug ?? id,
        role: WORKSPACE_ROLE.OWNER,
        github: null,
        experiments: on,
      })),
    ],
  };
}

function idleDocument(experiments: ExperimentChoices): AppStateSnapshot {
  return {
    version: 1,
    run: {
      profile: "test",
      packaged: false,
      platform: "darwin",
      capabilities: DESKTOP_CAPABILITIES,
      appVersion: "1.0.0",
      captureMode: false,
      fixtureMode: false,
      accountRequired: false,
    },
    settings: appSettingsWire(settingsView({ experiments })),
    account: {
      status: ACCOUNT_STATUS.SIGNED_IN,
      email: "dev@example.com",
      name: "Dev",
      provider: "github",
    },
    access: { admin: false },
    update: {
      status: UPDATE_STATUS.IDLE,
      currentVersion: "1.0.0",
      installSupported: true,
      upToDate: false,
    },
    audio: { microphoneStatus: MICROPHONE_STATUS.GRANTED },
    tasks: IDLE_TASKS_VIEW,
    agents: { unseen: [] },
    inbox: { waiting: [], tasks: [], failedRuns: [] },
    [LIVE_READ.ACCOUNT_PREFERENCES]: NO_KEYS_HELD,
    [LIVE_READ.AGENT_ORIGINS]: NO_AGENT_ORIGINS,
    [LIVE_READ.AGENT_TURN_CHANGES]: NO_KEYS_HELD,
    [LIVE_READ.AGENT_FOLLOWERS]: NO_KEYS_HELD,
    [LIVE_READ.INBOX_THREAD_OLDER]: NO_KEYS_HELD,
    [LIVE_READ.PERSON_MACHINES]: NO_KEYS_HELD,
    [LIVE_READ.PERSON_PAGE]: NO_KEYS_HELD,
    [LIVE_READ.TASK_PAGE]: NO_KEYS_HELD,
    [LIVE_READ.WORKSPACE_BILLING]: NO_KEYS_HELD,
    [LIVE_READ.WORKSPACE_BILLING_USAGE]: NO_KEYS_HELD,
    [LIVE_READ.COMPUTER_USE_STATUS]: NO_KEYS_HELD,
    [LIVE_READ.POOL_ROWS]: NO_KEYS_HELD,
    [LIVE_READ.POOL_THREAD]: NO_KEYS_HELD,
    [LIVE_READ.POOL_TURNS]: NO_KEYS_HELD,
    [LIVE_READ.INSTALLED_SKILL_CONTENT]: NO_KEYS_HELD,
    [LIVE_READ.INBOX_ITEMS]: UNREAD,
    [LIVE_READ.INBOX_OLDER]: UNREAD,
    [LIVE_READ.INBOX_FOUND]: NO_INBOX_FOUND,
    [LIVE_READ.HOLDER_INBOX]: NO_HOLDER_INBOXES,
    [LIVE_READ.INSTALLED_SKILLS]: NO_KEYS_HELD,
    [LIVE_READ.INTEGRATIONS]: NO_KEYS_HELD,
    [LIVE_READ.INTEGRATION_TOOLS]: NO_KEYS_HELD,
    [LIVE_READ.LINK_STANDINGS]: NO_KEYS_HELD,
    [LIVE_READ.REPLY_BUTTONS]: NO_KEYS_HELD,
    [LIVE_READ.MEMORIES]: NO_KEYS_HELD,
    [LIVE_READ.MODELS]: NO_KEYS_HELD,
    [LIVE_READ.PAGES]: NO_PAGES,
    [LIVE_READ.PROVIDER_KEYS]: NO_KEYS_HELD,
    [LIVE_READ.REPOSITORY_LISTS]: NO_KEYS_HELD,
    [LIVE_READ.REPOSITORY_FILE]: NO_KEYS_HELD,
    [LIVE_READ.REPOSITORY_FOLDER]: NO_KEYS_HELD,
    [LIVE_READ.REPOSITORY_PATHS]: NO_KEYS_HELD,
    [LIVE_READ.GITHUB_TOKEN]: NO_KEYS_HELD,
    [LIVE_READ.ALLOWED_COMMANDS]: NO_KEYS_HELD,
    [LIVE_READ.BROWSER_TABS]: NO_BROWSER_TABS,
    [LIVE_READ.PULL_REQUEST_PUBLISHED]: NO_KEYS_HELD,
    [LIVE_READ.REPOSITORY_PULL_REQUEST]: NO_KEYS_HELD,
    [LIVE_READ.REPOSITORY_PULL_REQUEST_CHECKS]: NO_KEYS_HELD,
    [LIVE_READ.REPOSITORY_PULL_REQUEST_CONVERSATION]: NO_KEYS_HELD,
    [LIVE_READ.REPOSITORY_PULL_REQUEST_PUBLISHED]: NO_KEYS_HELD,
    [LIVE_READ.REPOSITORY_PULL_REQUEST_VIEWED]: NO_KEYS_HELD,
    [LIVE_READ.REPOSITORY_PULL_REQUEST_CHANGES]: NO_KEYS_HELD,
    [LIVE_READ.REPOSITORY_REVIEW_OPTIONS]: NO_KEYS_HELD,
    [LIVE_READ.REPOSITORY_PULL_REQUEST_CHAPTERS]: NO_KEYS_HELD,
    [LIVE_READ.DEVICE_PRESENCE]: NO_KEYS_HELD,
    [LIVE_READ.HOSTS]: NO_KEYS_HELD,
    [LIVE_READ.MACHINES]: NO_KEYS_HELD,
    [LIVE_READ.MACHINE_ASKS]: NO_KEYS_HELD,
    [LIVE_READ.VIEW_CHOICES]: NO_KEYS_HELD,
    [LIVE_READ.LATER]: NO_KEYS_HELD,
    [LIVE_READ.COMPOSER_DRAFTS]: NO_KEYS_HELD,
    [LIVE_READ.WORKSPACE_INVITATIONS]: NO_KEYS_HELD,
    [LIVE_READ.THIS_MAC_HOST]: NO_KEYS_HELD,
    [LIVE_READ.TRANSCRIPT]: NO_TRANSCRIPTS,
    [LIVE_READ.WORKSPACE_MEMBERS]: NO_KEYS_HELD,
    [LIVE_READ.WORKSPACE_INTEGRATIONS]: NO_KEYS_HELD,
    [LIVE_READ.WORKSPACE_ENVIRONMENT]: NO_KEYS_HELD,
    [LIVE_READ.SLACK_CHANNELS]: NO_KEYS_HELD,
    [LIVE_READ.TOKEN_REPOSITORIES]: NO_KEYS_HELD,
    [LIVE_READ.WORKSPACE_SANDBOX_SETUP]: NO_KEYS_HELD,
    [LIVE_READ.WORKSPACE_SANDBOX_SIZE]: NO_KEYS_HELD,
    [LIVE_READ.WORKSPACE_PHOTOS]: NO_KEYS_HELD,
    [LIVE_READ.WORKSPACE_TOOLS]: NO_KEYS_HELD,
    [LIVE_READ.SHOWN_AGENTS]: NO_KEYS_HELD,
    [LIVE_READ.MCP_CLIENTS]: NO_KEYS_HELD,
    [LIVE_READ.AUTOMATIONS]: NO_KEYS_HELD,
    [LIVE_READ.AUTOMATION_WORKSPACE_RUNS]: NO_KEYS_HELD,
    [LIVE_READ.AUTOMATION_RUNS]: NO_KEYS_HELD,
    [LIVE_READ.DESCRIPTION_COMMENTS]: NO_DESCRIPTION_COMMENTS,
    [LIVE_READ.HISTORY]: NO_KEYS_HELD,
    [LIVE_READ.MANAGER_CHAT]: NO_KEYS_HELD,
    [LIVE_READ.MANAGER_CHAT_THREAD]: NO_KEYS_HELD,
    [LIVE_READ.MANAGER_CHAT_PINS]: NO_KEYS_HELD,
    [LIVE_READ.MANAGER_THREADS]: NO_KEYS_HELD,
    [LIVE_READ.HELD_TASK]: NO_KEYS_HELD,
    machineCommands: { asks: [] },
    notifications: { status: NOTIFICATIONS_STATUS.UNKNOWN },
    sessionReplay: { permitted: false, halted: false },
    syncApplied: [],
    portForwarding: null,
    mirrors: {},
    voiceCall: null,
    permissionCoach: null,
    network: { online: true, reachable: true },
    window: { fullScreen: false },
  };
}

function inCaseWorkspaces(
  snapshot: AppStateSnapshot,
  experiments: ExperimentChoices,
  patch: Partial<ListedAppState>,
  listed = false,
): AppStateSnapshot {
  const tasks = withWorkspaceExperiments(snapshot.tasks, experiments, listed);

  if (tasks === snapshot.tasks) return snapshot;
  const automations = Object.fromEntries(tasks.workspaces.map(({ id }) => [id, { rows: [] }]));

  return {
    ...snapshot,
    tasks,
    ...(patch[LIVE_READ.INBOX_ITEMS] === undefined
      ? {
          [LIVE_READ.INBOX_ITEMS]: { rows: { [INBOX_SCOPE_KIND.TASK]: {} } },
        }
      : undefined),
    ...(patch[LIVE_READ.AUTOMATIONS] === undefined
      ? { [LIVE_READ.AUTOMATIONS]: automations }
      : undefined),
  };
}

function snapshotWith(experiments: ExperimentChoices): AppStateSnapshot {
  return inCaseWorkspaces(idleDocument(experiments), experiments, {});
}

export function deliveryOf(snapshot: AppStateSnapshot): AppStateDelivery {
  const { version, ...entries } = snapshot;

  return { version, entries };
}

export function stateWith(
  experiments: ExperimentChoices,
  patch: Partial<ListedAppState>,
): AppStateSnapshot {
  return inCaseWorkspaces({ ...idleDocument(experiments), ...patch }, experiments, patch);
}

export function signedInAs(account: {
  readonly id: string;
  readonly email: string;
  readonly name: string;
}): AppStateSnapshot {
  const snapshot = snapshotWith({});

  return { ...snapshot, account: { ...snapshot.account, ...account } };
}

export function handState(
  experiments: ExperimentChoices,
  patch: Partial<ListedAppState> = {},
): void {
  handDocument(stateWith(experiments, patch));
}

function handDocument(snapshot: AppStateSnapshot): void {
  fakeAppBridge({
    ...fakeAppBridgeCalls(),
    onAppState: () => () => undefined,
    requestAppState: () => Promise.resolve(snapshot),
  });
}

export function writeExperiments(
  experiments: ExperimentChoices,
  patch: Partial<ListedAppState> = {},
): void {
  writeAppState(stateWith(experiments, patch));
}

export interface HostReadsHanded {
  readonly deliverItems: (next: AppHostRead<AppInboxItems>) => void;
  readonly deliverOlder: (next: AppHostRead<AppInboxItems>) => void;
  readonly deliverFound: (next: AppInboxFoundPlaces) => void;
  readonly deliverHolders: (next: AppHolderInboxes) => void;
  readonly deliverPages: (next: AppPages) => void;
  readonly deliverChapters: (next: AppRepositoryChapters) => void;
  readonly deliverBrowserTabs: (next: AppBrowserTabs) => void;
  readonly deliverAutomations: (next: Partial<AppAutomationReads>) => void;
  readonly deliverComments: (next: AppDescriptionComments) => void;
  readonly deliverTools: (next: AppIntegrationTools) => void;
  readonly deliverParts: (
    next: Partial<
      AppRepositoryPullRequestParts & Pick<AppState, typeof LIVE_READ.PULL_REQUEST_PUBLISHED>
    >,
  ) => void;
  readonly deliverKeys: (next: AppHostRead<AppProviderKeyList>) => void;
  readonly deliverModels: (next: AppHostRead<ModelsAnswer>) => void;
  readonly deliverPreferences: (next: AppHostRead<AccountPreferencesLive>) => void;
  readonly deliverRepositoryLists: (next: AppRepositoryLists) => void;
  readonly deliverMembers: (next: AppWorkspaceMembers) => void;
  readonly deliverIntegrations: (next: AppWorkspaceIntegrations) => void;
  readonly deliverSlackChannels: (next: AppSlackChannels) => void;
  readonly deliverInvitations: (next: AppWorkspaceInvitations) => void;
  readonly deliverTokenRepositories: (next: AppTokenRepositories) => void;
  readonly deliverTranscripts: (next: AppTranscripts) => void;
  readonly deliverTasks: (next: WrittenTasksView) => void;
  readonly deliverInbox: (next: AppInboxSlice) => void;
}

const HELD_ACCOUNT_ID = "user-held";

function withAccountId(snapshot: AppStateSnapshot): AppStateSnapshot {
  const { account } = snapshot;

  if (account.status !== ACCOUNT_STATUS.SIGNED_IN || account.id !== undefined) return snapshot;

  return { ...snapshot, account: { ...account, id: HELD_ACCOUNT_ID } };
}

export function handHostReads(first: {
  readonly items?: AppHostRead<AppInboxItems>;
  readonly holders?: AppHolderInboxes;
  readonly chapters?: AppRepositoryChapters;
  readonly tools?: AppIntegrationTools;
  readonly keys?: AppHostRead<AppProviderKeyList>;
  readonly allowedCommands?: AppHostRead<AppAllowedCommandList>;
  readonly preferences?: AppHostRead<AccountPreferencesLive>;
  readonly models?: AppHostRead<ModelsAnswer>;
  readonly members?: AppWorkspaceMembers;
  readonly tokenRepositories?: AppTokenRepositories;
  readonly transcripts?: AppTranscripts;
  readonly workspaceTools?: AppWorkspaceTools;
  readonly inbox?: AppInboxSlice;
}): HostReadsHanded {
  const handed = fakeAppBridgeCalls().requestAppState;
  const earlier = fakeAppBridgeCalls().onAppState;
  const listeners = new Set<(delivery: AppStateDelivery) => void>();
  let laid: AppStateDelivery["entries"] = {};
  let version = 1;
  let account = HELD_ACCOUNT_ID;
  fakeAppBridge({
    ...fakeAppBridgeCalls(),
    requestAppState: async () => {
      const asked = version;
      const snapshot = withAccountId(handed === undefined ? snapshotWith({}) : await handed());

      if (snapshot.account.status === ACCOUNT_STATUS.SIGNED_IN && snapshot.account.id) {
        account = snapshot.account.id;
      }

      return {
        ...snapshot,
        version: asked,
        ...(first.items === undefined ? undefined : { [LIVE_READ.INBOX_ITEMS]: first.items }),
        ...(first.holders === undefined ? undefined : { [LIVE_READ.HOLDER_INBOX]: first.holders }),
        ...(first.chapters === undefined
          ? undefined
          : { [LIVE_READ.REPOSITORY_PULL_REQUEST_CHAPTERS]: first.chapters }),
        ...(first.tools === undefined ? undefined : { [LIVE_READ.INTEGRATION_TOOLS]: first.tools }),
        ...(first.keys === undefined
          ? undefined
          : { [LIVE_READ.PROVIDER_KEYS]: { [account]: first.keys } }),
        ...(first.allowedCommands === undefined
          ? undefined
          : { [LIVE_READ.ALLOWED_COMMANDS]: { [account]: first.allowedCommands } }),
        ...(first.preferences === undefined
          ? undefined
          : { [LIVE_READ.ACCOUNT_PREFERENCES]: { [account]: first.preferences } }),
        ...(first.models === undefined
          ? undefined
          : { [LIVE_READ.MODELS]: { [account]: first.models } }),
        ...(first.members === undefined
          ? undefined
          : { [LIVE_READ.WORKSPACE_MEMBERS]: first.members }),
        ...(first.tokenRepositories === undefined
          ? undefined
          : { [LIVE_READ.TOKEN_REPOSITORIES]: first.tokenRepositories }),
        ...(first.transcripts === undefined
          ? undefined
          : { [LIVE_READ.TRANSCRIPT]: first.transcripts }),
        ...(first.workspaceTools === undefined
          ? undefined
          : { [LIVE_READ.WORKSPACE_TOOLS]: first.workspaceTools }),
        ...(first.inbox === undefined ? undefined : { inbox: first.inbox }),
      };
    },
    onAppState: (listener: (delivery: AppStateDelivery) => void) => {
      listeners.add(listener);

      const off = earlier?.((delivery) => {
        version += 1;
        listener({ version, entries: { ...delivery.entries, ...laid } });
      });

      return () => {
        listeners.delete(listener);
        off?.();
      };
    },
  });

  const deliver = (entries: AppStateDelivery["entries"]) => {
    laid = { ...laid, ...entries };
    version += 1;

    for (const listener of [...listeners]) listener({ version, entries });
  };

  return {
    deliverItems: (next) => deliver({ [LIVE_READ.INBOX_ITEMS]: next }),
    deliverOlder: (next) => deliver({ [LIVE_READ.INBOX_OLDER]: next }),
    deliverFound: (next) => deliver({ [LIVE_READ.INBOX_FOUND]: next }),
    deliverHolders: (next) => deliver({ [LIVE_READ.HOLDER_INBOX]: next }),
    deliverPages: (next) => deliver({ [LIVE_READ.PAGES]: next }),
    deliverChapters: (next) => deliver({ [LIVE_READ.REPOSITORY_PULL_REQUEST_CHAPTERS]: next }),
    deliverBrowserTabs: (next) => deliver({ [LIVE_READ.BROWSER_TABS]: next }),
    deliverAutomations: (next) => deliver(next),
    deliverComments: (next) => deliver({ [LIVE_READ.DESCRIPTION_COMMENTS]: next }),
    deliverTools: (next) => deliver({ [LIVE_READ.INTEGRATION_TOOLS]: next }),
    deliverParts: (next) => deliver(next),
    deliverKeys: (next) => deliver({ [LIVE_READ.PROVIDER_KEYS]: { [account]: next } }),
    deliverModels: (next) => deliver({ [LIVE_READ.MODELS]: { [account]: next } }),
    deliverPreferences: (next) => deliver({ [LIVE_READ.ACCOUNT_PREFERENCES]: { [account]: next } }),
    deliverRepositoryLists: (next) => deliver({ [LIVE_READ.REPOSITORY_LISTS]: next }),
    deliverMembers: (next) => deliver({ [LIVE_READ.WORKSPACE_MEMBERS]: next }),
    deliverIntegrations: (next) => deliver({ [LIVE_READ.WORKSPACE_INTEGRATIONS]: next }),
    deliverSlackChannels: (next) => deliver({ [LIVE_READ.SLACK_CHANNELS]: next }),
    deliverInvitations: (next) => deliver({ [LIVE_READ.WORKSPACE_INVITATIONS]: next }),
    deliverTokenRepositories: (next) => deliver({ [LIVE_READ.TOKEN_REPOSITORIES]: next }),
    deliverTranscripts: (next) => deliver({ [LIVE_READ.TRANSCRIPT]: next }),
    deliverTasks: (next) => deliver({ tasks: next }),
    deliverInbox: (next) => deliver({ inbox: next }),
  };
}

const AUTOMATIONS_READ_OF = {
  [AUTOMATION_FOLLOW.WORKSPACE]: LIVE_READ.AUTOMATIONS,
  [AUTOMATION_FOLLOW.RUNS]: LIVE_READ.AUTOMATION_RUNS,
  [AUTOMATION_FOLLOW.WORKSPACE_RUNS]: LIVE_READ.AUTOMATION_WORKSPACE_RUNS,
} as const satisfies Record<AutomationFollow["kind"], keyof AppAutomationReads>;

export type AutomationReadsOf = {
  readonly [Kind in AutomationFollow["kind"]]?: (
    id: string,
  ) => AppAutomationReads[(typeof AUTOMATIONS_READ_OF)[Kind]][string] | undefined;
};

interface AutomationsHold {
  readonly held: AutomationFollow;
  closed: boolean;
}

type HoldAutomationsResult = {
  readonly holds: readonly AutomationsHold[];
  readonly asked: readonly AutomationFollow[];
  readonly lay: () => void;
};

export function holdAutomations(
  deliver: HostReadsHanded["deliverAutomations"],
  readsOf: AutomationReadsOf,
): HoldAutomationsResult {
  const holds: AutomationsHold[] = [];
  const asked: AutomationFollow[] = [];

  const laid: Record<
    keyof AppAutomationReads,
    Readonly<Record<string, { readonly rows?: unknown }>>
  > = {
    [LIVE_READ.AUTOMATIONS]: {},
    [LIVE_READ.AUTOMATION_RUNS]: {},
    [LIVE_READ.AUTOMATION_WORKSPACE_RUNS]: {},
  };

  const layKey = ({ kind, id }: AutomationFollow) => {
    const read = readsOf[kind]?.(id);

    if (read === undefined) return false;
    const slice = AUTOMATIONS_READ_OF[kind];
    const held = laid[slice][id];

    if (read.rows === undefined && held?.rows !== undefined) return false;
    laid[slice] = { ...laid[slice], [id]: read };

    return true;
  };

  // SAFETY: each read's keys hold what its kind's `readsOf` answered, which is that read's (`AutomationReadsOf`).
  const delivered = () => deliver({ ...laid } as Partial<AppAutomationReads>);
  fakeActPort({
    ...fakeActPortCalls(),
    [AUTOMATION_ACT_KIND.AUTOMATIONS_FOLLOW]: (held) => {
      const hold: AutomationsHold = { held, closed: false };
      holds.push(hold);
      asked.push(held);

      if (layKey(held)) void Promise.resolve().then(delivered);

      return heldUntilClosed(() => {
        hold.closed = true;
      });
    },
    [AUTOMATION_ACT_KIND.AUTOMATIONS_RETRY]: (held) => {
      asked.push(held);

      if (layKey(held)) delivered();

      return Promise.resolve();
    },
  });

  return {
    holds,
    asked,
    lay: () => {
      for (const { held } of holds) layKey(held);
      delivered();
    },
  };
}

export type AppRepositoryChapters = AppRepositoryPullRequestHeld<PullRequestChaptersAnswer>;

export interface TranscriptsHeld {
  readonly lay: (transcript: AgentTranscriptKey, read: AppHostRead<AppTranscript>) => void;
  readonly asked: readonly AgentTranscriptKey[];
  readonly closed: readonly AgentTranscriptKey[];
}

export function holdTranscripts(
  deliver: HostReadsHanded["deliverTranscripts"],
  transcriptOf: (transcript: AgentTranscriptKey) => AppHostRead<AppTranscript> | undefined,
): TranscriptsHeld {
  const asked: AgentTranscriptKey[] = [];
  const closed: AgentTranscriptKey[] = [];
  let read: AppTranscripts = NO_TRANSCRIPTS;

  const deliverLaid = () =>
    deliver(
      Object.fromEntries(
        Object.entries(read).map(([agentId, held]) => {
          const own = held[OWN_TRANSCRIPT];

          return [
            agentId,
            own?.rows === undefined
              ? held
              : { ...held, [OWN_TRANSCRIPT]: { ...own, rows: withOutbox(agentId, own.rows) } },
          ];
        }),
      ),
    );

  resetOutbox();
  onOutbox(deliverLaid);

  const lay = (transcript: AgentTranscriptKey, laid: AppHostRead<AppTranscript>) => {
    const { agentId } = transcript;
    const id = transcript.callId ?? OWN_TRANSCRIPT;
    read = { ...read, [agentId]: { ...read[agentId], [id]: laid } };
    deliverLaid();
  };

  fakeActPort({
    ...fakeActPortCalls(),
    [AGENT_ACT_KIND.AGENTS_TRANSCRIPT]: (transcript) => {
      asked.push(transcript);
      const read = transcriptOf(transcript);

      if (read !== undefined) void Promise.resolve().then(() => lay(transcript, read));

      return heldUntilClosed(() => closed.push(transcript));
    },
  });

  return { lay, asked, closed };
}

const HELD_FOR_ACCOUNT_ID = "user-integrations";

export interface IntegrationsHeld {
  readonly lay: () => void;
  readonly holds: () => number;
  readonly retries: () => number;
}

function heldForAccount<Rows>(
  sliceOf: (held: Readonly<Record<string, AppHostRead<Rows>>>) => Partial<ListedAppState>,
  readOf: () => AppHostRead<Rows> | undefined,
): () => void {
  const handed = fakeAppBridgeCalls().requestAppState;
  const listening = fakeAppBridgeCalls().onAppState;
  const listeners = new Set<(delivery: AppStateDelivery) => void>();
  let accountId = HELD_FOR_ACCOUNT_ID;
  let version = 0;

  const laid = () => {
    const read = readOf();

    return sliceOf(read === undefined ? NO_KEYS_HELD : { [accountId]: read });
  };

  fakeAppBridge({
    ...fakeAppBridgeCalls(),
    requestAppState: async () => {
      const snapshot = handed === undefined ? snapshotWith({}) : await handed();
      version = Math.max(version, snapshot.version);
      const { account } = snapshot;

      if (account.status !== ACCOUNT_STATUS.SIGNED_IN) return snapshot;
      accountId = account.id ?? HELD_FOR_ACCOUNT_ID;

      return { ...snapshot, account: { ...account, id: accountId }, ...laid() };
    },
    onAppState: (listener: (delivery: AppStateDelivery) => void) => {
      listeners.add(listener);

      const before = listening?.((delivery) => {
        version = Math.max(version, delivery.version);
        listener(delivery);
      });

      return () => {
        listeners.delete(listener);
        before?.();
      };
    },
  });

  return () => {
    for (const listener of [...listeners]) listener({ version, entries: laid() });
  };
}

export function holdIntegrations(
  readOf: () => AppHostRead<IntegrationStatusesAnswer> | undefined,
): IntegrationsHeld {
  let holds = 0;
  let retries = 0;
  const lay = heldForAccount((held) => ({ [LIVE_READ.INTEGRATIONS]: held }), readOf);
  fakeActPort({
    ...fakeActPortCalls(),
    [INTEGRATION_ACT_KIND.INTEGRATIONS_FOLLOW]: () => {
      holds += 1;

      return quietHold();
    },
    [INTEGRATION_ACT_KIND.INTEGRATIONS_RETRY]: () => {
      retries += 1;
      lay();

      return Promise.resolve();
    },
  });

  return { lay, holds: () => holds, retries: () => retries };
}
