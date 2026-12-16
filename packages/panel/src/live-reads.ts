import {
  BROWSER_TABS_PLACE,
  type BrowserTabsPlace,
  browserTabsPlaceId,
  browserTabsPlaceKind,
} from "@repo/features/agent-browser-tab-wire";
import {
  type AgentInboxScope,
  type AgentTranscriptKey,
  agentInboxScopeSchema,
  PULL_REQUEST_PART,
  type PullRequestPart,
  TRANSCRIPT_KIND,
} from "@repo/features/agent-view";
import { AUTOMATION_FOLLOW, type AutomationFollow } from "@repo/features/automation-view";
import type { FailureFacts } from "@repo/features/failure-facts";
import type { InboxSearchPlace } from "@repo/features/inbox-service-search";
import type { IntegrationProviderParams } from "@repo/features/integration-view";
import { integrationConnectionOf } from "@repo/features/integration-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { PAGE_OWNER, type PagePlace } from "@repo/features/page-wire";
import type { RepositoryPullRequestParams } from "@repo/features/pull-request-view";
import {
  COMMENT_SUBJECT,
  type RepositoryFileFollow,
  type RepositoryFolderFollow,
  repositoryPathsFollowSchema,
  type TasksCommentsFollow,
  type TasksLinkStandingParams,
  tasksCommentsFollowSchema,
} from "@repo/features/tasks-view";
import { ACT_KIND } from "@repo/host/acts";
import {
  type AppHostRead,
  type AppHostReads,
  type AppStateSnapshot,
  AT_HEAD,
  EVERY_WORKSPACE,
  HOST_READ_SLICE,
  KEYS_ON,
  memoriesHolder,
  OWN_TRANSCRIPT,
  READ_KEY_DEPTH,
  type RepositoryReadPlace,
  repositoryPlaceIds,
  WORKSPACE_OWN_MEMORIES,
} from "@repo/host/app-state";
import { shareAppState } from "@repo/host/app-state-reads";
import { type HeldRead, heldRead } from "@repo/host/held-read";
import {
  POOL_ROWS_SHOWN,
  type PoolKind,
  type PoolKindIndex,
  poolRowsFollowSchema,
} from "@repo/host/pool-rows";
import {
  hashKey,
  type Query,
  type QueryClient,
  type QueryKey,
  type QueryMeta,
  QueryObserver,
  queryOptions,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { Effect, Predicate, Schema } from "effect";
import { useCallback, useEffect, useMemo, useRef } from "react";
import { askAct } from "./act.js";
import { actMutation } from "./act-mutations.js";
import { streamFrom } from "./act-stream.js";
import { QUERY_ROOT } from "./query-keys.js";
import { rendererPromise } from "./renderer-runtime.js";
import { appStateQuery, onDocumentWritten, useAppStateSlice } from "./use-app-state.js";

type LiveReadName = keyof AppHostReads;

type LiveReadId = string | number;

type LiveReadKey<Read extends LiveReadName> = readonly [Read, ...LiveReadId[]];

class LiveReadFailed extends Error {
  constructor(
    readonly read: LiveReadName,
    cause: FailureFacts | undefined,
  ) {
    super(`The host could not read ${read}.`, cause === undefined ? undefined : { cause });
    this.name = "LiveReadFailed";
  }
}

type InboxHolderKey = AgentInboxScope;

type LinkStandingKey = TasksLinkStandingParams;

const readHolder = Schema.decodeUnknownSync(agentInboxScopeSchema);

const readPoolRowsFollow = Schema.decodeUnknownSync(poolRowsFollowSchema);

function shownIn(meta: QueryMeta | undefined): number | undefined {
  const follow = meta?.follow;

  const shows =
    Predicate.hasProperty(follow, "shows") && Predicate.isNumber(follow.shows)
      ? follow.shows
      : Number.NaN;

  return shows >= POOL_ROWS_SHOWN.FEWEST
    ? Math.min(Math.ceil(shows), POOL_ROWS_SHOWN.MOST)
    : undefined;
}

type LiveFollow = (
  ids: readonly LiveReadId[],
  meta: QueryMeta | undefined,
) => Promise<AsyncIteratorObject<unknown, unknown, unknown>>;

export type CommentSubject = TasksCommentsFollow;

const readCommentSubject = Schema.decodeUnknownSync(tasksCommentsFollowSchema);

function repositoryPullRequestOf([
  workspaceId = "",
  repository = "",
  number,
]: readonly LiveReadId[]): RepositoryPullRequestParams {
  return {
    workspaceId: String(workspaceId),
    repository: String(repository),
    number: Number(number),
  };
}

function repositoryPullRequestPartFollow(part: PullRequestPart): LiveFollow {
  return (ids) =>
    askAct(ACT_KIND.PULL_REQUESTS_PART_FOLLOW, { part, ...repositoryPullRequestOf(ids) });
}

export type IntegrationServer = Pick<IntegrationProviderParams, "provider" | "connection">;

export function integrationServerOf(name: string): IntegrationServer | undefined {
  const provider = integrationConnectionOf(name)?.provider;

  if (provider === undefined) return undefined;

  return name === provider ? { provider } : { provider, connection: name };
}

export function repositoryScope(workspace: string): { readonly workspaceId?: string } {
  return workspace === EVERY_WORKSPACE ? {} : { workspaceId: workspace };
}

const readRepositoryPlace = Schema.decodeUnknownSync(repositoryPathsFollowSchema);

function repositoryPlaceIn(meta: QueryMeta | undefined): RepositoryReadPlace {
  return readRepositoryPlace(meta?.follow);
}

function repositoryFileOf(
  [, , ref = "", path = ""]: readonly LiveReadId[],
  meta: QueryMeta | undefined,
): RepositoryFileFollow {
  const file = { ...repositoryPlaceIn(meta), path: String(path) };

  return ref === AT_HEAD ? file : { ...file, ref: String(ref) };
}

function repositoryFolderOf(
  [, , path = ""]: readonly LiveReadId[],
  meta: QueryMeta | undefined,
): RepositoryFolderFollow {
  return { ...repositoryPlaceIn(meta), path: String(path) };
}

function automationsFollow(kind: AutomationFollow["kind"]): LiveFollow {
  return ([id = ""]) => askAct(ACT_KIND.AUTOMATIONS_FOLLOW, { kind, id: String(id) });
}

function integrationToolsFollow(name: string): ReturnType<LiveFollow> {
  const server = integrationServerOf(name);

  return server === undefined
    ? Promise.reject(new Error(`No integration server is named ${name}.`))
    : askAct(ACT_KIND.INTEGRATIONS_TOOLS_FOLLOW, server);
}

const LIVE_FOLLOWS: Readonly<Partial<Record<LiveReadName, LiveFollow>>> = {
  [LIVE_READ.MODELS]: () => askAct(ACT_KIND.AGENTS_MODELS_FOLLOW),
  [LIVE_READ.PROVIDER_KEYS]: () => askAct(ACT_KIND.PROVIDER_KEYS_FOLLOW),
  [LIVE_READ.GITHUB_TOKEN]: () => askAct(ACT_KIND.GITHUB_TOKEN_FOLLOW),
  [LIVE_READ.ALLOWED_COMMANDS]: () => askAct(ACT_KIND.ALLOWED_COMMANDS_FOLLOW),
  [LIVE_READ.DEVICE_PRESENCE]: () => askAct(ACT_KIND.HOSTS_PRESENCE_FOLLOW),
  [LIVE_READ.HOSTS]: () => askAct(ACT_KIND.HOSTS_FOLLOW),
  [LIVE_READ.MACHINES]: () => askAct(ACT_KIND.MACHINES_FOLLOW),
  [LIVE_READ.MACHINE_ASKS]: () => askAct(ACT_KIND.MACHINE_ASKS_FOLLOW),
  [LIVE_READ.VIEW_CHOICES]: () => askAct(ACT_KIND.VIEW_CHOICES_FOLLOW),
  [LIVE_READ.LATER]: () => askAct(ACT_KIND.LATER_FOLLOW),
  [LIVE_READ.COMPOSER_DRAFTS]: () => askAct(ACT_KIND.COMPOSER_DRAFTS_FOLLOW),
  [LIVE_READ.AGENT_ORIGINS]: ([agentId = ""]) =>
    askAct(ACT_KIND.AGENTS_ORIGIN_FOLLOW, { agentId: String(agentId) }),
  [LIVE_READ.AGENT_TURN_CHANGES]: ([agentId = "", messageId = ""]) =>
    askAct(ACT_KIND.AGENTS_TURN_CHANGES_FOLLOW, {
      agentId: String(agentId),
      messageId: String(messageId),
    }),
  [LIVE_READ.PERSON_MACHINES]: ([workspaceId = "", userId = ""]) =>
    askAct(ACT_KIND.WORKSPACE_PERSON_MACHINES_FOLLOW, {
      workspaceId: String(workspaceId),
      userId: String(userId),
    }),
  [LIVE_READ.PERSON_PAGE]: ([workspaceId = "", personId = ""]) =>
    askAct(ACT_KIND.TASKS_PERSON_PAGE_FOLLOW, {
      workspaceId: String(workspaceId),
      personId: String(personId),
    }),
  [LIVE_READ.TASK_PAGE]: ([workspaceId = ""]) =>
    askAct(ACT_KIND.TASKS_SETTLED_FOLLOW, { workspaceId: String(workspaceId) }),
  [LIVE_READ.WORKSPACE_BILLING]: ([workspaceId = ""]) =>
    askAct(ACT_KIND.WORKSPACE_BILLING_FOLLOW, { workspaceId: String(workspaceId) }),
  [LIVE_READ.WORKSPACE_BILLING_USAGE]: ([workspaceId = ""]) =>
    askAct(ACT_KIND.WORKSPACE_BILLING_USAGE_FOLLOW, { workspaceId: String(workspaceId) }),
  [LIVE_READ.COMPUTER_USE_STATUS]: ([userId = ""]) =>
    askAct(ACT_KIND.COMPUTER_USE_STATUS_FOLLOW, { userId: String(userId) }),
  [LIVE_READ.INSTALLED_SKILL_CONTENT]: ([workspaceId = "", skillId = ""]) =>
    askAct(ACT_KIND.INSTALLED_SKILL_CONTENT_FOLLOW, {
      workspaceId: String(workspaceId),
      skillId: String(skillId),
    }),
  [LIVE_READ.AGENT_FOLLOWERS]: ([workspaceId = "", agentId = ""]) =>
    askAct(ACT_KIND.AGENTS_FOLLOWERS_FOLLOW, {
      workspaceId: String(workspaceId),
      agentId: String(agentId),
    }),
  [LIVE_READ.INBOX_THREAD_OLDER]: ([workspaceId = "", itemId = ""]) =>
    askAct(ACT_KIND.AGENTS_INBOX_THREAD_OLDER_FOLLOW, {
      workspaceId: String(workspaceId),
      itemId: String(itemId),
    }),
  [LIVE_READ.HOLDER_INBOX]: ([kind, id]) =>
    askAct(ACT_KIND.AGENTS_INBOX_FOLLOW, readHolder({ kind, id })),
  [LIVE_READ.POOL_ROWS]: ([kind, index, value], meta) =>
    askAct(
      ACT_KIND.POOL_ROWS_FOLLOW,
      readPoolRowsFollow({ kind, index, value, shows: shownIn(meta) }),
    ),
  [LIVE_READ.POOL_THREAD]: ([agentId = "", root = ""]) =>
    askAct(ACT_KIND.POOL_THREAD_FOLLOW, { agentId: String(agentId), root: String(root) }),
  [LIVE_READ.POOL_TURNS]: ([agentId = "", call = OWN_TRANSCRIPT], meta) => {
    const shows = shownIn(meta);

    return askAct(ACT_KIND.POOL_TURNS_FOLLOW, {
      agentId: String(agentId),
      ...(call === OWN_TRANSCRIPT ? undefined : { call: String(call) }),
      ...(shows === undefined ? undefined : { shows }),
    });
  },
  [LIVE_READ.LINK_STANDINGS]: ([workspaceId = "", address = ""]) =>
    askAct(ACT_KIND.TASKS_LINK_STANDING_FOLLOW, {
      workspaceId: String(workspaceId),
      address: String(address),
    }),
  [LIVE_READ.PAGES]: ([owner, id = ""]) =>
    askAct(
      ACT_KIND.TASKS_PAGES_FOLLOW,
      owner === PAGE_OWNER.AGENT ? { agentId: String(id) } : { taskId: String(id) },
    ),
  [LIVE_READ.BROWSER_TABS]: ([kind, id = ""]) =>
    askAct(
      ACT_KIND.TASKS_BROWSER_TABS_FOLLOW,
      kind === BROWSER_TABS_PLACE.TASK ? { taskId: String(id) } : { agentId: String(id) },
    ),
  [LIVE_READ.HELD_TASK]: ([taskId = ""]) =>
    askAct(ACT_KIND.TASKS_HELD_FOLLOW, { taskId: String(taskId) }),
  [LIVE_READ.DESCRIPTION_COMMENTS]: (_ids, meta) =>
    askAct(ACT_KIND.TASKS_COMMENTS_FOLLOW, readCommentSubject(meta?.follow)),
  [LIVE_READ.PULL_REQUEST_PUBLISHED]: ([agentId = ""]) =>
    askAct(ACT_KIND.AGENTS_PULL_REQUEST_FOLLOW, { agentId: String(agentId) }),
  [LIVE_READ.REPOSITORY_PULL_REQUEST]: repositoryPullRequestPartFollow(
    PULL_REQUEST_PART.PULL_REQUEST,
  ),
  [LIVE_READ.REPOSITORY_PULL_REQUEST_CHECKS]: repositoryPullRequestPartFollow(
    PULL_REQUEST_PART.CHECKS,
  ),
  [LIVE_READ.REPOSITORY_PULL_REQUEST_CONVERSATION]: repositoryPullRequestPartFollow(
    PULL_REQUEST_PART.CONVERSATION,
  ),
  [LIVE_READ.REPOSITORY_PULL_REQUEST_PUBLISHED]: repositoryPullRequestPartFollow(
    PULL_REQUEST_PART.PUBLISHED,
  ),
  [LIVE_READ.REPOSITORY_PULL_REQUEST_VIEWED]: repositoryPullRequestPartFollow(
    PULL_REQUEST_PART.VIEWED,
  ),
  [LIVE_READ.REPOSITORY_PULL_REQUEST_CHANGES]: repositoryPullRequestPartFollow(
    PULL_REQUEST_PART.CHANGES,
  ),
  [LIVE_READ.REPOSITORY_REVIEW_OPTIONS]: repositoryPullRequestPartFollow(
    PULL_REQUEST_PART.REVIEW_OPTIONS,
  ),
  [LIVE_READ.REPOSITORY_PULL_REQUEST_CHAPTERS]: (ids) =>
    askAct(ACT_KIND.CHAPTERS_REPOSITORY_FOLLOW, repositoryPullRequestOf(ids)),
  [LIVE_READ.TRANSCRIPT]: ([agentId = "", callId]) =>
    askAct(
      ACT_KIND.AGENTS_TRANSCRIPT,
      transcriptOf(String(agentId), callId === undefined ? undefined : String(callId)),
    ),
  [LIVE_READ.HISTORY]: ([taskId = ""]) =>
    askAct(ACT_KIND.TASKS_HISTORY_FOLLOW, { taskId: String(taskId) }),
  [LIVE_READ.MANAGER_CHAT]: ([agentId = ""]) =>
    askAct(ACT_KIND.AGENTS_MANAGER_CHAT_FOLLOW, { agentId: String(agentId) }),
  [LIVE_READ.MANAGER_CHAT_THREAD]: ([agentId = "", root = ""]) =>
    askAct(ACT_KIND.AGENTS_MANAGER_CHAT_THREAD_FOLLOW, {
      agentId: String(agentId),
      root: String(root),
    }),
  [LIVE_READ.MANAGER_CHAT_PINS]: ([agentId = ""]) =>
    askAct(ACT_KIND.AGENTS_MANAGER_CHAT_PINS_FOLLOW, { agentId: String(agentId) }),
  [LIVE_READ.MANAGER_THREADS]: () => askAct(ACT_KIND.AGENTS_MANAGER_THREADS_FOLLOW),
  [LIVE_READ.INSTALLED_SKILLS]: ([workspaceId = ""]) =>
    askAct(ACT_KIND.INSTALLED_SKILLS_FOLLOW, { workspaceId: String(workspaceId) }),
  [LIVE_READ.INTEGRATIONS]: () => askAct(ACT_KIND.INTEGRATIONS_FOLLOW),
  [LIVE_READ.INTEGRATION_TOOLS]: ([name = ""]) => integrationToolsFollow(String(name)),
  [LIVE_READ.WORKSPACE_INTEGRATIONS]: ([workspaceId = ""]) =>
    askAct(ACT_KIND.WORKSPACE_INTEGRATIONS_FOLLOW, { workspaceId: String(workspaceId) }),
  [LIVE_READ.WORKSPACE_ENVIRONMENT]: ([workspaceId = ""]) =>
    askAct(ACT_KIND.WORKSPACE_ENVIRONMENT_FOLLOW, { workspaceId: String(workspaceId) }),
  [LIVE_READ.WORKSPACE_RULES]: ([workspaceId = ""]) =>
    askAct(ACT_KIND.WORKSPACE_RULES_FOLLOW, { workspaceId: String(workspaceId) }),
  [LIVE_READ.WORKSPACE_TOOLS]: ([agentId = ""]) =>
    askAct(ACT_KIND.AGENTS_WORKSPACE_TOOLS_FOLLOW, { agentId: String(agentId) }),
  [LIVE_READ.SHOWN_AGENTS]: ([agentId = ""]) =>
    askAct(ACT_KIND.AGENTS_SHOWN_FOLLOW, { agentId: String(agentId) }),
  [LIVE_READ.MCP_CLIENTS]: () => askAct(ACT_KIND.MCP_CLIENTS_FOLLOW),
  [LIVE_READ.MEMORIES]: ([workspaceId = "", holder = WORKSPACE_OWN_MEMORIES]) =>
    askAct(ACT_KIND.MEMORIES_FOLLOW, {
      workspaceId: String(workspaceId),
      ...(holder !== WORKSPACE_OWN_MEMORIES && { managerId: String(holder) }),
    }),
  [LIVE_READ.REPOSITORY_LISTS]: ([workspace = ""]) =>
    askAct(ACT_KIND.TASKS_REPOSITORIES_FOLLOW, repositoryScope(String(workspace))),
  [LIVE_READ.REPOSITORY_FILE]: (ids, meta) =>
    askAct(ACT_KIND.TASKS_FILE_FOLLOW, repositoryFileOf(ids, meta)),
  [LIVE_READ.REPOSITORY_FOLDER]: (ids, meta) =>
    askAct(ACT_KIND.TASKS_FOLDER_FOLLOW, repositoryFolderOf(ids, meta)),
  [LIVE_READ.REPOSITORY_PATHS]: (_ids, meta) =>
    askAct(ACT_KIND.TASKS_PATHS_FOLLOW, repositoryPlaceIn(meta)),
  [LIVE_READ.SLACK_CHANNELS]: ([workspaceId = ""]) =>
    askAct(ACT_KIND.WORKSPACE_SLACK_CHANNELS_FOLLOW, { workspaceId: String(workspaceId) }),
  [LIVE_READ.TOKEN_REPOSITORIES]: ([workspaceId = ""]) =>
    askAct(ACT_KIND.WORKSPACE_TOKEN_REPOSITORIES_FOLLOW, { workspaceId: String(workspaceId) }),
  [LIVE_READ.WORKSPACE_SANDBOX_SETUP]: ([workspaceId = ""]) =>
    askAct(ACT_KIND.WORKSPACE_SANDBOX_SETUP_FOLLOW, { workspaceId: String(workspaceId) }),
  [LIVE_READ.WORKSPACE_SANDBOX_SIZE]: ([workspaceId = ""]) =>
    askAct(ACT_KIND.WORKSPACE_SANDBOX_SIZE_FOLLOW, { workspaceId: String(workspaceId) }),
  [LIVE_READ.WORKSPACE_MEMBERS]: ([workspaceId = ""]) =>
    askAct(ACT_KIND.WORKSPACE_MEMBERS_FOLLOW, { workspaceId: String(workspaceId) }),
  [LIVE_READ.WORKSPACE_INVITATIONS]: ([workspaceId = ""]) =>
    askAct(ACT_KIND.WORKSPACE_INVITATIONS_FOLLOW, { workspaceId: String(workspaceId) }),
  [LIVE_READ.AUTOMATIONS]: automationsFollow(AUTOMATION_FOLLOW.WORKSPACE),
  [LIVE_READ.AUTOMATION_WORKSPACE_RUNS]: automationsFollow(AUTOMATION_FOLLOW.WORKSPACE_RUNS),
  [LIVE_READ.AUTOMATION_RUNS]: automationsFollow(AUTOMATION_FOLLOW.RUNS),
};

const LIVE_RETRIES: Readonly<
  Partial<
    Record<LiveReadName, (ids: readonly LiveReadId[], meta: QueryMeta | undefined) => Promise<void>>
  >
> = {
  [LIVE_READ.REPOSITORY_FILE]: (ids, meta) =>
    askAct(ACT_KIND.TASKS_FILE_RETRY, repositoryFileOf(ids, meta)),
  [LIVE_READ.REPOSITORY_FOLDER]: (ids, meta) =>
    askAct(ACT_KIND.TASKS_FOLDER_RETRY, repositoryFolderOf(ids, meta)),
  [LIVE_READ.REPOSITORY_PATHS]: (_ids, meta) =>
    askAct(ACT_KIND.TASKS_PATHS_RETRY, repositoryPlaceIn(meta)),
};

function repositoryPullRequestIds([
  workspaceId = "",
  repository = "",
  number = "",
]: readonly string[]): readonly LiveReadId[] {
  return [workspaceId, repository, Number(number)];
}

const LIVE_KEY_IDS: Readonly<
  Partial<Record<LiveReadName, (path: readonly string[]) => readonly LiveReadId[]>>
> = {
  [LIVE_READ.REPOSITORY_PULL_REQUEST]: repositoryPullRequestIds,
  [LIVE_READ.REPOSITORY_PULL_REQUEST_CHECKS]: repositoryPullRequestIds,
  [LIVE_READ.REPOSITORY_PULL_REQUEST_CONVERSATION]: repositoryPullRequestIds,
  [LIVE_READ.REPOSITORY_PULL_REQUEST_PUBLISHED]: repositoryPullRequestIds,
  [LIVE_READ.REPOSITORY_PULL_REQUEST_VIEWED]: repositoryPullRequestIds,
  [LIVE_READ.REPOSITORY_PULL_REQUEST_CHANGES]: repositoryPullRequestIds,
  [LIVE_READ.REPOSITORY_REVIEW_OPTIONS]: repositoryPullRequestIds,
  [LIVE_READ.REPOSITORY_PULL_REQUEST_CHAPTERS]: repositoryPullRequestIds,
};

function transcriptOf(agentId: string, callId: string | undefined): AgentTranscriptKey {
  const kind = TRANSCRIPT_KIND.AGENT;

  return callId === undefined || callId === OWN_TRANSCRIPT
    ? { kind, agentId }
    : { kind, agentId, callId };
}

const LIVE_QUERY_READS = [
  LIVE_READ.ACCOUNT_PREFERENCES,
  LIVE_READ.MODELS,
  LIVE_READ.PROVIDER_KEYS,
  LIVE_READ.GITHUB_TOKEN,
  LIVE_READ.ALLOWED_COMMANDS,
  LIVE_READ.DEVICE_PRESENCE,
  LIVE_READ.HOSTS,
  LIVE_READ.MACHINES,
  LIVE_READ.MACHINE_ASKS,
  LIVE_READ.VIEW_CHOICES,
  LIVE_READ.LATER,
  LIVE_READ.COMPOSER_DRAFTS,
  LIVE_READ.THIS_MAC_HOST,
  LIVE_READ.AGENT_ORIGINS,
  LIVE_READ.AGENT_TURN_CHANGES,
  LIVE_READ.AGENT_FOLLOWERS,
  LIVE_READ.PERSON_MACHINES,
  LIVE_READ.PERSON_PAGE,
  LIVE_READ.TASK_PAGE,
  LIVE_READ.WORKSPACE_BILLING,
  LIVE_READ.WORKSPACE_BILLING_USAGE,
  LIVE_READ.COMPUTER_USE_STATUS,
  LIVE_READ.INSTALLED_SKILL_CONTENT,
  LIVE_READ.INBOX_ITEMS,
  LIVE_READ.INBOX_OLDER,
  LIVE_READ.INBOX_FOUND,
  LIVE_READ.INBOX_THREAD_OLDER,
  LIVE_READ.HOLDER_INBOX,
  LIVE_READ.POOL_ROWS,
  LIVE_READ.POOL_THREAD,
  LIVE_READ.POOL_TURNS,
  LIVE_READ.LINK_STANDINGS,
  LIVE_READ.PAGES,
  LIVE_READ.BROWSER_TABS,
  LIVE_READ.HELD_TASK,
  LIVE_READ.DESCRIPTION_COMMENTS,
  LIVE_READ.PULL_REQUEST_PUBLISHED,
  LIVE_READ.REPOSITORY_PULL_REQUEST,
  LIVE_READ.REPOSITORY_PULL_REQUEST_CHECKS,
  LIVE_READ.REPOSITORY_PULL_REQUEST_CONVERSATION,
  LIVE_READ.REPOSITORY_PULL_REQUEST_PUBLISHED,
  LIVE_READ.REPOSITORY_PULL_REQUEST_VIEWED,
  LIVE_READ.REPOSITORY_PULL_REQUEST_CHANGES,
  LIVE_READ.REPOSITORY_REVIEW_OPTIONS,
  LIVE_READ.REPOSITORY_PULL_REQUEST_CHAPTERS,
  LIVE_READ.TRANSCRIPT,
  LIVE_READ.HISTORY,
  LIVE_READ.MANAGER_CHAT,
  LIVE_READ.MANAGER_CHAT_THREAD,
  LIVE_READ.MANAGER_CHAT_PINS,
  LIVE_READ.MANAGER_THREADS,
  LIVE_READ.INSTALLED_SKILLS,
  LIVE_READ.INTEGRATIONS,
  LIVE_READ.INTEGRATION_TOOLS,
  LIVE_READ.WORKSPACE_INTEGRATIONS,
  LIVE_READ.WORKSPACE_ENVIRONMENT,
  LIVE_READ.WORKSPACE_RULES,
  LIVE_READ.WORKSPACE_TOOLS,
  LIVE_READ.SHOWN_AGENTS,
  LIVE_READ.MCP_CLIENTS,
  LIVE_READ.MEMORIES,
  LIVE_READ.REPOSITORY_LISTS,
  LIVE_READ.REPOSITORY_FILE,
  LIVE_READ.REPOSITORY_FOLDER,
  LIVE_READ.REPOSITORY_PATHS,
  LIVE_READ.SLACK_CHANNELS,
  LIVE_READ.TOKEN_REPOSITORIES,
  LIVE_READ.WORKSPACE_SANDBOX_SETUP,
  LIVE_READ.WORKSPACE_SANDBOX_SIZE,
  LIVE_READ.WORKSPACE_MEMBERS,
  LIVE_READ.WORKSPACE_INVITATIONS,
  LIVE_READ.WORKSPACE_PHOTOS,
  LIVE_READ.AUTOMATIONS,
  LIVE_READ.AUTOMATION_WORKSPACE_RUNS,
  LIVE_READ.AUTOMATION_RUNS,
] as const satisfies readonly LiveReadName[];

const MOVED: ReadonlySet<string> = new Set<LiveReadName>(LIVE_QUERY_READS);

const DRAWN_ROWS = new WeakMap<Query, unknown>();

const KEPT_ACROSS_RESET: ReadonlySet<LiveReadName> = new Set([LIVE_READ.HELD_TASK]);

function depthOf(read: LiveReadName): number {
  const slice = HOST_READ_SLICE[read];

  if (slice.on === KEYS_ON.ROWS) return 0;

  return READ_KEY_DEPTH[slice.keys];
}

function idsOf(read: LiveReadName, path: readonly string[]): readonly LiveReadId[] {
  return LIVE_KEY_IDS[read]?.(path) ?? path;
}

function readsIn<Held>(
  held: Held,
  depth: number,
  ids: readonly string[] = [],
): readonly { readonly ids: readonly string[]; readonly held: unknown }[] {
  if (depth === 0) return held === undefined ? [] : [{ ids, held }];

  if (!Predicate.isObjectOrArray(held)) return [];

  return Object.entries(held).flatMap(([id, below]) => readsIn(below, depth - 1, [...ids, id]));
}

function isLiveReadId(id: unknown): id is LiveReadId {
  return Predicate.isString(id) || Predicate.isNumber(id);
}

function heldAt<Read extends LiveReadName>(
  document: AppStateSnapshot | undefined,
  read: Read,
  ids: readonly LiveReadId[],
): AppHostRead<AppHostReads[Read]> | undefined {
  let at: unknown = document?.[read];

  for (const segment of ids.map(String)) {
    at =
      Predicate.isObjectOrArray(at) &&
      Object.hasOwn(at, segment) &&
      Predicate.hasProperty(at, segment)
        ? at[segment]
        : undefined;
  }

  // SAFETY: what a read's slice holds at its whole path of ids is that read (`@repo/host`'s `HOST_READ_SLICE`).
  return at as AppHostRead<AppHostReads[Read]> | undefined;
}

function isAppState(query: Query): boolean {
  return query.queryKey[0] === QUERY_ROOT.APP_STATE;
}

function liveReadOf(
  queryKey: QueryKey,
): { readonly read: LiveReadName; readonly ids: readonly LiveReadId[] } | undefined {
  const [name, ...ids] = queryKey;

  if (!Predicate.isString(name) || !MOVED.has(name)) return undefined;
  // SAFETY: `MOVED` holds live read names alone.
  const read = name as LiveReadName;

  if (ids.length !== depthOf(read)) return undefined;

  if (!ids.every(isLiveReadId)) return undefined;

  return { read, ids };
}

function firstAnswer<Read extends LiveReadName>(
  client: QueryClient,
  read: Read,
  ids: readonly LiveReadId[],
): Effect.Effect<AppHostReads[Read], LiveReadFailed> {
  return Effect.callback<AppHostReads[Read], LiveReadFailed>((resume) => {
    let stop: (() => void) | undefined;
    let answered = false;

    const settle = (): void => {
      const held = heldAt(client.getQueryData(appStateQuery.queryKey), read, ids);

      if (answered || (held?.rows === undefined && held?.failed !== true)) return;
      answered = true;
      stop?.();
      resume(
        held.rows === undefined
          ? Effect.fail(new LiveReadFailed(read, held.cause))
          : Effect.succeed(held.rows),
      );
    };

    settle();

    if (answered) return;
    stop = onDocumentWritten(client, settle);

    return Effect.sync(() => stop());
  });
}

interface SharedRows<Rows> {
  readonly source: Rows;
  readonly rows: Rows;
}

function rowsKeptFrom<Rows>(query: Query | undefined, rows: Rows): Rows {
  const drawn = query === undefined ? undefined : DRAWN_ROWS.get(query);

  // SAFETY: the rows drawn for a live read's query are that read's rows.
  return drawn === undefined ? rows : shareAppState(drawn as Rows, rows);
}

function liveReadQuery<Read extends LiveReadName>(
  read: Read,
  ids: readonly LiveReadId[] | undefined,
  meta?: QueryMeta,
) {
  const queryKey: LiveReadKey<Read> = ids === undefined ? [read] : [read, ...ids];

  return queryOptions({
    queryKey,
    ...(meta !== undefined && { meta }),
    queryFn: ({ client, signal }) =>
      rendererPromise(firstAnswer(client, read, ids ?? []), signal).then(
        (answered) =>
          heldAt(client.getQueryData(appStateQuery.queryKey), read, ids ?? [])?.rows ?? answered,
      ),
    enabled: ids !== undefined,
    staleTime: Infinity,
    structuralSharing: shareAppState,
    retry: false,
    retryOnMount: false,
  });
}

type LiveReadQuery<Read extends LiveReadName> = ReturnType<typeof liveReadQuery<Read>>;

export function useHeld<Read extends LiveReadName>(
  query: LiveReadQuery<Read>,
): HeldRead<AppHostReads[Read]> {
  const client = useQueryClient();
  useQuery({ ...query, notifyOnChangeProps: [] });

  const key = hashKey(query.queryKey);
  const live = liveReadOf(query.queryKey);
  const keeps = live !== undefined && KEPT_ACROSS_RESET.has(live.read);
  const shared = useRef<SharedRows<AppHostReads[Read]> | undefined>(undefined);

  const select = useCallback(
    (document: AppStateSnapshot) => {
      if (live === undefined) return undefined;
      // SAFETY: a key this module's factory built for `Read` names that read.
      const held = heldAt(document, live.read as Read, live.ids);

      if (held?.rows === undefined || !keeps) return held;
      const last = shared.current;

      const rows =
        last !== undefined && last.source === held.rows
          ? last.rows
          : rowsKeptFrom(client.getQueryCache().get(key), held.rows);

      shared.current = { source: held.rows, rows };

      return rows === held.rows ? held : { ...held, rows };
    },
    [key, client],
  );

  const data = useAppStateSlice(select);
  const rows = data?.rows;

  useEffect(() => {
    const kept = client.getQueryCache().get(key);

    if (keeps && kept !== undefined && rows !== undefined) DRAWN_ROWS.set(kept, rows);
  }, [client, key, keeps, rows]);

  return useMemo(() => heldRead(data), [data]);
}

function servedAnswer<Read extends LiveReadName>(
  client: QueryClient,
  read: Read,
  ids: readonly LiveReadId[],
): Promise<AppHostReads[Read]> {
  return new Promise((resolve, reject) => {
    let stop: (() => void) | undefined;
    let answered = false;

    const settle = (): void => {
      const held = heldAt(client.getQueryData(appStateQuery.queryKey), read, ids);
      const failed = held?.failed === true;

      if (answered || held === undefined) return;

      const served = held.kept === true ? undefined : held.rows;

      if (served === undefined && !failed) return;
      answered = true;
      stop?.();

      if (served === undefined) reject(new LiveReadFailed(read, held.cause));
      else resolve(served);
    };

    settle();

    if (!answered) stop = onDocumentWritten(client, settle);
  });
}

export async function readHeld<Read extends LiveReadName>(
  client: QueryClient,
  query: LiveReadQuery<Read>,
): Promise<AppHostReads[Read]> {
  const observer = new QueryObserver(client, { ...query, notifyOnChangeProps: [] });
  const release = observer.subscribe(() => undefined);

  try {
    const live = liveReadOf(query.queryKey);

    const held =
      live === undefined
        ? undefined
        : heldAt(client.getQueryData(appStateQuery.queryKey), live.read, live.ids);

    const retry = live === undefined ? undefined : LIVE_RETRIES[live.read];

    if (
      live !== undefined &&
      held?.failed === true &&
      (held.rows === undefined || held.kept === true)
    ) {
      await retry?.(live.ids, query.meta);
    }

    const answer = await client.fetchQuery(query);

    if (live === undefined) return answer;

    // SAFETY: the read the query's key names is the query's own read.
    const read = live.read as Read;

    return heldAt(client.getQueryData(appStateQuery.queryKey), read, live.ids)?.kept === true
      ? await servedAnswer<Read>(client, read, live.ids)
      : answer;
  } finally {
    release();
  }
}

type FolderListed = AppHostReads[typeof LIVE_READ.REPOSITORY_FOLDER];

type FolderQuery = LiveReadQuery<typeof LIVE_READ.REPOSITORY_FOLDER>;

function folderNow(client: QueryClient, query: FolderQuery): FolderListed | undefined {
  const [, ...ids] = query.queryKey;

  return heldAt(client.getQueryData(appStateQuery.queryKey), LIVE_READ.REPOSITORY_FOLDER, ids)
    ?.rows;
}

export async function readFolderDrawn(
  client: QueryClient,
  query: FolderQuery,
): Promise<FolderListed> {
  const listed = folderNow(client, query);

  if (listed !== undefined) return listed;
  const [, ...ids] = query.queryKey;
  const document = client.getQueryData(appStateQuery.queryKey);

  if (heldAt(document, LIVE_READ.REPOSITORY_FOLDER, ids)?.failed === true) {
    return readHeld(client, query);
  }

  const answer = await client.fetchQuery(query);

  return folderNow(client, query) ?? answer;
}

export function followFolder(
  client: QueryClient,
  query: FolderQuery,
  onListed: (listed: FolderListed) => void,
): () => void {
  const observer = new QueryObserver(client, { ...query, notifyOnChangeProps: [] });
  const release = observer.subscribe(() => undefined);
  let told = folderNow(client, query);

  const stop = onDocumentWritten(client, () => {
    const listed = folderNow(client, query);

    if (listed === undefined || listed === told) return;
    told = listed;
    onListed(listed);
  });

  return () => {
    stop();
    release();
  };
}

function accountIds(accountId: string | undefined): readonly string[] | undefined {
  return accountId === undefined ? undefined : [accountId];
}

export const accountPreferencesQuery = (accountId: string | undefined) =>
  liveReadQuery(LIVE_READ.ACCOUNT_PREFERENCES, accountIds(accountId));

export const modelsQuery = (accountId: string | undefined) =>
  liveReadQuery(LIVE_READ.MODELS, accountIds(accountId));

export const providerKeysQuery = (accountId: string | undefined) =>
  liveReadQuery(LIVE_READ.PROVIDER_KEYS, accountIds(accountId));

export const githubTokenQuery = (accountId: string | undefined) =>
  liveReadQuery(LIVE_READ.GITHUB_TOKEN, accountIds(accountId));

export const allowedCommandsQuery = (accountId: string | undefined) =>
  liveReadQuery(LIVE_READ.ALLOWED_COMMANDS, accountIds(accountId));

export const hostsQuery = (accountId: string | undefined) =>
  liveReadQuery(LIVE_READ.HOSTS, accountIds(accountId));

export const machinesQuery = (accountId: string | undefined) =>
  liveReadQuery(LIVE_READ.MACHINES, accountIds(accountId));

export const machineAsksQuery = (accountId: string | undefined) =>
  liveReadQuery(LIVE_READ.MACHINE_ASKS, accountIds(accountId));

export const viewChoicesQuery = (accountId: string | undefined) =>
  liveReadQuery(LIVE_READ.VIEW_CHOICES, accountIds(accountId));

export const laterQuery = (accountId: string | undefined) =>
  liveReadQuery(LIVE_READ.LATER, accountIds(accountId));

export const composerDraftsQuery = (accountId: string | undefined) =>
  liveReadQuery(LIVE_READ.COMPOSER_DRAFTS, accountIds(accountId));

export const thisMacHostQuery = (accountId: string | undefined) =>
  liveReadQuery(LIVE_READ.THIS_MAC_HOST, accountIds(accountId));

export const agentOriginQuery = (agentId: string | undefined) =>
  liveReadQuery(LIVE_READ.AGENT_ORIGINS, agentId === undefined ? undefined : [agentId]);

export const agentTurnChangesQuery = (agentId: string | undefined, messageId: string | undefined) =>
  liveReadQuery(
    LIVE_READ.AGENT_TURN_CHANGES,
    agentId === undefined || messageId === undefined ? undefined : [agentId, messageId],
  );

export const agentFollowersQuery = (workspaceId: string | undefined, agentId: string | undefined) =>
  liveReadQuery(
    LIVE_READ.AGENT_FOLLOWERS,
    workspaceId === undefined || agentId === undefined ? undefined : [workspaceId, agentId],
  );

export const inboxThreadOlderQuery = (
  workspaceId: string | undefined,
  itemId: string | undefined,
) =>
  liveReadQuery(
    LIVE_READ.INBOX_THREAD_OLDER,
    workspaceId === undefined || itemId === undefined ? undefined : [workspaceId, itemId],
  );

export const personMachinesQuery = (workspaceId: string | undefined, userId: string | undefined) =>
  liveReadQuery(
    LIVE_READ.PERSON_MACHINES,
    workspaceId === undefined || userId === undefined ? undefined : [workspaceId, userId],
  );

export const personPageQuery = (workspaceId: string | undefined, personId: string | undefined) =>
  liveReadQuery(
    LIVE_READ.PERSON_PAGE,
    workspaceId === undefined || personId === undefined ? undefined : [workspaceId, personId],
  );

export const settledRunQuery = (workspaceId: string | undefined) =>
  liveReadQuery(LIVE_READ.TASK_PAGE, workspaceId === undefined ? undefined : [workspaceId]);

export const workspaceBillingQuery = (workspaceId: string | undefined) =>
  liveReadQuery(LIVE_READ.WORKSPACE_BILLING, workspaceId === undefined ? undefined : [workspaceId]);

export const workspaceBillingUsageQuery = (workspaceId: string | undefined) =>
  liveReadQuery(
    LIVE_READ.WORKSPACE_BILLING_USAGE,
    workspaceId === undefined ? undefined : [workspaceId],
  );

export const computerUseStatusQuery = (accountId: string | undefined) =>
  liveReadQuery(LIVE_READ.COMPUTER_USE_STATUS, accountIds(accountId));

export const installedSkillContentQuery = (
  workspaceId: string | undefined,
  skillId: string | undefined,
) =>
  liveReadQuery(
    LIVE_READ.INSTALLED_SKILL_CONTENT,
    workspaceId === undefined || skillId === undefined ? undefined : [workspaceId, skillId],
  );

export const inboxItemsQuery = () => liveReadQuery(LIVE_READ.INBOX_ITEMS, []);

export const inboxFoundQuery = (place: InboxSearchPlace | undefined) =>
  liveReadQuery(LIVE_READ.INBOX_FOUND, place === undefined ? undefined : [place]);

export const holderInboxQuery = (holder: InboxHolderKey | undefined) =>
  liveReadQuery(
    LIVE_READ.HOLDER_INBOX,
    holder === undefined ? undefined : [holder.kind, holder.id],
  );

export const poolRowsQuery = <Kind extends PoolKind>(
  kind: Kind,
  index: PoolKindIndex<Kind>,
  value: string | undefined,
  shows?: number,
) =>
  liveReadQuery(
    LIVE_READ.POOL_ROWS,
    value === undefined || value.length === 0 ? undefined : [kind, index, value],
    shows === undefined ? undefined : { follow: { shows } },
  );

export const poolThreadQuery = (agentId: string, root: string | undefined) =>
  liveReadQuery(LIVE_READ.POOL_THREAD, root === undefined ? undefined : [agentId, root]);

export const poolTurnsQuery = (transcript: AgentTranscriptKey | undefined) =>
  liveReadQuery(
    LIVE_READ.POOL_TURNS,
    transcript === undefined
      ? undefined
      : [transcript.agentId, transcript.callId ?? OWN_TRANSCRIPT],
  );

export const linkStandingQuery = (link: LinkStandingKey | undefined) =>
  liveReadQuery(
    LIVE_READ.LINK_STANDINGS,
    link === undefined ? undefined : [link.workspaceId, link.address],
  );

export const transcriptQuery = (transcript: AgentTranscriptKey | undefined) =>
  liveReadQuery(
    LIVE_READ.TRANSCRIPT,
    transcript === undefined
      ? undefined
      : [transcript.agentId, transcript.callId ?? OWN_TRANSCRIPT],
  );

export const historyQuery = (taskId: string | undefined) =>
  liveReadQuery(LIVE_READ.HISTORY, taskId === undefined ? undefined : [taskId]);

export const managerChatQuery = (agentId: string | undefined) =>
  liveReadQuery(LIVE_READ.MANAGER_CHAT, agentId === undefined ? undefined : [agentId]);

export const managerChatThreadQuery = (agentId: string, root: string | undefined) =>
  liveReadQuery(LIVE_READ.MANAGER_CHAT_THREAD, root === undefined ? undefined : [agentId, root]);

export const managerChatPinsQuery = (agentId: string | undefined) =>
  liveReadQuery(LIVE_READ.MANAGER_CHAT_PINS, oneId(agentId));

export const managerChatPinsRetryMutation = () =>
  actMutation(ACT_KIND.AGENTS_MANAGER_CHAT_PINS_RETRY);

export const pagesQuery = (place: PagePlace | undefined) =>
  liveReadQuery(
    LIVE_READ.PAGES,
    place === undefined
      ? undefined
      : "taskId" in place
        ? [PAGE_OWNER.TASK, place.taskId]
        : [PAGE_OWNER.AGENT, place.agentId],
  );

export const browserTabsQuery = (place: BrowserTabsPlace | undefined) =>
  liveReadQuery(
    LIVE_READ.BROWSER_TABS,
    place === undefined ? undefined : [browserTabsPlaceKind(place), browserTabsPlaceId(place)],
  );

export const heldTaskQuery = (taskId: string | undefined) =>
  liveReadQuery(LIVE_READ.HELD_TASK, taskId === undefined ? undefined : [taskId]);

function commentsFollowOf({ taskId, pageId, mediaId }: CommentSubject): CommentSubject {
  return {
    ...(taskId === undefined ? undefined : { taskId }),
    ...(pageId === undefined ? undefined : { pageId }),
    ...(mediaId === undefined ? undefined : { mediaId }),
  };
}

export const descriptionCommentsQuery = (subject: CommentSubject | undefined) =>
  liveReadQuery(
    LIVE_READ.DESCRIPTION_COMMENTS,
    subject === undefined
      ? undefined
      : subject.pageId !== undefined
        ? [COMMENT_SUBJECT.PAGE, subject.pageId]
        : subject.mediaId !== undefined
          ? [COMMENT_SUBJECT.MEDIA, subject.mediaId]
          : [COMMENT_SUBJECT.DESCRIPTION, subject.taskId ?? ""],
    subject === undefined ? undefined : { follow: commentsFollowOf(subject) },
  );

export const pullRequestPublishedQuery = (agentId: string | undefined) =>
  liveReadQuery(LIVE_READ.PULL_REQUEST_PUBLISHED, agentId === undefined ? undefined : [agentId]);

function repositoryPullRequestKeyIds(
  key: RepositoryPullRequestParams | undefined,
): readonly LiveReadId[] | undefined {
  return key === undefined ? undefined : [key.workspaceId, key.repository, key.number];
}

export const repositoryPullRequestQuery = (key: RepositoryPullRequestParams | undefined) =>
  liveReadQuery(LIVE_READ.REPOSITORY_PULL_REQUEST, repositoryPullRequestKeyIds(key));

export const repositoryPullRequestChecksQuery = (key: RepositoryPullRequestParams | undefined) =>
  liveReadQuery(LIVE_READ.REPOSITORY_PULL_REQUEST_CHECKS, repositoryPullRequestKeyIds(key));

export const repositoryPullRequestConversationQuery = (
  key: RepositoryPullRequestParams | undefined,
) =>
  liveReadQuery(LIVE_READ.REPOSITORY_PULL_REQUEST_CONVERSATION, repositoryPullRequestKeyIds(key));

export const repositoryPullRequestPublishedQuery = (key: RepositoryPullRequestParams | undefined) =>
  liveReadQuery(LIVE_READ.REPOSITORY_PULL_REQUEST_PUBLISHED, repositoryPullRequestKeyIds(key));

export const repositoryPullRequestViewedQuery = (key: RepositoryPullRequestParams | undefined) =>
  liveReadQuery(LIVE_READ.REPOSITORY_PULL_REQUEST_VIEWED, repositoryPullRequestKeyIds(key));

export const repositoryPullRequestChangesQuery = (key: RepositoryPullRequestParams | undefined) =>
  liveReadQuery(LIVE_READ.REPOSITORY_PULL_REQUEST_CHANGES, repositoryPullRequestKeyIds(key));

export const repositoryReviewOptionsQuery = (key: RepositoryPullRequestParams | undefined) =>
  liveReadQuery(LIVE_READ.REPOSITORY_REVIEW_OPTIONS, repositoryPullRequestKeyIds(key));

export const repositoryPullRequestChaptersQuery = (key: RepositoryPullRequestParams | undefined) =>
  liveReadQuery(LIVE_READ.REPOSITORY_PULL_REQUEST_CHAPTERS, repositoryPullRequestKeyIds(key));

function oneId(id: string | undefined): readonly string[] | undefined {
  return id === undefined ? undefined : [id];
}

export const installedSkillsQuery = (workspaceId: string | undefined) =>
  liveReadQuery(LIVE_READ.INSTALLED_SKILLS, oneId(workspaceId));

export const integrationsQuery = (accountId: string | undefined) =>
  liveReadQuery(LIVE_READ.INTEGRATIONS, accountIds(accountId));

export const integrationToolsQuery = (name: string | undefined) =>
  liveReadQuery(LIVE_READ.INTEGRATION_TOOLS, oneId(name));

export const workspaceIntegrationsQuery = (workspaceId: string | undefined) =>
  liveReadQuery(LIVE_READ.WORKSPACE_INTEGRATIONS, oneId(workspaceId));

export const workspaceEnvironmentQuery = (workspaceId: string | undefined) =>
  liveReadQuery(LIVE_READ.WORKSPACE_ENVIRONMENT, oneId(workspaceId));

export const workspaceRulesQuery = (workspaceId: string | undefined) =>
  liveReadQuery(LIVE_READ.WORKSPACE_RULES, oneId(workspaceId));

export const workspaceToolsQuery = (agentId: string | undefined) =>
  liveReadQuery(LIVE_READ.WORKSPACE_TOOLS, oneId(agentId));

export const managerThreadsQuery = (accountId: string | undefined) =>
  liveReadQuery(LIVE_READ.MANAGER_THREADS, accountIds(accountId));

export const mcpClientsQuery = (accountId: string | undefined) =>
  liveReadQuery(LIVE_READ.MCP_CLIENTS, accountIds(accountId));

export const memoriesQuery = (workspaceId: string | undefined, managerId: string | undefined) =>
  liveReadQuery(
    LIVE_READ.MEMORIES,
    workspaceId === undefined ? undefined : [workspaceId, memoriesHolder(managerId)],
  );

export const repositoryListsQuery = (workspace: string | undefined) =>
  liveReadQuery(LIVE_READ.REPOSITORY_LISTS, oneId(workspace));

export function repositoryReadPlace(
  place:
    | { readonly taskId: string }
    | { readonly workspaceId: string; readonly repository: string },
  repository: string | null,
): RepositoryReadPlace {
  if (!("taskId" in place)) return { workspaceId: place.workspaceId, repository: place.repository };

  return repository === null ? { taskId: place.taskId } : { taskId: place.taskId, repository };
}

export const repositoryFileQuery = (
  place: RepositoryReadPlace | undefined,
  path: string,
  ref: string | undefined,
) =>
  liveReadQuery(
    LIVE_READ.REPOSITORY_FILE,
    place === undefined ? undefined : [...repositoryPlaceIds(place), ref ?? AT_HEAD, path],
    { follow: place },
  );

export const repositoryFolderQuery = (place: RepositoryReadPlace | undefined, path: string) =>
  liveReadQuery(
    LIVE_READ.REPOSITORY_FOLDER,
    place === undefined ? undefined : [...repositoryPlaceIds(place), path],
    { follow: place },
  );

export const repositoryPathsQuery = (place: RepositoryReadPlace | undefined) =>
  liveReadQuery(
    LIVE_READ.REPOSITORY_PATHS,
    place === undefined ? undefined : repositoryPlaceIds(place),
    { follow: place },
  );

export const shownAgentQuery = (agentId: string | undefined) =>
  liveReadQuery(LIVE_READ.SHOWN_AGENTS, oneId(agentId));

export const slackChannelsQuery = (workspaceId: string | undefined) =>
  liveReadQuery(LIVE_READ.SLACK_CHANNELS, oneId(workspaceId));

export const tokenRepositoriesQuery = (workspaceId: string | undefined) =>
  liveReadQuery(LIVE_READ.TOKEN_REPOSITORIES, oneId(workspaceId));

export const sandboxSetupHeldQuery = (workspaceId: string | undefined) =>
  liveReadQuery(LIVE_READ.WORKSPACE_SANDBOX_SETUP, oneId(workspaceId));

export const sandboxSizeHeldQuery = (workspaceId: string | undefined) =>
  liveReadQuery(LIVE_READ.WORKSPACE_SANDBOX_SIZE, oneId(workspaceId));

export const workspaceMembersQuery = (workspaceId: string | undefined) =>
  liveReadQuery(LIVE_READ.WORKSPACE_MEMBERS, oneId(workspaceId));

export const workspaceInvitationsQuery = (workspaceId: string | undefined) =>
  liveReadQuery(LIVE_READ.WORKSPACE_INVITATIONS, oneId(workspaceId));

export const workspacePhotoQuery = (workspaceId: string | undefined) =>
  liveReadQuery(LIVE_READ.WORKSPACE_PHOTOS, oneId(workspaceId));

export const automationsQuery = (workspaceId: string | undefined) =>
  liveReadQuery(LIVE_READ.AUTOMATIONS, oneId(workspaceId));

export const automationWorkspaceRunsQuery = (workspaceId: string | undefined) =>
  liveReadQuery(LIVE_READ.AUTOMATION_WORKSPACE_RUNS, oneId(workspaceId));

export const automationRunsQuery = (automationId: string | undefined) =>
  liveReadQuery(LIVE_READ.AUTOMATION_RUNS, oneId(automationId));

export const accountPreferencesRetryMutation = () => actMutation(ACT_KIND.AGENTS_PREFERENCES_RETRY);

export const modelsRetryMutation = () => actMutation(ACT_KIND.AGENTS_MODELS_RETRY);

export const providerKeysRetryMutation = () => actMutation(ACT_KIND.PROVIDER_KEYS_RETRY);

export const githubTokenRetryMutation = () => actMutation(ACT_KIND.GITHUB_TOKEN_RETRY);

export const allowedCommandsRetryMutation = () => actMutation(ACT_KIND.ALLOWED_COMMANDS_RETRY);

export const hostsRetryMutation = () => actMutation(ACT_KIND.HOSTS_RETRY);

export const machinesRetryMutation = () => actMutation(ACT_KIND.MACHINES_RETRY);

export const agentFollowersRetryMutation = () => actMutation(ACT_KIND.AGENTS_FOLLOWERS_RETRY);

export const agentTurnChangesRetryMutation = () => actMutation(ACT_KIND.AGENTS_TURN_CHANGES_RETRY);

export const shownAgentRetryMutation = () => actMutation(ACT_KIND.AGENTS_SHOWN_RETRY);

export const slackChannelsRetryMutation = () =>
  actMutation(ACT_KIND.WORKSPACE_SLACK_CHANNELS_RETRY);

export const personMachinesRetryMutation = () =>
  actMutation(ACT_KIND.WORKSPACE_PERSON_MACHINES_RETRY);

export const workspaceBillingRetryMutation = () => actMutation(ACT_KIND.WORKSPACE_BILLING_RETRY);

export const workspaceBillingUsageRetryMutation = () =>
  actMutation(ACT_KIND.WORKSPACE_BILLING_USAGE_RETRY);

export const computerUseStatusRetryMutation = () => actMutation(ACT_KIND.COMPUTER_USE_STATUS_RETRY);

export const installedSkillContentRetryMutation = () =>
  actMutation(ACT_KIND.INSTALLED_SKILL_CONTENT_RETRY);

export const inboxItemsRetryMutation = () => actMutation(ACT_KIND.AGENTS_INBOX_ITEMS_RETRY);

export const holderInboxRetryMutation = () => actMutation(ACT_KIND.AGENTS_INBOX_RETRY);

export const descriptionCommentsRetryMutation = () => actMutation(ACT_KIND.TASKS_COMMENTS_RETRY);

export const heldTaskRetryMutation = () => actMutation(ACT_KIND.TASKS_HELD_RETRY);

export const repositoryPullRequestPartRetryMutation = () =>
  actMutation(ACT_KIND.PULL_REQUESTS_PART_RETRY);

export const repositoryPullRequestChaptersRetryMutation = () =>
  actMutation(ACT_KIND.CHAPTERS_REPOSITORY_RETRY);

export const transcriptRetryMutation = () => actMutation(ACT_KIND.AGENTS_TRANSCRIPT_RETRY);

export const historyRetryMutation = () => actMutation(ACT_KIND.TASKS_HISTORY_RETRY);

export const managerChatRetryMutation = () => actMutation(ACT_KIND.AGENTS_MANAGER_CHAT_RETRY);

export const poolRowsRetryMutation = () => actMutation(ACT_KIND.POOL_ROWS_RETRY);

export const poolThreadRetryMutation = () => actMutation(ACT_KIND.POOL_THREAD_RETRY);

export const poolTurnsRetryMutation = () => actMutation(ACT_KIND.POOL_TURNS_RETRY);

export const managerChatThreadRetryMutation = () =>
  actMutation(ACT_KIND.AGENTS_MANAGER_CHAT_THREAD_RETRY);

export const installedSkillsRetryMutation = () => actMutation(ACT_KIND.INSTALLED_SKILLS_RETRY);

export const integrationsRetryMutation = () => actMutation(ACT_KIND.INTEGRATIONS_RETRY);

export const integrationToolsRetryMutation = () => actMutation(ACT_KIND.INTEGRATIONS_TOOLS_RETRY);

export const workspaceIntegrationsRetryMutation = () =>
  actMutation(ACT_KIND.WORKSPACE_INTEGRATIONS_RETRY);

export const workspaceEnvironmentRetryMutation = () =>
  actMutation(ACT_KIND.WORKSPACE_ENVIRONMENT_RETRY);

export const workspaceRulesRetryMutation = () => actMutation(ACT_KIND.WORKSPACE_RULES_RETRY);

export const mcpClientsRetryMutation = () => actMutation(ACT_KIND.MCP_CLIENTS_RETRY);

export const memoriesRetryMutation = () => actMutation(ACT_KIND.MEMORIES_RETRY);

export const repositoryListsRetryMutation = () => actMutation(ACT_KIND.TASKS_REPOSITORIES_RETRY);

export const tokenRepositoriesRetryMutation = () =>
  actMutation(ACT_KIND.WORKSPACE_TOKEN_REPOSITORIES_RETRY);

export const sandboxSetupRetryMutation = () => actMutation(ACT_KIND.WORKSPACE_SANDBOX_SETUP_RETRY);

export const sandboxSizeRetryMutation = () => actMutation(ACT_KIND.WORKSPACE_SANDBOX_SIZE_RETRY);

export const workspaceMembersRetryMutation = () => actMutation(ACT_KIND.WORKSPACE_MEMBERS_RETRY);

export const workspaceInvitationsRetryMutation = () =>
  actMutation(ACT_KIND.WORKSPACE_INVITATIONS_RETRY);

export const repositoryFileRetryMutation = () => actMutation(ACT_KIND.TASKS_FILE_RETRY);

export const repositoryPathsRetryMutation = () => actMutation(ACT_KIND.TASKS_PATHS_RETRY);

export const automationsRetryMutation = () => actMutation(ACT_KIND.AUTOMATIONS_RETRY);

function writeLiveReads(client: QueryClient): void {
  const document = client.getQueryData(appStateQuery.queryKey);

  if (document === undefined) return;

  for (const read of LIVE_QUERY_READS) {
    for (const { ids, held } of readsIn(document[read], depthOf(read))) {
      // SAFETY: what a read's slice holds at its whole path of ids is that read (`@repo/host`'s `HOST_READ_SLICE`).
      const rows = (held as AppHostRead<AppHostReads[typeof read]>).rows;
      const queryKey = [read, ...idsOf(read, ids)];

      if (rows !== undefined && rows !== client.getQueryData(queryKey)) {
        client.getQueryCache().build(client, { queryKey, structuralSharing: shareAppState });
        client.setQueryData(queryKey, rows);
      }
    }
  }

  for (const query of client.getQueryCache().getAll()) {
    const live = liveReadOf(query.queryKey);

    if (live === undefined) continue;
    const held = heldAt(document, live.read, live.ids);
    const cleared = query.state.status === "success" && held?.rows === undefined;
    const recovered = query.state.status === "error" && held?.failed !== true;

    if (cleared || recovered) {
      void client.resetQueries({ queryKey: query.queryKey, exact: true });
    }
  }
}

function useLiveReadSubscription(): void {
  const client = useQueryClient();
  useEffect(() => {
    const cache = client.getQueryCache();
    const follows = new Map<Query, () => void>();

    const letGo = (query: Query): void => {
      follows.get(query)?.();
      follows.delete(query);
    };

    const hold = (query: Query): void => {
      const live = liveReadOf(query.queryKey);
      const follow = live === undefined ? undefined : LIVE_FOLLOWS[live.read];

      if (live === undefined || follow === undefined) return;
      const followed = follows.has(query);

      if (query.isActive() && !followed) {
        follows.set(
          query,
          streamFrom(
            () => follow(live.ids, query.meta),
            () => undefined,
          ),
        );
      }

      if (!query.isActive() && followed) letGo(query);
    };

    const unsubscribe = cache.subscribe((event) => {
      if (isAppState(event.query)) {
        if (event.type === "updated") writeLiveReads(client);

        return;
      }

      if (event.type === "removed") letGo(event.query);

      if (
        event.type === "observerAdded" ||
        event.type === "observerRemoved" ||
        event.type === "observerOptionsUpdated"
      ) {
        hold(event.query);
      }
    });

    writeLiveReads(client);

    for (const query of cache.getAll()) hold(query);

    return () => {
      unsubscribe();

      for (const release of follows.values()) release();
    };
  }, [client]);
}

export function LiveReadSubscription(): null {
  useLiveReadSubscription();

  return null;
}
