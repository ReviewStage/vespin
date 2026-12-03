import {
  HOSTED_API_ERROR,
  type HostedAgentClient,
  type HostedAgentPortsClient,
  type HostedPullRequestClient,
} from "@repo/features";
import { ACCOUNT_INBOX_OUTSIDE, type AccountInboxAnswer } from "@repo/features/account-inbox-wire";
import { ACCOUNT_PREFERENCES_READ } from "@repo/features/account-preferences-live";
import { AGENT_FOLLOWERS_READ } from "@repo/features/agent-followers-live";
import type { AgentFollowersAnswerView } from "@repo/features/agent-followers-view";
import { AGENT_ORIGIN_READ } from "@repo/features/agent-origin-live";
import { AGENT_TRANSCRIPT_READ } from "@repo/features/agent-transcript-live";
import {
  AGENT_CALL_FAILURE,
  type AgentAccountInboxAnswerView,
  type AgentAgentAnswer,
  type AgentArchiveParams,
  type AgentChatSendParams,
  type AgentChooseParams,
  type AgentDeleteAnswerView,
  type AgentFaceParams,
  type AgentInboxAnsweredView,
  type AgentInboxAnswerParams,
  type AgentInboxCloseParams,
  type AgentInboxMessagedView,
  type AgentInboxMessageParams,
  type AgentInboxReadAllParams,
  type AgentInboxReadAllView,
  type AgentInboxReadStateParams,
  type AgentInboxReadStateView,
  type AgentInboxRemindParams,
  type AgentInboxTakeBackParams,
  type AgentInboxTakenBackView,
  type AgentInstructionsParams,
  type AgentMarkReadParams,
  type AgentPermissionModeParams,
  type AgentPinParams,
  type AgentRemindThreadParams,
  type AgentRemindThreadView,
  type AgentRenameParams,
  type AgentServersParams,
  type AgentStartParams,
  type AgentTranscriptKey,
  type AgentTurnChangesAnswerView,
  agentInboxAnswerParamsSchema,
  agentInboxCloseParamsSchema,
  agentInboxReadAllParamsSchema,
  agentInboxReadStateParamsSchema,
  agentInboxRemindParamsSchema,
  agentPinParamsSchema,
  agentRenameParamsSchema,
  agentStartParamsSchema,
  agentTurnChangesAnswerViewSchema,
  type ManagerChatEditParams,
  type ManagerChatReactParams,
  type ReplyButtonPressParams,
} from "@repo/features/agent-view";
import {
  AGENT_ARCHIVER,
  type AgentPage,
  type AgentSummary,
  agentPageAnswerSchema,
  CONTEXT_WINDOW,
} from "@repo/features/agent-wire";
import {
  PRODUCT_ROW_KIND,
  type ProductRowKind,
  type RecordProductEvent,
} from "@repo/features/analytics";
import { FAILURE_FACT, type FailureFacts, GATE_CLOSED_BY } from "@repo/features/failure-facts";
import { GITHUB_IMAGE_SOURCE, githubImageOf } from "@repo/features/github-image";
import {
  ACCOUNT_INBOX_READ,
  INBOX_ITEMS_READ,
  INBOX_OLDER_READ,
  INBOX_SEARCH_READ,
  INBOX_THREAD_READ,
  inboxOfLiveRows,
  TASK_INBOX_READ,
} from "@repo/features/inbox-live";
import type { AgentInboxSearchAnswer, InboxSearchPlace } from "@repo/features/inbox-service-search";
import {
  type InboxItem,
  type InboxItemRemindRequest,
  type InboxThreadOlder,
  inboxThreadOlderSlidOn,
} from "@repo/features/inbox-wire";
import {
  acknowledgedNow,
  answeredNow,
  asksOpen,
  closedNow,
  type InboxReader,
  repliedNow,
  takenBackNow,
} from "@repo/features/inbox-writes";
import { WRITE_UNTAKEN, writeUntakenOf } from "@repo/features/keyed-write";
import { commitShaSchema } from "@repo/features/link-grammar";
import { INBOX_THREADS, LIVE_READ, type LiveRead } from "@repo/features/live-wire";
import {
  MANAGER_CHAT_PAGING,
  MANAGER_CHAT_READ,
  MANAGER_CHAT_THREAD_READ,
} from "@repo/features/manager-chat-live";
import { MANAGER_THREADS_READ } from "@repo/features/manager-threads-live";
import type { ModelsAnswer } from "@repo/features/models-wire";
import { REPOSITORY_PULL_REQUEST_CHAPTERS_READ } from "@repo/features/pull-request-chapters-live";
import { REPOSITORY_PULL_REQUEST_MOVED_READ } from "@repo/features/pull-request-moved-live";
import {
  PULL_REQUEST_ACTION,
  PULL_REQUEST_WRITE_OUTCOME,
} from "@repo/features/pull-request-write-wire";
import { markedAs, unreadThroughOf } from "@repo/features/read-mark";
import { type ReplyButtonView, replyButtonViewSchema } from "@repo/features/reply-button-wire";
import { agentGoneFacts, isAgentGone } from "@repo/features/shown-agent-read";

import type { TaskListLiveRows } from "@repo/features/task-list-live";
import type { TaskSummary } from "@repo/features/task-wire";
import { PLAYABLE_VIDEO_TYPE } from "@repo/features/video-signature";
import {
  type WorkspaceToolsAnswer,
  workspaceToolsAnswerSchema,
} from "@repo/features/workspace-tools-wire";
import { carried, GATEWAY_EVENT, GATEWAY_METHOD } from "@repo/gateway";
import {
  type AnyWrite,
  anyWrite,
  declaredEither,
  declaredWrite,
  type EntityPool,
  type FieldChange,
  type Refused,
  ROW_GONE,
  type RowKind,
  type WriteDeclaration,
  type Written,
} from "@repo/sync";
import {
  Clock,
  Data,
  Deferred,
  Effect,
  FiberHandle,
  FiberSet,
  Option,
  RcMap,
  Schema,
  type Scope,
  Stream,
} from "effect";
import * as HttpClient from "effect/http/HttpClient";
import {
  type AccountGateDependencies,
  type Asked,
  askedOf,
  closedBy,
  type GateClosed,
  gateClosed,
  gateOf,
} from "./account-gate.js";
import {
  type AccountInboxes,
  accountInboxes,
  followAccountInbox,
  keptAccountInbox,
  keptAnswers,
} from "./account-inbox-follow.js";
import { type AccountItemsPart, followAccountItems } from "./account-items-follow.js";
import {
  agentDefaultWritten,
  chaptersProviderWritten,
  heldAccountPreferences,
  keptAccountPreferences,
} from "./account-preferences-follow.js";
import {
  AgentFollowersKey,
  type FollowerMove,
  followerWrite,
  type HeldAgentFollowers,
  heldAgentFollowers,
} from "./agent-followers-follow.js";
import { type AgentQueues, agentQueues, type OutboxSends } from "./agent-queue-writes.js";
import {
  AGENT_TOOLS_KIND,
  type DefaultMachinePick,
  defaultMachineSet,
} from "./agent-tools-writes.js";
import {
  type AppAccountPreferences,
  type AppInboxRead,
  type AppTranscript,
  NO_KEYS_HELD,
  NO_TRANSCRIPTS,
  OWN_TRANSCRIPT,
  UNREAD,
} from "./app-state.js";
import { heldRepositoryChapters } from "./chapters-follow.js";
import type { AccountAsksAgentAct, AccountAsksAgentFollow } from "./compose-account-asks.js";
import type { Composer } from "./composer.js";
import {
  type AGENT_ACTS,
  AGENT_FOLLOWS,
  type AGENT_INBOX_ACTS,
  AGENT_INBOX_FOLLOWS,
  type CHAPTERS_ACTS,
  CHAPTERS_FOLLOWS,
  type PULL_REQUEST_ACTS,
  PULL_REQUEST_FOLLOWS,
} from "./contract/index.js";
import { droppedRowsCount } from "./dropped-rows.js";
import { PlatformLoopStalls } from "./effect/seams.js";
import { besidePool, besidePoolByKey } from "./fetch-beside.js";
import type { HostMethodTable } from "./gateway-door.js";
import {
  type AccountHeld,
  accountHeld,
  type HeldFetch,
  heldFetch,
  unfetched,
} from "./held-fetch.js";
import {
  gatedKept,
  type HeldKept,
  type HeldKeptStore,
  keptHeld,
  keptNested,
  NOT_STORED,
} from "./held-kept.js";
import { type HostActTable, liveTold } from "./host-acts.js";
import type { HostKernel } from "./host-kernel.js";
import {
  type AccountWideReads,
  accountWideReads,
  INBOX_CHANGE,
  INBOX_ITEM,
  INBOX_KEEPING,
  INBOX_THREAD,
  type InboxChange,
  type InboxKeeping,
  type InboxWritten,
  inboxSent,
  itemOf,
  type PlacedInboxFields,
  placedItem,
  threadItemOf,
} from "./inbox-collections.js";
import { type OlderInboxItems, olderInboxItems } from "./inbox-older-items.js";
import {
  type InboxOlderKeep,
  inboxOlderKeep,
  keptInboxOlder,
  type OlderPageRead,
} from "./inbox-older-kept.js";
import { inboxStarts } from "./inbox-starts.js";
import { heldThreadsOlder, InboxThreadOlderKey, withThreadPage } from "./inbox-thread-older.js";
import { threadPageOf } from "./inbox-threads-laid.js";
import {
  AgentPictureKey,
  GitHubImageKey,
  InboxAttachmentKey,
  type KeptAnswer,
  type KeptContent,
  type KeptKey,
  keptOfAgent,
  RepositoryGitHubImageKey,
} from "./kept-content.js";
import type { KeptWords } from "./kept-words.js";
import {
  type AccountReads,
  accountReads,
  type HeldRows,
  type HeldSlice,
  heldSlice,
} from "./live-collection.js";
import {
  type HeldManagerChats,
  heldManagerChats,
  ManagerChatThreadKey,
} from "./manager-chat-follow.js";
import {
  type HeldManagerThreads,
  heldManagerThreads,
  MANAGER_THREADS_KIND,
  type ThreadsChange,
  threadMarkChange,
  threadReminderChange,
} from "./manager-threads-follow.js";
import { heldAgentOrigins } from "./origin-follow.js";
import {
  agentPullRequests,
  keptAgentPublished,
  type PullRequestListing,
  type PullRequestParts,
  pullRequestRefusals,
  type RepositoryPullRequestKey,
  type RepositoryPullRequestParts,
  type RepositoryPullRequestPartsDependencies,
  repositoryKeyOf,
  repositoryPullRequestParts,
} from "./pull-request-parts.js";
import { untaken } from "./queued-writes.js";
import {
  holderInboxes,
  InboxScopeKey,
  keptScopeInboxes,
  type ScopeInboxes,
  scopeInboxCursors,
  scopeInboxes,
} from "./scope-inbox-follow.js";
import { heldToAccount } from "./settings-writes.js";
import { TASK_LIST_KEEPING, type TaskListKinds, taskListKinds } from "./task-list-collections.js";
import type { AgentRow } from "./task-list-rows.js";
import {
  followTranscript,
  HELD_BYTES,
  HELD_BYTES_EACH,
  HELD_TRANSCRIPTS,
  heldTranscript,
  keptTranscripts,
  olderPageLaid,
  type TranscriptFollows,
  TranscriptKey,
  transcriptDenied,
  transcriptFollows,
  windowsPage,
} from "./transcript-follow.js";
import { sentUntilAnswered } from "./unanswered-resend.js";
import type { WindowFocus } from "./window-focus.js";

/** The changes to a pull request that move the member's viewed marks. */
const VIEWED_ACTIONS: ReadonlySet<string> = new Set([
  PULL_REQUEST_ACTION.MARK_FILE_VIEWED,
  PULL_REQUEST_ACTION.UNMARK_FILE_VIEWED,
]);

const AGENT_QUEUED_WRITE = {
  START: "agents.start",
  RENAME: "agents.rename",
  PIN: "agents.pin",
} as const;

export type AgentClient = Pick<
  HostedAgentClient,
  | "models"
  | "writeDefault"
  | "writeChaptersProvider"
  | "liveRead"
  | "list"
  | "listWorkspace"
  | "start"
  | "startFrom"
  | "createManager"
  | "messagesNow"
  | "agentPart"
  | "messagesNewest"
  | "messagesBefore"
  | "message"
  | "chatReact"
  | "chatEdit"
  | "chatSend"
  | "choose"
  | "rename"
  | "switchServers"
  | "changeFace"
  | "changeInstructions"
  | "followers"
  | "follow"
  | "setFollowerMachines"
  | "changeFollower"
  | "choosePermissionMode"
  | "answerApproval"
  | "changeQueue"
  | "archive"
  | "pin"
  | "markRead"
  | "remindThread"
  | "stop"
  | "rewind"
  | "clear"
  | "warm"
  | "runAction"
  | "stopRunAction"
  | "boot"
  | "replyButton"
  | "pressReplyButton"
  | "delete"
  | "agent"
  | "pullRequest"
  | "turnChanges"
  | "workspaceTools"
  | "setDefaultMachine"
  | "githubImage"
  | "answerInbox"
  | "closeInbox"
  | "takeBackInbox"
  | "messageInbox"
  | "startInboxThread"
  | "markInboxItemRead"
  | "remindInboxItem"
  | "inboxItemHome"
  | "markInboxItemUnread"
  | "markInboxRead"
  | "inboxAttachment"
  | "agentPicture"
>;

export type PullRequestClient = Pick<
  HostedPullRequestClient,
  | "pullRequest"
  | "changes"
  | "overviewPullRequest"
  | "overviewChecks"
  | "overviewConversation"
  | "reviewOptions"
  | "viewed"
  | "action"
  | "generateChapters"
  | "githubImage"
>;

export type KeptModels = HeldKept<string, ModelsAnswer>;

export interface AgentsDependencies extends AccountGateDependencies {
  kernel: Pick<HostKernel, "emit" | "now"> & AccountGateDependencies["kernel"];
  client: AgentClient;
  pullRequests: PullRequestClient;
  ports: Pick<HostedAgentPortsClient, "list" | "shared" | "share" | "unshare">;
  accountId: () => string | undefined;
  kept: KeptContent;
  focus: WindowFocus;
  keptModels?: KeptModels;
  held?: HeldKeptStore | undefined;
  keptManagerThreads?: HeldKeptStore | undefined;
  keptPullRequests?: HeldKeptStore | undefined;
  /** Whether Instant surfaces is on in the workspace named; off where none is handed. */
  instantIn?: (workspaceId: string) => boolean;
  reader?: () => InboxReader | undefined;
  drawsGaps?: boolean;
  /** Whether the windows read a Manager chat's threads on their own (`ReadsThreadsApart`). */
  threadsApart?: boolean;
  inboxKeeping?: InboxKeeping;
  taskListKinds?: TaskListKinds;
  keptWords?: KeptWords;
  listed?: (txid: string | undefined) => Effect.Effect<void>;
  pullRequestListings?: Effect.Effect<Stream.Stream<PullRequestListing>, never, Scope.Scope>;
  pool: EntityPool;
  /** The agent the task list holds under `agentId`, with its workspace where the list names it. */
  agentListed?: (
    agentId: string,
  ) => (AgentSummary & { readonly workspaceId?: string | undefined }) | undefined;
  openedOutside?: (agentId: string) => Effect.Effect<void>;
  inboxNamed?: (
    taskIds: readonly string[],
    carried: TaskListLiveRows | undefined,
  ) => Effect.Effect<void>;
  coldMarked?: () => ((rows: TaskListLiveRows) => Effect.Effect<void>) | undefined;
  tasksListed?: (taskIds: readonly string[]) => readonly TaskSummary[];
  /** Whether Instant surfaces is on in any of the account's workspaces; off where none is named. */
  instantSurfaces?: () => boolean;
  recordProductEvent: RecordProductEvent;
}

const decodeOlderPage = Schema.decodeUnknownOption(INBOX_OLDER_READ.rows);

type PastFeedRows = typeof INBOX_OLDER_READ.rows.Type;

const decodeSearchHits = Schema.decodeUnknownOption(INBOX_SEARCH_READ.rows);

const ACCOUNT_ITEMS_ROW_KIND = {
  stamps: PRODUCT_ROW_KIND.INBOX_STAMPS,
  items: PRODUCT_ROW_KIND.INBOX_ITEMS,
  messages: PRODUCT_ROW_KIND.INBOX_MESSAGES,
  files: PRODUCT_ROW_KIND.INBOX_FILES,
} as const satisfies Record<AccountItemsPart, ProductRowKind>;

/** The account inbox with nothing in it, marked kept: what a kept answer withdrawn stands as until the service answers. */
const NOTHING_KEPT: AgentAccountInboxAnswerView = {
  items: [],
  tasks: [],
  cursor: "",
  readAt: 0,
  kept: true,
};

function inboxTaskIds(answer: AccountInboxAnswer): readonly string[] {
  return [
    ...new Set([
      ...answer.items.flatMap((item) => (item.taskId === null ? [] : [item.taskId])),
      ...answer.tasks.map((task) => task.taskId),
    ]),
  ];
}

type AgentsActs = HostActTable<typeof AGENT_INBOX_ACTS> &
  HostActTable<typeof AGENT_INBOX_FOLLOWS> &
  HostActTable<Omit<typeof AGENT_ACTS, "HOSTS_THIS_MAC_SET" | AccountAsksAgentAct>> &
  HostActTable<Omit<typeof AGENT_FOLLOWS, AccountAsksAgentFollow>> &
  HostActTable<typeof CHAPTERS_ACTS> &
  HostActTable<typeof CHAPTERS_FOLLOWS> &
  HostActTable<typeof PULL_REQUEST_ACTS> &
  HostActTable<typeof PULL_REQUEST_FOLLOWS>;

export interface AgentsComposer extends Composer {
  readonly acts: AgentsActs;
  readonly modelsMoved: Effect.Effect<void>;
  /** Withdraws the kept Inbox counts laid where Instant surfaces is now off and the service has not yet answered. */
  readonly instantMoved: Effect.Effect<void>;
  readonly open: Effect.Effect<void>;
  readonly openInbox: Effect.Effect<void>;
  readonly reset: Effect.Effect<void>;
  readonly queueable: readonly AnyWrite[];
  readonly refused: {
    readonly kept: () => readonly unknown[];
    readonly moves: Stream.Stream<void>;
    readonly restored: (account: string, kept: readonly unknown[]) => Effect.Effect<void>;
    readonly forgotten: Effect.Effect<void>;
  };
}

const INBOX_QUEUED_WRITE = {
  ANSWER: "agents.inboxAnswer",
  CLOSE: "agents.inboxClose",
  READ_STATE: "agents.inboxReadState",
  REMIND: "agents.inboxSnooze",
  READ_ALL: "agents.inboxReadAll",
} as const;

function reminderBody(
  until: number | null,
  messageId: string | undefined,
  dueAt: number | undefined,
): InboxItemRemindRequest {
  if (until === null) return dueAt === undefined ? { until } : { until, dueAt };

  return messageId === undefined ? { until } : { until, messageId };
}

function transcriptKeyOf({ agentId, callId }: AgentTranscriptKey): TranscriptKey {
  return new TranscriptKey({ agentId, callId });
}

function repositoryPartsTold(
  emit: HostKernel["emit"],
): RepositoryPullRequestPartsDependencies["tell"] {
  const follow = PULL_REQUEST_FOLLOWS.PULL_REQUESTS_PART_FOLLOW;

  return {
    [LIVE_READ.REPOSITORY_PULL_REQUEST]: liveTold(emit, follow),
    [LIVE_READ.REPOSITORY_PULL_REQUEST_CHECKS]: liveTold(
      emit,
      follow,
      LIVE_READ.REPOSITORY_PULL_REQUEST_CHECKS,
    ),
    [LIVE_READ.REPOSITORY_PULL_REQUEST_CONVERSATION]: liveTold(
      emit,
      follow,
      LIVE_READ.REPOSITORY_PULL_REQUEST_CONVERSATION,
    ),
    [LIVE_READ.REPOSITORY_PULL_REQUEST_PUBLISHED]: liveTold(
      emit,
      follow,
      LIVE_READ.REPOSITORY_PULL_REQUEST_PUBLISHED,
    ),
    [LIVE_READ.REPOSITORY_REVIEW_OPTIONS]: liveTold(
      emit,
      follow,
      LIVE_READ.REPOSITORY_REVIEW_OPTIONS,
    ),
    [LIVE_READ.REPOSITORY_PULL_REQUEST_VIEWED]: liveTold(
      emit,
      follow,
      LIVE_READ.REPOSITORY_PULL_REQUEST_VIEWED,
    ),
    [LIVE_READ.REPOSITORY_PULL_REQUEST_CHANGES]: liveTold(
      emit,
      follow,
      LIVE_READ.REPOSITORY_PULL_REQUEST_CHANGES,
    ),
  };
}

const isCommitSha = Schema.is(commitShaSchema);

function isKeptImage(src: string): boolean {
  const image = githubImageOf(src);

  if (image?.source === GITHUB_IMAGE_SOURCE.ASSET) return true;

  return image?.source === GITHUB_IMAGE_SOURCE.FILE && isCommitSha(image.ref);
}

/** Whether Instant surfaces is on in the workspace of the task, as the list holds it; off for a task it holds not. */
function taskInstant(dependencies: AgentsDependencies, taskId: string): boolean {
  const workspaceId = dependencies.tasksListed?.([taskId])[0]?.workspaceId;

  return workspaceId !== undefined && dependencies.instantIn?.(workspaceId) === true;
}

/** Whether Instant surfaces is on in the workspace of the Manager `agentId` names, as the task list holds it, which its chat and its threads keep their older pages behind; off where the list holds it not. */
function managerInstant(dependencies: AgentsDependencies, agentId: string): boolean {
  const workspaceId = dependencies.agentListed?.(agentId)?.workspaceId;

  return workspaceId !== undefined && dependencies.instantIn?.(workspaceId) === true;
}

/**
 * Whether Instant surfaces is on in the workspace of `agentId`'s task, as the
 * task list holds it, behind which its transcript keeps more across a launch
 * (`keptTranscripts`) and its tools and origin are kept at all; off where the
 * list holds neither the agent nor its task, as for an agent opened from
 * outside it or a Manager, which keeps as it did before.
 */
function transcriptInstant(dependencies: AgentsDependencies, agentId: string): boolean {
  const taskId = dependencies.agentListed?.(agentId)?.taskId;

  if (taskId === null || taskId === undefined) return false;

  return taskInstant(dependencies, taskId);
}

/**
 * Whether Instant surfaces is on where the transcript `key` names is kept
 * behind it (`keptTranscripts`): an agent's own, its task's workspace, as
 * `transcriptInstant` reads it; a worker's, its agent's task's workspace too,
 * or, for an agent with no task, such as a Manager, the agent's own
 * workspace as the task list holds it, which its chat and threads keep
 * behind (`managerInstant`).
 */
function heldTranscriptInstant(
  dependencies: AgentsDependencies,
  { agentId, callId }: { readonly agentId: string; readonly callId?: string | undefined },
): boolean {
  if (callId !== undefined && dependencies.agentListed?.(agentId)?.taskId === null) {
    return managerInstant(dependencies, agentId);
  }

  return transcriptInstant(dependencies, agentId);
}

export function composeAgents(
  dependencies: AgentsDependencies,
): Effect.Effect<AgentsComposer, never, Scope.Scope | HttpClient.HttpClient> {
  return Effect.gen(function* () {
    const countDropped = droppedRowsCount(dependencies.recordProductEvent);
    const http = yield* HttpClient.HttpClient;
    const asked = askedOf(dependencies, http);
    const { client } = dependencies;

    const loopStalls = yield* Effect.serviceOption(PlatformLoopStalls);

    const besidePlatform = <A, E, R>(follow: Effect.Effect<A, E, R>) =>
      Option.match(loopStalls, {
        onNone: () => follow,
        onSome: (stalls) => Effect.provideService(follow, PlatformLoopStalls, stalls),
      });

    const transcripts = yield* transcriptFollows({
      seal: (key, poll, userId, after, cursor) =>
        asked(
          dependencies.client.liveRead(
            AGENT_TRANSCRIPT_READ,
            {
              id: key.agentId,
              userId,
              ...(cursor === undefined ? undefined : { cursor }),
              ...(key.callId === undefined ? undefined : { call: key.callId }),
            },
            poll ? { after } : undefined,
          ),
        ),
      accountId: dependencies.accountId,
    });

    const gate = gateOf(dependencies);

    const queues = yield* agentQueues(
      dependencies.pool,
      dependencies.accountId,
      dependencies.agentListed,
    );

    const transcriptSlice = yield* heldSlice<typeof LIVE_READ.TRANSCRIPT, TranscriptKey>({
      empty: NO_TRANSCRIPTS,
      path: (key) => [key.agentId, key.callId ?? OWN_TRANSCRIPT],
      gate,
      follow: (key, answers) =>
        Effect.scoped(
          Effect.flatMap(
            key.callId === undefined
              ? queues.held(key.agentId, answers)
              : Effect.succeed(heldTranscript(answers)),
            (held) =>
              besidePlatform(
                followTranscript(
                  transcripts,
                  key,
                  {
                    newest: () => asked(client.messagesNewest(key.agentId, key.callId, true)),
                    after: (after) =>
                      asked(client.messagesNow(key.agentId, after, key.callId, true)),
                  },
                  held,
                  dependencies.drawsGaps === true,
                ),
              ),
          ),
        ),
      tell: liveTold(dependencies.kernel.emit, AGENT_FOLLOWS.AGENTS_TRANSCRIPT),
      pause: true,
      budget: { reads: HELD_TRANSCRIPTS, bytes: HELD_BYTES, bytesEach: HELD_BYTES_EACH },
      kept:
        dependencies.held === undefined
          ? NOT_STORED
          : keptTranscripts(dependencies.held, (key) => heldTranscriptInstant(dependencies, key)),
      denied: transcriptDenied,
    });

    const accountWide = accountWideReads();

    const inboxCursors = scopeInboxCursors();
    const scopeInstant = (scope: InboxScopeKey) => taskInstant(dependencies, scope.id);

    const inboxes = yield* scopeInboxes({
      seal: (scope, poll, userId, after, sync) =>
        asked(
          client.liveRead(
            TASK_INBOX_READ,
            { id: scope.id, userId, ...(sync === undefined ? undefined : { sync }) },
            poll ? { after } : undefined,
          ),
        ),
      accountId: dependencies.accountId,
      pool: dependencies.pool,
      bySync: scopeInstant,
      cursors: inboxCursors,
    });

    const accounts = yield* accountInboxes({
      seal: (userId, poll, after, carry) =>
        asked(
          client.liveRead(
            ACCOUNT_INBOX_READ,
            carry === true
              ? { userId, [ACCOUNT_INBOX_OUTSIDE.QUERY]: ACCOUNT_INBOX_OUTSIDE.CARRY }
              : { userId },
            poll ? { after } : undefined,
          ),
        ),
      pool: dependencies.pool,
      accountWide,
      kept: dependencies.held === undefined ? undefined : keptAccountInbox(dependencies.held),
      keeps: () => dependencies.instantSurfaces?.() === true,
      ...(dependencies.inboxKeeping === undefined
        ? undefined
        : { inboxKeeping: dependencies.inboxKeeping }),
    });

    const tellItems = (read: AppInboxRead) =>
      Effect.sync(() => dependencies.kernel.emit(GATEWAY_EVENT.INBOX_ITEMS_CHANGED, carried(read)));

    const older = olderInboxItems({
      pool: dependencies.pool,
      ...(dependencies.inboxKeeping === undefined
        ? undefined
        : { inboxKeeping: dependencies.inboxKeeping }),
      tell: (read) => dependencies.kernel.emit(GATEWAY_EVENT.INBOX_OLDER_CHANGED, carried(read)),
      tellFound: (found) =>
        dependencies.kernel.emit(GATEWAY_EVENT.INBOX_FOUND_CHANGED, carried(found)),
    });

    const olderKeep = inboxOlderKeep({
      older,
      kept: dependencies.held === undefined ? undefined : keptInboxOlder(dependencies.held),
      instantIn: (workspaceId) => dependencies.instantIn?.(workspaceId) === true,
    });

    const searchFibers = yield* FiberSet.make<void>();

    const holders = yield* holderInboxes(inboxes, {
      gate,
      tell: liveTold(dependencies.kernel.emit, AGENT_INBOX_FOLLOWS.AGENTS_INBOX_FOLLOW),
      kept:
        dependencies.held === undefined
          ? NOT_STORED
          : gatedKept(
              keptScopeInboxes(dependencies.held, inboxCursors, dependencies.accountId),
              scopeInstant,
            ),
    });

    const refusals = pullRequestRefusals(dependencies.keptPullRequests);

    const repositoryChapters = yield* heldRepositoryChapters({
      seal: (key, poll, userId, after) =>
        asked(
          client.liveRead(
            REPOSITORY_PULL_REQUEST_CHAPTERS_READ,
            {
              workspaceId: key.workspaceId,
              repository: key.repository,
              number: String(key.number),
              userId,
            },
            poll ? { after } : undefined,
          ),
        ),
      accountId: dependencies.accountId,
      gate,
      tell: liveTold(dependencies.kernel.emit, CHAPTERS_FOLLOWS.CHAPTERS_REPOSITORY_FOLLOW),
      refusals,
    });

    const origins = yield* heldAgentOrigins({
      seal: (agentId, poll, userId, after) =>
        asked(
          client.liveRead(AGENT_ORIGIN_READ, { id: agentId, userId }, poll ? { after } : undefined),
        ),
      accountId: dependencies.accountId,
      gate,
      tell: liveTold(dependencies.kernel.emit, AGENT_FOLLOWS.AGENTS_ORIGIN_FOLLOW),
      held: dependencies.held,
      instant: (agentId) => transcriptInstant(dependencies, agentId),
    });

    const followers = yield* heldAgentFollowers({
      seal: (agentId, userId, poll, after) =>
        asked(
          client.liveRead(
            AGENT_FOLLOWERS_READ,
            { id: agentId, userId },
            poll ? { after } : undefined,
          ),
        ),
      accountId: dependencies.accountId,
      gate,
      pool: dependencies.pool,
      tell: liveTold(dependencies.kernel.emit, AGENT_FOLLOWS.AGENTS_FOLLOWERS_FOLLOW),
      held: dependencies.held,
      instantIn: dependencies.instantIn,
    });

    const threadsOlder = yield* heldThreadsOlder({
      gate,
      instantIn: (workspaceId) => dependencies.instantIn?.(workspaceId) === true,
      held: dependencies.held,
      tell: liveTold(
        dependencies.kernel.emit,
        AGENT_INBOX_FOLLOWS.AGENTS_INBOX_THREAD_OLDER_FOLLOW,
      ),
    });

    const managerChats = yield* heldManagerChats({
      seal: ({ agentId, userId, before }, poll, after) =>
        asked(
          client.liveRead(
            MANAGER_CHAT_READ,
            {
              id: agentId,
              userId,
              ...(before === undefined ? undefined : { before: String(before) }),
              ...(dependencies.threadsApart === true
                ? { [MANAGER_CHAT_PAGING.QUERY]: MANAGER_CHAT_PAGING.TOP }
                : undefined),
            },
            poll ? { after } : undefined,
          ),
        ),
      accountId: dependencies.accountId,
      gate,
      now: dependencies.kernel.now,
      tell: liveTold(dependencies.kernel.emit, AGENT_FOLLOWS.AGENTS_MANAGER_CHAT_FOLLOW),
      held: dependencies.held,
      drawsGaps: dependencies.drawsGaps === true,
      threadsApart: dependencies.threadsApart === true,
      sealThread: ({ agentId, root, userId, before }, poll, after) =>
        asked(
          client.liveRead(
            MANAGER_CHAT_THREAD_READ,
            {
              id: agentId,
              root,
              userId,
              ...(before === undefined ? undefined : { before: String(before) }),
            },
            poll ? { after } : undefined,
          ),
        ),
      tellThreads: liveTold(
        dependencies.kernel.emit,
        AGENT_FOLLOWS.AGENTS_MANAGER_CHAT_THREAD_FOLLOW,
      ),
      instant: (agentId) => managerInstant(dependencies, agentId),
    });

    const managerThreads = yield* heldManagerThreads({
      seal: (userId, poll, after, before) =>
        asked(
          client.liveRead(
            MANAGER_THREADS_READ,
            { userId, ...(before === undefined ? undefined : { before: String(before) }) },
            poll ? { after } : undefined,
          ),
        ),
      accountId: dependencies.accountId,
      gate,
      now: dependencies.kernel.now,
      // Note that the threads stand beside the pool, so a mark the account writes is drawn over every page told while it stands; one written while Instant surfaces is off stands on no write of this kind, so what is told is the very page.
      tell: yield* besidePool(
        dependencies.pool,
        MANAGER_THREADS_KIND,
        liveTold(dependencies.kernel.emit, AGENT_FOLLOWS.AGENTS_MANAGER_THREADS_FOLLOW),
      ),
      held: dependencies.keptManagerThreads,
      // Note that the threads are the account's, across every workspace it is in, and belong to none, so they are held behind Instant surfaces on in any of them.
      instant: () => dependencies.instantSurfaces?.() === true,
    });

    const managerThreadsHold = yield* accountHeld(managerThreads, dependencies.accountId);

    const sessionReads = yield* accountReads<LiveRead>(
      () => (gate() ? dependencies.accountId() : undefined),
      tellItems(UNREAD),
    );

    const followItems = (userId: string) =>
      Effect.scoped(Effect.andThen(older.stand, followAccount(userId)));

    const followAccount = (userId: string) =>
      followAccountItems(
        {
          seal: (account, sync, paged) =>
            asked(
              client.liveRead(
                INBOX_ITEMS_READ,
                {
                  userId: account,
                  ...(sync === undefined ? undefined : { sync }),
                  ...(paged ? { [INBOX_THREADS.QUERY]: INBOX_THREADS.PAGED } : undefined),
                },
                {},
              ),
            ),
          // Note that the threads are read paged only behind Instant surfaces, so with it off each moved item's thread comes whole as before.
          // Note that one read answers the account's items across every workspace it is in, paged or whole alike, and an item of a workspace it is off in could be laid as before only by reading its thread again by itself, so the read pages behind Instant surfaces on in any of them.
          pagesThreads: () => dependencies.instantSurfaces?.() === true,
          thread: (account) => (itemId) =>
            asked(client.liveRead(INBOX_THREAD_READ, { userId: account, id: itemId }, {})),
          pool: dependencies.pool,
          accountWide,
          dropped: (part, count) => countDropped(ACCOUNT_ITEMS_ROW_KIND[part], count),
          ...(dependencies.inboxKeeping === undefined
            ? undefined
            : { inboxKeeping: dependencies.inboxKeeping }),
          ...(dependencies.keptWords === undefined
            ? undefined
            : { keptWords: dependencies.keptWords }),
          carried: older.carried,
          ...(dependencies.tasksListed === undefined
            ? undefined
            : { tasksListed: dependencies.tasksListed }),
        },
        userId,
        tellItems,
      );

    const preferences = yield* heldAccountPreferences({
      seal: (userId, poll, after) =>
        asked(client.liveRead(ACCOUNT_PREFERENCES_READ, { userId }, poll ? { after } : undefined)),
      gate,
      pool: dependencies.pool,
      tell: (held: AppAccountPreferences) =>
        dependencies.kernel.emit(GATEWAY_EVENT.ACCOUNT_PREFERENCES_CHANGED, carried(held)),
      kept: dependencies.held === undefined ? undefined : keptAccountPreferences(dependencies.held),
    });

    const holdPreferences = (userId: string) =>
      Effect.scoped(Effect.andThen(preferences.hold(userId), Effect.never));

    const accountFollow = yield* FiberHandle.make();
    const accountLaid = yield* FiberHandle.make();
    const mainThreadsHold = yield* FiberHandle.make();
    const fetched = yield* fetchedReads(dependencies, asked);

    const parts = yield* agentPullRequests({
      gate,
      focus: dependencies.focus,
      ask: (agentId) => asked(client.pullRequest(agentId)),
      listings: dependencies.pullRequestListings ?? Effect.succeed(Stream.empty),
      tell: liveTold(dependencies.kernel.emit, AGENT_FOLLOWS.AGENTS_PULL_REQUEST_FOLLOW),
      // Note that an agent's published line is kept by the workspace of its task, as its transcript is, so an agent the list holds not keeps as before.
      kept: dependencies.held === undefined ? undefined : keptAgentPublished(dependencies.held),
      instantOf: (agentId) => transcriptInstant(dependencies, agentId),
    });

    const { pullRequests } = dependencies;

    const repositoryParts = yield* repositoryPullRequestParts({
      gate,
      focus: dependencies.focus,
      ask: {
        pullRequest: (key) => asked(pullRequests.overviewPullRequest(key)),
        checks: (key) => asked(pullRequests.overviewChecks(key)),
        conversation: (key, paging) => asked(pullRequests.overviewConversation(key, paging)),
        published: (key) => asked(pullRequests.pullRequest(key)),
        reviewOptions: (key) => asked(pullRequests.reviewOptions(key)),
        viewed: (key) => asked(pullRequests.viewed(key)),
        changes: (key) => asked(pullRequests.changes(key)),
      },
      moved: {
        seal: (key, poll, userId, after) =>
          asked(
            client.liveRead(
              REPOSITORY_PULL_REQUEST_MOVED_READ,
              {
                workspaceId: key.workspaceId,
                repository: key.repository,
                number: String(key.number),
                userId,
              },
              poll ? { after } : undefined,
            ),
          ),
        accountId: dependencies.accountId,
      },
      refusals,
      instantIn: dependencies.instantIn,
      tell: repositoryPartsTold(dependencies.kernel.emit),
    });

    return composed(
      dependencies,
      http,
      { transcripts, slice: transcriptSlice, queues },
      { inboxes, holders, accountWide },
      { accounts, followed: accountFollow, laid: accountLaid, threadsHeld: mainThreadsHold },
      {
        reads: sessionReads,
        followItems,
        preferences,
        holdPreferences,
        older,
        olderKeep,
        searchFibers,
      },
      {
        repositoryChapters,
        origins,
        followers,
        threadsOlder,
        managerChats,
        managerThreads,
        managerThreadsHold,
      },
      fetched,
      { parts, repositoryParts },
    );
  });
}

interface Transcripts {
  readonly transcripts: TranscriptFollows;
  readonly slice: HeldSlice<TranscriptKey> & HeldRows<TranscriptKey, AppTranscript>;
  readonly queues: AgentQueues;
}

interface ScopeFollows {
  readonly inboxes: ScopeInboxes;
  readonly holders: HeldSlice<InboxScopeKey>;
  readonly accountWide: AccountWideReads;
}

interface AccountFollow {
  readonly accounts: AccountInboxes;
  readonly followed: FiberHandle.FiberHandle;
  /** The kept answer laid while the account's follow has not yet answered (`layKept`). */
  readonly laid: FiberHandle.FiberHandle;
  readonly threadsHeld: FiberHandle.FiberHandle;
}

interface SessionReads {
  readonly reads: AccountReads<LiveRead>;
  readonly followItems: (userId: string) => Effect.Effect<void>;
  readonly preferences: HeldSlice<string>;
  readonly holdPreferences: (userId: string) => Effect.Effect<void>;
  readonly older: OlderInboxItems;
  readonly olderKeep: InboxOlderKeep;
  readonly searchFibers: FiberSet.FiberSet<void>;
}

interface SearchAsked {
  readonly query: string;
  readonly answered: Deferred.Deferred<AgentInboxSearchAnswer>;
}

interface PlaceSearches {
  latest: string | undefined;
  waiting: SearchAsked | undefined;
  out: boolean;
}

const SEARCH_REPLACED = { replaced: true } as const;

interface LiveFollows {
  readonly repositoryChapters: HeldSlice<RepositoryPullRequestKey>;
  readonly origins: HeldSlice<string>;
  readonly followers: HeldAgentFollowers;
  readonly threadsOlder: HeldSlice<InboxThreadOlderKey> &
    HeldRows<InboxThreadOlderKey, InboxThreadOlder>;
  readonly managerChats: HeldManagerChats;
  readonly managerThreads: HeldManagerThreads;
  readonly managerThreadsHold: AccountHeld;
}

interface PartsHeld {
  readonly parts: PullRequestParts<{ readonly agentId: string }>;
  readonly repositoryParts: RepositoryPullRequestParts;
}

interface FetchedReads {
  readonly tools: HeldFetch<string, WorkspaceToolsAnswer>;
  readonly models: HeldFetch<string, ModelsAnswer>;
  readonly modelsHold: AccountHeld;
  readonly shownAgents: HeldFetch<string, AgentPage>;
  readonly replyButtons: HeldFetch<ReplyButtonKey, ReplyButtonView>;
  readonly turnChanges: HeldFetch<TurnChangesKey, AgentTurnChangesAnswerView>;
}

const KEPT_SHOWN_AGENTS = 40;

function keptAgentOf({ origin: _origin, ...agent }: AgentPage): AgentPage {
  return agent;
}

function choiceShown(
  shownAgents: HeldFetch<string, AgentPage>,
  agentId: string,
  { model, effort, contextWindow }: Omit<AgentChooseParams, "agentId">,
): Effect.Effect<void> {
  return Effect.suspend(() => {
    const held = shownAgents.rowsOf(agentId);

    if (held === undefined) return Effect.void;
    const { contextWindow: _, ...rest } = held;
    const chosen = { ...rest, model, effort };

    return shownAgents.answered(
      agentId,
      contextWindow === undefined ? chosen : { ...chosen, contextWindow },
    );
  });
}

function keptShownAgents(store: HeldKeptStore): HeldKept<string, AgentPage> {
  return keptHeld(store, {
    read: "shownAgent",
    version: 1,
    entries: KEPT_SHOWN_AGENTS,
    keyOf: (agentId: string) => agentId,
    schema: agentPageAnswerSchema.fields.agent,
    keptOf: keptAgentOf,
    rowsOf: (agent: AgentPage) => agent,
  });
}

class ReplyButtonKey extends Data.Class<{
  readonly agentId: string;
  readonly buttonId: string;
}> {}

function buttonRefused(cause: FailureFacts | undefined): FailureFacts {
  return {
    ...(cause ?? { _tag: FAILURE_FACT.HOSTED_REFUSED }),
    refusal: HOSTED_API_ERROR.NOT_FOUND,
  };
}

/** How many agents keep their reply buttons across a launch, the oldest kept let go first. */
const KEPT_REPLY_BUTTON_AGENTS = 200;

/** How many reply buttons each agent keeps, the earliest kept let go first. */
const KEPT_REPLY_BUTTONS_EACH = 20;

/**
 * Each agent's reply buttons last read, kept by the agent and within it by
 * the button (`keptNested`). Note that the read is named anew
 * (`replyButtons`), since the one keyed by both ids (`replyButton`) kept
 * another shape.
 */
function keptReplyButtons(store: HeldKeptStore): HeldKept<ReplyButtonKey, ReplyButtonView> {
  return keptNested(store, {
    read: "replyButtons",
    version: 1,
    entries: KEPT_REPLY_BUTTON_AGENTS,
    each: KEPT_REPLY_BUTTONS_EACH,
    outerOf: ({ agentId }: ReplyButtonKey) => agentId,
    innerOf: ({ buttonId }: ReplyButtonKey) => buttonId,
    schema: replyButtonViewSchema,
  });
}

/** How many agents keep their tools across a launch, the oldest kept let go first. */
const KEPT_WORKSPACE_TOOLS = 50;

function keptWorkspaceTools(store: HeldKeptStore): HeldKept<string, WorkspaceToolsAnswer> {
  return keptHeld(store, {
    read: "workspace-tools",
    version: 1,
    entries: KEPT_WORKSPACE_TOOLS,
    keyOf: (agentId: string) => agentId,
    schema: workspaceToolsAnswerSchema,
    keptOf: (tools: WorkspaceToolsAnswer) => tools,
    rowsOf: (tools): WorkspaceToolsAnswer => tools,
  });
}

/** One turn's changed files as the windows hold them: the agent, and the line that opened the turn. */
class TurnChangesKey extends Data.Class<{
  readonly agentId: string;
  readonly messageId: string;
}> {}

/**
 * How many agents keep their turns' changed files on the device, how many
 * turns each keeps, and the most one turn may come to in characters of JSON;
 * a turn past it is read as before. Note that a turn's files carry their
 * patches, so the bound is a file's (`repository-file-reads.ts`), and the
 * 40 turns of four agents at their fullest come to under a third of the
 * store's whole room (`held-kept.ts`), while a reader working in one agent
 * keeps its ten latest.
 */
const KEPT_TURN_CHANGES = { AGENTS: 4, EACH: 10, CHARACTERS: 128 * 1024 } as const;

/** Whether a turn's changes were refused for good: the agent or the checkout the turn started from is gone. */
function turnChangesGone(answer: AgentTurnChangesAnswerView): boolean {
  return (
    "failure" in answer &&
    (answer.failure === AGENT_CALL_FAILURE.NOT_FOUND ||
      answer.failure === AGENT_CALL_FAILURE.CHECKOUT_SNAPSHOT_MISSING)
  );
}

/**
 * A turn's changed files kept on the device, by the agent and within it by
 * the line that opened the turn (`keptNested`); a refusal is never kept
 * (`denied`), and one that reached here would not encode, so it is left
 * unkept. Note that version 2 lets go of the turns version 1 kept under
 * both ids joined as one key.
 */
function keptTurnChanges(
  store: HeldKeptStore,
): HeldKept<TurnChangesKey, AgentTurnChangesAnswerView> {
  return keptNested(store, {
    read: "agentTurnChanges",
    version: 2,
    entries: KEPT_TURN_CHANGES.AGENTS,
    each: KEPT_TURN_CHANGES.EACH,
    characters: KEPT_TURN_CHANGES.CHARACTERS,
    outerOf: ({ agentId }: TurnChangesKey) => agentId,
    innerOf: ({ messageId }: TurnChangesKey) => messageId,
    schema: agentTurnChangesAnswerViewSchema,
  });
}

function fetchedReads(
  dependencies: AgentsDependencies,
  asked: Asked,
): Effect.Effect<FetchedReads, never, Scope.Scope> {
  return Effect.gen(function* () {
    const { client, kernel, focus, accountId } = dependencies;
    const gate = gateOf(dependencies);

    const tools = yield* heldFetch<typeof LIVE_READ.WORKSPACE_TOOLS, string>({
      kept:
        dependencies.held === undefined
          ? NOT_STORED
          : gatedKept(keptWorkspaceTools(dependencies.held), (agentId) =>
              transcriptInstant(dependencies, agentId),
            ),
      empty: NO_KEYS_HELD,
      path: (agentId) => [agentId],
      gate,
      focus,
      fetch: (agentId) =>
        Effect.map(asked(client.workspaceTools(agentId)), (answer) =>
          "failure" in answer ? Option.none() : Option.some(answer),
        ),
      tell: yield* besidePoolByKey(
        dependencies.pool,
        AGENT_TOOLS_KIND,
        liveTold(kernel.emit, AGENT_FOLLOWS.AGENTS_WORKSPACE_TOOLS_FOLLOW),
      ),
    });

    const modelsAsked = Effect.suspend(() =>
      Effect.map(asked(client.models()), (answer) =>
        "failure" in answer ? Option.none() : Option.some(answer),
      ),
    );

    const models = yield* heldFetch<typeof LIVE_READ.MODELS, string>({
      empty: NO_KEYS_HELD,
      path: (userId) => [userId],
      gate,
      focus,
      fetch: (userId) => (userId === accountId() ? modelsAsked : Effect.succeed(Option.none())),
      kept:
        dependencies.keptModels === undefined
          ? NOT_STORED
          : { ...dependencies.keptModels, shared: true },
      tell: liveTold(kernel.emit, AGENT_FOLLOWS.AGENTS_MODELS_FOLLOW),
    });

    const shownAgents = yield* heldFetch<typeof LIVE_READ.SHOWN_AGENTS, string>({
      empty: NO_KEYS_HELD,
      path: (agentId) => [agentId],
      gate,
      focus,
      fetch: (agentId) =>
        Effect.flatMap(asked(client.agent(agentId)), (answer) =>
          "failure" in answer
            ? answer.failure === AGENT_CALL_FAILURE.NOT_FOUND
              ? Effect.fail(agentGoneFacts(answer.cause))
              : unfetched(answer.cause)
            : Effect.succeed(Option.some(answer.agent)),
        ),
      kept: dependencies.held === undefined ? NOT_STORED : keptShownAgents(dependencies.held),
      refuses: isAgentGone,
      tell: liveTold(kernel.emit, AGENT_FOLLOWS.AGENTS_SHOWN_FOLLOW),
    });

    const replyButtons = yield* heldFetch<typeof LIVE_READ.REPLY_BUTTONS, ReplyButtonKey>({
      empty: NO_KEYS_HELD,
      path: ({ agentId, buttonId }) => [agentId, buttonId],
      gate,
      focus,
      fetch: (key) =>
        Effect.flatMap(asked(client.replyButton(key)), (answer) => {
          if (!("failure" in answer)) return Effect.succeed(Option.some(answer));

          return answer.failure === AGENT_CALL_FAILURE.NOT_FOUND
            ? Effect.fail(buttonRefused(answer.cause))
            : unfetched(answer.cause);
        }),
      kept: dependencies.held === undefined ? NOT_STORED : keptReplyButtons(dependencies.held),
      refuses: (cause) => cause.refusal === HOSTED_API_ERROR.NOT_FOUND,
      tell: liveTold(kernel.emit, AGENT_FOLLOWS.AGENTS_REPLY_BUTTON_FOLLOW),
    });

    // Note that files drawn stand through a failure that may pass, the agent's Mac away among them, since a finished turn's changes do not move; only the agent or its checkout gone replaces them.
    const turnChanges = yield* heldFetch<typeof LIVE_READ.AGENT_TURN_CHANGES, TurnChangesKey>({
      empty: NO_KEYS_HELD,
      path: ({ agentId, messageId }) => [agentId, messageId],
      gate,
      focus,
      fetch: ({ agentId, messageId }, held) =>
        Effect.flatMap(
          asked(client.turnChanges(agentId, messageId)),
          (answer): Effect.Effect<Option.Option<AgentTurnChangesAnswerView>, FailureFacts> => {
            if (!("failure" in answer)) return Effect.succeed(Option.some(answer));

            const drawn = held !== undefined && "files" in held;

            return answer.failure === AGENT_CALL_FAILURE.UNANSWERED ||
              (drawn && !turnChangesGone(answer))
              ? unfetched(answer.cause)
              : Effect.succeed(Option.some(answer));
          },
        ),
      kept:
        dependencies.held === undefined
          ? NOT_STORED
          : gatedKept(keptTurnChanges(dependencies.held), (key) =>
              transcriptInstant(dependencies, key.agentId),
            ),
      denied: (answer) => "failure" in answer,
      keptFails: true,
      tell: liveTold(kernel.emit, AGENT_FOLLOWS.AGENTS_TURN_CHANGES_FOLLOW),
    });

    return {
      tools,
      models,
      modelsHold: yield* accountHeld(models, accountId),
      shownAgents,
      replyButtons,
      turnChanges,
    };
  });
}

function composed(
  dependencies: AgentsDependencies,
  http: HttpClient.HttpClient,
  { transcripts, slice: transcriptSlice, queues }: Transcripts,
  { inboxes, holders, accountWide }: ScopeFollows,
  {
    accounts,
    followed: accountFollow,
    laid: accountLaid,
    threadsHeld: mainThreadsHold,
  }: AccountFollow,
  {
    reads: sessionReads,
    followItems,
    preferences,
    holdPreferences,
    older,
    olderKeep,
    searchFibers,
  }: SessionReads,
  {
    repositoryChapters,
    origins,
    followers,
    threadsOlder,
    managerChats,
    managerThreads,
    managerThreadsHold,
  }: LiveFollows,
  { tools, models, modelsHold, shownAgents, replyButtons, turnChanges }: FetchedReads,
  { parts, repositoryParts }: PartsHeld,
): AgentsComposer {
  const { client, kernel, kept, pullRequests } = dependencies;
  const listKinds = dependencies.taskListKinds ?? taskListKinds(TASK_LIST_KEEPING.WHOLE);
  const gate = gateOf(dependencies);
  const gateKept = () => gateClosed(closedBy(dependencies) ?? GATE_CLOSED_BY.NO_ACCOUNT);
  const asked = askedOf(dependencies, http);

  // Note that the answer is laid on the agent's tools before the write stands down, so the read already tells the service's default.
  const defaultMachine = ({ agentId, machineId }: DefaultMachinePick) =>
    Effect.tap(asked(client.setDefaultMachine(agentId, machineId)), (answer) =>
      "failure" in answer ? Effect.void : tools.answered(agentId, answer),
    );

  /**
   * A follower write, drawn over its Manager's followers at once where a
   * window holds them and Instant surfaces is on in their workspace, held to
   * the account that asked it; sent and answered as the service answers it
   * where not, as before the followers were followed.
   */
  const followersAtOnce =
    <Input extends { readonly agentId: string }>(
      move: (input: Input, accountId: string) => FollowerMove,
      send: (input: Input) => Effect.Effect<AgentFollowersAnswerView>,
    ) =>
    (input: Input): Effect.Effect<AgentFollowersAnswerView> =>
      Effect.suspend(() => {
        const accountId = dependencies.accountId();
        const workspaceId = followers.workspaceOf(input.agentId);

        if (
          accountId === undefined ||
          workspaceId === undefined ||
          dependencies.instantIn?.(workspaceId) !== true
        ) {
          return send(input);
        }

        const drawn = move(input, accountId);

        return dependencies.pool.write(
          heldToAccount(
            followerWrite(
              () => drawn,
              () => send(input),
              kernel.now,
            ),
            dependencies.accountId,
            gateClosed(GATE_CLOSED_BY.NO_ACCOUNT),
          ),
          { input: undefined, accountId },
        );
      });

  const keptAsked = <Key extends KeptKey, Answer>(
    key: Key,
    call: Effect.Effect<Answer, never, HttpClient.HttpClient>,
    carries: (answer: Answer | GateClosed) => KeptAnswer<Key> | undefined,
  ) => (gate() ? kept.answer(key, dependencies.accountId, asked(call), carries) : asked(call));

  const listed = dependencies.listed ?? (() => Effect.void);

  const olderUnanswered = { failure: AGENT_CALL_FAILURE.UNANSWERED } as const;

  /**
   * Whether Instant surfaces is on in the workspace of the inbox item `itemId`,
   * as the task list holds its task, or else its agent. Note that an item
   * whose task and agent the list holds not reads it as on in any of the
   * account's workspaces, as before, since the window asks for its thread's
   * older page only where it is on in the item's workspace
   * (`useThreadOlder`).
   */
  const itemInstant = (itemId: string): boolean => {
    const item =
      dependencies.pool.row(INBOX_THREAD, itemId) ??
      dependencies.pool.row(INBOX_ITEM, itemId) ??
      older.heldNow(itemId);

    const workspaceId =
      (item?.taskId === null || item?.taskId === undefined
        ? undefined
        : dependencies.tasksListed?.([item.taskId])[0]?.workspaceId) ??
      (item === undefined ? undefined : dependencies.agentListed?.(item.agentId)?.workspaceId);

    return workspaceId === undefined
      ? dependencies.instantSurfaces?.() === true
      : dependencies.instantIn?.(workspaceId) === true;
  };

  /** Whether Instant surfaces is on where a thread's older page is read: in the workspace the window names, else in the item's own (`itemInstant`), as a build before the pages were held asks. */
  const threadOlderOn = (itemId: string, workspaceId: string | undefined) =>
    workspaceId === undefined
      ? itemInstant(itemId)
      : dependencies.instantIn?.(workspaceId) === true;

  /** The page of a thread's messages older than `before`, read behind Instant surfaces alone, as no window asks for one with it off, and laid on the thread's held pages where the window names its workspace. */
  const threadOlder = (
    itemId: string,
    before: string,
    workspaceId: string | undefined,
    continues: string | undefined,
  ) =>
    Effect.gen(function* () {
      const userId = dependencies.accountId();

      if (!gate() || userId === undefined || !threadOlderOn(itemId, workspaceId)) {
        return olderUnanswered;
      }

      const page = threadPageOf(
        yield* asked(client.liveRead(INBOX_THREAD_READ, { userId, id: itemId, before }, {})),
      );

      if (page === undefined) return olderUnanswered;
      const answer = { messages: page.item.thread ?? [], older: page.older === true };

      // Note that a page answering after a sign-out is laid for nobody.
      if (workspaceId !== undefined && dependencies.accountId() === userId) {
        threadsOlder.paged(new InboxThreadOlderKey({ workspaceId, itemId }), (held) =>
          withThreadPage(held, { before, continues }, answer),
        );
      }

      return answer;
    });

  /** The page of older items below `before`, its holders drawn and each item placed on its plan; none where the service did not answer it. */
  const olderRead = (
    userId: string,
    drawHolders: (rows: TaskListLiveRows) => Effect.Effect<void>,
    before: string | undefined,
  ): Effect.Effect<OlderPageRead | undefined> =>
    Effect.gen(function* () {
      const sealed = yield* asked(
        client.liveRead(
          INBOX_OLDER_READ,
          { userId, ...(before === undefined ? undefined : { before }) },
          {},
        ),
      );

      if ("failure" in sealed) return undefined;
      const { stamps, items, messages, files, tasks, agents } = sealed.queries;

      const rows = decodeOlderPage({
        stamps: stamps.rows,
        items: items.rows,
        messages: messages.rows,
        files: files.rows,
        tasks: tasks.rows,
        agents: agents.rows,
      });

      const placed = yield* placedPastFeed(userId, drawHolders, rows);

      if (placed === undefined || Option.isNone(rows)) return undefined;
      const holders = { tasks: rows.value.tasks, agents: rows.value.agents };

      return { items: placed, holders, next: sealed.next };
    });

  const olderPage = (before: string | undefined) =>
    Effect.gen(function* () {
      const userId = dependencies.accountId();
      const drawHolders = dependencies.coldMarked?.();

      if (!gate() || userId === undefined || drawHolders === undefined) return olderUnanswered;

      // Note that All's older pages are the account's, across every workspace it is in, so they are read through the keep behind Instant surfaces on in any of them, and each item is kept and drawn back only where it is on in its own workspace (`inbox-older-kept.ts`).
      // Note that behind Instant surfaces the pages read are kept and drawn at once on the next launch, read again before All pages on past them (`inbox-older-kept.ts`).
      if (dependencies.instantSurfaces?.() === true) {
        const read = (at: string | undefined) => olderRead(userId, drawHolders, at);

        return yield* olderKeep.page(userId, before, read, drawHolders);
      }

      const page = yield* olderRead(userId, drawHolders, before);

      if (page === undefined) return olderUnanswered;
      older.took(page.items);

      return page.next === undefined ? {} : { next: page.next };
    });

  const placedPastFeed = (
    userId: string,
    drawHolders: (rows: TaskListLiveRows) => Effect.Effect<void>,
    rows: Option.Option<PastFeedRows>,
  ) =>
    Effect.gen(function* () {
      if (Option.isNone(rows) || dependencies.accountId() !== userId) return undefined;
      yield* drawHolders({ tasks: rows.value.tasks, agents: rows.value.agents });

      if (dependencies.accountId() !== userId) return undefined;
      const placedOn = new Map(rows.value.stamps.map((stamp) => [stamp.id, stamp.taskId]));

      return inboxOfLiveRows(rows.value).flatMap((item) => {
        const taskId = placedOn.get(item.id);

        return taskId === undefined ? [] : [placedItem(item, taskId)];
      });
    });

  let placeSearches = new Map<InboxSearchPlace, PlaceSearches>();

  const stillAsked = (at: InboxSearchPlace, searches: PlaceSearches, query: string) =>
    placeSearches.get(at) === searches && searches.latest === query;

  const searchFound = (at: InboxSearchPlace, searches: PlaceSearches, query: string) =>
    Effect.gen(function* () {
      const userId = dependencies.accountId();
      const drawHolders = dependencies.coldMarked?.();

      if (!gate() || userId === undefined || drawHolders === undefined) return olderUnanswered;
      const sealed = yield* asked(client.liveRead(INBOX_SEARCH_READ, { userId, query }, {}));

      if (!stillAsked(at, searches, query)) return SEARCH_REPLACED;

      const placed =
        "failure" in sealed
          ? undefined
          : yield* placedPastFeed(
              userId,
              drawHolders,
              decodeSearchHits({
                stamps: sealed.queries.stamps.rows,
                items: sealed.queries.items.rows,
                messages: sealed.queries.messages.rows,
                files: sealed.queries.files.rows,
                tasks: sealed.queries.tasks.rows,
                agents: sealed.queries.agents.rows,
              }),
            );

      if (dependencies.accountId() !== userId) return olderUnanswered;

      if (!stillAsked(at, searches, query)) return SEARCH_REPLACED;
      older.found(at, query, placed ?? []);

      return placed === undefined ? olderUnanswered : {};
    });

  const askWaiting = (at: InboxSearchPlace, searches: PlaceSearches) =>
    Effect.gen(function* () {
      for (;;) {
        const next = searches.waiting;

        if (next === undefined) {
          searches.out = false;

          return;
        }

        searches.waiting = undefined;

        const answer = yield* Effect.onInterrupt(searchFound(at, searches, next.query), () =>
          Deferred.succeed(next.answered, olderUnanswered),
        );

        yield* Deferred.succeed(next.answered, answer);
      }
    });

  const inboxSearch = (at: InboxSearchPlace, query: string | undefined) =>
    Effect.gen(function* () {
      const searches = placeSearches.get(at) ?? {
        latest: undefined,
        waiting: undefined,
        out: false,
      };

      placeSearches.set(at, searches);
      const replaced = searches.waiting;
      searches.waiting = undefined;
      searches.latest = query;

      if (replaced !== undefined) yield* Deferred.succeed(replaced.answered, SEARCH_REPLACED);

      if (query === undefined) {
        older.letGo(at);

        return {};
      }

      const answered = yield* Deferred.make<AgentInboxSearchAnswer>();
      searches.waiting = { query, answered };

      if (!searches.out) {
        searches.out = true;
        yield* FiberSet.run(searchFibers, askWaiting(at, searches));
      }

      return yield* Deferred.await(answered);
    });

  const searchesEnd = Effect.gen(function* () {
    const ended = placeSearches;
    placeSearches = new Map();

    for (const searches of ended.values()) {
      if (searches.waiting !== undefined) {
        yield* Deferred.succeed(searches.waiting.answered, olderUnanswered);
      }
    }

    yield* FiberSet.clear(searchFibers);
  });

  const agentWrite = <Input extends { readonly agentId: string }>(
    change: (input: Input) => FieldChange<AgentRow>,
    send: (input: Input, key: string | undefined) => Effect.Effect<AgentAgentAnswer>,
    queue?: { readonly name: string; readonly input: Schema.Codec<Input, unknown> },
  ): WriteDeclaration<AgentRow, FieldChange<AgentRow>, Input, AgentAgentAnswer> => {
    const keptAs = ({ agentId }: Input): AgentAgentAnswer => {
      const agent = dependencies.agentListed?.(agentId);

      return agent === undefined ? { failure: AGENT_CALL_FAILURE.UNANSWERED } : { agent };
    };

    return {
      kind: listKinds.agent,
      keys: ({ agentId }) => [agentId],
      change,
      send: (input, { key }) =>
        Effect.map(send(input, key), (answered) => {
          if ("agent" in answered) return { answer: answered, txid: answered.txid };
          const refused = answered;

          if (queue === undefined) return { refused };

          return untaken(writeUntakenOf(answered.cause), { kept: keptAs(input), refused });
        }),
      ...(queue === undefined ? undefined : { queue: { ...queue, queued: keptAs } }),
    };
  };

  const chosen = agentWrite<AgentChooseParams>(
    (choice) => () => ({
      model: choice.model,
      effort: choice.effort,
      contextWindow: choice.contextWindow ?? CONTEXT_WINDOW.LONG,
    }),
    ({ agentId, ...choice }) =>
      Effect.tap(asked(client.choose(agentId, choice)), (answer) =>
        "failure" in answer ? Effect.void : choiceShown(shownAgents, agentId, choice),
      ),
  );

  const renamed = agentWrite<AgentRenameParams>(
    (request) => () => ({ title: request.title.length === 0 ? null : request.title }),
    ({ agentId, ...request }, key) => asked(client.rename(agentId, request, key)),
    { name: AGENT_QUEUED_WRITE.RENAME, input: agentRenameParamsSchema },
  );

  const switched = agentWrite<AgentServersParams>(
    (request) => () => ({ disabledServers: request.disabledServers }),
    ({ agentId, ...request }) => asked(client.switchServers(agentId, request)),
  );

  const moded = agentWrite<AgentPermissionModeParams>(
    (request) => () => ({ permissionMode: request.permissionMode }),
    ({ agentId, ...request }) => asked(client.choosePermissionMode(agentId, request)),
  );

  const faced = agentWrite<AgentFaceParams>(
    (request) => () => ({ face: request.face }),
    ({ agentId, ...request }) => asked(client.changeFace(agentId, request)),
  );

  const instructed = agentWrite<AgentInstructionsParams>(
    () => () => ({}),
    ({ agentId, ...request }) => asked(client.changeInstructions(agentId, request)),
  );

  const archived = agentWrite<AgentArchiveParams>(
    ({ archived: archive }) => {
      const archiver = reader();
      const at = kernel.now();

      return () =>
        archive
          ? {
              archivedAt: at,
              archivedBy:
                archiver === undefined
                  ? null
                  : { by: AGENT_ARCHIVER.MEMBER, userId: archiver.userId },
              archiverName: archiver?.name ?? null,
            }
          : { archivedAt: null, archivedBy: null, archiverName: null };
    },
    ({ agentId, ...request }) =>
      Effect.tap(asked(client.archive(agentId, request)), (answer) =>
        "agent" in answer
          ? Effect.andThen(
              Effect.andThen(
                transcriptSlice.drop((key) => key.agentId === agentId),
                managerChats.drop((key) => key === agentId),
              ),
              kept.forget(keptOfAgent(agentId)),
            )
          : Effect.void,
      ),
  );

  const outboxSends: OutboxSends = {
    queue: (agentId, change) => asked(client.changeQueue(agentId, change)),
    message: (agentId, request) => asked(client.message(agentId, request)),
    rewind: (agentId, messageId, restoreFiles) =>
      asked(client.rewind(agentId, messageId, restoreFiles)),
  };

  const queued = queues.queue(outboxSends);

  const sent = queues.message(outboxSends);

  const rewound = queues.rewind(outboxSends);

  const chatSent = queues.inTurn(({ agentId, ...request }: AgentChatSendParams) => {
    const sender = dependencies.accountId();

    return sentUntilAnswered(asked(client.chatSend(agentId, request)), {
      still: () => sender !== undefined && dependencies.accountId() === sender,
    });
  });

  const chatReacted = queues.inTurn(
    ({ agentId, messageId, kind, reacted }: ManagerChatReactParams) =>
      asked(client.chatReact(agentId, messageId, { kind, reacted })),
  );

  const chatEdited = queues.inTurn(({ agentId, messageId, ...request }: ManagerChatEditParams) =>
    asked(client.chatEdit(agentId, messageId, request)),
  );

  const pressed = queues.inTurn((params: ReplyButtonPressParams) =>
    asked(client.pressReplyButton(params)),
  );

  const deleted: WriteDeclaration<
    AgentRow,
    FieldChange<AgentRow>,
    { readonly agentId: string },
    AgentDeleteAnswerView
  > = {
    kind: listKinds.agent,
    keys: ({ agentId }) => [agentId],
    change: () => () => ROW_GONE,
    send: ({ agentId }) =>
      Effect.gen(function* () {
        const answer = yield* asked(client.delete(agentId));

        if (!("deleted" in answer)) return { refused: answer };
        yield* kept.forget(keptOfAgent(agentId));
        yield* transcriptSlice.forget(new TranscriptKey({ agentId, callId: undefined }));
        yield* managerChats.forget(agentId);
        yield* shownAgents.forget(agentId, agentGoneFacts(undefined));

        return { answer, txid: answer.txid };
      }),
  };

  const pinned = agentWrite<AgentPinParams>(
    (request) => (row) =>
      request.pinned
        ? {
            pinnedAt: row.pinnedAt ?? kernel.now(),
            pinPosition: request.position ?? (row.pinnedAt === null ? null : row.pinPosition),
          }
        : { pinnedAt: null, pinPosition: null },
    ({ agentId, ...request }, key) => asked(client.pin(agentId, request, key)),
    { name: AGENT_QUEUED_WRITE.PIN, input: agentPinParamsSchema },
  );

  const markedRead = agentWrite<AgentMarkReadParams>(
    ({ readMark, unreadFrom, thread }) =>
      (row) => {
        if (thread !== undefined) return {};

        return unreadFrom === undefined
          ? markedAs(readMark, row, kernel.now())
          : { readThrough: unreadThroughOf(unreadFrom.sentAt), markedUnread: true };
      },
    ({ agentId, readMark, unreadFrom, thread }, key) => {
      const sent = asked(
        client.markRead(agentId, readMark, key, { unreadFrom: unreadFrom?.messageId, thread }),
      );

      if (thread === undefined) return sent;

      const press =
        unreadFrom === undefined
          ? { agentId, thread, readMark }
          : { agentId, thread, readMark, unreadFrom };

      return Effect.andThen(
        managerThreads.markingThread(press),
        Effect.tap(sent, (answer) => ("failure" in answer ? managerThreads.redrawn : Effect.void)),
      );
    },
  );

  /**
   * A write of a thread's mark or reminder where Instant surfaces is on: a
   * pool write drawn over the threads' read beside it
   * (`MANAGER_THREADS_KIND`) the moment it is asked, held to the account
   * that asked it, keyed by its thread so two on one go in the order asked,
   * and standing past the service's answer until the read next answers
   * (`carried`), so a page read before the service took it never draws it
   * away, laid on the threads held as the service takes it (`taken`); one
   * the service refused is taken back.
   */
  const threadWrite = <Input extends { readonly thread?: string | undefined }, Answer>(
    change: (input: Input) => ThreadsChange,
    send: (input: Input, key: string | undefined) => Effect.Effect<Answer>,
    took: (answer: Answer) => boolean,
    elsewhere: Answer,
  ) =>
    declaredWrite(
      dependencies.pool,
      heldToAccount(
        {
          kind: MANAGER_THREADS_KIND,
          keys: ({ thread }: Input) => (thread === undefined ? [] : [thread]),
          change,
          // Note that a write the service took is laid on the threads held before it stands down, since a thread below the newest page is never carried again by the read.
          send: (input: Input, { key }) =>
            Effect.suspend(() => {
              // Note that the account is read as the write is sent, which `heldToAccount` holds to the one that asked it.
              const askedAs = dependencies.accountId();

              return Effect.flatMap(
                send(input, key),
                (answer): Effect.Effect<Written<ThreadsChange, Answer> | Refused<Answer>> =>
                  took(answer)
                    ? Effect.as(managerThreads.taken(askedAs, change(input)), {
                        answer,
                        txid: undefined,
                        carried: managerThreads.carried,
                      })
                    : Effect.succeed({ refused: answer }),
              );
            }),
        },
        dependencies.accountId,
        elsewhere,
      ),
      {
        read: (input: Input) => Effect.sync(() => ({ input, accountId: dependencies.accountId() })),
      },
    );

  const threadWritten = {
    marked: threadWrite<AgentMarkReadParams, AgentAgentAnswer>(
      ({ agentId, thread, readMark, unreadFrom }) =>
        thread === undefined
          ? (page) => page
          : threadMarkChange(
              unreadFrom === undefined
                ? { agentId, thread, readMark }
                : { agentId, thread, readMark, unreadFrom },
              kernel.now(),
            ),
      ({ agentId, readMark, unreadFrom, thread }, key) =>
        asked(
          client.markRead(agentId, readMark, key, { unreadFrom: unreadFrom?.messageId, thread }),
        ),
      (answer) => "agent" in answer,
      { failure: AGENT_CALL_FAILURE.UNANSWERED },
    ),
    reminded: threadWrite<AgentRemindThreadParams, AgentRemindThreadView>(
      ({ agentId, thread, until, messageId }) =>
        threadReminderChange({ agentId, thread, until, messageId }),
      ({ agentId, thread, until, messageId }, key) =>
        asked(client.remindThread(agentId, thread, reminderBody(until, messageId, undefined), key)),
      (answer) => "thread" in answer,
      { failure: AGENT_CALL_FAILURE.UNANSWERED },
    ),
  };

  const remindedThread: WriteDeclaration<
    AgentRow,
    FieldChange<AgentRow>,
    AgentRemindThreadParams,
    AgentRemindThreadView
  > = {
    kind: listKinds.agent,
    keys: () => [],
    change: () => () => ({}),
    send: ({ agentId, thread, until, messageId }, { key }) =>
      Effect.andThen(
        managerThreads.remindingThread({ agentId, thread, until, messageId }),
        Effect.map(
          Effect.tap(
            asked(
              client.remindThread(agentId, thread, reminderBody(until, messageId, undefined), key),
            ),
            (answered) => ("thread" in answered ? Effect.void : managerThreads.redrawn),
          ),
          (answered) =>
            "thread" in answered
              ? { answer: answered, txid: answered.txid }
              : { refused: answered },
        ),
      ),
  };

  const started: WriteDeclaration<
    AgentRow,
    FieldChange<AgentRow>,
    AgentStartParams,
    AgentAgentAnswer
  > = {
    kind: listKinds.agent,
    keys: () => [],
    change: () => () => ({}),
    send: ({ taskId, ...request }) =>
      Effect.map(
        asked(taskId === undefined ? client.startFrom(request) : client.start(taskId, request)),
        (answered) => {
          if ("agent" in answered) return { answer: answered, txid: answered.txid };

          return writeUntakenOf(answered.cause) === WRITE_UNTAKEN.UNANSWERED
            ? { refused: answered, unanswered: true as const }
            : { refused: answered };
        },
      ),
    queue: {
      name: AGENT_QUEUED_WRITE.START,
      input: agentStartParamsSchema,
      queued: () => ({ failure: AGENT_CALL_FAILURE.UNANSWERED }),
      holds: () => true,
    },
  };

  const reader = () => dependencies.reader?.();

  const writtenOf = (
    answer:
      | { readonly failure: unknown; readonly cause?: Parameters<typeof writeUntakenOf>[0] }
      | { readonly txid?: string; readonly item?: InboxItem; readonly taken?: boolean },
  ): InboxWritten =>
    "failure" in answer
      ? { txid: undefined, item: undefined, kept: false }
      : { txid: answer.txid, item: answer.item, kept: answer.taken !== false };

  const inboxWritesOn = <Row extends PlacedInboxFields>(
    kind: RowKind<Row, InboxChange>,
    itemOfRow: (row: Row) => InboxItem,
  ) => {
    const inboxWrite = <Input, Answer extends Parameters<typeof writtenOf>[0]>(
      keys: (input: Input) => readonly string[],
      change: (input: Input) => InboxChange,
      send: (input: Input, key: string | undefined, waited: boolean) => Effect.Effect<Answer>,
      queue?: {
        readonly name: string;
        readonly input: Schema.Codec<Input, unknown>;
        readonly queued: (input: Input) => Answer;
      },
    ): WriteDeclaration<Row, InboxChange, Input, Answer> => ({
      kind,
      keys,
      change,
      send: (input, { key, waited }) =>
        Effect.map(send(input, key, waited), (answer) =>
          queue === undefined || !("failure" in answer)
            ? inboxSent(answer, writtenOf(answer))
            : untaken(writeUntakenOf(answer.cause), { kept: queue.queued(input), refused: answer }),
        ),
      ...(queue === undefined ? undefined : { queue }),
    });

    const settledAs = ({ itemId }: { readonly itemId: string }): AgentInboxAnsweredView => {
      const row = dependencies.pool.row(kind, itemId);

      if (row !== undefined) return { item: itemOfRow(row), taken: true };
      const whole = dependencies.pool.row(INBOX_ITEM, itemId);

      return whole === undefined
        ? { failure: AGENT_CALL_FAILURE.UNANSWERED }
        : { item: itemOf(whole), taken: true };
    };

    const nodded = inboxWrite<AgentInboxAnswerParams, AgentInboxAnsweredView>(
      ({ itemId }) => [itemId],
      ({ itemId, revision }) => {
        const [by, at] = [reader(), kernel.now()];

        return {
          kind: INBOX_CHANGE.SETTLED,
          itemId,
          item: (item) => (item.revision === revision ? acknowledgedNow(item, by, at) : undefined),
        };
      },
      ({ itemId, ...request }, key) => asked(client.answerInbox(itemId, request, key)),
      {
        name: INBOX_QUEUED_WRITE.ANSWER,
        input: agentInboxAnswerParamsSchema,
        queued: settledAs,
      },
    );

    const closed = inboxWrite<AgentInboxCloseParams, AgentInboxAnsweredView>(
      ({ itemId }) => [itemId],
      ({ itemId, revision }) => {
        const [by, at] = [reader(), kernel.now()];

        return {
          kind: INBOX_CHANGE.SETTLED,
          itemId,
          item: (item) => (item.revision === revision ? closedNow(item, by, at) : undefined),
        };
      },
      ({ itemId, held: _held, ...request }, key) => asked(client.closeInbox(itemId, request, key)),
      {
        name: INBOX_QUEUED_WRITE.CLOSE,
        input: agentInboxCloseParamsSchema,
        queued: settledAs,
      },
    );

    const tookBack = inboxWrite<AgentInboxTakeBackParams, AgentInboxTakenBackView>(
      ({ itemId }) => [itemId],
      ({ itemId }) => {
        const at = kernel.now();

        return { kind: INBOX_CHANGE.REOPENED, itemId, item: (item) => takenBackNow(item, at) };
      },
      ({ itemId, ...request }, key) => asked(client.takeBackInbox(itemId, request, key)),
    );

    const messaged = inboxWrite<AgentInboxMessageParams, AgentInboxMessagedView>(
      ({ itemId }) => [itemId],
      ({ itemId, answers, revision, clientKey: key, text }) => {
        const [by, at] = [reader(), kernel.now()];

        // Note that a plain reply's message stands in the panel's own Sending row until the service answers, so only the item moves here.
        if (answers === undefined) {
          return {
            kind: INBOX_CHANGE.REPLIED,
            itemId,
            item: (item) => repliedNow(item, revision, by, at),
          };
        }

        return {
          kind: INBOX_CHANGE.SETTLED,
          itemId,
          item: (item) =>
            asksOpen(item, answers.ask)
              ? answeredNow(item, { key, text, answers }, by, at)
              : undefined,
        };
      },
      ({ itemId, ...request }) => asked(client.messageInbox(itemId, request)),
    );

    const marked = inboxWrite<AgentInboxReadStateParams, AgentInboxReadStateView>(
      ({ itemId }) => [itemId],
      ({ itemId, unread }) => ({ kind: INBOX_CHANGE.MARKED, itemIds: new Set([itemId]), unread }),
      ({ itemId, unread }, key) =>
        asked(
          unread ? client.markInboxItemUnread(itemId, key) : client.markInboxItemRead(itemId, key),
        ),
      {
        name: INBOX_QUEUED_WRITE.READ_STATE,
        input: agentInboxReadStateParamsSchema,
        queued: ({ itemId, unread }) => ({ id: itemId, unread }),
      },
    );

    const reminded = inboxWrite<AgentInboxRemindParams, AgentInboxReadStateView>(
      ({ itemId }) => [itemId],
      ({ itemId, until, messageId, dueAt }) => ({
        kind: INBOX_CHANGE.REMINDED,
        itemId,
        until,
        messageId: until === null ? undefined : messageId,
        dueAt: until === null ? dueAt : undefined,
      }),
      ({ itemId, until, messageId, dueAt }, key) =>
        asked(client.remindInboxItem(itemId, reminderBody(until, messageId, dueAt), key)),
      {
        name: INBOX_QUEUED_WRITE.REMIND,
        input: agentInboxRemindParamsSchema,
        queued: ({ itemId }) => ({
          id: itemId,
          unread:
            (dependencies.pool.row(kind, itemId) ?? dependencies.pool.row(INBOX_ITEM, itemId))
              ?.unread === true,
        }),
      },
    );

    const markedAll = inboxWrite<AgentInboxReadAllParams, AgentInboxReadAllView>(
      ({ itemIds }) => itemIds,
      ({ itemIds }) => ({ kind: INBOX_CHANGE.MARKED, itemIds: new Set(itemIds), unread: false }),
      ({ itemIds: _listed, ...request }, key) => asked(client.markInboxRead(request, key)),
      {
        name: INBOX_QUEUED_WRITE.READ_ALL,
        input: agentInboxReadAllParamsSchema,
        queued: ({ itemIds }) => ({ marked: itemIds.length }),
      },
    );

    return {
      answer: declaredWrite(dependencies.pool, nodded),
      close: declaredWrite(dependencies.pool, closed),
      takeBack: declaredWrite(dependencies.pool, tookBack),
      message: declaredWrite(dependencies.pool, messaged),
      readState: declaredWrite(dependencies.pool, marked),
      remind: declaredWrite(dependencies.pool, reminded),
      readAll: declaredWrite(dependencies.pool, markedAll),
      queueable: [
        anyWrite(nodded),
        anyWrite(closed),
        anyWrite(marked),
        anyWrite(reminded),
        anyWrite(markedAll),
      ],
    };
  };

  const threadStarts = inboxStarts({
    pool: dependencies.pool,
    send: (request) => asked(client.startInboxThread(request)),
    confirm: accountWide.confirm,
    tell: (told) => kernel.emit(GATEWAY_EVENT.INBOX_STARTS_CHANGED, carried(told)),
    now: () => kernel.now(),
  });

  const inboxWrites =
    dependencies.inboxKeeping === INBOX_KEEPING.LEAN
      ? inboxWritesOn(INBOX_THREAD, threadItemOf)
      : inboxWritesOn(INBOX_ITEM, itemOf);

  const acts: AgentsActs = {
    CHAPTERS_REPOSITORY_GENERATE: (key) => asked(pullRequests.generateChapters(key)),
    PULL_REQUESTS_CHANGES: (key) => asked(pullRequests.changes(key)),
    PULL_REQUESTS_CONVERSATION_OLDER: repositoryParts.conversationOlder,
    // Note that a mark GitHub took asks the viewed marks again, so what is kept of them across a launch is the mark as changed.
    PULL_REQUESTS_ACTION: ({ request, ...key }) =>
      Effect.tap(asked(pullRequests.action(key, request)), (answer) =>
        VIEWED_ACTIONS.has(request.action) &&
        "outcome" in answer &&
        answer.outcome === PULL_REQUEST_WRITE_OUTCOME.DONE
          ? repositoryParts.viewedWritten(key)
          : Effect.void,
      ),
    PULL_REQUESTS_GITHUB_IMAGE: ({ workspaceId, repository, src }) => {
      const call = pullRequests.githubImage({ workspaceId, repository }, src);

      return isKeptImage(src)
        ? keptAsked(
            new RepositoryGitHubImageKey({ workspaceId, repository, src }),
            call,
            (image) => ("base64" in image ? image : undefined),
          )
        : asked(call);
    },
    AGENTS_DEFAULT_WRITE: declaredWrite(
      dependencies.pool,
      agentDefaultWritten((choice) => asked(client.writeDefault(choice)), dependencies.accountId),
    ),
    AGENTS_CHAPTERS_PROVIDER_WRITE: declaredWrite(
      dependencies.pool,
      chaptersProviderWritten(
        (provider) => asked(client.writeChaptersProvider(provider)),
        dependencies.accountId,
      ),
    ),
    // Note that the agent's default is drawn at once where Instant surfaces is on in its task's workspace, and waits on the service where the list holds neither.
    AGENTS_SET_DEFAULT_MACHINE: (pick) =>
      Effect.suspend(() =>
        transcriptInstant(dependencies, pick.agentId)
          ? dependencies.pool.write(defaultMachineSet(defaultMachine), pick)
          : defaultMachine(pick),
      ),
    AGENTS_LIST: ({ taskId, includeArchived }) => asked(client.list(taskId, includeArchived)),
    AGENTS_WORKSPACE_LIST: (listed) => asked(client.listWorkspace(listed)),
    AGENTS_START: (start) =>
      Effect.gen(function* () {
        const answer = yield* dependencies.pool.write(started, start);

        if ("txid" in answer) yield* listed(answer.txid);

        return answer;
      }),
    AGENTS_CREATE_MANAGER: (request) => asked(client.createManager(request)),
    AGENTS_MESSAGES: ({ agentId, after, callId }) =>
      Effect.map(asked(client.messagesNow(agentId, after, callId)), windowsPage),
    AGENTS_TRANSCRIPT_OLDER: ({ agentId, callId, before }) =>
      Effect.gen(function* () {
        const answer = yield* asked(client.messagesBefore(agentId, before, callId, true));

        if ("failure" in answer) return answer;
        const key = new TranscriptKey({ agentId, callId });
        // Note that the page is laid only while the messages held still begin where it was asked, so one answering after a newer page took their place leaves no gap.
        const laid = (held: AppTranscript | undefined) => olderPageLaid(held, before, answer);

        // Note that behind Instant surfaces the page is laid as the service's word, so what the transcript keeps across a launch keeps the pages a reader scrolled to (`keptTranscripts`).
        if (heldTranscriptInstant(dependencies, key)) {
          return { landed: transcriptSlice.paged(key, laid) };
        }

        const rows = laid(transcriptSlice.rowsOf(key));

        if (rows !== undefined) transcriptSlice.lay(key, rows);

        return { landed: rows !== undefined };
      }),
    AGENTS_MANAGER_CHAT_OLDER: ({ agentId, before }) => managerChats.older(agentId, before),
    AGENTS_MANAGER_CHAT_THREAD_OLDER: ({ agentId, root, before }) =>
      managerChats.threads.older(new ManagerChatThreadKey({ agentId, root }), before),
    AGENTS_MESSAGE: declaredWrite(dependencies.pool, sent, {
      read: (read) =>
        Effect.tap(
          Effect.map(Clock.currentTimeMillis, (sentAt) => ({
            ...read,
            sentAt,
            sentBy: dependencies.accountId(),
          })),
          queues.messageAsked,
        ),
    }),
    AGENTS_CHAT_SEND: managerChats.sending(declaredWrite(dependencies.pool, chatSent)),
    AGENTS_CHAT_UNSEND: managerChats.unsend,
    AGENTS_CHAT_REACT: managerChats.reacting(declaredWrite(dependencies.pool, chatReacted)),
    AGENTS_CHAT_EDIT: managerChats.editing(declaredWrite(dependencies.pool, chatEdited)),
    AGENTS_CHOOSE: declaredWrite(dependencies.pool, chosen),
    AGENTS_RENAME: declaredWrite(dependencies.pool, renamed),
    AGENTS_SERVERS: declaredWrite(dependencies.pool, switched),
    AGENTS_PERMISSION_MODE: declaredWrite(dependencies.pool, moded),
    AGENTS_FACE: declaredWrite(dependencies.pool, faced),
    AGENTS_INSTRUCTIONS: declaredWrite(dependencies.pool, instructed),
    AGENTS_FOLLOWERS: ({ agentId }) => asked(client.followers(agentId)),
    AGENTS_FOLLOW: followersAtOnce(
      ({ agentId }, userId) => ({ agentId, userId, to: { follows: true } }),
      ({ agentId }) => asked(client.follow(agentId, true)),
    ),
    AGENTS_UNFOLLOW: followersAtOnce(
      ({ agentId }, userId) => ({ agentId, userId, to: { gone: true } }),
      ({ agentId }) => asked(client.follow(agentId, false)),
    ),
    AGENTS_SET_FOLLOWER_MACHINES: followersAtOnce(
      ({ agentId, machines }, userId) => ({ agentId, userId, to: { machines } }),
      ({ agentId, machines }) => asked(client.setFollowerMachines(agentId, machines)),
    ),
    AGENTS_ADD_FOLLOWER: followersAtOnce(
      ({ agentId, userId }) => ({ agentId, userId, to: { follows: true } }),
      ({ agentId, userId }) => asked(client.changeFollower(agentId, userId, true)),
    ),
    AGENTS_REMOVE_FOLLOWER: followersAtOnce(
      ({ agentId, userId }) => ({ agentId, userId, to: { gone: true } }),
      ({ agentId, userId }) => asked(client.changeFollower(agentId, userId, false)),
    ),
    AGENTS_ANSWER_APPROVAL: ({ agentId, approvalId, ...request }) =>
      asked(client.answerApproval(agentId, approvalId, request)),
    AGENTS_QUEUE: declaredWrite(dependencies.pool, queued, {
      read: (read) =>
        Effect.map(Clock.currentTimeMillis, (sentAt) =>
          queues.queuedWrite({ ...read, queuedBy: dependencies.accountId() ?? "" }, sentAt),
        ),
    }),
    AGENTS_ARCHIVE: declaredWrite(dependencies.pool, archived),
    AGENTS_PIN: declaredWrite(dependencies.pool, pinned),
    // Note that a mark or a reminder on a Manager's thread is written over the threads held behind Instant surfaces on in that Manager's workspace, and as before elsewhere.
    AGENTS_MARK_READ: declaredEither(
      ({ agentId, thread }) => thread !== undefined && managerInstant(dependencies, agentId),
      threadWritten.marked,
      declaredWrite(dependencies.pool, markedRead),
    ),
    AGENTS_REMIND_THREAD: declaredEither(
      ({ agentId }) => managerInstant(dependencies, agentId),
      threadWritten.reminded,
      declaredWrite(dependencies.pool, remindedThread),
    ),
    AGENTS_MANAGER_THREADS_OLDER: ({ before }) => managerThreads.older(before),
    AGENTS_STOP: ({ agentId }) => asked(client.stop(agentId)),
    AGENTS_REWIND: declaredWrite(dependencies.pool, rewound),
    AGENTS_CLEAR: ({ agentId }) => asked(client.clear(agentId)),
    AGENTS_BOOT: ({ agentId }) => asked(client.boot(agentId)),
    AGENTS_WARM: ({ agentId, chat, holder }) =>
      asked(
        client.warm(
          agentId,
          chat === undefined || holder === undefined ? undefined : { chat, holder },
        ),
      ),
    AGENTS_UNSEND: (params) => queues.unsend(params),
    AGENTS_REPLY_BUTTON: (params) => asked(client.replyButton(params)),
    AGENTS_REPLY_BUTTON_PRESS: (params) =>
      Effect.tap(declaredWrite(dependencies.pool, pressed)(params), (answer) =>
        "failure" in answer
          ? Effect.void
          : replyButtons.answered(
              new ReplyButtonKey({ agentId: params.agentId, buttonId: params.buttonId }),
              answer,
            ),
      ),
    AGENTS_PORTS: ({ agentId }) => asked(dependencies.ports.list(agentId)),
    AGENTS_PORT_SHARED: ({ agentId }) => asked(dependencies.ports.shared(agentId)),
    AGENTS_PORT_SHARE: ({ agentId, port }) => asked(dependencies.ports.share(agentId, port)),
    AGENTS_PORT_UNSHARE: ({ agentId }) => asked(dependencies.ports.unshare(agentId)),
    AGENTS_RUN_ACTION: ({ agentId, actionId }) => asked(client.runAction(agentId, actionId)),
    AGENTS_RUN_ACTION_STOP: ({ agentId, actionId }) =>
      asked(client.stopRunAction(agentId, actionId)),
    AGENTS_DELETE: declaredWrite(dependencies.pool, deleted),
    AGENTS_PAGE: ({ agentId }) => asked(client.agent(agentId)),
    AGENTS_TURN_CHANGES: ({ agentId, messageId }) => asked(client.turnChanges(agentId, messageId)),
    AGENTS_GITHUB_IMAGE: ({ agentId, src }) => {
      const call = client.githubImage(agentId, src);

      return isKeptImage(src)
        ? keptAsked(new GitHubImageKey({ agentId, src }), call, (image) =>
            "base64" in image ? image : undefined,
          )
        : asked(call);
    },
    AGENTS_PART: ({ agentId, messageId, index, callId }) =>
      asked(client.agentPart(agentId, messageId, index, callId)),
    AGENTS_INBOX_ANSWER: inboxWrites.answer,
    AGENTS_INBOX_CLOSE: inboxWrites.close,
    AGENTS_INBOX_TAKE_BACK: inboxWrites.takeBack,
    AGENTS_INBOX_MESSAGE: inboxWrites.message,
    // Note that a start from an item's box, where Instant surfaces is on in its workspace, is drawn beside that item while it is out and waits across a relaunch (`inbox-starts.ts`); any other is sent and answered as the service answers it.
    AGENTS_INBOX_START: ({ from, ...start }) =>
      from !== undefined && dependencies.instantIn?.(from.workspaceId) === true
        ? threadStarts.start({ ...start, from })
        : Effect.tap(asked(client.startInboxThread(start)), (answer) =>
            accountWide.confirm("failure" in answer ? undefined : answer.txid),
          ),
    AGENTS_INBOX_READ_STATE: inboxWrites.readState,
    AGENTS_INBOX_REMIND: inboxWrites.remind,
    AGENTS_INBOX_ITEM_HOME: ({ itemId }) => asked(client.inboxItemHome(itemId)),
    AGENTS_INBOX_OLDER_PAGE: ({ before }) => olderPage(before),
    AGENTS_INBOX_THREAD_OLDER: ({ itemId, before, workspaceId, continues }) =>
      threadOlder(itemId, before, workspaceId, continues),
    AGENTS_INBOX_THREAD_OLDER_SLID: ({ workspaceId, itemId, ...slid }) =>
      Effect.sync(() => {
        if (!threadOlderOn(itemId, workspaceId)) return;
        threadsOlder.paged(new InboxThreadOlderKey({ workspaceId, itemId }), (held) =>
          inboxThreadOlderSlidOn(held, slid),
        );
      }),
    AGENTS_INBOX_SEARCH: ({ place, query }) => inboxSearch(place, query),
    AGENTS_INBOX_READ_ALL: inboxWrites.readAll,
    AGENTS_INBOX_ATTACHMENT: ({ itemId, attachmentId, playable = PLAYABLE_VIDEO_TYPE.WEBM }) =>
      keptAsked(
        new InboxAttachmentKey({ itemId, attachmentId, playable }),
        client.inboxAttachment(itemId, attachmentId, playable),
        (attachment) => ("base64" in attachment ? attachment : undefined),
      ),
    AGENTS_PICTURE: ({ agentId, pictureId, callId, playable = PLAYABLE_VIDEO_TYPE.WEBM }) =>
      keptAsked(
        new AgentPictureKey({ agentId, pictureId, callId, playable }),
        client.agentPicture(agentId, pictureId, callId, playable),
        (picture) => ("base64" in picture ? picture : undefined),
      ),
    AGENTS_MANAGER_CHAT_FOLLOW: {
      hold: ({ agentId }) => managerChats.hold(agentId),
      retry: ({ agentId }) => managerChats.retry(agentId),
    },
    AGENTS_MANAGER_CHAT_THREAD_FOLLOW: {
      hold: ({ agentId, root }) =>
        managerChats.threads.hold(new ManagerChatThreadKey({ agentId, root })),
      retry: ({ agentId, root }) =>
        managerChats.threads.retry(new ManagerChatThreadKey({ agentId, root })),
    },
    AGENTS_MANAGER_THREADS_FOLLOW: {
      hold: () => managerThreadsHold.hold,
      retry: () =>
        Effect.suspend(() => {
          const userId = dependencies.accountId();

          return userId === undefined ? Effect.void : managerThreads.retry(userId);
        }),
    },
    AGENTS_REPLY_BUTTON_FOLLOW: {
      hold: ({ agentId, buttonId }) => replyButtons.hold(new ReplyButtonKey({ agentId, buttonId })),
    },
    AGENTS_TURN_CHANGES_FOLLOW: {
      hold: (key) => turnChanges.hold(new TurnChangesKey(key)),
      retry: (key) => turnChanges.retry(new TurnChangesKey(key)),
    },
    AGENTS_INBOX_THREAD_OLDER_FOLLOW: {
      hold: (key) => threadsOlder.hold(new InboxThreadOlderKey(key)),
    },
    AGENTS_ORIGIN_FOLLOW: {
      hold: ({ agentId }) => origins.hold(agentId),
      retry: ({ agentId }) => origins.retry(agentId),
    },
    AGENTS_FOLLOWERS_FOLLOW: {
      hold: (key) => followers.hold(new AgentFollowersKey(key)),
      retry: (key) => followers.retry(new AgentFollowersKey(key)),
    },
    CHAPTERS_REPOSITORY_FOLLOW: {
      hold: (key) => repositoryChapters.hold(repositoryKeyOf(key)),
      retry: (key) => repositoryChapters.retry(repositoryKeyOf(key)),
    },
    AGENTS_MODELS_FOLLOW: {
      hold: () => modelsHold.hold,
      retry: () =>
        Effect.suspend(() => {
          const userId = dependencies.accountId();

          return userId === undefined ? Effect.void : models.retry(userId);
        }),
    },
    AGENTS_TRANSCRIPT: {
      hold: (transcript) =>
        Effect.andThen(
          dependencies.openedOutside?.(transcript.agentId) ?? Effect.void,
          transcriptSlice.hold(transcriptKeyOf(transcript)),
        ),
      retry: (transcript) => transcriptSlice.retry(transcriptKeyOf(transcript)),
    },
    AGENTS_PULL_REQUEST_FOLLOW: { hold: parts.hold, retry: parts.retry },
    PULL_REQUESTS_PART_FOLLOW: { hold: repositoryParts.hold, retry: repositoryParts.retry },
    AGENTS_WORKSPACE_TOOLS_FOLLOW: {
      hold: ({ agentId }) => tools.hold(agentId),
      retry: ({ agentId }) => tools.retry(agentId),
    },
    AGENTS_SHOWN_FOLLOW: {
      hold: ({ agentId }) => shownAgents.hold(agentId),
      retry: ({ agentId }) => shownAgents.retry(agentId),
    },
    AGENTS_INBOX_FOLLOW: {
      hold: (scope) => holders.hold(new InboxScopeKey({ kind: scope.kind, id: scope.id })),
      retry: (scope) => holders.retry(new InboxScopeKey({ kind: scope.kind, id: scope.id })),
    },
    AGENTS_INBOX_ITEMS_RETRY: () => sessionReads.reopen(LIVE_READ.INBOX_ITEMS, followItems),
    AGENTS_PREFERENCES_RETRY: () =>
      Effect.suspend(() => {
        const userId = dependencies.accountId();

        return userId === undefined ? Effect.void : preferences.retry(userId);
      }),
  };

  const tellAccountInbox = (answer: AgentAccountInboxAnswerView) =>
    Effect.sync(() => kernel.emit(GATEWAY_EVENT.ACCOUNT_INBOX_CHANGED, carried(answer)));

  /** The reader the account inbox is followed for, and whether the service has answered that follow yet. */
  let accountReader: string | undefined;
  let accountAnswered = false;
  /** Whether what the windows show of the account inbox is a kept answer laid, not yet replaced. */
  let keptShown = false;

  /** Withdraws the kept answer laid, where one stands, the service has not answered, and Instant surfaces is off. */
  const withdrawKept = Effect.suspend(() => {
    if (!keptShown || accountAnswered || dependencies.instantSurfaces?.() === true) {
      return Effect.void;
    }

    keptShown = false;

    return tellAccountInbox(NOTHING_KEPT);
  });

  // Note that the gate is read again each time the workspaces are drawn, by their follow or by a Settings write, since either may turn the experiment off while the Inbox's own read is still out.
  const instantMoved = Effect.gen(function* () {
    // Note that a Manager's followers whose workspace turned Instant surfaces off are followed and kept no longer, though another workspace keeps it on.
    yield* followers.drop((key) => dependencies.instantIn?.(key.workspaceId) !== true);
    // Note that a thread's earlier pages in a workspace that turned it off are held no longer, so none is drawn as it was read with it on.
    yield* threadsOlder.drop((key) => dependencies.instantIn?.(key.workspaceId) !== true);

    // Note that All's older items a launch before kept are let go where their workspace turned it off or the account no longer reads it, whether or not it is on elsewhere.
    yield* olderKeep.instantMoved;

    // Note that a gate turned on again, as a refused Settings write draws it back, lays the kept answer again while the service has still not answered.
    if (dependencies.instantSurfaces?.() === true) return yield* layKept;
    yield* FiberHandle.clear(accountLaid);
    yield* withdrawKept;
  });

  /**
   * Lays the account's last answer held, marked kept, while its follow has
   * not yet answered, aged as each failed run ages out (`keptAnswers`), so
   * what waits draws before the service answers. Note that it is asked as
   * the follow starts and again as the host opens, since a window may follow
   * before the account's store and its workspaces' choices are laid, as an
   * iPhone's relaunch does, and a kept answer read then would be none.
   */
  const layKept = Effect.gen(function* () {
    const userId = accountReader;

    if (
      userId === undefined ||
      accountAnswered ||
      keptShown ||
      dependencies.instantSurfaces?.() !== true
    ) {
      return;
    }

    if (Option.isSome(yield* FiberHandle.get(accountLaid))) return;
    const held = yield* accounts.held(userId);

    if (held === undefined || accountAnswered || accountReader !== userId) return;

    const laying = () => !accountAnswered && dependencies.instantSurfaces?.() === true;

    // Note that the experiment turned off before the service answers withdraws what was laid, as an aged failure's tick finds, so nothing kept stands while it is off.
    const laid = Effect.andThen(
      Stream.runForEach(Stream.takeWhile(keptAnswers(held), laying), (answer) =>
        Effect.andThen(
          Effect.sync(() => {
            keptShown = true;
          }),
          tellAccountInbox({ ...answer, kept: true }),
        ),
      ),
      withdrawKept,
    );

    yield* FiberHandle.run(accountLaid, laid, { onlyIfMissing: true });
  });

  const methods: HostMethodTable = {
    [GATEWAY_METHOD.AGENTS_ACCOUNT_INBOX_FOLLOW]: () =>
      Effect.gen(function* () {
        const told = (answer: AccountInboxAnswer, outside: TaskListLiveRows | undefined) =>
          Effect.gen(function* () {
            accountAnswered = true;
            keptShown = false;
            yield* FiberHandle.clear(accountLaid);
            yield* dependencies.inboxNamed?.(inboxTaskIds(answer), outside) ?? Effect.void;
            yield* tellAccountInbox(answer);
          });

        const userId = dependencies.accountId();
        const following = gate() && userId !== undefined;
        accountReader = following ? userId : undefined;
        accountAnswered = false;
        keptShown = false;
        yield* FiberHandle.clear(accountLaid);
        yield* layKept;

        const follow = following
          ? followAccountInbox(accounts, userId, told)
          : tellAccountInbox(gateKept());

        yield* FiberHandle.run(accountFollow, follow);

        return {};
      }),
    [GATEWAY_METHOD.AGENTS_ACCOUNT_INBOX_UNFOLLOW]: () =>
      Effect.gen(function* () {
        accountReader = undefined;
        keptShown = false;
        yield* FiberHandle.clear(accountLaid);
        yield* FiberHandle.clear(accountFollow);

        return {};
      }),
    [GATEWAY_METHOD.AGENTS_MANAGER_THREADS_HOLD]: () =>
      Effect.as(
        FiberHandle.run(
          mainThreadsHold,
          Effect.scoped(Effect.andThen(managerThreadsHold.hold, Effect.never)),
        ),
        {},
      ),
    [GATEWAY_METHOD.AGENTS_MANAGER_THREADS_UNHOLD]: () =>
      Effect.as(FiberHandle.clear(mainThreadsHold), {}),
  };

  const reset = Effect.gen(function* () {
    yield* threadStarts.reset;
    yield* transcriptSlice.end;
    yield* holders.end;
    yield* repositoryChapters.end;
    yield* origins.end;
    yield* followers.end;
    yield* threadsOlder.end;
    yield* managerChats.end;
    yield* managerThreads.end;
    accountReader = undefined;
    keptShown = false;
    yield* FiberHandle.clear(accountLaid);
    yield* FiberHandle.clear(accountFollow);

    for (const key of yield* RcMap.keys(transcripts)) yield* RcMap.invalidate(transcripts, key);
    yield* kept.clear;

    for (const scope of yield* RcMap.keys(inboxes)) yield* RcMap.invalidate(inboxes, scope);

    yield* accounts.forget;

    for (const userId of yield* RcMap.keys(accounts.standings)) {
      yield* RcMap.invalidate(accounts.standings, userId);
    }

    yield* sessionReads.end;
    yield* searchesEnd;
    older.clear();
    olderKeep.clear();
    yield* preferences.end;
    yield* tools.end;
    yield* shownAgents.end;
    yield* models.end;
    yield* replyButtons.end;
    yield* turnChanges.end;
    yield* parts.end;
    yield* repositoryParts.end;
  });

  const openInbox = sessionReads.open(LIVE_READ.INBOX_ITEMS, followItems);

  const open = Effect.gen(function* () {
    yield* openInbox;
    yield* sessionReads.open(LIVE_READ.ACCOUNT_PREFERENCES, holdPreferences);
    yield* transcriptSlice.open;
    yield* holders.open;
    yield* repositoryChapters.open;
    yield* origins.open;
    yield* followers.open;
    yield* threadsOlder.open;
    yield* managerChats.open;
    yield* managerThreadsHold.open;
    yield* modelsHold.open;
    yield* tools.open;
    yield* shownAgents.open;
    yield* replyButtons.open;
    yield* turnChanges.open;
    yield* parts.open;
    yield* repositoryParts.open;
    yield* layKept;
  });

  return {
    methods,
    acts,
    modelsMoved: models.wake(() => true),
    instantMoved,
    lifetime: threadStarts.watch,
    open,
    openInbox,
    reset,
    refused: {
      kept: () => [...queues.refusedKept(), ...managerChats.keptSends()],
      moves: Stream.merge(queues.refusedMoves, managerChats.sendsMoved),
      restored: (account, kept) =>
        Effect.andThen(
          queues.refusedRestored(account, kept),
          managerChats.sendsRestored(account, kept),
        ),
      forgotten: queues.refusedForgotten,
    },
    queueable: [
      anyWrite(started),
      anyWrite(renamed),
      anyWrite(pinned),
      ...inboxWrites.queueable,
      threadStarts.queueable,
    ],
  };
}
