import { Duration, Schema as EffectSchema } from "effect";
import { agentMessagesAnswerSchema } from "./agent-wire.js";
import { countedNumber } from "./service-wire.js";

export const LIVE_POLL_URL = "vespin-poll:";

export const LIVE_POLL = {
  QUERY: "poll",
  ON: "true",
  AFTER: "after",
  CURSOR: "cursor",
  SYNC: "sync",
  PAGE: "page",
} as const;

export const LIVE_FIRST_PAGE = "";

export const LIVE_USER_QUERY = "userId";

export const LIVE_SIGNED_OUT = { failure: "signed-out" } as const;

/**
 * How long the service holds a poll past the reader's digest before it
 * answers unchanged, well inside a function's limit: the host's and the
 * client's waits on a held read are each set past it.
 */
export const LIVE_READ_HOLD = Duration.seconds(25);

const LIVE_SOCKET_PATH = "/api/live/socket";

export const LIVE_SOCKET = {
  PATH: LIVE_SOCKET_PATH,
  READ_PREFIX: LIVE_SOCKET_PATH.slice(0, LIVE_SOCKET_PATH.lastIndexOf("/") + 1),
} as const;

const LIVE_SOCKET_PATH_MAX_CHARS = 8 * 1024;

const PATH_BASE = "http://live.invalid";

function isLiveReadPath(path: string): boolean {
  if (!path.startsWith(LIVE_SOCKET.READ_PREFIX) || !URL.canParse(path, PATH_BASE)) return false;

  return new URL(path, PATH_BASE).pathname.startsWith(LIVE_SOCKET.READ_PREFIX);
}

const liveSocketAskIdSchema = EffectSchema.Int.check(EffectSchema.isGreaterThanOrEqualTo(0));

export const liveSocketAskSchema = EffectSchema.Struct({
  id: liveSocketAskIdSchema,
  path: EffectSchema.String.check(
    EffectSchema.isMaxLength(LIVE_SOCKET_PATH_MAX_CHARS),
    EffectSchema.makeFilter(isLiveReadPath),
  ),
});

export type LiveSocketAsk = typeof liveSocketAskSchema.Type;

export const liveSocketAnswerSchema = EffectSchema.Struct({
  id: liveSocketAskIdSchema,
  status: EffectSchema.Int,
  body: EffectSchema.String,
});

export type LiveSocketAnswer = typeof liveSocketAnswerSchema.Type;

export function liveDigestOf(
  queries: Readonly<Record<string, { readonly digest?: string; readonly cursor?: unknown }>>,
): string | undefined {
  const parts = Object.keys(queries)
    .filter((part) => queries[part]?.cursor === undefined)
    .toSorted();

  const digests = parts.map((part) => queries[part]?.digest);

  return digests.every((digest) => digest !== undefined) ? digests.join(",") : undefined;
}

const liveCursorAnswerSchema = EffectSchema.Struct({
  past: EffectSchema.optionalKey(EffectSchema.String),
  next: EffectSchema.String,
});

const liveSyncAnswerSchema = EffectSchema.Struct({
  past: EffectSchema.optionalKey(EffectSchema.String),
  next: EffectSchema.String,
  page: EffectSchema.optionalKey(EffectSchema.String),
  heldBack: EffectSchema.optionalKey(EffectSchema.Literal(true)),
});

export const sealedLiveQuerySchema = EffectSchema.Struct({
  capability: EffectSchema.String,
  queryFingerprint: EffectSchema.String,
  expiresAt: countedNumber,
  rows: EffectSchema.optionalKey(
    EffectSchema.fromJsonString(EffectSchema.Array(EffectSchema.Unknown)),
  ),
  digest: EffectSchema.optionalKey(EffectSchema.String),
  txids: EffectSchema.optionalKey(EffectSchema.Array(EffectSchema.String)),
  snapshot: EffectSchema.optionalKey(EffectSchema.String),
  cursor: EffectSchema.optionalKey(liveCursorAnswerSchema),
  sync: EffectSchema.optionalKey(liveSyncAnswerSchema),
  gone: EffectSchema.optionalKey(EffectSchema.Array(EffectSchema.String)),
});

export type SealedLiveQueryWire = typeof sealedLiveQuerySchema.Type;

export const TRANSCRIPT_NOW_QUERY = { WAIT: "wait", NONE: "none" } as const;

export const transcriptNowAnswerSchema = EffectSchema.Struct({
  ...agentMessagesAnswerSchema.fields,
  holds: EffectSchema.Boolean,
  wakeIn: EffectSchema.optionalKey(countedNumber),
});

export type TranscriptNowAnswer = typeof transcriptNowAnswerSchema.Type;

export const LIVE_READ = {
  ACCOUNT_PREFERENCES: "accountPreferences",
  VIEW_CHOICES: "viewChoices",
  ALLOWED_COMMANDS: "allowedCommands",
  AGENT_ORIGINS: "agentOrigins",
  /** The files one of an agent's turns changed, by the agent and the line that opened the turn, held while its Turn changes tab shows them under Instant surfaces. */
  AGENT_TURN_CHANGES: "agentTurnChanges",
  /** A Manager's followers by the Manager, held while its Settings draws them under Instant surfaces. */
  AGENT_FOLLOWERS: "agentFollowers",
  /** A member's machines by their workspace and them, held while their person page draws them under Instant surfaces. */
  PERSON_MACHINES: "personMachines",
  /** A person's counts and the first page of their tasks by their workspace and them, held while their page draws them under Instant surfaces. */
  PERSON_PAGE: "personPage",
  /** A workspace's billing and this month's usage by the workspace, held while Settings › Billing or its door draws it under Instant surfaces. */
  WORKSPACE_BILLING: "workspaceBilling",
  /** A workspace's usage this month by day and member, by the workspace, held while Settings › Billing draws it under Instant surfaces. */
  WORKSPACE_BILLING_USAGE: "workspaceBillingUsage",
  /** Whether macOS lets agents see and use apps on this Mac, held while Settings draws its grants under Instant surfaces. */
  COMPUTER_USE_STATUS: "computerUseStatus",
  /** A skill read whole by its workspace and it, held while View draws it under Instant surfaces. */
  INSTALLED_SKILL_CONTENT: "installedSkillContent",
  INBOX_ITEMS: "inboxItems",
  INBOX_OLDER: "inboxOlder",
  INBOX_THREAD: "inboxThread",
  /** An Inbox thread's messages older than those the account's items carry, by its workspace and the thread, held while a window draws the thread under Instant surfaces. */
  INBOX_THREAD_OLDER: "inboxThreadOlder",
  INBOX_FOUND: "inboxFound",
  HOLDER_INBOX: "holderInbox",
  INSTALLED_SKILLS: "installedSkills",
  INTEGRATIONS: "integrationStatuses",
  INTEGRATION_TOOLS: "integrationTools",
  LINK_STANDINGS: "linkStandings",
  REPLY_BUTTONS: "replyButtons",
  MEMORIES: "workspaceMemories",
  MODELS: "models",
  PAGES: "pages",
  PROVIDER_KEYS: "providerKeys",
  GITHUB_TOKEN: "githubToken",
  PULL_REQUEST_CHAPTERS: "pullRequestChapters",
  REPOSITORY_PULL_REQUEST_CHAPTERS: "repositoryPullRequestChapters",
  REPOSITORY_PULL_REQUEST_MOVED: "repositoryPullRequestMoved",
  PULL_REQUEST_PUBLISHED: "pullRequestPublished",
  REPOSITORY_PULL_REQUEST: "repositoryPullRequest",
  REPOSITORY_PULL_REQUEST_CHECKS: "repositoryPullRequestChecks",
  REPOSITORY_PULL_REQUEST_CONVERSATION: "repositoryPullRequestConversation",
  REPOSITORY_PULL_REQUEST_PUBLISHED: "repositoryPullRequestPublished",
  REPOSITORY_PULL_REQUEST_VIEWED: "repositoryPullRequestViewed",
  /** A pull request's changed files by its workspace, repository, and number, held while Files changed shows them under Instant surfaces and asked again as its head moves. */
  REPOSITORY_PULL_REQUEST_CHANGES: "repositoryPullRequestChanges",
  REPOSITORY_REVIEW_OPTIONS: "repositoryReviewOptions",
  DESCRIPTION_COMMENTS: "taskComments",
  HISTORY: "taskHistory",
  MANAGER_CHAT: "managerChat",
  /** One thread of a Manager's chat, by the agent and the message it stands on, held while its tab shows it. */
  MANAGER_CHAT_THREAD: "managerChatThread",
  MANAGER_THREADS: "managerThreads",
  BROWSER_TABS: "browserTabs",
  REPOSITORY_LISTS: "repositoryLists",
  REPOSITORY_FILE: "repositoryFile",
  REPOSITORY_FOLDER: "repositoryFolder",
  REPOSITORY_PATHS: "repositoryPaths",
  DEVICE_PRESENCE: "devicePresence",
  HOSTS: "hosts",
  MACHINES: "machines",
  MACHINE_ASKS: "machineAsks",
  WORKSPACE_INVITATIONS: "workspaceInvitations",
  THIS_MAC_HOST: "thisMacHost",
  TRANSCRIPT: "transcripts",
  WORKSPACE_MEMBERS: "workspaceMembers",
  WORKSPACE_INTEGRATIONS: "workspaceIntegrations",
  /** When a workspace's sandbox setup or size last moved, which the host follows to ask each again. */
  WORKSPACE_SANDBOX_MOVED: "workspaceSandboxMoved",
  /** A workspace's sandbox setup as the host fetches it for the windows, under Instant surfaces. */
  WORKSPACE_SANDBOX_SETUP: "workspaceSandboxSetup",
  /** A workspace's sandbox size as the host fetches it for the windows, under Instant surfaces. */
  WORKSPACE_SANDBOX_SIZE: "workspaceSandboxSize",
  WORKSPACE_ENVIRONMENT: "workspaceEnvironment",
  SLACK_CHANNELS: "slackChannels",
  TOKEN_REPOSITORIES: "tokenRepositories",
  WORKSPACE_PHOTOS: "workspacePhotos",
  WORKSPACE_TOOLS: "workspaceTools",
  SHOWN_AGENTS: "shownAgents",
  MCP_CLIENTS: "mcpClients",
  AUTOMATIONS: "automations",
  AUTOMATION_WORKSPACE_RUNS: "automationWorkspaceRuns",
  AUTOMATION_RUNS: "automationRuns",
  HELD_TASK: "heldTask",
} as const;

export type LiveRead = (typeof LIVE_READ)[keyof typeof LIVE_READ];

export const ACCOUNT_INBOX_ITEMS = {
  SINCE: "since",
  HELD_ON: ["stamps"],
  SETTLED_WINDOW_MILLIS: 30 * 24 * 60 * 60 * 1000,
} as const;

/**
 * How a reader of the account's inbox items asks for its threads past a
 * sync id (`?threads=`): `paged` asks each moved item's messages that moved
 * alone, laid by id over the thread it holds, rather than its thread whole.
 * Note that the service answers it only to a build from the hosted API
 * version that reads it on (`INBOX_THREADS.API_VERSION`), and a reader that
 * names none, as every build before it, is answered each thread whole.
 */
export const INBOX_THREADS = {
  QUERY: "threads",
  PAGED: "paged",
  API_VERSION: 13,
} as const;

export function liveDigestOn(
  queries: Readonly<Record<string, { readonly digest?: string; readonly cursor?: unknown }>>,
  parts: readonly string[],
): string | undefined {
  return liveDigestOf(Object.fromEntries(parts.map((part) => [part, queries[part] ?? {}])));
}
