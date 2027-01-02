import { Duration, Schema as EffectSchema } from "effect";
import { SENTRY_TRACE_PATTERN } from "./sentry-tracing.js";
import { countedNumber } from "./service-wire.js";

export { type TranscriptNowAnswer, transcriptNowAnswerSchema } from "@repo/wire/messages";

export const LIVE_POLL_URL = "vespin-poll:";

export const LIVE_POLL = {
  QUERY: "poll",
  ON: "true",
  AFTER: "after",
  CURSOR: "cursor",
  SYNC: "sync",
  PAGE: "page",
  HOLD: "hold",
  UNHELD: "false",
} as const;

export const LIVE_FIRST_PAGE = "";

export function pagedSyncParams(sync: string | undefined, page: string | undefined) {
  return {
    ...(sync === undefined ? undefined : { sync }),
    ...(page === undefined && sync === undefined ? undefined : { page: page ?? LIVE_FIRST_PAGE }),
  };
}

export function isHeldRead(url: URL): boolean {
  if (url.searchParams.get(LIVE_POLL.HOLD) === LIVE_POLL.UNHELD) return false;

  return (
    url.searchParams.has(LIVE_POLL.AFTER) || (url.searchParams.get(LIVE_POLL.SYNC) ?? "") !== ""
  );
}

export const LIVE_USER_QUERY = "userId";

export const LIVE_SIGNED_OUT = { failure: "signed-out" } as const;

export const LIVE_READ_HOLD = Duration.seconds(55);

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

const liveSocketWatchSlotSchema = EffectSchema.Int.check(EffectSchema.isGreaterThanOrEqualTo(0));

const BAGGAGE_MAX_CHARS = 8 * 1024;

const BAGGAGE_PATTERN = /^[\x20-\x7e]*$/;

export const liveSocketTraceSchema = EffectSchema.Struct({
  sentryTrace: EffectSchema.String.check(EffectSchema.isPattern(SENTRY_TRACE_PATTERN)),
  baggage: EffectSchema.optionalKey(
    EffectSchema.String.check(
      EffectSchema.isMaxLength(BAGGAGE_MAX_CHARS),
      EffectSchema.isPattern(BAGGAGE_PATTERN),
    ),
  ),
});

export const liveSocketAskSchema = EffectSchema.Struct({
  id: liveSocketAskIdSchema,
  path: EffectSchema.String.check(
    EffectSchema.isMaxLength(LIVE_SOCKET_PATH_MAX_CHARS),
    EffectSchema.makeFilter(isLiveReadPath),
  ),
  trace: EffectSchema.optionalKey(liveSocketTraceSchema),
  watch: EffectSchema.optionalKey(liveSocketWatchSlotSchema),
});

export type LiveSocketAsk = typeof liveSocketAskSchema.Type;

const liveSocketUnwatchSchema = EffectSchema.Struct({ unwatch: liveSocketWatchSlotSchema });

export const liveSocketClientFrameSchema = EffectSchema.Union([
  liveSocketAskSchema,
  liveSocketUnwatchSchema,
]);

export type LiveSocketClientFrame = typeof liveSocketClientFrameSchema.Type;

export const liveSocketWakeSchema = EffectSchema.Struct({
  wake: EffectSchema.Array(liveSocketWatchSlotSchema),
  x: EffectSchema.optionalKey(EffectSchema.String),
});

export type LiveSocketWake = typeof liveSocketWakeSchema.Type;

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

export const POOL_LIVE_READ = {
  POOL_ROWS: "poolRows",
  POOL_THREAD: "poolThread",
  POOL_TURNS: "poolTurns",
} as const;

export const LIVE_READ = {
  ACCOUNT_PREFERENCES: "accountPreferences",
  VIEW_CHOICES: "viewChoices",
  LATER: "later",
  ALLOWED_COMMANDS: "allowedCommands",
  AGENT_ORIGINS: "agentOrigins",
  AGENT_FOLLOWERS: "agentFollowers",
  AGENT_SUGGESTION: "agentSuggestion",
  MESSAGE_QUOTES: "messageQuotes",
  PERSON_MACHINES: "personMachines",
  PERSON_PAGE: "personPage",
  TASK_PAGE: "taskPage",
  WORKSPACE_BILLING: "workspaceBilling",
  WORKSPACE_BILLING_USAGE: "workspaceBillingUsage",
  COMPUTER_USE_STATUS: "computerUseStatus",
  INSTALLED_SKILL_CONTENT: "installedSkillContent",
  INBOX_ITEMS: "inboxItems",
  INBOX_OLDER: "inboxOlder",
  INBOX_THREAD: "inboxThread",
  INBOX_THREAD_OLDER: "inboxThreadOlder",
  INBOX_FOUND: "inboxFound",
  HOLDER_INBOX: "holderInbox",
  INSTALLED_SKILLS: "installedSkills",
  INTEGRATIONS: "integrationStatuses",
  INTEGRATION_TOOLS: "integrationTools",
  LINK_STANDINGS: "linkStandings",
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
  REPOSITORY_PULL_REQUEST_CHANGES: "repositoryPullRequestChanges",
  REPOSITORY_REVIEW_OPTIONS: "repositoryReviewOptions",
  DESCRIPTION_COMMENTS: "taskComments",
  HISTORY: "taskHistory",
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
  WORKSPACE_SANDBOX_MOVED: "workspaceSandboxMoved",
  WORKSPACE_SANDBOX_SETUP: "workspaceSandboxSetup",
  WORKSPACE_SANDBOX_SIZE: "workspaceSandboxSize",
  WORKSPACE_ENVIRONMENT: "workspaceEnvironment",
  TOKEN_REPOSITORIES: "tokenRepositories",
  WORKSPACE_PHOTOS: "workspacePhotos",
  WORKSPACE_TOOLS: "workspaceTools",
  SHOWN_AGENTS: "shownAgents",
  MCP_CLIENTS: "mcpClients",
  AUTOMATIONS: "automations",
  AUTOMATION_WORKSPACE_RUNS: "automationWorkspaceRuns",
  AUTOMATION_RUNS: "automationRuns",
  HELD_TASK: "heldTask",
  ...POOL_LIVE_READ,
} as const;

export type LiveRead = (typeof LIVE_READ)[keyof typeof LIVE_READ];

export const SEARCH_LIVE_READ = {
  INBOX_SEARCH: "inboxSearch",
  TASK_SEARCH: "taskSearch",
  MESSAGE_SEARCH: "messageSearch",
} as const;

export const SEARCH_HELD_SLOT = {
  INBOX_FOUND: { slot: LIVE_READ.INBOX_FOUND, read: SEARCH_LIVE_READ.INBOX_SEARCH },
} as const;

export const SEARCH_LIVE_BOUNDS = {
  MAX_QUERY_CHARS: 500,
  MAX_HITS: 100,
} as const;

export const ACCOUNT_INBOX_ITEMS = {
  SINCE: "since",
  HELD_ON: ["stamps"],
} as const;

export const INBOX_RECENT = {
  SETTLED_COUNT: 25,
  SETTLED_FROM: "settledFrom",
} as const;

export const INBOX_THREADS = {
  QUERY: "threads",
  PAGED: "paged",
} as const;

export function liveDigestOn(
  queries: Readonly<Record<string, { readonly digest?: string; readonly cursor?: unknown }>>,
  parts: readonly string[],
): string | undefined {
  return liveDigestOf(Object.fromEntries(parts.map((part) => [part, queries[part] ?? {}])));
}
