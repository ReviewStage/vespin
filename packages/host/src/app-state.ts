import type { AccountSnapshot } from "@repo/credentials/snapshot";
import type { AccountFailedRun } from "@repo/features/account-inbox-wire";
import type { AccountPreferencesLive } from "@repo/features/account-preferences-live";
import {
  type AgentBrowserTab,
  BROWSER_TABS_PLACE,
  type BrowserTabsPlaceKind,
} from "@repo/features/agent-browser-tab-wire";
import type { AgentFollowerWire } from "@repo/features/agent-followers-wire";
import type { AgentSuggestion } from "@repo/features/agent-suggestion-live";
import {
  type AgentCallFailure,
  type AgentPullRequestAnswerView,
  type AgentTranscriptPage,
  type AgentTurnChangesAnswerView,
  INBOX_SCOPE_KIND,
  type InboxScopeKind,
  type ManagerChatSending,
  PULL_REQUEST_PART,
  type PullRequestPart,
  type SendingMessage,
} from "@repo/features/agent-view";
import type {
  AgentAttachment,
  AgentMessagesAnswer,
  AgentOrigin,
  AgentPage,
  AgentTranscriptMessage,
} from "@repo/features/agent-wire";
import type { AllowedCommand } from "@repo/features/allowed-command-wire";
import type {
  AutomationRunSummary,
  AutomationSummary,
  AutomationWorkspaceRun,
} from "@repo/features/automation-wire";
import type { BillingDailyUsageAnswer, BillingStatusAnswer } from "@repo/features/billing-wire";
import type { ComposerDraftLiveRow } from "@repo/features/composer-draft-live";
import type { DescriptionCommentThread } from "@repo/features/description-comment-wire";
import type { FailureFacts } from "@repo/features/failure-facts";
import type {
  GitHubRepositoriesAnswer,
  GitHubRepositoryIssueAnswer,
  GitHubRepositoryPullRequestAnswer,
  WorkspaceTokenRepository,
} from "@repo/features/github-repositories-wire";
import type { GitHubTokenSummary } from "@repo/features/github-token-wire";
import type { HostLine } from "@repo/features/host-live";
import type { InboxSearchPlace } from "@repo/features/inbox-service-search";
import type { InboxAnswers, InboxItem, InboxThreadOlder } from "@repo/features/inbox-wire";
import type { InstalledSkillSummary } from "@repo/features/installed-skill-route-wire";
import type { InstalledSkillContentView } from "@repo/features/installed-skill-view";
import type { IntegrationStatusesAnswer } from "@repo/features/integration-live";
import type { IntegrationToolsAnswer } from "@repo/features/integration-wire";
import type { LaterLiveRow } from "@repo/features/later-live";
import { LIVE_READ, type LiveRead } from "@repo/features/live-wire";
import type { MachineAskLine } from "@repo/features/machine-ask-live";
import type { MachineLine } from "@repo/features/machine-live";
import type { ManagerChatLiveMessage, ManagerChatPageView } from "@repo/features/manager-chat-live";
import type {
  ManagerThreadsPageView,
  ManagerThreadView,
} from "@repo/features/manager-threads-live";
import type { McpClientsAnswer } from "@repo/features/mcp-client-wire";
import type { MemorySummary } from "@repo/features/memory-wire";
import type { MirrorStandings } from "@repo/features/mirror-steps";
import type { ModelsAnswer } from "@repo/features/models-wire";
import { PAGE_OWNER, type PageLine } from "@repo/features/page-wire";
import type { PortForwarding } from "@repo/features/port-forward-acts";
import type { ProviderKeysAnswer } from "@repo/features/provider-key-wire";
import type { PullRequestChaptersAnswer } from "@repo/features/pull-request-chapters-wire";
import type {
  RepositoryChangesAnswerView,
  RepositoryOverviewChecksAnswerView,
  RepositoryOverviewConversationAnswerView,
  RepositoryOverviewPullRequestAnswerView,
  RepositoryPullRequestAnswerView,
  RepositoryPullRequestViewedAnswerView,
  RepositoryReviewOptionsAnswerView,
} from "@repo/features/pull-request-view";
import type { SlackListedChannel } from "@repo/features/slack-bot-wire";
import type { SyncSwitch } from "@repo/features/sync-families";
import type { SettledPageCursor } from "@repo/features/task-list-live";
import type {
  DescriptionRevisionsAnswer,
  TaskSummary,
  TaskTreeAnswer,
} from "@repo/features/task-wire";
import {
  COMMENT_SUBJECT,
  type HeldTask,
  type RepositoryFileAnswer,
  type RepositoryPathsFollow,
  type TaskListParts,
  type TasksView,
} from "@repo/features/tasks-view";
import type { ViewChoiceLiveRow } from "@repo/features/view-choice-live";
import type { StandingCall } from "@repo/features/voice-wire";
import type { WorkspaceVariable } from "@repo/features/workspace-environment-wire";
import type { WorkspaceIntegrations } from "@repo/features/workspace-integrations-live";
import type { WorkspaceInvitation } from "@repo/features/workspace-invitation-wire";
import type { WorkspaceSandboxSetupAnswer } from "@repo/features/workspace-sandbox-setup-wire";
import type { WorkspaceSandboxSizeAnswer } from "@repo/features/workspace-sandbox-size-wire";
import type { WorkspaceToolsAnswer } from "@repo/features/workspace-tools-wire";
import type { WorkspaceMachine, WorkspaceMembersAnswer } from "@repo/features/workspace-wire";
import type { SessionReplayBootstrap } from "@repo/gateway/window-session";
import { HOST_CAPABILITY, type HostCapability } from "@repo/settings";
import type { PermissionCoach } from "@repo/settings/mac-permissions";
import type { MicrophoneRoute, MicrophoneStatus } from "@repo/settings/microphone";
import type { NotificationsStatus } from "@repo/settings/settings-controls";
import type { BuildCommit, UpdateSnapshot } from "@repo/settings/update";
import type { AppSettings } from "@repo/settings/wire";
import { EXCESS_KEYS, keepIdentity, type UnparsedWireValue } from "@repo/wire";
import { readEither } from "@repo/wire/effect";
import {
  Array as Arr,
  Record as EffectRecord,
  Equal,
  Predicate,
  Result,
  Schema,
  Struct,
} from "effect";
import type { ComputerUseStatus } from "./contract/machine-commands.js";
import { type ListMoves, movesBetween } from "./list-moves.js";
import type { MachineCommandAsk } from "./machine-command-ask.js";
import type { PoolRow } from "./pool-rows.js";

export {
  isMachineShellAsk,
  type MacAppAsk,
  type MachineCommandAsk,
  type MachineShellAsk,
} from "./machine-command-ask.js";

export const RUN_PROFILE = {
  IDLE: "idle",
  TASKS: "tasks",
  TASKS_TRANSCRIPT: "tasks-transcript",
  TASKS_WORK: "tasks-work",
  TASKS_COMMENTS: "tasks-comments",
  INBOX: "inbox",
  INBOX_LARGE: "inbox-large",
  INBOX_MANAGER_LONG: "inbox-manager-long",
  INBOX_MANAGER_GAP: "inbox-manager-gap",
  INBOX_MANAGER_APART: "inbox-manager-apart",
  INBOX_MANAGER_TOP: "inbox-manager-top",
  INBOX_ASKS: "inbox-asks",
  INBOX_DEVICE_MESSAGES: "inbox-device-messages",
  INBOX_PRIORITY: "inbox-priority",
  TASKS_OPEN: "tasks-open",
  PERSON: "person",
  AGENT_PULL_REQUEST: "agent-pull-request",
  AGENT_APPROVAL: "agent-approval",
  AGENT_TRANSCRIPT: "agent-transcript",
  AGENT_LONG_RUN: "agent-long-run",
  AGENT_VOICE: "agent-voice",
  AGENT_VOICE_LIVE: "agent-voice-live",
  AGENT_CHECKS: "agent-checks",
  AGENT_FILES: "agent-files",
  AGENT_CHAPTERS: "agent-chapters",
  AGENT_FILE: "agent-file",
  AGENT_PAGE: "agent-page",
  SETTINGS_ACCOUNT: "settings-account",
  SETTINGS_PREFERENCES: "settings-preferences",
  SETTINGS_WORKSPACE: "settings-workspace",
  SETTINGS_AGENTS: "settings-agents",
  SETTINGS_HOSTS: "settings-hosts",
  SETTINGS_THIS_MAC: "settings-this-mac",
  SETTINGS_INTEGRATIONS: "settings-integrations",
  SETTINGS_MCP: "settings-mcp",
  SETTINGS_SKILLS: "settings-skills",
  SETTINGS_USAGE: "settings-usage",
  SETTINGS_BILLING: "settings-billing",
  SETTINGS_MEMORY: "settings-memory",
  ADMIN: "admin",
  AUTOMATIONS: "automations",
  AUTOMATIONS_EDITOR: "automations-editor",
  AUTOMATIONS_RUNS: "automations-runs",
} as const;

export type RunProfile = (typeof RUN_PROFILE)[keyof typeof RUN_PROFILE];

export interface AppRunFacts {
  profile: string;
  fixtureStage?: string;
  packaged: boolean;
  platform: string;
  capabilities: readonly HostCapability[];
  appVersion: string;
  commit?: BuildCommit;
  instance?: string;
  captureMode: boolean;
  fixtureMode: boolean;
  accountRequired: boolean;
}

export interface AppAudioSlice {
  microphoneStatus: MicrophoneStatus;
  microphoneRoute?: MicrophoneRoute;
}

export interface SessionReplayState {
  permitted: boolean;
  accountId?: string;
  name?: string;
  email?: string;
}

export interface AppSessionReplaySlice extends SessionReplayState {
  halted: boolean;
}

interface AppAgentsSlice {
  unseen: readonly string[];
}

export interface AppInboxWaitingItem {
  id: string;
  agentId: string;
  title: string;
  postedAt: number;
  asking?: boolean;
  remindAt?: number;
}

export interface AppInboxTask {
  taskId: string;
  items: readonly AppInboxWaitingItem[];
}

export interface AppInboxTaskHolding {
  taskId: string;
  items: number;
  toDo?: number;
  updatedAt: number;
}

export interface AppInboxSlice {
  waiting: readonly AppInboxTask[];
  tasks: readonly AppInboxTaskHolding[];
  failedRuns: readonly AccountFailedRun[];
}

export type AppAutomationRun = AutomationRunSummary & { readonly pending?: true };

export interface AppInboxStartOut {
  readonly key: string;
  readonly itemId: string;
  readonly taskId: string | null;
  readonly text: string;
  readonly attachments: readonly AgentAttachment[];
  readonly at: number;
}

export type AppInboxStartRefused = AppInboxStartOut & { readonly failure: AgentCallFailure };

export interface AppInboxStarts {
  readonly starts: readonly AppInboxStartOut[];
  readonly refused?: readonly AppInboxStartRefused[];
}

export const NO_INBOX_STARTS: AppInboxStarts = { starts: [] };

export const QUEUED_MESSAGE_SEND_KIND = {
  INBOX_MESSAGE: "inbox-message",
  CHAT_SEND: "chat-send",
} as const;

export interface AppQueuedInboxMessageSend {
  readonly kind: typeof QUEUED_MESSAGE_SEND_KIND.INBOX_MESSAGE;
  readonly key: string;
  readonly itemId: string;
  readonly taskId: string | null;
  readonly text: string;
  readonly answers?: InboxAnswers | undefined;
  readonly revision?: number | undefined;
  readonly at: number;
}

export interface AppQueuedChatSend {
  readonly kind: typeof QUEUED_MESSAGE_SEND_KIND.CHAT_SEND;
  readonly key: string;
  readonly agentId: string;
  readonly text: string;
  readonly threadRoot?: string | undefined;
  readonly broadcast?: boolean | undefined;
  readonly at: number;
}

export type AppQueuedMessageSend = AppQueuedInboxMessageSend | AppQueuedChatSend;

export type AppRefusedMessageSend = AppQueuedMessageSend & {
  readonly failure: AgentCallFailure;
  readonly cause?: FailureFacts | undefined;
};

export interface AppMessageSends {
  readonly queued: readonly AppQueuedMessageSend[];
  readonly refused?: readonly AppRefusedMessageSend[];
}

export const NO_MESSAGE_SENDS: AppMessageSends = { queued: [] };

export interface AppHostRead<Rows> {
  rows?: Rows;
  failed?: true;
  cause?: FailureFacts;
  kept?: true;
}

export const UNREAD: AppHostRead<never> = {};

type AppAgentOrigin = AppHostRead<AgentOrigin | null>;

export type AppAgentOrigins = Readonly<Record<string, AppAgentOrigin>>;

export const NO_AGENT_ORIGINS: AppAgentOrigins = {};

export type AppAgentSuggestions = Readonly<Record<string, AppHostRead<readonly AgentSuggestion[]>>>;

export const NO_AGENT_SUGGESTIONS: AppAgentSuggestions = {};

export const OWN_TRANSCRIPT = "own";

type AppTranscriptWord = Omit<AgentMessagesAnswer, "messages" | "cursor"> & {
  readonly caughtUp: boolean;
  readonly queueRevision?: number;
};

type AppTranscriptFailure = Extract<AgentTranscriptPage, { readonly failure: unknown }>;

export interface AppTranscript {
  readonly messages: readonly AgentTranscriptMessage[];
  readonly before?: string;
  readonly cursor?: string;
  readonly word?: AppTranscriptWord;
  readonly pages: number;
  readonly failure?: AppTranscriptFailure;
  readonly sending?: readonly SendingMessage[];
  readonly read?: AppTranscriptRead;
  readonly gaps?: readonly AppTranscriptGap[];
  readonly starts?: readonly AppTranscriptStart[];
}

interface AppTranscriptStart {
  readonly from: string;
  readonly before?: string;
}

export interface AppTranscriptGap {
  readonly before: string;
  readonly below: string;
}

export interface AppTranscriptRead {
  readonly followedAt: number;
  readonly askedAt: number;
  readonly answeredAt: number;
  readonly laidAt: number;
  readonly stalledMs?: number;
  readonly newest?: AppTranscriptNewestRead;
}

export const LIVE_SEAL_ERROR = {
  NETWORK: "network",
  SERVER: "server",
  REFUSED: "refused",
  CLOSED: "closed",
} as const;

export type LiveSealError = (typeof LIVE_SEAL_ERROR)[keyof typeof LIVE_SEAL_ERROR];

export interface AppTranscriptNewestRead {
  readonly askedAt: number;
  readonly answeredAt: number;
  readonly laidAt: number;
  readonly pastAskedAt?: number;
  readonly liveSealedAt?: number;
  readonly liveRowsAt?: number;
  readonly liveSealAttempts?: number;
  readonly liveSealError?: LiveSealError;
}

export type AppTranscripts = Readonly<
  Record<string, Readonly<Record<string, AppHostRead<AppTranscript>>>>
>;

export const NO_TRANSCRIPTS: AppTranscripts = {};

type ByInboxHolder<Value> = {
  readonly [Kind in InboxScopeKind]: Readonly<Record<string, Value>>;
};

export type AppInboxItems = {
  readonly [INBOX_SCOPE_KIND.TASK]: Readonly<Record<string, readonly InboxItem[]>>;
  readonly agents?: Readonly<Record<string, readonly InboxItem[]>>;
};

export interface AppInboxRead extends AppHostRead<AppInboxItems> {
  keptHolders?: readonly TaskSummary[];
  stored?: true;
}

export interface AppInboxFound {
  readonly query: string;
  readonly items: AppInboxItems;
}

export type AppInboxFoundPlaces = Readonly<
  Partial<Record<InboxSearchPlace, AppHostRead<AppInboxFound>>>
>;

export const NO_INBOX_FOUND: AppInboxFoundPlaces = {};

export type AppHolderInbox = AppHostRead<readonly InboxItem[]>;

export type AppHolderInboxes = ByInboxHolder<AppHolderInbox>;

export const NO_HOLDER_INBOXES: AppHolderInboxes = {
  [INBOX_SCOPE_KIND.TASK]: {},
};

type PageOwnerKind = (typeof PAGE_OWNER)[keyof typeof PAGE_OWNER];

type AppHolderPages = AppHostRead<readonly PageLine[]>;

export type AppPages = {
  readonly [Kind in PageOwnerKind]: Readonly<Record<string, AppHolderPages>>;
};

export const NO_PAGES: AppPages = { [PAGE_OWNER.TASK]: {}, [PAGE_OWNER.AGENT]: {} };

export type AppBrowserTabs = {
  readonly [Kind in BrowserTabsPlaceKind]: Readonly<
    Record<string, AppHostRead<readonly AgentBrowserTab[]>>
  >;
};

export const NO_BROWSER_TABS: AppBrowserTabs = {
  [BROWSER_TABS_PLACE.TASK]: {},
  [BROWSER_TABS_PLACE.AGENT]: {},
};

export type AppRepositoryPullRequestHeld<Read> = Readonly<
  Record<string, Readonly<Record<string, Readonly<Record<string, AppHostRead<Read>>>>>>
>;

const REPOSITORY_PULL_REQUEST_PART_READ = {
  [PULL_REQUEST_PART.PULL_REQUEST]: LIVE_READ.REPOSITORY_PULL_REQUEST,
  [PULL_REQUEST_PART.CHECKS]: LIVE_READ.REPOSITORY_PULL_REQUEST_CHECKS,
  [PULL_REQUEST_PART.CONVERSATION]: LIVE_READ.REPOSITORY_PULL_REQUEST_CONVERSATION,
  [PULL_REQUEST_PART.PUBLISHED]: LIVE_READ.REPOSITORY_PULL_REQUEST_PUBLISHED,
  [PULL_REQUEST_PART.REVIEW_OPTIONS]: LIVE_READ.REPOSITORY_REVIEW_OPTIONS,
  [PULL_REQUEST_PART.VIEWED]: LIVE_READ.REPOSITORY_PULL_REQUEST_VIEWED,
  [PULL_REQUEST_PART.CHANGES]: LIVE_READ.REPOSITORY_PULL_REQUEST_CHANGES,
} as const satisfies Record<PullRequestPart, LiveRead>;

interface AppDeviceBeat {
  deviceId: string;
  beatAt: number;
}

export interface AppDevicePresence {
  beats: readonly AppDeviceBeat[];
  askedAt: number;
  stale?: true;
}

export type AppDevicePresences = Readonly<Record<string, AppHostRead<AppDevicePresence>>>;

export interface AppHostsHeld {
  hosts: readonly HostLine[];
  installScriptUrl: string;
}

export type AppHosts = Readonly<Record<string, AppHostRead<AppHostsHeld>>>;

export type AppMachines = Readonly<Record<string, AppHostRead<readonly MachineLine[]>>>;

export type AppMachineAsks = Readonly<Record<string, AppHostRead<readonly MachineAskLine[]>>>;

export type AppViewChoices = Readonly<Record<string, AppHostRead<readonly ViewChoiceLiveRow[]>>>;

export type AppLater = Readonly<Record<string, AppHostRead<readonly LaterLiveRow[]>>>;

export type AppComposerDrafts = Readonly<
  Record<string, AppHostRead<readonly ComposerDraftLiveRow[]>>
>;

export type AppWorkspaceInvitation = AppSending<WorkspaceInvitation>;

export type AppWorkspaceInvitations = Readonly<
  Record<string, AppHostRead<readonly AppWorkspaceInvitation[]>>
>;

export interface AppThisMacHost {
  deviceId?: string;
  machineId?: string;
  enrolled?: boolean;
  agentFolders?: number;
  needsApproval?: boolean;
  setupFailed?: boolean;
  wontStart?: boolean;
}

export type AppThisMacHosts = Readonly<Record<string, AppHostRead<AppThisMacHost>>>;

export type AppWorkspaceMembersRead = AppHostRead<WorkspaceMembersAnswer>;

export type AppWorkspaceMembers = Readonly<Record<string, AppWorkspaceMembersRead>>;

export type AppWorkspaceIntegrations = AppHeldById<WorkspaceIntegrations>;

export type AppWorkspaceVariable = AppSending<WorkspaceVariable>;

export type AppWorkspaceEnvironment = AppHeldById<readonly AppWorkspaceVariable[]>;

export type AppSlackChannels = AppHeldById<readonly SlackListedChannel[]>;

export interface AppWorkspacePhoto {
  version: string;
  url: string;
}

export type AppWorkspacePhotos = Readonly<Record<string, AppHostRead<AppWorkspacePhoto>>>;

export type AppWorkspaceTools = Readonly<Record<string, AppHostRead<WorkspaceToolsAnswer>>>;

type AppShownAgents = Readonly<Record<string, AppHostRead<AgentPage>>>;

export type AppIntegrations = Readonly<Record<string, AppHostRead<IntegrationStatusesAnswer>>>;

export type AppMcpClients = Readonly<Record<string, AppHostRead<McpClientsAnswer>>>;

export type AppIntegrationTools = Readonly<Record<string, AppHostRead<IntegrationToolsAnswer>>>;

export type AppSending<Row> = Row & { readonly sending?: true };

export interface AppProviderKeyList {
  readonly keys: readonly AppSending<ProviderKeysAnswer["keys"][number]>[];
  readonly subscriptions?: readonly AppSending<
    NonNullable<ProviderKeysAnswer["subscriptions"]>[number]
  >[];
}

export type AppProviderKeys = Readonly<Record<string, AppHostRead<AppProviderKeyList>>>;

export type AppModels = Readonly<Record<string, AppHostRead<ModelsAnswer>>>;

export type AppAccountPreferences = Readonly<Record<string, AppHostRead<AccountPreferencesLive>>>;

export type AppLinkStanding = GitHubRepositoryPullRequestAnswer | GitHubRepositoryIssueAnswer;

type AppLinkStandings = Readonly<
  Record<string, Readonly<Record<string, AppHostRead<AppLinkStanding>>>>
>;

export type AppRepositoryLists = Readonly<Record<string, AppHostRead<GitHubRepositoriesAnswer>>>;

export const EVERY_WORKSPACE = "every-workspace";

export type RepositoryReadPlace = RepositoryPathsFollow;

export const NO_REPOSITORY = "";

export const AT_HEAD = "";

export function repositoryPlaceIds(place: RepositoryReadPlace): readonly [string, string] {
  return "taskId" in place
    ? [place.taskId, place.repository ?? NO_REPOSITORY]
    : [place.workspaceId, place.repository];
}

export function repositoryPlaceIn(follow: RepositoryReadPlace): RepositoryReadPlace {
  if (!("taskId" in follow))
    return { workspaceId: follow.workspaceId, repository: follow.repository };

  return follow.repository === undefined
    ? { taskId: follow.taskId }
    : { taskId: follow.taskId, repository: follow.repository };
}

type AppRepositoryHeld<Below> = Readonly<Record<string, Readonly<Record<string, Below>>>>;

type AppRepositoryPaths = AppRepositoryHeld<AppHostRead<TaskTreeAnswer>>;

type AppRepositoryFolders = AppRepositoryHeld<
  Readonly<Record<string, AppHostRead<TaskTreeAnswer>>>
>;

export type AppRepositoryFiles = AppRepositoryHeld<
  Readonly<Record<string, Readonly<Record<string, AppHostRead<RepositoryFileAnswer>>>>>
>;

export interface AppGitHubToken {
  token: AppSending<GitHubTokenSummary> | null;
}

export type AppGitHubTokens = Readonly<Record<string, AppHostRead<AppGitHubToken>>>;

export interface AppAllowedCommandList {
  commands: readonly AppSending<AllowedCommand>[];
}

export type AppAllowedCommands = Readonly<Record<string, AppHostRead<AppAllowedCommandList>>>;

export type AppTokenRepositories = Readonly<
  Record<string, AppHostRead<readonly WorkspaceTokenRepository[]>>
>;

export type AppSandboxSetups = Readonly<Record<string, AppHostRead<WorkspaceSandboxSetupAnswer>>>;

export type AppSandboxSizes = Readonly<Record<string, AppHostRead<WorkspaceSandboxSizeAnswer>>>;

export const NO_KEYS_HELD: Readonly<Record<string, never>> = {};

export type AppHeldById<Rows> = Readonly<Record<string, AppHostRead<Rows>>>;

export type AppAgentTurnChanges = Readonly<Record<string, AppHeldById<AgentTurnChangesAnswerView>>>;

export type AppAgentFollowers = Readonly<Record<string, AppHeldById<readonly AgentFollowerWire[]>>>;

export type AppInboxThreadsOlder = Readonly<Record<string, AppHeldById<InboxThreadOlder>>>;

export type AppPersonMachines = Readonly<Record<string, AppHeldById<readonly WorkspaceMachine[]>>>;

export interface AppPersonPage {
  readonly counts: {
    readonly assigned: number;
    readonly created: number;
    readonly agents: number;
  };
}

export type AppPersonPages = Readonly<Record<string, AppHeldById<AppPersonPage>>>;

export interface AppSettledRun {
  readonly next?: SettledPageCursor;
}

type AppSettledRuns = AppHeldById<AppSettledRun>;

export type AppWorkspaceBilling = AppHeldById<BillingStatusAnswer>;

export type AppWorkspaceBillingUsage = AppHeldById<BillingDailyUsageAnswer>;

type AppInstalledSkillContents = Readonly<Record<string, AppHeldById<InstalledSkillContentView>>>;

export const WORKSPACE_OWN_MEMORIES = "workspace";

export function memoriesHolder(managerId: string | undefined): string {
  return managerId ?? WORKSPACE_OWN_MEMORIES;
}

export type AppMemories = Readonly<Record<string, AppHeldById<readonly MemorySummary[]>>>;

export type AppInstalledSkills = AppHeldById<readonly InstalledSkillSummary[]>;

export type AppPoolRows = Readonly<
  Record<string, Readonly<Record<string, AppHeldById<readonly PoolRow[]>>>>
>;

export type AppPoolThreads = Readonly<Record<string, AppHeldById<readonly PoolRow[]>>>;

export type AppPoolTurns = Readonly<Record<string, AppHeldById<readonly PoolRow[]>>>;

export type AppHeldTasks = AppHeldById<HeldTask>;

export type AppHistories = AppHeldById<DescriptionRevisionsAnswer>;

export interface AppManagerChat extends ManagerChatPageView {
  readonly sending?: readonly ManagerChatSending[];
  readonly gaps?: readonly ManagerChatGap[];
  readonly failed?: { readonly cause?: FailureFacts };
}

export interface ManagerChatGap {
  readonly above: number;
  readonly below: number;
}

export type AppManagerChats = AppHeldById<AppManagerChat>;

export type AppManagerChatThread = Omit<AppManagerChat, "sending"> & {
  readonly root?: ManagerChatLiveMessage;
};

export interface AppManagerChatPins {
  readonly threads: readonly ManagerThreadView[];
}

export type AppManagerChatThreads = Readonly<
  Record<string, Readonly<Record<string, AppHostRead<AppManagerChatThread>>>>
>;

export interface ManagerThreadsGap {
  readonly below: number;
  readonly after?: number;
}

export interface AppManagerThreadsPage extends ManagerThreadsPageView {
  readonly gaps?: readonly ManagerThreadsGap[];
}

export type AppManagerThreads = Readonly<Record<string, AppHostRead<AppManagerThreadsPage>>>;

export type AppAutomationReads = Pick<
  AppState,
  | typeof LIVE_READ.AUTOMATIONS
  | typeof LIVE_READ.AUTOMATION_WORKSPACE_RUNS
  | typeof LIVE_READ.AUTOMATION_RUNS
>;

export type AppRepositoryPullRequestParts = Pick<
  AppState,
  (typeof REPOSITORY_PULL_REQUEST_PART_READ)[keyof typeof REPOSITORY_PULL_REQUEST_PART_READ]
>;

type CommentSubjectKind = (typeof COMMENT_SUBJECT)[keyof typeof COMMENT_SUBJECT];

type AppSubjectComments = AppHostRead<readonly DescriptionCommentThread[]>;

export type AppDescriptionComments = {
  readonly [Kind in CommentSubjectKind]: Readonly<Record<string, AppSubjectComments>>;
};

export const NO_DESCRIPTION_COMMENTS: AppDescriptionComments = {
  [COMMENT_SUBJECT.DESCRIPTION]: {},
  [COMMENT_SUBJECT.PAGE]: {},
  [COMMENT_SUBJECT.MEDIA]: {},
};

export interface AppHostReads {
  [LIVE_READ.POOL_ROWS]: readonly PoolRow[];
  [LIVE_READ.POOL_THREAD]: readonly PoolRow[];
  [LIVE_READ.POOL_TURNS]: readonly PoolRow[];
  [LIVE_READ.ACCOUNT_PREFERENCES]: AccountPreferencesLive;
  [LIVE_READ.AGENT_ORIGINS]: AgentOrigin | null;
  [LIVE_READ.AGENT_SUGGESTION]: readonly AgentSuggestion[];
  [LIVE_READ.AGENT_TURN_CHANGES]: AgentTurnChangesAnswerView;
  [LIVE_READ.AGENT_FOLLOWERS]: readonly AgentFollowerWire[];
  [LIVE_READ.INBOX_THREAD_OLDER]: InboxThreadOlder;
  [LIVE_READ.PERSON_MACHINES]: readonly WorkspaceMachine[];
  [LIVE_READ.PERSON_PAGE]: AppPersonPage;
  [LIVE_READ.TASK_PAGE]: AppSettledRun;
  [LIVE_READ.WORKSPACE_BILLING]: BillingStatusAnswer;
  [LIVE_READ.WORKSPACE_BILLING_USAGE]: BillingDailyUsageAnswer;
  [LIVE_READ.COMPUTER_USE_STATUS]: ComputerUseStatus;
  [LIVE_READ.INSTALLED_SKILL_CONTENT]: InstalledSkillContentView;
  [LIVE_READ.INBOX_ITEMS]: AppInboxItems;
  [LIVE_READ.INBOX_OLDER]: AppInboxItems;
  [LIVE_READ.INBOX_FOUND]: AppInboxFound;
  [LIVE_READ.HOLDER_INBOX]: readonly InboxItem[];
  [LIVE_READ.INSTALLED_SKILLS]: readonly InstalledSkillSummary[];
  [LIVE_READ.INTEGRATIONS]: IntegrationStatusesAnswer;
  [LIVE_READ.INTEGRATION_TOOLS]: IntegrationToolsAnswer;
  [LIVE_READ.LINK_STANDINGS]: AppLinkStanding;
  [LIVE_READ.MEMORIES]: readonly MemorySummary[];
  [LIVE_READ.MODELS]: ModelsAnswer;
  [LIVE_READ.PAGES]: readonly PageLine[];
  [LIVE_READ.PROVIDER_KEYS]: AppProviderKeyList;
  [LIVE_READ.REPOSITORY_LISTS]: GitHubRepositoriesAnswer;
  [LIVE_READ.REPOSITORY_FILE]: RepositoryFileAnswer;
  [LIVE_READ.REPOSITORY_FOLDER]: TaskTreeAnswer;
  [LIVE_READ.REPOSITORY_PATHS]: TaskTreeAnswer;
  [LIVE_READ.GITHUB_TOKEN]: AppGitHubToken;
  [LIVE_READ.ALLOWED_COMMANDS]: AppAllowedCommandList;
  [LIVE_READ.BROWSER_TABS]: readonly AgentBrowserTab[];
  [LIVE_READ.PULL_REQUEST_PUBLISHED]: AgentPullRequestAnswerView;
  [LIVE_READ.REPOSITORY_PULL_REQUEST]: RepositoryOverviewPullRequestAnswerView;
  [LIVE_READ.REPOSITORY_PULL_REQUEST_CHECKS]: RepositoryOverviewChecksAnswerView;
  [LIVE_READ.REPOSITORY_PULL_REQUEST_CONVERSATION]: RepositoryOverviewConversationAnswerView;
  [LIVE_READ.REPOSITORY_PULL_REQUEST_PUBLISHED]: RepositoryPullRequestAnswerView;
  [LIVE_READ.REPOSITORY_PULL_REQUEST_VIEWED]: RepositoryPullRequestViewedAnswerView;
  [LIVE_READ.REPOSITORY_PULL_REQUEST_CHANGES]: RepositoryChangesAnswerView;
  [LIVE_READ.REPOSITORY_REVIEW_OPTIONS]: RepositoryReviewOptionsAnswerView;
  [LIVE_READ.REPOSITORY_PULL_REQUEST_CHAPTERS]: PullRequestChaptersAnswer;
  [LIVE_READ.DEVICE_PRESENCE]: AppDevicePresence;
  [LIVE_READ.HOSTS]: AppHostsHeld;
  [LIVE_READ.MACHINES]: readonly MachineLine[];
  [LIVE_READ.MACHINE_ASKS]: readonly MachineAskLine[];
  [LIVE_READ.VIEW_CHOICES]: readonly ViewChoiceLiveRow[];
  [LIVE_READ.LATER]: readonly LaterLiveRow[];
  [LIVE_READ.COMPOSER_DRAFTS]: readonly ComposerDraftLiveRow[];
  [LIVE_READ.WORKSPACE_INVITATIONS]: readonly AppWorkspaceInvitation[];
  [LIVE_READ.THIS_MAC_HOST]: AppThisMacHost;
  [LIVE_READ.TRANSCRIPT]: AppTranscript;
  [LIVE_READ.WORKSPACE_MEMBERS]: WorkspaceMembersAnswer;
  [LIVE_READ.WORKSPACE_INTEGRATIONS]: WorkspaceIntegrations;
  [LIVE_READ.WORKSPACE_ENVIRONMENT]: readonly AppWorkspaceVariable[];
  [LIVE_READ.SLACK_CHANNELS]: readonly SlackListedChannel[];
  [LIVE_READ.TOKEN_REPOSITORIES]: readonly WorkspaceTokenRepository[];
  [LIVE_READ.WORKSPACE_SANDBOX_SETUP]: WorkspaceSandboxSetupAnswer;
  [LIVE_READ.WORKSPACE_SANDBOX_SIZE]: WorkspaceSandboxSizeAnswer;
  [LIVE_READ.WORKSPACE_PHOTOS]: AppWorkspacePhoto;
  [LIVE_READ.WORKSPACE_TOOLS]: WorkspaceToolsAnswer;
  [LIVE_READ.SHOWN_AGENTS]: AgentPage;
  [LIVE_READ.MCP_CLIENTS]: McpClientsAnswer;
  [LIVE_READ.AUTOMATIONS]: readonly AutomationSummary[];
  [LIVE_READ.AUTOMATION_WORKSPACE_RUNS]: readonly AutomationWorkspaceRun[];
  [LIVE_READ.AUTOMATION_RUNS]: readonly AppAutomationRun[];
  [LIVE_READ.DESCRIPTION_COMMENTS]: readonly DescriptionCommentThread[];
  [LIVE_READ.HISTORY]: DescriptionRevisionsAnswer;
  [LIVE_READ.MANAGER_CHAT]: AppManagerChat;
  [LIVE_READ.MANAGER_CHAT_THREAD]: AppManagerChatThread;
  [LIVE_READ.MANAGER_CHAT_PINS]: AppManagerChatPins;
  [LIVE_READ.MANAGER_THREADS]: ManagerThreadsPageView;
  [LIVE_READ.HELD_TASK]: HeldTask;
}

export interface AppMachineCommandsSlice {
  asks: readonly MachineCommandAsk[];
  deviceId?: string;
}

export interface AppNotificationsSlice {
  status: NotificationsStatus;
}

export interface AppNetworkSlice {
  online: boolean;
  reachable: boolean;
  offlineRefused?: number;
  updateNeeded?: true;
}

export function networkConnected(network: Pick<AppNetworkSlice, "online" | "reachable">): boolean {
  return network.online && network.reachable;
}

export interface AppAccessSlice {
  admin: boolean;
  supportAccessUntil?: number;
  pending?: true;
}

export interface AppState {
  readonly version: number;
  run: AppRunFacts;
  settings?: AppSettings;
  account: AccountSnapshot;
  access: AppAccessSlice;
  update: UpdateSnapshot;
  audio: AppAudioSlice;
  tasks: TasksView;
  agents: AppAgentsSlice;
  inbox: AppInboxSlice;
  inboxStarts?: AppInboxStarts;
  messageSends?: AppMessageSends;
  syncApplied: readonly SyncSwitch[];
  inboxWordsMoved?: number;
  [LIVE_READ.AGENT_ORIGINS]: AppAgentOrigins;
  [LIVE_READ.AGENT_SUGGESTION]: AppAgentSuggestions;
  [LIVE_READ.AGENT_TURN_CHANGES]: AppAgentTurnChanges;
  [LIVE_READ.AGENT_FOLLOWERS]: AppAgentFollowers;
  [LIVE_READ.INBOX_THREAD_OLDER]: AppInboxThreadsOlder;
  [LIVE_READ.PERSON_MACHINES]: AppPersonMachines;
  [LIVE_READ.PERSON_PAGE]: AppPersonPages;
  [LIVE_READ.TASK_PAGE]: AppSettledRuns;
  [LIVE_READ.WORKSPACE_BILLING]: AppWorkspaceBilling;
  [LIVE_READ.WORKSPACE_BILLING_USAGE]: AppWorkspaceBillingUsage;
  [LIVE_READ.COMPUTER_USE_STATUS]: AppHeldById<ComputerUseStatus>;
  [LIVE_READ.POOL_ROWS]: AppPoolRows;
  [LIVE_READ.POOL_THREAD]: AppPoolThreads;
  [LIVE_READ.POOL_TURNS]: AppPoolTurns;
  [LIVE_READ.INSTALLED_SKILL_CONTENT]: AppInstalledSkillContents;
  [LIVE_READ.ACCOUNT_PREFERENCES]: AppAccountPreferences;
  [LIVE_READ.INBOX_ITEMS]: AppInboxRead;
  [LIVE_READ.INBOX_OLDER]: AppHostRead<AppInboxItems>;
  [LIVE_READ.INBOX_FOUND]: AppInboxFoundPlaces;
  [LIVE_READ.HOLDER_INBOX]: AppHolderInboxes;
  [LIVE_READ.INSTALLED_SKILLS]: AppInstalledSkills;
  [LIVE_READ.INTEGRATIONS]: AppIntegrations;
  [LIVE_READ.INTEGRATION_TOOLS]: AppIntegrationTools;
  [LIVE_READ.LINK_STANDINGS]: AppLinkStandings;
  [LIVE_READ.MEMORIES]: AppMemories;
  [LIVE_READ.MODELS]: AppModels;
  [LIVE_READ.PAGES]: AppPages;
  [LIVE_READ.PROVIDER_KEYS]: AppProviderKeys;
  [LIVE_READ.REPOSITORY_LISTS]: AppRepositoryLists;
  [LIVE_READ.REPOSITORY_FILE]: AppRepositoryFiles;
  [LIVE_READ.REPOSITORY_FOLDER]: AppRepositoryFolders;
  [LIVE_READ.REPOSITORY_PATHS]: AppRepositoryPaths;
  [LIVE_READ.GITHUB_TOKEN]: AppGitHubTokens;
  [LIVE_READ.ALLOWED_COMMANDS]: AppAllowedCommands;
  [LIVE_READ.BROWSER_TABS]: AppBrowserTabs;
  [LIVE_READ.PULL_REQUEST_PUBLISHED]: AppHeldById<AgentPullRequestAnswerView>;
  [LIVE_READ.REPOSITORY_PULL_REQUEST]: AppRepositoryPullRequestHeld<RepositoryOverviewPullRequestAnswerView>;
  [LIVE_READ.REPOSITORY_PULL_REQUEST_CHECKS]: AppRepositoryPullRequestHeld<RepositoryOverviewChecksAnswerView>;
  [LIVE_READ.REPOSITORY_PULL_REQUEST_CONVERSATION]: AppRepositoryPullRequestHeld<RepositoryOverviewConversationAnswerView>;
  [LIVE_READ.REPOSITORY_PULL_REQUEST_PUBLISHED]: AppRepositoryPullRequestHeld<RepositoryPullRequestAnswerView>;
  [LIVE_READ.REPOSITORY_PULL_REQUEST_VIEWED]: AppRepositoryPullRequestHeld<RepositoryPullRequestViewedAnswerView>;
  [LIVE_READ.REPOSITORY_PULL_REQUEST_CHANGES]: AppRepositoryPullRequestHeld<RepositoryChangesAnswerView>;
  [LIVE_READ.REPOSITORY_REVIEW_OPTIONS]: AppRepositoryPullRequestHeld<RepositoryReviewOptionsAnswerView>;
  [LIVE_READ.REPOSITORY_PULL_REQUEST_CHAPTERS]: AppRepositoryPullRequestHeld<PullRequestChaptersAnswer>;
  [LIVE_READ.DEVICE_PRESENCE]: AppDevicePresences;
  [LIVE_READ.HOSTS]: AppHosts;
  [LIVE_READ.MACHINES]: AppMachines;
  [LIVE_READ.MACHINE_ASKS]: AppMachineAsks;
  [LIVE_READ.VIEW_CHOICES]: AppViewChoices;
  [LIVE_READ.LATER]: AppLater;
  [LIVE_READ.COMPOSER_DRAFTS]: AppComposerDrafts;
  [LIVE_READ.WORKSPACE_INVITATIONS]: AppWorkspaceInvitations;
  [LIVE_READ.THIS_MAC_HOST]: AppThisMacHosts;
  [LIVE_READ.TRANSCRIPT]: AppTranscripts;
  [LIVE_READ.WORKSPACE_MEMBERS]: AppWorkspaceMembers;
  [LIVE_READ.WORKSPACE_INTEGRATIONS]: AppWorkspaceIntegrations;
  [LIVE_READ.WORKSPACE_ENVIRONMENT]: AppWorkspaceEnvironment;
  [LIVE_READ.SLACK_CHANNELS]: AppSlackChannels;
  [LIVE_READ.TOKEN_REPOSITORIES]: AppTokenRepositories;
  [LIVE_READ.WORKSPACE_SANDBOX_SETUP]: AppSandboxSetups;
  [LIVE_READ.WORKSPACE_SANDBOX_SIZE]: AppSandboxSizes;
  [LIVE_READ.WORKSPACE_PHOTOS]: AppWorkspacePhotos;
  [LIVE_READ.WORKSPACE_TOOLS]: AppWorkspaceTools;
  [LIVE_READ.SHOWN_AGENTS]: AppShownAgents;
  [LIVE_READ.MCP_CLIENTS]: AppMcpClients;
  [LIVE_READ.AUTOMATIONS]: AppHeldById<readonly AutomationSummary[]>;
  [LIVE_READ.AUTOMATION_WORKSPACE_RUNS]: AppHeldById<readonly AutomationWorkspaceRun[]>;
  [LIVE_READ.AUTOMATION_RUNS]: AppHeldById<readonly AppAutomationRun[]>;
  [LIVE_READ.DESCRIPTION_COMMENTS]: AppDescriptionComments;
  [LIVE_READ.HISTORY]: AppHistories;
  [LIVE_READ.MANAGER_CHAT]: AppManagerChats;
  [LIVE_READ.MANAGER_CHAT_THREAD]: AppManagerChatThreads;
  [LIVE_READ.MANAGER_CHAT_PINS]: AppHeldById<AppManagerChatPins>;
  [LIVE_READ.MANAGER_THREADS]: AppManagerThreads;
  [LIVE_READ.HELD_TASK]: AppHeldTasks;
  machineCommands: AppMachineCommandsSlice;
  notifications: AppNotificationsSlice;
  network: AppNetworkSlice;
  sessionReplay: AppSessionReplaySlice;
  portForwarding: PortForwarding;
  mirrors: MirrorStandings;
  voiceCall: StandingCall | null;
  permissionCoach: PermissionCoach | null;
}

export interface AppWindowFacts {
  fullScreen: boolean;
}

export type AppStateSnapshot = AppState & { window: AppWindowFacts };

const appStateSnapshotSchema = Schema.Struct({
  version: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  run: Schema.Struct({
    capabilities: Schema.Array(Schema.Literals(Object.values(HOST_CAPABILITY))),
  }),
  window: Schema.Struct({ fullScreen: Schema.Boolean }),
});

const readAppStateSnapshot = readEither(appStateSnapshotSchema, { excess: EXCESS_KEYS.DROP });

export function isAppStateSnapshot(value: UnparsedWireValue): boolean {
  return Result.isSuccess(readAppStateSnapshot(value));
}

type AppStateEntry = Exclude<keyof AppStateSnapshot, "version">;

export const READ_KEYS = {
  ONE: "one",
  TWO: "two",
  THREE: "three",
  FOUR: "four",
  PARTS: "parts",
} as const;

export const READ_KEY_DEPTH = {
  [READ_KEYS.ONE]: 1,
  [READ_KEYS.TWO]: 2,
  [READ_KEYS.THREE]: 3,
  [READ_KEYS.FOUR]: 4,
  [READ_KEYS.PARTS]: 1,
} as const satisfies Record<(typeof READ_KEYS)[keyof typeof READ_KEYS], number>;

export const KEYS_ON = {
  SLICE: "slice",
  ROWS: "rows",
} as const;

type TasksRows<Part extends keyof TaskListParts> = NonNullable<TaskListParts[Part]>;

interface HostReadSliceEntry {
  readonly keys: (typeof READ_KEYS)[keyof typeof READ_KEYS];
  readonly on: (typeof KEYS_ON)[keyof typeof KEYS_ON];
  readonly rowId?: string;
  readonly rowIds?: { readonly [part: string]: string };
  readonly rowsAt?: string;
}

export const HOST_READ_SLICE = {
  [LIVE_READ.ACCOUNT_PREFERENCES]: { keys: READ_KEYS.ONE, on: KEYS_ON.SLICE },
  [LIVE_READ.AGENT_ORIGINS]: { keys: READ_KEYS.ONE, on: KEYS_ON.SLICE },
  [LIVE_READ.AGENT_SUGGESTION]: { keys: READ_KEYS.ONE, on: KEYS_ON.SLICE },
  [LIVE_READ.AGENT_TURN_CHANGES]: { keys: READ_KEYS.TWO, on: KEYS_ON.SLICE },
  [LIVE_READ.AGENT_FOLLOWERS]: { keys: READ_KEYS.TWO, on: KEYS_ON.SLICE },
  [LIVE_READ.INBOX_THREAD_OLDER]: { keys: READ_KEYS.TWO, on: KEYS_ON.SLICE },
  [LIVE_READ.PERSON_MACHINES]: { keys: READ_KEYS.TWO, on: KEYS_ON.SLICE },
  [LIVE_READ.PERSON_PAGE]: { keys: READ_KEYS.TWO, on: KEYS_ON.SLICE },
  [LIVE_READ.TASK_PAGE]: { keys: READ_KEYS.ONE, on: KEYS_ON.SLICE },
  [LIVE_READ.WORKSPACE_BILLING]: { keys: READ_KEYS.ONE, on: KEYS_ON.SLICE },
  [LIVE_READ.WORKSPACE_BILLING_USAGE]: { keys: READ_KEYS.ONE, on: KEYS_ON.SLICE },
  [LIVE_READ.COMPUTER_USE_STATUS]: { keys: READ_KEYS.ONE, on: KEYS_ON.SLICE },
  [LIVE_READ.POOL_ROWS]: {
    keys: READ_KEYS.THREE,
    on: KEYS_ON.SLICE,
    rowId: "id" satisfies keyof PoolRow,
  },
  [LIVE_READ.POOL_THREAD]: {
    keys: READ_KEYS.TWO,
    on: KEYS_ON.SLICE,
    rowId: "id" satisfies keyof PoolRow,
  },
  [LIVE_READ.POOL_TURNS]: {
    keys: READ_KEYS.TWO,
    on: KEYS_ON.SLICE,
    rowId: "id" satisfies keyof PoolRow,
  },
  [LIVE_READ.INSTALLED_SKILL_CONTENT]: { keys: READ_KEYS.TWO, on: KEYS_ON.SLICE },
  [LIVE_READ.INBOX_ITEMS]: {
    keys: READ_KEYS.TWO,
    on: KEYS_ON.ROWS,
    rowId: "id" satisfies keyof InboxItem,
  },
  [LIVE_READ.INBOX_OLDER]: {
    keys: READ_KEYS.TWO,
    on: KEYS_ON.ROWS,
    rowId: "id" satisfies keyof InboxItem,
  },
  [LIVE_READ.INBOX_FOUND]: { keys: READ_KEYS.ONE, on: KEYS_ON.SLICE },
  [LIVE_READ.HOLDER_INBOX]: {
    keys: READ_KEYS.TWO,
    on: KEYS_ON.SLICE,
    rowId: "id" satisfies keyof InboxItem,
  },
  [LIVE_READ.INSTALLED_SKILLS]: {
    keys: READ_KEYS.ONE,
    on: KEYS_ON.SLICE,
    rowId: "id" satisfies keyof InstalledSkillSummary,
  },
  [LIVE_READ.INTEGRATIONS]: { keys: READ_KEYS.ONE, on: KEYS_ON.SLICE },
  [LIVE_READ.INTEGRATION_TOOLS]: { keys: READ_KEYS.ONE, on: KEYS_ON.SLICE },
  [LIVE_READ.MEMORIES]: {
    keys: READ_KEYS.TWO,
    on: KEYS_ON.SLICE,
    rowId: "id" satisfies keyof MemorySummary,
  },
  [LIVE_READ.MODELS]: { keys: READ_KEYS.ONE, on: KEYS_ON.SLICE },
  [LIVE_READ.PAGES]: { keys: READ_KEYS.TWO, on: KEYS_ON.SLICE },
  [LIVE_READ.PROVIDER_KEYS]: { keys: READ_KEYS.ONE, on: KEYS_ON.SLICE },
  [LIVE_READ.LINK_STANDINGS]: { keys: READ_KEYS.TWO, on: KEYS_ON.SLICE },
  [LIVE_READ.REPOSITORY_LISTS]: { keys: READ_KEYS.ONE, on: KEYS_ON.SLICE },
  [LIVE_READ.REPOSITORY_FILE]: { keys: READ_KEYS.FOUR, on: KEYS_ON.SLICE },
  [LIVE_READ.REPOSITORY_FOLDER]: { keys: READ_KEYS.THREE, on: KEYS_ON.SLICE },
  [LIVE_READ.REPOSITORY_PATHS]: { keys: READ_KEYS.TWO, on: KEYS_ON.SLICE },
  [LIVE_READ.GITHUB_TOKEN]: { keys: READ_KEYS.ONE, on: KEYS_ON.SLICE },
  [LIVE_READ.ALLOWED_COMMANDS]: { keys: READ_KEYS.ONE, on: KEYS_ON.SLICE },
  [LIVE_READ.PULL_REQUEST_PUBLISHED]: { keys: READ_KEYS.ONE, on: KEYS_ON.SLICE },
  [LIVE_READ.REPOSITORY_PULL_REQUEST]: { keys: READ_KEYS.THREE, on: KEYS_ON.SLICE },
  [LIVE_READ.REPOSITORY_PULL_REQUEST_CHECKS]: { keys: READ_KEYS.THREE, on: KEYS_ON.SLICE },
  [LIVE_READ.REPOSITORY_PULL_REQUEST_CONVERSATION]: { keys: READ_KEYS.THREE, on: KEYS_ON.SLICE },
  [LIVE_READ.REPOSITORY_PULL_REQUEST_PUBLISHED]: { keys: READ_KEYS.THREE, on: KEYS_ON.SLICE },
  [LIVE_READ.REPOSITORY_PULL_REQUEST_VIEWED]: { keys: READ_KEYS.THREE, on: KEYS_ON.SLICE },
  [LIVE_READ.REPOSITORY_PULL_REQUEST_CHANGES]: { keys: READ_KEYS.THREE, on: KEYS_ON.SLICE },
  [LIVE_READ.REPOSITORY_REVIEW_OPTIONS]: { keys: READ_KEYS.THREE, on: KEYS_ON.SLICE },
  [LIVE_READ.REPOSITORY_PULL_REQUEST_CHAPTERS]: { keys: READ_KEYS.THREE, on: KEYS_ON.SLICE },
  [LIVE_READ.DESCRIPTION_COMMENTS]: {
    keys: READ_KEYS.TWO,
    on: KEYS_ON.SLICE,
    rowId: "id" satisfies keyof DescriptionCommentThread,
  },
  [LIVE_READ.HISTORY]: { keys: READ_KEYS.ONE, on: KEYS_ON.SLICE },
  [LIVE_READ.MANAGER_CHAT]: {
    keys: READ_KEYS.ONE,
    on: KEYS_ON.SLICE,
    rowId: "id" satisfies keyof ManagerChatLiveMessage,
    rowsAt: "messages" satisfies keyof AppManagerChat,
  },
  [LIVE_READ.MANAGER_CHAT_THREAD]: {
    keys: READ_KEYS.TWO,
    on: KEYS_ON.SLICE,
    rowId: "id" satisfies keyof ManagerChatLiveMessage,
    rowsAt: "messages" satisfies keyof AppManagerChatThread,
  },
  [LIVE_READ.MANAGER_CHAT_PINS]: {
    keys: READ_KEYS.ONE,
    on: KEYS_ON.SLICE,
    rowId: "rootId" satisfies keyof ManagerThreadView,
    rowsAt: "threads" satisfies keyof AppManagerChatPins,
  },
  [LIVE_READ.MANAGER_THREADS]: { keys: READ_KEYS.ONE, on: KEYS_ON.SLICE },
  [LIVE_READ.BROWSER_TABS]: { keys: READ_KEYS.TWO, on: KEYS_ON.SLICE },
  [LIVE_READ.DEVICE_PRESENCE]: { keys: READ_KEYS.ONE, on: KEYS_ON.SLICE },
  [LIVE_READ.HOSTS]: { keys: READ_KEYS.ONE, on: KEYS_ON.SLICE },
  [LIVE_READ.MACHINES]: { keys: READ_KEYS.ONE, on: KEYS_ON.SLICE },
  [LIVE_READ.MACHINE_ASKS]: { keys: READ_KEYS.ONE, on: KEYS_ON.SLICE },
  [LIVE_READ.VIEW_CHOICES]: { keys: READ_KEYS.ONE, on: KEYS_ON.SLICE },
  [LIVE_READ.LATER]: { keys: READ_KEYS.ONE, on: KEYS_ON.SLICE },
  [LIVE_READ.COMPOSER_DRAFTS]: { keys: READ_KEYS.ONE, on: KEYS_ON.SLICE },
  [LIVE_READ.WORKSPACE_INVITATIONS]: {
    keys: READ_KEYS.ONE,
    on: KEYS_ON.SLICE,
    rowId: "id" satisfies keyof WorkspaceInvitation,
  },
  [LIVE_READ.THIS_MAC_HOST]: { keys: READ_KEYS.ONE, on: KEYS_ON.SLICE },
  [LIVE_READ.TRANSCRIPT]: {
    keys: READ_KEYS.TWO,
    on: KEYS_ON.SLICE,
    rowId: "id" satisfies keyof AgentTranscriptMessage,
    rowsAt: "messages" satisfies keyof AppTranscript,
  },
  [LIVE_READ.WORKSPACE_MEMBERS]: { keys: READ_KEYS.ONE, on: KEYS_ON.SLICE },
  [LIVE_READ.WORKSPACE_INTEGRATIONS]: { keys: READ_KEYS.ONE, on: KEYS_ON.SLICE },
  [LIVE_READ.WORKSPACE_ENVIRONMENT]: { keys: READ_KEYS.ONE, on: KEYS_ON.SLICE },
  [LIVE_READ.SLACK_CHANNELS]: { keys: READ_KEYS.ONE, on: KEYS_ON.SLICE },
  [LIVE_READ.TOKEN_REPOSITORIES]: { keys: READ_KEYS.ONE, on: KEYS_ON.SLICE },
  [LIVE_READ.WORKSPACE_SANDBOX_SETUP]: { keys: READ_KEYS.ONE, on: KEYS_ON.SLICE },
  [LIVE_READ.WORKSPACE_SANDBOX_SIZE]: { keys: READ_KEYS.ONE, on: KEYS_ON.SLICE },
  [LIVE_READ.WORKSPACE_PHOTOS]: { keys: READ_KEYS.ONE, on: KEYS_ON.SLICE },
  [LIVE_READ.WORKSPACE_TOOLS]: { keys: READ_KEYS.ONE, on: KEYS_ON.SLICE },
  [LIVE_READ.SHOWN_AGENTS]: { keys: READ_KEYS.ONE, on: KEYS_ON.SLICE },
  [LIVE_READ.MCP_CLIENTS]: { keys: READ_KEYS.ONE, on: KEYS_ON.SLICE },
  [LIVE_READ.AUTOMATIONS]: {
    keys: READ_KEYS.ONE,
    on: KEYS_ON.SLICE,
    rowId: "id" satisfies keyof AutomationSummary,
  },
  [LIVE_READ.AUTOMATION_WORKSPACE_RUNS]: {
    keys: READ_KEYS.ONE,
    on: KEYS_ON.SLICE,
    rowId: "id" satisfies keyof AutomationWorkspaceRun,
  },
  [LIVE_READ.AUTOMATION_RUNS]: {
    keys: READ_KEYS.ONE,
    on: KEYS_ON.SLICE,
    rowId: "id" satisfies keyof AutomationRunSummary,
  },
  [LIVE_READ.HELD_TASK]: { keys: READ_KEYS.ONE, on: KEYS_ON.SLICE },
} as const satisfies { readonly [Slice in keyof AppState]?: HostReadSliceEntry };

export type HostReadSlice = keyof typeof HOST_READ_SLICE;

export type HostReadKeyPath<Slice extends HostReadSlice> =
  (typeof HOST_READ_SLICE)[Slice]["keys"] extends typeof READ_KEYS.FOUR
    ? readonly [outer: string, upper: string, lower: string, id: string]
    : (typeof HOST_READ_SLICE)[Slice]["keys"] extends typeof READ_KEYS.THREE
      ? readonly [outer: string, middle: string, id: string]
      : (typeof HOST_READ_SLICE)[Slice]["keys"] extends typeof READ_KEYS.TWO
        ? readonly [kind: string, id: string]
        : readonly [id: string];

const HOST_READ_SLICES: readonly HostReadSlice[] = EffectRecord.keys(HOST_READ_SLICE);

type KeyMoved =
  | { readonly key: readonly string[]; readonly value: HeldValue }
  | {
      readonly key: readonly string[];
      readonly rows: readonly Keyed[];
      readonly ids?: readonly string[];
      readonly beside?: Keyed;
    };

export interface AppStateDelivery {
  readonly version: number;
  readonly entries: { readonly [Entry in AppStateEntry]?: AppStateSnapshot[Entry] };
  readonly gone?: readonly AppStateEntry[];
  readonly moved?: { readonly [Slice in HostReadSlice]?: readonly KeyMoved[] };
  readonly taskList?: TaskListDelivery;
}

type HeldValue = Keyed | readonly HeldValue[] | string | number | boolean | null | undefined;

type Keyed = { readonly [key: string]: HeldValue };

function isKeyed(value: HeldValue): value is Keyed {
  return Predicate.isObjectOrArray(value);
}

function ownValue(keyed: Keyed, id: string): HeldValue {
  return Object.hasOwn(keyed, id) ? keyed[id] : undefined;
}

function keyedOf<Slice extends object>(
  entry: HostReadSliceEntry,
  slice: Slice | undefined,
): Keyed | undefined {
  // SAFETY: a slice the table declares is a record of its keys, or a read whose rows are, as its `on` says.
  return entry.on === KEYS_ON.SLICE
    ? (slice as Keyed | undefined)
    : (slice as AppHostRead<Keyed> | undefined)?.rows;
}

function rowIdOf(entry: HostReadSliceEntry, key: readonly string[]): string | undefined {
  if (entry.keys !== READ_KEYS.PARTS) return entry.rowId;
  const [part] = key;

  return part === undefined || entry.rowIds === undefined || !Object.hasOwn(entry.rowIds, part)
    ? undefined
    : entry.rowIds[part];
}

function rowsAreValue(entry: HostReadSliceEntry): boolean {
  return entry.on === KEYS_ON.ROWS || entry.keys === READ_KEYS.PARTS;
}

function recordOf(entry: HostReadSliceEntry, value: HeldValue): Keyed | undefined {
  if (entry.rowsAt === undefined || !isKeyed(value)) return undefined;

  return isKeyed(value.rows) ? value.rows : undefined;
}

function isRowList(value: HeldValue): value is readonly Keyed[] {
  return Arr.isArray(value);
}

function rowsOf(entry: HostReadSliceEntry, value: HeldValue): readonly Keyed[] | undefined {
  if (!isKeyed(value)) return undefined;

  const rows: HeldValue =
    entry.rowsAt === undefined
      ? rowsAreValue(entry)
        ? value
        : value.rows
      : recordOf(entry, value)?.[entry.rowsAt];

  return isRowList(rows) ? rows : undefined;
}

function besideOf(entry: HostReadSliceEntry, value: HeldValue): Keyed | undefined {
  const record = recordOf(entry, value);

  if (record === undefined) return undefined;

  return Object.fromEntries(Object.entries(record).filter(([field]) => field !== entry.rowsAt));
}

function idOf(rowId: string, row: Keyed): string {
  // SAFETY: a row-keyed slice's rows each carry their id as a string under `rowId` (`HOST_READ_SLICE`).
  return row[rowId] as string;
}

function keyDrawn(
  entry: HostReadSliceEntry,
  key: readonly string[],
  rowId: string,
  drawn: ListMoves<Keyed>,
  next: HeldValue,
): KeyMoved {
  const rows = drawn.moves.flatMap((move) => (move.now === undefined ? [] : [move.now]));
  const ids = drawn.reordered ? rowsOf(entry, next)?.map((row) => idOf(rowId, row)) : undefined;

  if (ids !== undefined && new Set(ids).size !== ids.length) return { key, value: next };
  const beside = besideOf(entry, next);

  return {
    key,
    rows,
    ...(ids === undefined ? undefined : { ids }),
    ...(beside === undefined ? undefined : { beside }),
  };
}

function keyMoved(
  entry: HostReadSliceEntry,
  key: readonly string[],
  sent: HeldValue,
  next: HeldValue,
): KeyMoved {
  const rowId = rowIdOf(entry, key);
  const [before, after] = [rowsOf(entry, sent), rowsOf(entry, next)];

  if (rowId === undefined || before === undefined || after === undefined) {
    return { key, value: next };
  }

  const drawn = movesBetween(before, after);

  if (drawn !== undefined) return keyDrawn(entry, key, rowId, drawn, next);
  const sentRows = new Map(before.map((row) => [idOf(rowId, row), row]));
  const sentIds = [...sentRows.keys()];
  const ids = after.map((row) => idOf(rowId, row));

  if (sentRows.size !== before.length || new Set(ids).size !== ids.length) {
    return { key, value: next };
  }

  const reordered = ids.length !== sentIds.length || ids.some((id, at) => id !== sentIds[at]);
  const beside = besideOf(entry, next);

  return {
    key,
    rows: after.filter((row) => sentRows.get(idOf(rowId, row)) !== row),
    ...(reordered ? { ids } : undefined),
    ...(beside === undefined ? undefined : { beside }),
  };
}

function idsMoved(
  entry: HostReadSliceEntry,
  path: readonly string[],
  before: Keyed,
  after: Keyed,
): KeyMoved[] {
  if (before === after) return [];

  return [
    ...Object.entries(after).flatMap(([id, value]) => {
      const sent = ownValue(before, id);

      return sent === value ? [] : [keyMoved(entry, [...path, id], sent, value)];
    }),
    ...Object.keys(before)
      .filter((id) => !Object.hasOwn(after, id))
      .map((id) => ({ key: [...path, id], value: null })),
  ];
}

function levelOf(keyed: Keyed, segment: string): Keyed {
  // SAFETY: each level above a slice's last holds a record of the ids below it.
  return (ownValue(keyed, segment) ?? {}) as Keyed;
}

function levelsMoved(
  entry: HostReadSliceEntry,
  depth: number,
  path: readonly string[],
  before: Keyed,
  after: Keyed,
): KeyMoved[] {
  if (depth <= 1) return idsMoved(entry, path, before, after);

  if (before === after) return [];
  const segments = new Set([...Object.keys(before), ...Object.keys(after)]);

  return [...segments].flatMap((segment) =>
    levelsMoved(
      entry,
      depth - 1,
      [...path, segment],
      levelOf(before, segment),
      levelOf(after, segment),
    ),
  );
}

const MOVED_BETWEEN = new WeakMap<
  HostReadSliceEntry,
  WeakMap<Keyed, WeakMap<Keyed, readonly KeyMoved[]>>
>();

function movedOnce(
  entry: HostReadSliceEntry,
  before: Keyed,
  after: Keyed,
  moved: () => readonly KeyMoved[],
): readonly KeyMoved[] {
  const ofEntry =
    MOVED_BETWEEN.get(entry) ?? new WeakMap<Keyed, WeakMap<Keyed, readonly KeyMoved[]>>();

  const since = ofEntry.get(before) ?? new WeakMap<Keyed, readonly KeyMoved[]>();
  const kept = since.get(after);

  if (kept !== undefined) return kept;
  const now = moved();
  since.set(after, now);
  ofEntry.set(before, since);
  MOVED_BETWEEN.set(entry, ofEntry);

  return now;
}

function keysMoved(entry: HostReadSliceEntry, before: Keyed, after: Keyed): readonly KeyMoved[] {
  return movedOnce(entry, before, after, () =>
    levelsMoved(entry, READ_KEY_DEPTH[entry.keys], [], before, after),
  );
}

function valueLaid(entry: HostReadSliceEntry, held: HeldValue, move: KeyMoved): HeldValue {
  if ("value" in move) {
    if (move.value === null) return undefined;

    return held === undefined ? move.value : keepIdentity(held, move.value);
  }

  const rowId = rowIdOf(entry, move.key);

  if (rowId === undefined) return held;
  const heldList = rowsOf(entry, held) ?? [];
  const heldRows = new Map(heldList.map((row) => [idOf(rowId, row), row]));

  const movedRows = new Map(
    move.rows.map((row) => {
      const was = heldRows.get(idOf(rowId, row));

      return [idOf(rowId, row), was === undefined ? row : keepIdentity(was, row)];
    }),
  );

  const rows =
    move.ids === undefined
      ? heldList.map((row) => movedRows.get(idOf(rowId, row)) ?? row)
      : move.ids.flatMap<Keyed>((id) => movedRows.get(id) ?? heldRows.get(id) ?? []);

  const listKept = rows.length === heldList.length && rows.every((row, at) => row === heldList[at]);

  if (entry.rowsAt !== undefined) {
    return recordLaid(entry.rowsAt, held, listKept ? heldList : rows, move.beside);
  }

  if (listKept) return held;

  if (rowsAreValue(entry)) return rows;

  return Predicate.isObjectOrArray(held) ? { ...held, rows } : { rows };
}

function recordLaid(
  rowsAt: string,
  held: HeldValue,
  list: readonly Keyed[],
  beside: Keyed | undefined,
): HeldValue {
  // SAFETY: a read is a record of its fields, its rows among them, as `recordOf` reads it.
  const read = (Predicate.isObjectOrArray(held) ? held : {}) as Keyed;
  const was = read.rows;
  // SAFETY: a read whose slice names `rowsAt` holds its rows as a record of fields.
  const heldRecord = (Predicate.isObjectOrArray(was) ? was : {}) as Keyed;

  const fields =
    beside === undefined
      ? Object.entries(heldRecord).filter(([field]) => field !== rowsAt)
      : Object.entries(beside).map(([field, value]) => {
          const kept = field !== rowsAt && Object.hasOwn(heldRecord, field);

          return [field, kept ? keepIdentity(heldRecord[field], value) : value] as const;
        });

  const record = { ...Object.fromEntries(fields), [rowsAt]: list };
  const entries = Object.entries(record);

  const kept =
    entries.length === Object.keys(heldRecord).length &&
    entries.every(([field, value]) => ownValue(heldRecord, field) === value);

  return kept ? held : { ...read, rows: record };
}

function withIdsMoved(
  entry: HostReadSliceEntry,
  held: Keyed | undefined,
  moves: readonly KeyMoved[],
) {
  const next = { ...held };

  for (const move of moves) {
    const id = move.key[move.key.length - 1] ?? "";
    const laid = valueLaid(entry, ownValue(next, id), move);

    if (laid === undefined) Reflect.deleteProperty(next, id);
    else next[id] = laid;
  }

  return next;
}

function withLevelsMoved(
  entry: HostReadSliceEntry,
  depth: number,
  at: number,
  held: Keyed | undefined,
  moves: readonly KeyMoved[],
) {
  if (depth <= 1) return withIdsMoved(entry, held, moves);
  const next = { ...held };

  for (const segment of new Set(moves.map((move) => move.key[at] ?? ""))) {
    // SAFETY: each level above a slice's last holds a record of the ids below it.
    const below = (held === undefined ? undefined : ownValue(held, segment)) as Keyed | undefined;
    next[segment] = withLevelsMoved(
      entry,
      depth - 1,
      at + 1,
      below,
      moves.filter((move) => move.key[at] === segment),
    );
  }

  return next;
}

function withSliceMoved<Slice extends object>(
  entry: HostReadSliceEntry,
  held: Slice | undefined,
  moves: readonly KeyMoved[],
): object {
  const keyed = keyedOf(entry, held);

  const laid = withLevelsMoved(entry, READ_KEY_DEPTH[entry.keys], 0, keyed, moves);

  return entry.on === KEYS_ON.SLICE ? laid : { ...held, rows: laid };
}

export function appStateDelivery(
  sent: AppStateSnapshot | undefined,
  next: AppStateSnapshot,
  taskList?: TaskListDelivery,
): AppStateDelivery | undefined {
  const held = sent === undefined ? [] : Struct.keys(sent);

  const names = [...new Set([...held, ...Struct.keys(next)])].filter(
    (name): name is AppStateEntry => name !== "version",
  );

  const patched = HOST_READ_SLICES.flatMap((slice) => {
    const entry: HostReadSliceEntry = HOST_READ_SLICE[slice];
    const [before, after] = [keyedOf(entry, sent?.[slice]), keyedOf(entry, next[slice])];

    return before === undefined || after === undefined
      ? []
      : [[slice, keysMoved(entry, before, after)] as const];
  });

  const crossing = new Set<string>(patched.map(([slice]) => slice));

  const moved = names.filter(
    (name) => !crossing.has(name) && (sent === undefined || !Equal.equals(sent[name], next[name])),
  );

  const keys = patched.filter(([, keysOf]) => keysOf.length > 0);
  const gone = moved.filter((name) => next[name] === undefined);

  if (sent !== undefined && moved.length === 0 && keys.length === 0 && taskList === undefined) {
    return undefined;
  }

  return {
    version: next.version,
    entries: Object.fromEntries(
      moved.flatMap((name) => (next[name] === undefined ? [] : [[name, next[name]]])),
    ),
    ...(gone.length === 0 ? undefined : { gone }),
    ...(keys.length === 0 ? undefined : { moved: Object.fromEntries(keys) }),
    ...(taskList === undefined ? undefined : { taskList }),
  };
}

export const TASK_LIST_PARTS = [
  "tasks",
  "taskAgents",
  "taskPullRequests",
  "agentPullRequests",
] as const satisfies readonly (keyof TaskListParts)[];

type TaskListPart = (typeof TASK_LIST_PARTS)[number];

const TASK_LIST_ENTRY = {
  keys: READ_KEYS.PARTS,
  on: KEYS_ON.SLICE,
  rowIds: {
    tasks: "id" satisfies keyof TasksRows<"tasks">[number],
    taskAgents: "id" satisfies keyof TasksRows<"taskAgents">[number],
    taskPullRequests: "taskId" satisfies keyof TasksRows<"taskPullRequests">[number],
    agentPullRequests: "agentId" satisfies keyof TasksRows<"agentPullRequests">[number],
  } satisfies { readonly [Part in TaskListPart]: string },
} as const satisfies HostReadSliceEntry;

export type TaskListPartMoved = KeyMoved;

export interface TaskListDelivery {
  readonly version: number;
  readonly whole?: TaskListParts;
  readonly moved?: readonly TaskListPartMoved[];
  readonly more?: true;
  readonly answered?: number;
}

export const taskListRowsWantedSchema = Schema.Struct({
  agentIds: Schema.Array(Schema.String),
  agentsOfTasks: Schema.Array(Schema.String),
});

export type TaskListRowsWanted = typeof taskListRowsWantedSchema.Type;

export interface TaskListPagesHeard {
  readonly more: boolean;
  readonly answered: number;
}

export interface TaskListPaged extends TaskListPagesHeard {
  readonly parts: TaskListParts;
}

export function taskListDelivery(
  sent: TaskListParts | undefined,
  next: TaskListParts,
  version: number,
): TaskListDelivery | undefined {
  if (sent === undefined) return { version, whole: next };

  if (sent === next) return undefined;
  // SAFETY: the task list's parts are its lists of rows, which `TASK_LIST_ENTRY` keys by part.
  const [before, after] = [sent as Keyed, next as Keyed];

  const moved = movedOnce(TASK_LIST_ENTRY, before, after, () =>
    idsMoved(TASK_LIST_ENTRY, [], before, after),
  );

  return moved.length === 0 ? undefined : { version, moved };
}

export function pagedTaskListDelivery(
  sent: TaskListPaged | undefined,
  next: TaskListPaged,
  version: number,
): TaskListDelivery | undefined {
  const rows = taskListDelivery(sent?.parts, next.parts, version);
  const unmoved = sent?.more === next.more && sent.answered === next.answered;

  if (rows === undefined && unmoved) return undefined;

  return {
    ...rows,
    version,
    ...(next.more ? { more: true } : undefined),
    ...(next.answered === 0 ? undefined : { answered: next.answered }),
  };
}

export type AppStateRead = AppStateSnapshot & {
  readonly taskList?: TaskListParts;
  readonly taskListMore?: true;
  readonly taskListAnswered?: number;
};

export const NO_LIVE_READS = {
  [LIVE_READ.ACCOUNT_PREFERENCES]: NO_KEYS_HELD,
  [LIVE_READ.AGENT_ORIGINS]: NO_AGENT_ORIGINS,
  [LIVE_READ.AGENT_SUGGESTION]: NO_AGENT_SUGGESTIONS,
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
} as const satisfies Partial<AppState>;

export function withoutPanelReads(state: AppStateSnapshot): AppStateSnapshot {
  return {
    ...state,
    [LIVE_READ.TRANSCRIPT]: NO_TRANSCRIPTS,
    [LIVE_READ.HELD_TASK]: NO_KEYS_HELD,
    [LIVE_READ.MANAGER_CHAT]: NO_KEYS_HELD,
    [LIVE_READ.MANAGER_CHAT_THREAD]: NO_KEYS_HELD,
    [LIVE_READ.MANAGER_CHAT_PINS]: NO_KEYS_HELD,
    [LIVE_READ.POOL_ROWS]: NO_KEYS_HELD,
    [LIVE_READ.POOL_THREAD]: NO_KEYS_HELD,
    [LIVE_READ.POOL_TURNS]: NO_KEYS_HELD,
  };
}

export function withAppStateDelivery(
  held: AppStateSnapshot,
  delivery: AppStateDelivery,
): AppStateSnapshot {
  const entries = Object.fromEntries(
    Object.entries(delivery.entries).map(([name, value]) => [
      name,
      // SAFETY: a delivery's entries are keyed by the snapshot's own entry names.
      keepIdentity(held[name as AppStateEntry], value),
    ]),
  );

  const slices = HOST_READ_SLICES.flatMap((slice) => {
    const moves = delivery.moved?.[slice];

    return moves === undefined
      ? []
      : [[slice, withSliceMoved(HOST_READ_SLICE[slice], held[slice], moves)] as const];
  });

  const next: AppStateSnapshot = {
    ...held,
    ...entries,
    ...Object.fromEntries(slices),
    version: delivery.version,
  };

  for (const name of delivery.gone ?? []) Reflect.deleteProperty(next, name);

  return next;
}

const appStateDeliverySchema = Schema.Struct({
  version: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  entries: Schema.Struct({
    run: Schema.optional(
      Schema.Struct({
        capabilities: Schema.Array(Schema.Literals(Object.values(HOST_CAPABILITY))),
      }),
    ),
    window: Schema.optional(Schema.Struct({ fullScreen: Schema.Boolean })),
  }),
  gone: Schema.optional(Schema.Array(Schema.String)),
});

const readAppStateDelivery = readEither(appStateDeliverySchema, { excess: EXCESS_KEYS.DROP });

export function isAppStateDelivery(value: UnparsedWireValue): boolean {
  return Result.isSuccess(readAppStateDelivery(value));
}

export function sharesUsageData(state: Pick<AppState, "settings">): boolean | undefined {
  return state.settings === undefined ? undefined : state.settings.stored.usageData === true;
}

export function sessionReplayBootstrap(
  state: Pick<AppState, "run" | "sessionReplay">,
  usageData: boolean | undefined,
): SessionReplayBootstrap {
  return {
    permitted:
      state.run.packaged &&
      usageData === true &&
      state.sessionReplay.permitted &&
      !state.sessionReplay.halted,
    appVersion: state.run.appVersion,
    packaged: state.run.packaged,
    ...(state.sessionReplay.accountId ? { accountId: state.sessionReplay.accountId } : undefined),
    ...(state.sessionReplay.name ? { name: state.sessionReplay.name } : undefined),
    ...(state.sessionReplay.email ? { email: state.sessionReplay.email } : undefined),
  };
}

export const NO_ACCESS: AppAccessSlice = { admin: false, pending: true };
