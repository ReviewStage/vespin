/**
 * live-reads.ts -- the live reads the host holds for the panel, each a TanStack Query query: its `queryOptions` factory, its Try again, and the one subscription that keeps every one current and followed.
 *
 * The host follows each read for as long as the panel holds it
 * (`@repo/host`'s `live-collection.ts`) and lays its rows in the app-state
 * document, in the slice named for the read (`LIVE_READ`), at the read's
 * path of ids. Each read here is a query over that slice:
 *
 * - **Its key** is the read's `LIVE_READ` name and then the ids its slice is
 *   keyed by, each an element of its own and in the slice's order
 *   (`[LIVE_READ.MODELS, accountId]`), as `query-keys.ts` asks; the ids are
 *   the read's path in its slice. An id is a string, or a number where the
 *   read names one by number, as a pull request's
 *   (`[LIVE_READ.REPOSITORY_PULL_REQUEST, workspaceId, repository, 42]`); its slice holds it at the id's string, so a read keyed
 *   by a number declares the ids its path stands for (`LIVE_KEY_IDS`), and
 *   a read keyed by strings alone declares nothing. A factory handed no ids, as a surface
 *   that draws nothing names none, answers the read's name alone, disabled
 *   (`enabled: false`), as the docs' Dependent Queries guide has it.
 * - **Its data** is the read's rows. Its `queryFn` answers the rows the
 *   document holds at the read's path, waiting for the first push that lays
 *   some where it holds none yet, and every push writes the rows of every
 *   read the document holds into that read's query with `setQueryData`
 *   (`useLiveReadSubscription`), as the docs' guide to data pushed over a
 *   socket does, so a surface mounted after they landed draws them in its
 *   first frame. It is laid over what the query holds by the document's own
 *   structural sharing (`shareAppState`), so the query holds the document's
 *   rows themselves and a push that left the read alone passes it by
 *   identity. The query is never stale (`staleTime: Infinity`) and
 *   never read again, not even a failed one as another reader mounts
 *   (`retryOnMount: false`). A read the host could not answer before it ever had
 *   is the query's error (`LiveReadFailed`); one that holds rows keeps them
 *   whatever it says after, and one whose rows the document drops, as a
 *   sign-out drops them, is reset to pending (`resetQueries`).
 * - **Its follow**, the `*_FOLLOW` act a read the panel holds is followed by,
 *   stays open on the act port exactly while the query is active (the
 *   query's own `isActive()`: it has an observer that is not disabled), one
 *   stream however many surfaces observe it. The subscription hears that
 *   from the query cache's `observerAdded`, `observerRemoved`, and
 *   `observerOptionsUpdated` events (`QueryCache.subscribe`), so a surface
 *   reads a live read with `useHeld(factory(ids))`, which draws it from the
 *   document as kept, live, or never read, and nothing beside it. A
 *   read the host holds for the session takes no follow (`LIVE_FOLLOWS`). A
 *   read whose follow needs more than its key's ids carries it on the
 *   query's `meta`, the docs' place for what a query carries beside its key,
 *   which its follow decodes (a page's comments name their task there).
 * - **Its Try again** is `useMutation` over the read's `*_RETRY` act, one
 *   `mutationOptions` factory per read beside its query's. The host lays the
 *   read unread as it asks again, and the subscription resets a failed
 *   query whose read stands failed no more (`resetQueries`), so it draws
 *   pending until the next answer lands.
 * - **Several keys of one read** are `useQueries` over the factory; a read
 *   drawn without holding it is `useQuery` with `enabled: false`, which
 *   holds nothing, or `getQueryData` in a callback.
 *
 * A read added here is its factory, its Try again, and its follow below,
 * and nothing else. This module is the only one that opens a follow
 * (`vespin/no-follow-outside-host-read`).
 */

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
import { useCallback, useEffect, useMemo } from "react";
import { askAct } from "./act.js";
import { actMutation } from "./act-mutations.js";
import { streamFrom } from "./act-stream.js";
import { QUERY_ROOT } from "./query-keys.js";
import { rendererPromise } from "./renderer-runtime.js";
import { appStateQuery, onDocumentWritten } from "./use-app-state.js";

/** A live read, by its name. */
type LiveReadName = keyof AppHostReads;

/** One id of a live read's key: a string, or a number where the read names one by number. */
type LiveReadId = string | number;

/** A live read's query key: its name, then its ids in its slice's order; its name alone where a surface names no ids. */
type LiveReadKey<Read extends LiveReadName> = readonly [Read, ...LiveReadId[]];

/**
 * The read a live read's query stands for: the host could not answer it
 * before it ever had. Note that what failed beneath it, where the host said,
 * is its `cause`, which a shown failure's report reads down (`@repo/features/shown-failure`),
 * so a read that got no answer is reported as the network's failure rather than the app's.
 */
class LiveReadFailed extends Error {
  constructor(
    readonly read: LiveReadName,
    cause: FailureFacts | undefined,
  ) {
    super(`The host could not read ${read}.`, cause === undefined ? undefined : { cause });
    this.name = "LiveReadFailed";
  }
}

/** The holder whose own inbox a surface reads: a plan, or an agent, by its id. */
type InboxHolderKey = AgentInboxScope;

/** The link whose standing a chip reads: the workspace it is read through, and the link's own address. */
type LinkStandingKey = TasksLinkStandingParams;

/** The holder a holder inbox's ids name, as its follow takes it; its key is built from one (`holderInboxQuery`), so it always reads. */
const readHolder = Schema.decodeUnknownSync(agentInboxScopeSchema);

/** A follow, a stream on the act port that carries nothing and that the host keeps the read followed for, by the read's ids and what its query carries on `meta`. */
type LiveFollow = (
  ids: readonly LiveReadId[],
  meta: QueryMeta | undefined,
) => Promise<AsyncIteratorObject<unknown, unknown, unknown>>;

/** Whose comments a surface reads: a task's plan's own, or one of its pages', by the task and the page. */
export type CommentSubject = TasksCommentsFollow;

/** The comments a follow holds, as its query carries them on `meta`; its factory puts one there (`descriptionCommentsQuery`), so it always reads. */
const readCommentSubject = Schema.decodeUnknownSync(tasksCommentsFollowSchema);

/** The pull request a key of a read by its repository names: the workspace, the repository, and the number. */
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

/** The follow of one part of a pull request named by its repository and number, by the part. */
function repositoryPullRequestPartFollow(part: PullRequestPart): LiveFollow {
  return (ids) =>
    askAct(ACT_KIND.PULL_REQUESTS_PART_FOLLOW, { part, ...repositoryPullRequestOf(ids) });
}

/** The integration server whose tools a surface reads: its provider, and its account where the server is not the provider's own. */
export type IntegrationServer = Pick<IntegrationProviderParams, "provider" | "connection">;

/** The server a connection's name stands for, as its tools read is held and tried again; none for a name this build cannot read. */
export function integrationServerOf(name: string): IntegrationServer | undefined {
  const provider = integrationConnectionOf(name)?.provider;

  if (provider === undefined) return undefined;

  return name === provider ? { provider } : { provider, connection: name };
}

/** A repository list's scope as its acts name it: its workspace, or nothing for every one (`EVERY_WORKSPACE`). */
export function repositoryScope(workspace: string): { readonly workspaceId?: string } {
  return workspace === EVERY_WORKSPACE ? {} : { workspaceId: workspace };
}

/** Where a read of a repository's files is read, as its query carries it on `meta`; its factory puts one there (`repositoryFileQuery`), so it always reads. */
const readRepositoryPlace = Schema.decodeUnknownSync(repositoryPathsFollowSchema);

/** The place a query of a repository's files carries on `meta`, which its key's first two levels stand for (`repositoryPlaceIds`). */
function repositoryPlaceIn(meta: QueryMeta | undefined): RepositoryReadPlace {
  return readRepositoryPlace(meta?.follow);
}

/** The file a key of a repository's file names, as its follow and its Try again take it: its place, its path, and its commit, none for the head (`AT_HEAD`). */
function repositoryFileOf(
  [, , ref = "", path = ""]: readonly LiveReadId[],
  meta: QueryMeta | undefined,
): RepositoryFileFollow {
  const file = { ...repositoryPlaceIn(meta), path: String(path) };

  return ref === AT_HEAD ? file : { ...file, ref: String(ref) };
}

/** The folder a key of a repository's folder names, as its follow and its Try again take it: its place and its path. */
function repositoryFolderOf(
  [, , path = ""]: readonly LiveReadId[],
  meta: QueryMeta | undefined,
): RepositoryFolderFollow {
  return { ...repositoryPlaceIn(meta), path: String(path) };
}

/** The follow of one automations list or history, by what it holds and its id. */
function automationsFollow(kind: AutomationFollow["kind"]): LiveFollow {
  return ([id = ""]) => askAct(ACT_KIND.AUTOMATIONS_FOLLOW, { kind, id: String(id) });
}

/** The follow of an integration server's tools, by its connection's name; none for a name this build cannot read, which the host holds no read under. */
function integrationToolsFollow(name: string): ReturnType<LiveFollow> {
  const server = integrationServerOf(name);

  return server === undefined
    ? Promise.reject(new Error(`No integration server is named ${name}.`))
    : askAct(ACT_KIND.INTEGRATIONS_TOOLS_FOLLOW, server);
}

/**
 * The follow of each live read moved here that the panel holds, by the ids
 * its key names, as many as its slice is keyed by (`liveReadOf`). Note that
 * the host holds the account reads of whoever is signed in, so none of their
 * follows names the account its key does; the account preferences, This
 * Mac's host, and the workspaces' photos the host holds for the session, so
 * they take none.
 */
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
  [LIVE_READ.LINK_STANDINGS]: ([workspaceId = "", address = ""]) =>
    askAct(ACT_KIND.TASKS_LINK_STANDING_FOLLOW, {
      workspaceId: String(workspaceId),
      address: String(address),
    }),
  [LIVE_READ.PAGES]: ([owner, id = ""]) =>
    askAct(
      ACT_KIND.TASKS_PAGES_FOLLOW,
      owner === PAGE_OWNER.MANAGER ? { managerId: String(id) } : { taskId: String(id) },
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
  [LIVE_READ.MANAGER_THREADS]: () => askAct(ACT_KIND.AGENTS_MANAGER_THREADS_FOLLOW),
  [LIVE_READ.INSTALLED_SKILLS]: ([workspaceId = ""]) =>
    askAct(ACT_KIND.INSTALLED_SKILLS_FOLLOW, { workspaceId: String(workspaceId) }),
  [LIVE_READ.INTEGRATIONS]: () => askAct(ACT_KIND.INTEGRATIONS_FOLLOW),
  [LIVE_READ.INTEGRATION_TOOLS]: ([name = ""]) => integrationToolsFollow(String(name)),
  [LIVE_READ.WORKSPACE_INTEGRATIONS]: ([workspaceId = ""]) =>
    askAct(ACT_KIND.WORKSPACE_INTEGRATIONS_FOLLOW, { workspaceId: String(workspaceId) }),
  [LIVE_READ.WORKSPACE_ENVIRONMENT]: ([workspaceId = ""]) =>
    askAct(ACT_KIND.WORKSPACE_ENVIRONMENT_FOLLOW, { workspaceId: String(workspaceId) }),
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

/**
 * The Try again of each live read a callback reads (`readHeld`), by the ids
 * its key names and what its query carries on `meta`, as its follow takes
 * them; a surface that draws a read asks its Try again through its mutation
 * instead.
 */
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

/** A pull request's ids by its repository from its path: the workspace, the repository, then the number. */
function repositoryPullRequestIds([
  workspaceId = "",
  repository = "",
  number = "",
]: readonly string[]): readonly LiveReadId[] {
  return [workspaceId, repository, Number(number)];
}

/**
 * The ids each live read keyed by a number stands for, from its path in its
 * slice, whose every segment is a string; a read keyed by strings alone
 * declares none, its path being its ids.
 */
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

/** The transcript a transcript's ids name: the agent's own, or its worker's by the call that started it. */
function transcriptOf(agentId: string, callId: string | undefined): AgentTranscriptKey {
  const kind = TRANSCRIPT_KIND.AGENT;

  return callId === undefined || callId === OWN_TRANSCRIPT
    ? { kind, agentId }
    : { kind, agentId, callId };
}

/** Every live read, by its name. */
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
  LIVE_READ.THIS_MAC_HOST,
  LIVE_READ.AGENT_ORIGINS,
  LIVE_READ.AGENT_TURN_CHANGES,
  LIVE_READ.AGENT_FOLLOWERS,
  LIVE_READ.PERSON_MACHINES,
  LIVE_READ.PERSON_PAGE,
  LIVE_READ.WORKSPACE_BILLING,
  LIVE_READ.WORKSPACE_BILLING_USAGE,
  LIVE_READ.COMPUTER_USE_STATUS,
  LIVE_READ.INSTALLED_SKILL_CONTENT,
  LIVE_READ.INBOX_ITEMS,
  LIVE_READ.INBOX_OLDER,
  LIVE_READ.INBOX_FOUND,
  LIVE_READ.INBOX_THREAD_OLDER,
  LIVE_READ.HOLDER_INBOX,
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
  LIVE_READ.MANAGER_THREADS,
  LIVE_READ.INSTALLED_SKILLS,
  LIVE_READ.INTEGRATIONS,
  LIVE_READ.INTEGRATION_TOOLS,
  LIVE_READ.WORKSPACE_INTEGRATIONS,
  LIVE_READ.WORKSPACE_ENVIRONMENT,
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

/** What tells a live read's query from any other: its key's first element is one of these. */
const MOVED: ReadonlySet<string> = new Set<LiveReadName>(LIVE_QUERY_READS);

/** How many ids a key of `read` names: none for a read whose slice is one read, as the feed's is, else one per level of ids its slice is keyed by (`HOST_READ_SLICE`). */
function depthOf(read: LiveReadName): number {
  const slice = HOST_READ_SLICE[read];

  if (slice.on === KEYS_ON.ROWS) return 0;

  return READ_KEY_DEPTH[slice.keys];
}

/** The key ids a read's path in its slice stands for (`LIVE_KEY_IDS`). */
function idsOf(read: LiveReadName, path: readonly string[]): readonly LiveReadId[] {
  return LIVE_KEY_IDS[read]?.(path) ?? path;
}

/** Every read `held` holds `depth` segments deep, each with its path. */
function readsIn<Held>(
  held: Held,
  depth: number,
  ids: readonly string[] = [],
): readonly { readonly ids: readonly string[]; readonly held: unknown }[] {
  if (depth === 0) return held === undefined ? [] : [{ ids, held }];

  if (!Predicate.isObjectOrArray(held)) return [];

  return Object.entries(held).flatMap(([id, below]) => readsIn(below, depth - 1, [...ids, id]));
}

/** Whether `id` can be an id of a live read's key. */
function isLiveReadId(id: unknown): id is LiveReadId {
  return Predicate.isString(id) || Predicate.isNumber(id);
}

/**
 * What the document holds of `read` at `ids`, record by record; none before
 * the first read, or where it holds nothing there.
 */
function heldAt<Read extends LiveReadName>(
  document: AppStateSnapshot | undefined,
  read: Read,
  ids: readonly LiveReadId[],
): AppHostRead<AppHostReads[Read]> | undefined {
  let at: unknown = document?.[read];

  for (const segment of ids.map(String)) {
    // Note that a record of the document is an object or an array (`Predicate.isObjectOrArray`), read by its own field alone.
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

/** Whether `query` is the app-state document's. */
function isAppState(query: Query): boolean {
  return query.queryKey[0] === QUERY_ROOT.APP_STATE;
}

/** The live read a query's `queryKey` stands for and its ids, where it is one moved here and names every id its slice is keyed by. */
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

/**
 * The rows the document holds of `read` at `ids` once it holds some: at once
 * where it does, else on the first write of the document that lays them,
 * heard on the client's query cache. Fails where the read stands failed
 * with no rows. Note that the cache is let go as it answers, since a
 * callback's own cleanup runs only on an interruption.
 */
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

/**
 * The query of `read` at `ids`: its rows, read from the document and kept
 * current from it, by the read's name and ids; disabled under its name alone
 * where `ids` is none. Note that the `queryFn` takes the signal, so a read
 * every observer let go before it answered is canceled rather than left
 * waiting, and that it answers the rows the document holds as it settles,
 * since a push may have landed between the first answer and the fiber's
 * resuming, and no newer rows may be overwritten by older.
 */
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
    // Note that a failed read is not read again as another reader mounts, because that read goes pending for every reader, and only the host says a read failed no more (`writeLiveReads`).
    retryOnMount: false,
  });
}

/** A live read's query, as its factory here answers it. */
type LiveReadQuery<Read extends LiveReadName> = ReturnType<typeof liveReadQuery<Read>>;

/**
 * The live read `query` names, as a surface draws it (`@repo/host/held-read`):
 * kept from a launch before or answered this session, wherever the document
 * holds its rows, so the surface draws at once and the service's answer
 * replaces it in place; otherwise never read, or never read and failed, the
 * one standing a surface offers Try again on. Note that it holds the read as
 * `useQuery(query)` does, its follow open while the surface is drawn, but
 * draws from the document rather than from the query, so rows the host holds
 * draw in the surface's first frame even where the query cache let the query
 * go; and that the query itself draws the surface again for nothing
 * (`notifyOnChangeProps`), since the document says all it draws. A query
 * handed no ids, as a factory answers for a surface that names none, holds
 * nothing and stands never read. A query its surface disables
 * (`enabled: false`), as a tab kept behind another does, holds nothing and
 * still draws what the document holds, as the header's read drawn without
 * holding it does.
 */
export function useHeld<Read extends LiveReadName>(
  query: LiveReadQuery<Read>,
): HeldRead<AppHostReads[Read]> {
  useQuery({ ...query, notifyOnChangeProps: [] });

  const key = hashKey(query.queryKey);

  const select = useCallback(
    (document: AppStateSnapshot) => {
      const live = liveReadOf(query.queryKey);

      // SAFETY: a key this module's factory built for `Read` names that read.
      return live === undefined ? undefined : heldAt(document, live.read as Read, live.ids);
    },
    [key],
  );

  const { data } = useQuery({ ...appStateQuery, select });

  return useMemo(() => heldRead(data), [data]);
}

/** The rows the host answered `read` at `ids`, as though no copy kept from an earlier launch stood: at once where it holds them, else on the first write of the document that lays them, and failing where its read stands failed, a kept copy or none, as a read with nothing kept fails. */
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

/**
 * What a callback reads of a live read, as a file tree lists a folder the
 * moment it opens: the rows the document holds, at once where it holds
 * them, else once the host answers, a copy kept from an earlier launch
 * read as though it were not there, so only a surface holding the read
 * (`useHeld`) draws it. The read is held while it is read, by
 * an observer of its query as `useHeld` holds one, so its follow opens, and
 * let go once it answers, the host keeping it among those let go lately,
 * so the next read of it answers at once while the host asks it again.
 * Note that a read standing failed, with nothing or only a kept copy to show, is asked again first, by its Try again
 * (`LIVE_RETRIES`), since nothing reads a failed read again of its own
 * (`retryOnMount`). Fails as the query does where the host cannot answer.
 */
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

    // Note that a kept copy is read as though it were not there, so a read standing failed beside one is asked again as a failed read with nothing to show is.
    if (
      live !== undefined &&
      held?.failed === true &&
      (held.rows === undefined || held.kept === true)
    ) {
      await retry?.(live.ids, query.meta);
    }

    const answer = await client.fetchQuery(query);

    if (live === undefined) return answer;

    // Note that a copy kept from an earlier launch is drawn by the surfaces that hold the read (`useHeld`) but never answered here, since a callback reads once and keeps what it read, as a tree's search indexes every path, so it reads the host as though nothing were kept.
    // SAFETY: the read the query's key names is the query's own read.
    const read = live.read as Read;

    return heldAt(client.getQueryData(appStateQuery.queryKey), read, live.ids)?.kept === true
      ? await servedAnswer<Read>(client, read, live.ids)
      : answer;
  } finally {
    release();
  }
}

/** A folder of a repository listed, as a file tree reads it (`repositoryFolderQuery`). */
type FolderListed = AppHostReads[typeof LIVE_READ.REPOSITORY_FOLDER];

/** A file tree's read of one folder, as its factory answers it. */
type FolderQuery = LiveReadQuery<typeof LIVE_READ.REPOSITORY_FOLDER>;

/** The listing the document holds of the folder `query` names now, a copy kept from an earlier launch among it; none where it holds none. */
function folderNow(client: QueryClient, query: FolderQuery): FolderListed | undefined {
  const [, ...ids] = query.queryKey;

  return heldAt(client.getQueryData(appStateQuery.queryKey), LIVE_READ.REPOSITORY_FOLDER, ids)
    ?.rows;
}

/**
 * What a file tree reads of a folder to draw it as a surface holding it
 * draws it (`useHeld`): the listing the document holds now, a copy kept
 * from an earlier launch among it, at once; else the first one it lays,
 * kept or answered, as a launch lays the kept copy just after the folder
 * is held. Note that a folder standing failed with nothing to show is asked
 * again first, as `readHeld` asks it, and that a kept copy answered here is
 * replaced in place by whoever follows the folder (`followFolder`), since
 * the tree keeps what it read.
 */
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

/**
 * Holds the folder `query` names as a surface drawing it does (`useHeld`),
 * its follow open, until the answer is called, and tells `onListed` each
 * time the listing the document holds of it changes from the one it held
 * as it was held or last told, as the service's answer takes a kept copy's
 * place or a later answer moves. Note that a listing the document drops
 * tells nothing, so the tree keeps what it drew.
 */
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

/** The ids of a read keyed by the account signed in: the account, or none while nobody is. */
function accountIds(accountId: string | undefined): readonly string[] | undefined {
  return accountId === undefined ? undefined : [accountId];
}

/** The account's preferences row, by the account, which the host holds for the session. */
export const accountPreferencesQuery = (accountId: string | undefined) =>
  liveReadQuery(LIVE_READ.ACCOUNT_PREFERENCES, accountIds(accountId));

/** The models the account is offered and its devices, by the account. */
export const modelsQuery = (accountId: string | undefined) =>
  liveReadQuery(LIVE_READ.MODELS, accountIds(accountId));

/** The account's provider keys, by the account. */
export const providerKeysQuery = (accountId: string | undefined) =>
  liveReadQuery(LIVE_READ.PROVIDER_KEYS, accountIds(accountId));

/** The account's own GitHub token, by the account. */
export const githubTokenQuery = (accountId: string | undefined) =>
  liveReadQuery(LIVE_READ.GITHUB_TOKEN, accountIds(accountId));

/** The commands the account always allows its coding agents to run, by the account. */
export const allowedCommandsQuery = (accountId: string | undefined) =>
  liveReadQuery(LIVE_READ.ALLOWED_COMMANDS, accountIds(accountId));

/** The account's hosts, by the account. */
export const hostsQuery = (accountId: string | undefined) =>
  liveReadQuery(LIVE_READ.HOSTS, accountIds(accountId));

/** The account's machines with their own settings for agents, by the account. */
export const machinesQuery = (accountId: string | undefined) =>
  liveReadQuery(LIVE_READ.MACHINES, accountIds(accountId));

/** The asks the account's machines hold for its answer, by the account. */
export const machineAsksQuery = (accountId: string | undefined) =>
  liveReadQuery(LIVE_READ.MACHINE_ASKS, accountIds(accountId));

/** The account's view choices (a sort, a filter, a fold), by the account. */
export const viewChoicesQuery = (accountId: string | undefined) =>
  liveReadQuery(LIVE_READ.VIEW_CHOICES, accountIds(accountId));

/** This Mac's host, by the account, which the host reads on its own every few seconds and holds for the session. */
export const thisMacHostQuery = (accountId: string | undefined) =>
  liveReadQuery(LIVE_READ.THIS_MAC_HOST, accountIds(accountId));

/** The run that started one agent, by the agent, which its tab holds. */
export const agentOriginQuery = (agentId: string | undefined) =>
  liveReadQuery(LIVE_READ.AGENT_ORIGINS, agentId === undefined ? undefined : [agentId]);

/** The files one of an agent's turns changed, by the agent and the line that opened the turn, which its Turn changes tab holds under Instant surfaces; disabled where either is none. */
export const agentTurnChangesQuery = (agentId: string | undefined, messageId: string | undefined) =>
  liveReadQuery(
    LIVE_READ.AGENT_TURN_CHANGES,
    agentId === undefined || messageId === undefined ? undefined : [agentId, messageId],
  );

/** One Manager's followers, by its workspace and the Manager, which its Settings holds under Instant surfaces; disabled where either is none. */
export const agentFollowersQuery = (workspaceId: string | undefined, agentId: string | undefined) =>
  liveReadQuery(
    LIVE_READ.AGENT_FOLLOWERS,
    workspaceId === undefined || agentId === undefined ? undefined : [workspaceId, agentId],
  );

/** An Inbox thread's earlier pages, by its workspace and the thread, which a thread drawn under Instant surfaces holds; disabled where either is none. */
export const inboxThreadOlderQuery = (
  workspaceId: string | undefined,
  itemId: string | undefined,
) =>
  liveReadQuery(
    LIVE_READ.INBOX_THREAD_OLDER,
    workspaceId === undefined || itemId === undefined ? undefined : [workspaceId, itemId],
  );

/** A member's machines, by their workspace and them, which their person page holds under Instant surfaces; disabled where either is none. */
export const personMachinesQuery = (workspaceId: string | undefined, userId: string | undefined) =>
  liveReadQuery(
    LIVE_READ.PERSON_MACHINES,
    workspaceId === undefined || userId === undefined ? undefined : [workspaceId, userId],
  );

/** A person's counts and the first page of their tasks, by their workspace and them, which their page holds under Instant surfaces; disabled where either is none. */
export const personPageQuery = (workspaceId: string | undefined, personId: string | undefined) =>
  liveReadQuery(
    LIVE_READ.PERSON_PAGE,
    workspaceId === undefined || personId === undefined ? undefined : [workspaceId, personId],
  );

/** A workspace's billing and this month's usage, by the workspace, which Settings › Billing and its door hold under Instant surfaces; disabled where none is named. */
export const workspaceBillingQuery = (workspaceId: string | undefined) =>
  liveReadQuery(LIVE_READ.WORKSPACE_BILLING, workspaceId === undefined ? undefined : [workspaceId]);

/** A workspace's usage this month by day and member, by the workspace, which Settings › Billing holds under Instant surfaces; disabled where none is named. */
export const workspaceBillingUsageQuery = (workspaceId: string | undefined) =>
  liveReadQuery(
    LIVE_READ.WORKSPACE_BILLING_USAGE,
    workspaceId === undefined ? undefined : [workspaceId],
  );

/** Computer use on this Mac, by the account signed in, which Settings holds under Instant surfaces; disabled while nobody is named. */
export const computerUseStatusQuery = (accountId: string | undefined) =>
  liveReadQuery(LIVE_READ.COMPUTER_USE_STATUS, accountIds(accountId));

/** A skill read whole, by its workspace and it, which View holds under Instant surfaces; disabled where either is none. */
export const installedSkillContentQuery = (
  workspaceId: string | undefined,
  skillId: string | undefined,
) =>
  liveReadQuery(
    LIVE_READ.INSTALLED_SKILL_CONTENT,
    workspaceId === undefined || skillId === undefined ? undefined : [workspaceId, skillId],
  );

/** The feed of every item the account reaches, which the host holds for the session. */
export const inboxItemsQuery = () => liveReadQuery(LIVE_READ.INBOX_ITEMS, []);

/** The account's settled items older than the feed holds, as All read them a page at a time past it, which the host holds for the session; none before a page is read. */
export const inboxOlderQuery = () => liveReadQuery(LIVE_READ.INBOX_OLDER, []);

/** The items `place`'s search found on the service past what the host holds, and the words they were found by, held while its words stand; disabled while the place asks nothing. */
export const inboxFoundQuery = (place: InboxSearchPlace | undefined) =>
  liveReadQuery(LIVE_READ.INBOX_FOUND, place === undefined ? undefined : [place]);

/** One holder's own inbox, by its kind and its id. */
export const holderInboxQuery = (holder: InboxHolderKey | undefined) =>
  liveReadQuery(
    LIVE_READ.HOLDER_INBOX,
    holder === undefined ? undefined : [holder.kind, holder.id],
  );

/** What GitHub holds of one pull request or issue a chip draws, by the workspace it is read through and its address; none offers Try again, since the host reads it again on its own. */
export const linkStandingQuery = (link: LinkStandingKey | undefined) =>
  liveReadQuery(
    LIVE_READ.LINK_STANDINGS,
    link === undefined ? undefined : [link.workspaceId, link.address],
  );

/** One agent's or worker's transcript, by the agent and then the worker's call or the agent's own, which its tab holds while it shows. */
export const transcriptQuery = (transcript: AgentTranscriptKey | undefined) =>
  liveReadQuery(
    LIVE_READ.TRANSCRIPT,
    transcript === undefined
      ? undefined
      : [transcript.agentId, transcript.callId ?? OWN_TRANSCRIPT],
  );

/** One task's plan history, by the task, which its version history holds while it shows. */
export const historyQuery = (taskId: string | undefined) =>
  liveReadQuery(LIVE_READ.HISTORY, taskId === undefined ? undefined : [taskId]);

/** One Manager's chat, by the agent, which its page holds while it shows: its newest page, then each older page read. */
export const managerChatQuery = (agentId: string | undefined) =>
  liveReadQuery(LIVE_READ.MANAGER_CHAT, agentId === undefined ? undefined : [agentId]);

/** One thread of a Manager's chat, by the agent and the message it stands on, which its tab holds while it shows: its root and newest replies. */
export const managerChatThreadQuery = (agentId: string, root: string | undefined) =>
  liveReadQuery(LIVE_READ.MANAGER_CHAT_THREAD, root === undefined ? undefined : [agentId, root]);

/** One task's pages, or one Manager's, by its place; none offers Try again, since the host reads them again on its own. */
export const pagesQuery = (place: PagePlace | undefined) =>
  liveReadQuery(
    LIVE_READ.PAGES,
    place === undefined
      ? undefined
      : "taskId" in place
        ? [PAGE_OWNER.TASK, place.taskId]
        : [PAGE_OWNER.MANAGER, place.managerId],
  );

/** One task's cloud Browser tabs, every one of its agents', or one agent's, by its place; none offers Try again, since the host reads them again on its own. */
export const browserTabsQuery = (place: BrowserTabsPlace | undefined) =>
  liveReadQuery(
    LIVE_READ.BROWSER_TABS,
    place === undefined ? undefined : [browserTabsPlaceKind(place), browserTabsPlaceId(place)],
  );

/** One task's plan, by the task, which the window's open task holds. */
export const heldTaskQuery = (taskId: string | undefined) =>
  liveReadQuery(LIVE_READ.HELD_TASK, taskId === undefined ? undefined : [taskId]);

/** The comments a surface holds, as the acts name them, with no page key where it reads the plan's. */
function commentsFollowOf({ taskId, pageId }: CommentSubject): CommentSubject {
  return pageId === undefined ? { taskId } : { taskId, pageId };
}

/** One plan's comments, or one of its task's pages', by the subject; the follow's subject rides on `meta`, since a page's key names no task. */
export const descriptionCommentsQuery = (subject: CommentSubject | undefined) =>
  liveReadQuery(
    LIVE_READ.DESCRIPTION_COMMENTS,
    subject === undefined
      ? undefined
      : subject.pageId === undefined
        ? [COMMENT_SUBJECT.DESCRIPTION, subject.taskId]
        : [COMMENT_SUBJECT.PAGE, subject.pageId],
    subject === undefined ? undefined : { follow: commentsFollowOf(subject) },
  );

/** What the agent published, its branch and the pull request from it, by the agent; none while a surface names none. */
export const pullRequestPublishedQuery = (agentId: string | undefined) =>
  liveReadQuery(LIVE_READ.PULL_REQUEST_PUBLISHED, agentId === undefined ? undefined : [agentId]);

/** The ids of a pull request named by its repository: the workspace, the repository, then the number; none while a surface names none. */
function repositoryPullRequestKeyIds(
  key: RepositoryPullRequestParams | undefined,
): readonly LiveReadId[] | undefined {
  return key === undefined ? undefined : [key.workspaceId, key.repository, key.number];
}

/** A Pull request tab's pull request named by its repository and number. */
export const repositoryPullRequestQuery = (key: RepositoryPullRequestParams | undefined) =>
  liveReadQuery(LIVE_READ.REPOSITORY_PULL_REQUEST, repositoryPullRequestKeyIds(key));

/** The checks on a pull request named by its repository and number. */
export const repositoryPullRequestChecksQuery = (key: RepositoryPullRequestParams | undefined) =>
  liveReadQuery(LIVE_READ.REPOSITORY_PULL_REQUEST_CHECKS, repositoryPullRequestKeyIds(key));

/** The conversation of a pull request named by its repository and number. */
export const repositoryPullRequestConversationQuery = (
  key: RepositoryPullRequestParams | undefined,
) =>
  liveReadQuery(LIVE_READ.REPOSITORY_PULL_REQUEST_CONVERSATION, repositoryPullRequestKeyIds(key));

/** A pull request named by its repository and number as GitHub holds it now, its branch and its head's checks among it. */
export const repositoryPullRequestPublishedQuery = (key: RepositoryPullRequestParams | undefined) =>
  liveReadQuery(LIVE_READ.REPOSITORY_PULL_REQUEST_PUBLISHED, repositoryPullRequestKeyIds(key));

/** Which of a pull request's files the member marked viewed, by its repository and number. */
export const repositoryPullRequestViewedQuery = (key: RepositoryPullRequestParams | undefined) =>
  liveReadQuery(LIVE_READ.REPOSITORY_PULL_REQUEST_VIEWED, repositoryPullRequestKeyIds(key));

/** The changed files of a pull request named by its repository and number, as Files changed reads them under Instant surfaces. */
export const repositoryPullRequestChangesQuery = (key: RepositoryPullRequestParams | undefined) =>
  liveReadQuery(LIVE_READ.REPOSITORY_PULL_REQUEST_CHANGES, repositoryPullRequestKeyIds(key));

/** What the reviewer and label pickers offer of a pull request named by its repository and number. */
export const repositoryReviewOptionsQuery = (key: RepositoryPullRequestParams | undefined) =>
  liveReadQuery(LIVE_READ.REPOSITORY_REVIEW_OPTIONS, repositoryPullRequestKeyIds(key));

/** A pull request's chapters, by its repository and number. */
export const repositoryPullRequestChaptersQuery = (key: RepositoryPullRequestParams | undefined) =>
  liveReadQuery(LIVE_READ.REPOSITORY_PULL_REQUEST_CHAPTERS, repositoryPullRequestKeyIds(key));

/** The ids of a read keyed by one id: that id, or none while a surface names none. */
function oneId(id: string | undefined): readonly string[] | undefined {
  return id === undefined ? undefined : [id];
}

/** The skills the account sees in a workspace, by the workspace. */
export const installedSkillsQuery = (workspaceId: string | undefined) =>
  liveReadQuery(LIVE_READ.INSTALLED_SKILLS, oneId(workspaceId));

/** Where the account's integrations stand, by the account. */
export const integrationsQuery = (accountId: string | undefined) =>
  liveReadQuery(LIVE_READ.INTEGRATIONS, accountIds(accountId));

/** What an integration server answered when asked for its tools, by its connection's name (`integrationServerOf`). */
export const integrationToolsQuery = (name: string | undefined) =>
  liveReadQuery(LIVE_READ.INTEGRATION_TOOLS, oneId(name));

/** A workspace's own integrations, its Sentry installations and its Slack bot, by the workspace. */
export const workspaceIntegrationsQuery = (workspaceId: string | undefined) =>
  liveReadQuery(LIVE_READ.WORKSPACE_INTEGRATIONS, oneId(workspaceId));

/** A workspace's environment variables, by the workspace. */
export const workspaceEnvironmentQuery = (workspaceId: string | undefined) =>
  liveReadQuery(LIVE_READ.WORKSPACE_ENVIRONMENT, oneId(workspaceId));

/** An agent's own tools, by the agent. */
export const workspaceToolsQuery = (agentId: string | undefined) =>
  liveReadQuery(LIVE_READ.WORKSPACE_TOOLS, oneId(agentId));

/** The Manager chat threads the account is in, across every Manager it reaches, their newest page, by the account. */
export const managerThreadsQuery = (accountId: string | undefined) =>
  liveReadQuery(LIVE_READ.MANAGER_THREADS, accountIds(accountId));

/** The outside MCP clients the account allowed, by the account. */
export const mcpClientsQuery = (accountId: string | undefined) =>
  liveReadQuery(LIVE_READ.MCP_CLIENTS, accountIds(accountId));

/** A workspace's memories, or one Manager's own in it where `managerId` names one, by the workspace and then whose they are. */
export const memoriesQuery = (workspaceId: string | undefined, managerId: string | undefined) =>
  liveReadQuery(
    LIVE_READ.MEMORIES,
    workspaceId === undefined ? undefined : [workspaceId, memoriesHolder(managerId)],
  );

/** The repositories the account reaches, by the workspace or every one (`EVERY_WORKSPACE`). */
export const repositoryListsQuery = (workspace: string | undefined) =>
  liveReadQuery(LIVE_READ.REPOSITORY_LISTS, oneId(workspace));

/**
 * Where a repository's files are read, as its reads name it: the task and
 * the repository it names now, so a task moved to another repository reads
 * that one's files; or the workspace and the repository where no task names
 * it.
 */
export function repositoryReadPlace(
  place:
    | { readonly taskId: string }
    | { readonly workspaceId: string; readonly repository: string },
  repository: string | null,
): RepositoryReadPlace {
  if (!("taskId" in place)) return { workspaceId: place.workspaceId, repository: place.repository };

  return repository === null ? { taskId: place.taskId } : { taskId: place.taskId, repository };
}

/** One file of a repository whole, by where it is read, then the commit, or the head of the default branch where none is named, then its path; the place rides on `meta`, which its follow decodes. */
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

/** One folder of a repository listed, by where it is read and then its path from the root, the root's empty; the place rides on `meta`. */
export const repositoryFolderQuery = (place: RepositoryReadPlace | undefined, path: string) =>
  liveReadQuery(
    LIVE_READ.REPOSITORY_FOLDER,
    place === undefined ? undefined : [...repositoryPlaceIds(place), path],
    { follow: place },
  );

/** Every path of a repository listed in one read, by where it is read; the place rides on `meta`. */
export const repositoryPathsQuery = (place: RepositoryReadPlace | undefined) =>
  liveReadQuery(
    LIVE_READ.REPOSITORY_PATHS,
    place === undefined ? undefined : repositoryPlaceIds(place),
    { follow: place },
  );

/** An agent's page, by the agent, kept across a launch, which a Manager's Settings reads its instructions from under Instant surfaces. */
export const shownAgentQuery = (agentId: string | undefined) =>
  liveReadQuery(LIVE_READ.SHOWN_AGENTS, oneId(agentId));

/** The channels of a workspace's Slack team, by the workspace. */
export const slackChannelsQuery = (workspaceId: string | undefined) =>
  liveReadQuery(LIVE_READ.SLACK_CHANNELS, oneId(workspaceId));

/** A workspace's token repositories, by the workspace. */
export const tokenRepositoriesQuery = (workspaceId: string | undefined) =>
  liveReadQuery(LIVE_READ.TOKEN_REPOSITORIES, oneId(workspaceId));

/** A workspace's sandbox setup, by the workspace, held under Instant surfaces. */
export const sandboxSetupHeldQuery = (workspaceId: string | undefined) =>
  liveReadQuery(LIVE_READ.WORKSPACE_SANDBOX_SETUP, oneId(workspaceId));

/** A workspace's sandbox size, by the workspace, held under Instant surfaces. */
export const sandboxSizeHeldQuery = (workspaceId: string | undefined) =>
  liveReadQuery(LIVE_READ.WORKSPACE_SANDBOX_SIZE, oneId(workspaceId));

/** A workspace's people, its members and who its work names but left, by the workspace. */
export const workspaceMembersQuery = (workspaceId: string | undefined) =>
  liveReadQuery(LIVE_READ.WORKSPACE_MEMBERS, oneId(workspaceId));

/** A workspace's pending invitations, by the workspace. */
export const workspaceInvitationsQuery = (workspaceId: string | undefined) =>
  liveReadQuery(LIVE_READ.WORKSPACE_INVITATIONS, oneId(workspaceId));

/** A listed workspace's photo, by the workspace, which the host fetches as its version moves and holds for the session. */
export const workspacePhotoQuery = (workspaceId: string | undefined) =>
  liveReadQuery(LIVE_READ.WORKSPACE_PHOTOS, oneId(workspaceId));

/** A workspace's automations, by the workspace. */
export const automationsQuery = (workspaceId: string | undefined) =>
  liveReadQuery(LIVE_READ.AUTOMATIONS, oneId(workspaceId));

/** Every run of a workspace's automations the account reads, by the workspace. */
export const automationWorkspaceRunsQuery = (workspaceId: string | undefined) =>
  liveReadQuery(LIVE_READ.AUTOMATION_WORKSPACE_RUNS, oneId(workspaceId));

/** One automation's runs, by the automation. */
export const automationRunsQuery = (automationId: string | undefined) =>
  liveReadQuery(LIVE_READ.AUTOMATION_RUNS, oneId(automationId));

/** Try again on the account's preferences row. */
export const accountPreferencesRetryMutation = () => actMutation(ACT_KIND.AGENTS_PREFERENCES_RETRY);

/** Try again on the models, which answers once its ask has landed, which New task waits on for its devices. */
export const modelsRetryMutation = () => actMutation(ACT_KIND.AGENTS_MODELS_RETRY);

/** Try again on the provider keys. */
export const providerKeysRetryMutation = () => actMutation(ACT_KIND.PROVIDER_KEYS_RETRY);

/** Try again on the GitHub token. */
export const githubTokenRetryMutation = () => actMutation(ACT_KIND.GITHUB_TOKEN_RETRY);

/** Try again on the always-allowed commands. */
export const allowedCommandsRetryMutation = () => actMutation(ACT_KIND.ALLOWED_COMMANDS_RETRY);

/** Try again on the hosts. */
export const hostsRetryMutation = () => actMutation(ACT_KIND.HOSTS_RETRY);

/** Try again on the account's machines. */
export const machinesRetryMutation = () => actMutation(ACT_KIND.MACHINES_RETRY);

/** Try again on a Manager's followers. */
export const agentFollowersRetryMutation = () => actMutation(ACT_KIND.AGENTS_FOLLOWERS_RETRY);

/** Try again on a turn's changed files. */
export const agentTurnChangesRetryMutation = () => actMutation(ACT_KIND.AGENTS_TURN_CHANGES_RETRY);

/** Ask a person's page again, as what the list holds of theirs moves. */
export const personPageRetryMutation = () => actMutation(ACT_KIND.TASKS_PERSON_PAGE_RETRY);

/** Ask an agent's page again, as a write to it that the read does not carry lands. */
export const shownAgentRetryMutation = () => actMutation(ACT_KIND.AGENTS_SHOWN_RETRY);

/** Try again on a workspace's Slack channels. */
export const slackChannelsRetryMutation = () =>
  actMutation(ACT_KIND.WORKSPACE_SLACK_CHANNELS_RETRY);

/** Try again on a member's machines. */
export const personMachinesRetryMutation = () =>
  actMutation(ACT_KIND.WORKSPACE_PERSON_MACHINES_RETRY);

/** Read a workspace's billing again, as Try again, a return from Stripe, or setup awaited asks. */
export const workspaceBillingRetryMutation = () => actMutation(ACT_KIND.WORKSPACE_BILLING_RETRY);

/** Read a workspace's usage this month again, as Try again or Settings › Billing opening asks. */
export const workspaceBillingUsageRetryMutation = () =>
  actMutation(ACT_KIND.WORKSPACE_BILLING_USAGE_RETRY);

/** Read computer use on this Mac again, as it is polled while shown or once macOS was asked. */
export const computerUseStatusRetryMutation = () => actMutation(ACT_KIND.COMPUTER_USE_STATUS_RETRY);

/** Read a skill whole again, as Try again asks. */
export const installedSkillContentRetryMutation = () =>
  actMutation(ACT_KIND.INSTALLED_SKILL_CONTENT_RETRY);

/** Try again on the feed of every item the account reaches. */
export const inboxItemsRetryMutation = () => actMutation(ACT_KIND.AGENTS_INBOX_ITEMS_RETRY);

/** Try again on one holder's own inbox. */
export const holderInboxRetryMutation = () => actMutation(ACT_KIND.AGENTS_INBOX_RETRY);

/** Try again on a plan's or a page's comments, by the subject. */
export const descriptionCommentsRetryMutation = () => actMutation(ACT_KIND.TASKS_COMMENTS_RETRY);

/** Try again on a task's plan. */
export const heldTaskRetryMutation = () => actMutation(ACT_KIND.TASKS_HELD_RETRY);

/** Try again on one part of a pull request named by its part, its repository, and its number, which answers once its ask has landed. */
export const repositoryPullRequestPartRetryMutation = () =>
  actMutation(ACT_KIND.PULL_REQUESTS_PART_RETRY);

/** Try again on a pull request's chapters named by its repository and number. */
export const repositoryPullRequestChaptersRetryMutation = () =>
  actMutation(ACT_KIND.CHAPTERS_REPOSITORY_RETRY);

/** Try again on a transcript. */
export const transcriptRetryMutation = () => actMutation(ACT_KIND.AGENTS_TRANSCRIPT_RETRY);

/** Try again on a plan's history. */
export const historyRetryMutation = () => actMutation(ACT_KIND.TASKS_HISTORY_RETRY);

/** A Manager's chat read again, as its failed read's Try again asks. */
export const managerChatRetryMutation = () => actMutation(ACT_KIND.AGENTS_MANAGER_CHAT_RETRY);

/** Try again on one thread of a Manager's chat. */
export const managerChatThreadRetryMutation = () =>
  actMutation(ACT_KIND.AGENTS_MANAGER_CHAT_THREAD_RETRY);

/** Try again on a workspace's skills. */
export const installedSkillsRetryMutation = () => actMutation(ACT_KIND.INSTALLED_SKILLS_RETRY);

/** Try again on the integrations, whose read names no account, since the host holds those of whoever is signed in. */
export const integrationsRetryMutation = () => actMutation(ACT_KIND.INTEGRATIONS_RETRY);

/** Try again on one server's tools, by the server (`integrationServerOf`). */
export const integrationToolsRetryMutation = () => actMutation(ACT_KIND.INTEGRATIONS_TOOLS_RETRY);

/** Try again on a workspace's own integrations. */
export const workspaceIntegrationsRetryMutation = () =>
  actMutation(ACT_KIND.WORKSPACE_INTEGRATIONS_RETRY);

/** Try again on a workspace's environment variables. */
export const workspaceEnvironmentRetryMutation = () =>
  actMutation(ACT_KIND.WORKSPACE_ENVIRONMENT_RETRY);

/** Try again on the MCP clients, whose read names no account, since the host holds those of whoever is signed in. */
export const mcpClientsRetryMutation = () => actMutation(ACT_KIND.MCP_CLIENTS_RETRY);

/** Try again on a workspace's memories. */
export const memoriesRetryMutation = () => actMutation(ACT_KIND.MEMORIES_RETRY);

/** Try again on a repository list, by its scope (`repositoryScope`). */
export const repositoryListsRetryMutation = () => actMutation(ACT_KIND.TASKS_REPOSITORIES_RETRY);

/** Try again on a workspace's token repositories. */
export const tokenRepositoriesRetryMutation = () =>
  actMutation(ACT_KIND.WORKSPACE_TOKEN_REPOSITORIES_RETRY);

/** Try again on a workspace's sandbox setup. */
export const sandboxSetupRetryMutation = () => actMutation(ACT_KIND.WORKSPACE_SANDBOX_SETUP_RETRY);

/** Try again on a workspace's sandbox size. */
export const sandboxSizeRetryMutation = () => actMutation(ACT_KIND.WORKSPACE_SANDBOX_SIZE_RETRY);

/** Try again on a workspace's people. */
export const workspaceMembersRetryMutation = () => actMutation(ACT_KIND.WORKSPACE_MEMBERS_RETRY);

/** Try again on a workspace's invitations. */
export const workspaceInvitationsRetryMutation = () =>
  actMutation(ACT_KIND.WORKSPACE_INVITATIONS_RETRY);

/** Try again on one held file of a repository, by its place, its path, and its commit. */
export const repositoryFileRetryMutation = () => actMutation(ACT_KIND.TASKS_FILE_RETRY);

/** Try again on a repository's held paths, by its place. */
export const repositoryPathsRetryMutation = () => actMutation(ACT_KIND.TASKS_PATHS_RETRY);

/** Try again on one automations list or history, by what it holds and its id (`AutomationFollow`). */
export const automationsRetryMutation = () => actMutation(ACT_KIND.AUTOMATIONS_RETRY);

/**
 * Writes what each push lays of a live read into its query: the rows of
 * every read the document holds, where they moved, so a surface that mounts
 * after they landed draws them in its first frame, as the docs' guide to
 * data pushed over a socket writes each push into the cache; a read query
 * reset where the document holds its rows no more, as a sign-out clears
 * them, so it draws pending again rather than what stood; and a failed
 * query reset where its read stands failed no more, as Try again leaves it.
 */
function writeLiveReads(client: QueryClient): void {
  const document = client.getQueryData(appStateQuery.queryKey);

  if (document === undefined) return;

  for (const read of LIVE_QUERY_READS) {
    for (const { ids, held } of readsIn(document[read], depthOf(read))) {
      // SAFETY: what a read's slice holds at its whole path of ids is that read (`@repo/host`'s `HOST_READ_SLICE`).
      const rows = (held as AppHostRead<AppHostReads[typeof read]>).rows;
      const queryKey = [read, ...idsOf(read, ids)];

      // Note that the query is built with the document's sharing where no reader built it first, because Query's own answers a copy for rows that moved, and a query holding a copy never again holds the document's rows, so every push after walked the whole read again, whatever it moved.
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

/**
 * Keeps every live read current and followed on `client`: each write of the
 * document written into the live reads' queries (`writeLiveReads`), and each
 * read the panel holds followed while its query is active, as the module's
 * header says. Mounted once at each root, which follows the document (`followAppState`), and
 * beside a test's own client (`testing/copy-feedback.ts`).
 */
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

    // Note that what the document held, and a query observed, before this mounted are written and held now, since their events came first.
    writeLiveReads(client);

    for (const query of cache.getAll()) hold(query);

    return () => {
      unsubscribe();

      for (const release of follows.values()) release();
    };
  }, [client]);
}

/** `useLiveReadSubscription` as an element, for a root to mount beside the surface it draws. */
export function LiveReadSubscription(): null {
  useLiveReadSubscription();

  return null;
}
