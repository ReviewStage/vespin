import type {
  HostedAgentClient,
  HostedAgentPortsClient,
  HostedPullRequestClient,
} from "@repo/features";
import { ACCOUNT_INBOX_OUTSIDE, type AccountInboxAnswer } from "@repo/features/account-inbox-wire";
import { ACCOUNT_PREFERENCES_READ } from "@repo/features/account-preferences-live";
import { AGENT_FOLLOWERS_READ } from "@repo/features/agent-followers-live";
import type { AgentFollowersAnswerView } from "@repo/features/agent-followers-view";
import { AGENT_ORIGIN_READ } from "@repo/features/agent-origin-live";
import { AGENT_SUGGESTION_READ } from "@repo/features/agent-suggestion-live";
import { AGENT_TRANSCRIPT_READ } from "@repo/features/agent-transcript-live";
import {
  AGENT_CALL_FAILURE,
  type AgentAccountInboxAnswerView,
  type AgentAgentAnswer,
  type AgentArchiveParams,
  type AgentChatSendParams,
  type AgentChooseParams,
  type AgentDeleteAnswerView,
  type AgentDoneThreadParams,
  type AgentDoneThreadView,
  type AgentFaceParams,
  type AgentInboxAnsweredView,
  type AgentInboxAnswerParams,
  type AgentInboxCloseParams,
  type AgentInboxHandOffParams,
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
  agentInboxAnswerParamsSchema,
  agentInboxCloseParamsSchema,
  agentInboxMessageParamsSchema,
  agentInboxReadAllParamsSchema,
  agentInboxReadStateParamsSchema,
  agentInboxRemindParamsSchema,
  agentPinParamsSchema,
  agentRenameParamsSchema,
  agentStartParamsSchema,
  type ManagerChatEditParams,
  type ManagerChatPinAnswerView,
  type ManagerChatPinParams,
  type ManagerChatReactAnswerView,
  type ManagerChatReactParams,
  type ManagerChatThreadDeleteParams,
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
import { GATE_CLOSED_BY } from "@repo/features/failure-facts";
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
  handedOffNow,
  type InboxReader,
  repliedNow,
  takenBackNow,
} from "@repo/features/inbox-writes";
import { WRITE_UNTAKEN, writeUntakenOf } from "@repo/features/keyed-write";
import { commitShaSchema } from "@repo/features/link-grammar";
import {
  INBOX_RECENT,
  INBOX_THREADS,
  LIVE_READ,
  type LiveRead,
  pagedSyncParams,
} from "@repo/features/live-wire";
import {
  MANAGER_CHAT_PAGING,
  MANAGER_CHAT_READ,
  MANAGER_CHAT_THREAD_READ,
  withPinPress,
  withReactionPress,
} from "@repo/features/manager-chat-live";
import {
  MANAGER_CHAT_PINS_READ,
  MANAGER_THREADS_READ,
  threadsWithMessages,
} from "@repo/features/manager-threads-live";
import {
  MESSAGE_SEARCH_READ,
  type MessageSearchActAnswer,
  type MessageSearchParams,
} from "@repo/features/message-search-live";
import type { ModelsAnswer } from "@repo/features/models-wire";
import { pinStampsAfter } from "@repo/features/pin-order";
import { REPOSITORY_PULL_REQUEST_CHAPTERS_READ } from "@repo/features/pull-request-chapters-live";
import { REPOSITORY_PULL_REQUEST_MOVED_READ } from "@repo/features/pull-request-moved-live";
import {
  PULL_REQUEST_ACTION,
  PULL_REQUEST_WRITE_OUTCOME,
} from "@repo/features/pull-request-write-wire";
import { markedAs, READ_MARK, unreadThroughOf } from "@repo/features/read-mark";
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
  anyBeside,
  anyWrite,
  type DeclaredHandler,
  declaredAfter,
  declaredEither,
  declaredWrite,
  type EntityPool,
  type FieldChange,
  type Refused,
  ROW_GONE,
  type RowKind,
  rowOf,
  type WriteDeclaration,
  type Written,
} from "@repo/sync";
import { createLiveQueryCollection, eq } from "@tanstack/db";
import {
  Clock,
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
import {
  type AccountItemsPart,
  followAccountItems,
  type SettledPins,
  settledPins,
} from "./account-items-follow.js";
import {
  AccountPreferencesKey,
  agentDefaultWritten,
  chaptersProviderWritten,
  heldAccountPreferences,
  keptAccountPreferences,
  type PreferenceRows,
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
  type HeldKept,
  type HeldKeptStore,
  keptHeld,
  keptWhile,
  NOT_STORED,
  REACHES_ALL,
  type Reaches,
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
  type PlacedInboxItem,
  type PlacedInboxRow,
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
  threadDoneChange,
  threadMarkChange,
  threadReminderChange,
} from "./manager-threads-follow.js";
import { MESSAGE_QUEUED_WRITE, messageWrites } from "./message-writes.js";
import { heldAgentOrigins } from "./origin-follow.js";
import type { InboxAnswers } from "./outbox-landed.js";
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
import { heldAgentSuggestions } from "./suggestion-follow.js";
import { AGENT } from "./task-list-collections.js";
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
import { followKeptTranscript } from "./transcript-kept-follow.js";
import type { TurnsPool } from "./turns-pool.js";
import { sentUntilAnswered } from "./unanswered-resend.js";
import type { WindowFocus } from "./window-focus.js";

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
  | "attachmentUpload"
  | "messagesNow"
  | "agentPart"
  | "messagesNewest"
  | "messagesBefore"
  | "message"
  | "chatReact"
  | "chatPin"
  | "chatEdit"
  | "chatVersions"
  | "chatSent"
  | "chatSuggest"
  | "messagePreview"
  | "chatThreadDelete"
  | "chatSend"
  | "choose"
  | "rename"
  | "switchServers"
  | "changeFace"
  | "changeInstructions"
  | "followers"
  | "viewers"
  | "members"
  | "addMember"
  | "removeMember"
  | "makePrivate"
  | "allowedServers"
  | "allowServers"
  | "environment"
  | "saveVariables"
  | "deleteVariable"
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
  | "doneThread"
  | "stop"
  | "rewind"
  | "clear"
  | "warm"
  | "runAction"
  | "stopRunAction"
  | "boot"
  | "delete"
  | "agent"
  | "pullRequest"
  | "workspaceTools"
  | "setDefaultMachine"
  | "githubImage"
  | "answerInbox"
  | "closeInbox"
  | "takeBackInbox"
  | "handOffInbox"
  | "messageInbox"
  | "startInboxThread"
  | "markInboxItemRead"
  | "remindInboxItem"
  | "inboxItemHome"
  | "rankInboxNow"
  | "markInboxItemUnread"
  | "markInboxItemReadMark"
  | "markInboxRead"
  | "inboxAttachment"
  | "agentPicture"
>;

export type PullRequestClient = Pick<
  HostedPullRequestClient,
  | "pullRequest"
  | "changes"
  | "editHistory"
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

interface PreferenceWorkspace {
  readonly shown: () => Effect.Effect<string | undefined>;
  readonly moved: Effect.Effect<Stream.Stream<void>, never, Scope.Scope>;
  readonly rows: PreferenceRows;
}

const NO_PREFERENCE_ROWS: PreferenceRows = { shown: () => [], held: () => [] };

const HOME_PREFERENCES: PreferenceWorkspace["shown"] = () => Effect.succeed(undefined);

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
  reader?: () => InboxReader | undefined;
  drawsGaps?: boolean;
  threadsApart?: boolean;
  inboxKeeping?: () => InboxKeeping;
  inboxKeepingKnown?: Effect.Effect<void>;
  retryInboxRows?: Effect.Effect<void>;
  accountSettingsMoved?: Effect.Effect<void>;
  preferenceWorkspace?: PreferenceWorkspace;
  keptWords?: KeptWords;
  listed?: (txid: string | undefined) => Effect.Effect<void>;
  pullRequestListings?: Effect.Effect<Stream.Stream<PullRequestListing>, never, Scope.Scope>;
  pool: EntityPool;
  messagesOn?: () => boolean;
  messagesStood?: Effect.Effect<void>;
  inboxAnswered?: Pick<InboxAnswers, "told" | "cleared">;
  turns?: TurnsPool;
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
  reaches?: Reaches;
  itemHome?: (row: PlacedInboxItem) => string | undefined;
  taskListMoves?: Effect.Effect<Stream.Stream<unknown>, never, Scope.Scope>;
  recordProductEvent: RecordProductEvent;
}

const decodeOlderPage = Schema.decodeUnknownOption(INBOX_OLDER_READ.rows);

type PastFeedRows = typeof INBOX_OLDER_READ.rows.Type;

const decodeSearchHits = Schema.decodeUnknownOption(INBOX_SEARCH_READ.rows);

const decodeMessageHits = Schema.decodeUnknownOption(MESSAGE_SEARCH_READ.rows);

const ACCOUNT_ITEMS_ROW_KIND = {
  stamps: PRODUCT_ROW_KIND.INBOX_STAMPS,
  items: PRODUCT_ROW_KIND.INBOX_ITEMS,
  messages: PRODUCT_ROW_KIND.INBOX_MESSAGES,
  files: PRODUCT_ROW_KIND.INBOX_FILES,
} as const satisfies Record<AccountItemsPart, ProductRowKind>;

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
  readonly open: Effect.Effect<void>;
  readonly openInbox: Effect.Effect<void>;
  readonly reset: Effect.Effect<void>;
  readonly queueable: () => readonly AnyWrite[];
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

    const turnsForgotten = (agentId: string) =>
      dependencies.turns?.forgetAgent(agentId) ?? Effect.void;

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
      refused: (key) => turnsForgotten(key.agentId),
      borrowed: (key) => dependencies.turns?.borrowed(key) ?? Option.none(),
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
            (held) => {
              const turns = dependencies.turns;
              const borrowed = turns?.borrowed(key) ?? Option.none();

              return turns !== undefined && Option.isSome(borrowed)
                ? followKeptTranscript(borrowed.value, turns.kept(key), held)
                : besidePlatform(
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
                  );
            },
          ),
        ),
      tell: liveTold(dependencies.kernel.emit, AGENT_FOLLOWS.AGENTS_TRANSCRIPT),
      pause: true,
      budget: { reads: HELD_TRANSCRIPTS, bytes: HELD_BYTES, bytesEach: HELD_BYTES_EACH },
      kept: dependencies.held === undefined ? NOT_STORED : keptTranscripts(dependencies.held),
      denied: transcriptDenied,
    });

    const accountWide = accountWideReads();

    const inboxCursors = scopeInboxCursors();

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

    const pins = settledPins();

    const olderKeep = inboxOlderKeep({
      older,
      kept: dependencies.held === undefined ? undefined : keptInboxOlder(dependencies.held),
      reachesWorkspace: (workspaceId) => reachesOf(dependencies).workspace(workspaceId),
      homeOf: (row) => dependencies.itemHome?.(row),
      reachedUnhomed: (row) =>
        row.taskId === null
          ? reachesOf(dependencies).agent(row.agentId)
          : reachesOf(dependencies).task(row.taskId),
    });

    const taskListMoves = dependencies.taskListMoves;

    if (taskListMoves !== undefined) {
      yield* Effect.forkScoped(
        Effect.scoped(
          Effect.flatMap(taskListMoves, (moves) =>
            Stream.runForEach(moves, () => Effect.sync(() => olderKeep.unreached())),
          ),
        ),
      );
    }

    const searchFibers = yield* FiberSet.make<void>();
    const rereads = yield* FiberSet.make<void>();

    const holders = yield* holderInboxes(inboxes, {
      gate,
      tell: liveTold(dependencies.kernel.emit, AGENT_INBOX_FOLLOWS.AGENTS_INBOX_FOLLOW),
      kept:
        dependencies.held === undefined
          ? NOT_STORED
          : keptWhile(
              keptScopeInboxes(dependencies.held, inboxCursors, dependencies.accountId),
              (scope) => reachesOf(dependencies).task(scope.id),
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
      reaches: (agentId) => reachesOf(dependencies).agent(agentId),
    });

    const suggestions = yield* heldAgentSuggestions({
      seal: (agentId, poll, userId, after) =>
        asked(
          client.liveRead(
            AGENT_SUGGESTION_READ,
            { id: agentId, userId },
            poll ? { after } : undefined,
          ),
        ),
      accountId: dependencies.accountId,
      gate,
      tell: liveTold(dependencies.kernel.emit, AGENT_FOLLOWS.AGENTS_SUGGESTION_FOLLOW),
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
      reachesWorkspace: (workspaceId) => reachesOf(dependencies).workspace(workspaceId),
    });

    const threadsOlder = yield* heldThreadsOlder({
      gate,
      held: dependencies.held,
      reachesWorkspace: (workspaceId) => reachesOf(dependencies).workspace(workspaceId),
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
      sealPins: (agentId, userId, poll, after) =>
        asked(
          client.liveRead(
            MANAGER_CHAT_PINS_READ,
            { id: agentId, userId },
            poll ? { after } : undefined,
          ),
        ),
      tellPins: liveTold(dependencies.kernel.emit, AGENT_FOLLOWS.AGENTS_MANAGER_CHAT_PINS_FOLLOW),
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
      tell: yield* besidePool(
        dependencies.pool,
        MANAGER_THREADS_KIND,
        liveTold(dependencies.kernel.emit, AGENT_FOLLOWS.AGENTS_MANAGER_THREADS_FOLLOW),
      ),
      held: dependencies.keptManagerThreads,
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
          seal: (account, sync, page, settledFrom) =>
            asked(
              client.liveRead(
                INBOX_ITEMS_READ,
                {
                  userId: account,
                  ...pagedSyncParams(sync, page),
                  [INBOX_THREADS.QUERY]: INBOX_THREADS.PAGED,
                  ...(settledFrom === undefined
                    ? undefined
                    : { [INBOX_RECENT.SETTLED_FROM]: settledFrom }),
                },
                {},
              ),
            ),
          pins,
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
          carried: olderKeep.carried,
          leftLive: (userId, dropped) =>
            Effect.andThen(
              Effect.sync(() => olderKeep.demote(userId, dropped)),
              FiberSet.run(rereads, olderKeep.again(userId)),
            ),
          ...(dependencies.inboxAnswered === undefined
            ? undefined
            : { answers: dependencies.inboxAnswered }),
          ...(dependencies.tasksListed === undefined
            ? undefined
            : { tasksListed: dependencies.tasksListed }),
        },
        userId,
        tellItems,
      );

    const preferences = yield* heldAccountPreferences({
      seal: ({ userId, workspaceId }, poll, after) =>
        asked(
          client.liveRead(
            ACCOUNT_PREFERENCES_READ,
            { userId, workspaceId },
            poll ? { after } : undefined,
          ),
        ),
      gate,
      pool: dependencies.pool,
      tell: (held: AppAccountPreferences) =>
        dependencies.kernel.emit(GATEWAY_EVENT.ACCOUNT_PREFERENCES_CHANGED, carried(held)),
      kept: dependencies.held === undefined ? undefined : keptAccountPreferences(dependencies.held),
      storedMoved: dependencies.accountSettingsMoved,
    });

    const preferenceRows = dependencies.preferenceWorkspace?.rows ?? NO_PREFERENCE_ROWS;

    const holdPreferences = (userId: string) =>
      Effect.scoped(
        Effect.gen(function* () {
          const holding = new Set<string>();

          const holdTold = Effect.forEach(
            preferenceRows.held(),
            (workspaceId) => {
              if (holding.has(workspaceId)) return Effect.void;
              holding.add(workspaceId);

              return preferences.hold(new AccountPreferencesKey({ userId, workspaceId }));
            },
            { discard: true },
          );

          yield* holdTold;
          const moved = dependencies.preferenceWorkspace?.moved;

          if (moved !== undefined) {
            yield* Stream.runForEach(yield* moved, () => holdTold);
          }

          yield* Effect.never;
        }),
      );

    const retryShownPreferences = Effect.suspend(() => {
      const userId = dependencies.accountId();

      return userId === undefined
        ? Effect.void
        : Effect.forEach(
            preferenceRows.shown(),
            (workspaceId) => preferences.retry(new AccountPreferencesKey({ userId, workspaceId })),
            { discard: true },
          );
    });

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
      kept: dependencies.held === undefined ? undefined : keptAgentPublished(dependencies.held),
      reachesAgent: (agentId) => reachesOf(dependencies).agent(agentId),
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
      reachesWorkspace: (workspaceId) => reachesOf(dependencies).workspace(workspaceId),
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
        retryShownPreferences,
        holdPreferences,
        older,
        olderKeep,
        pins,
        searchFibers,
        rereads,
      },
      {
        repositoryChapters,
        origins,
        suggestions,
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
  readonly laid: FiberHandle.FiberHandle;
  readonly threadsHeld: FiberHandle.FiberHandle;
}

interface SessionReads {
  readonly reads: AccountReads<LiveRead>;
  readonly followItems: (userId: string) => Effect.Effect<void>;
  readonly preferences: HeldSlice<AccountPreferencesKey>;
  readonly retryShownPreferences: Effect.Effect<void>;
  readonly holdPreferences: (userId: string) => Effect.Effect<void>;
  readonly older: OlderInboxItems;
  readonly olderKeep: InboxOlderKeep;
  readonly pins: SettledPins;
  readonly searchFibers: FiberSet.FiberSet<void>;
  readonly rereads: FiberSet.FiberSet<void>;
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

interface MessageSearchAsked {
  readonly params: MessageSearchParams;
  readonly turn: number;
  readonly answered: Deferred.Deferred<MessageSearchActAnswer>;
}

interface MessageSearches {
  turns: number;
  waiting: MessageSearchAsked | undefined;
  out: boolean;
}

const NO_MESSAGE_SEARCHES = (): MessageSearches => ({ turns: 0, waiting: undefined, out: false });

const SEARCH_REPLACED = { replaced: true } as const;

const NO_KEPT_THREADS = { threads: [] } as const;

interface LiveFollows {
  readonly repositoryChapters: HeldSlice<RepositoryPullRequestKey>;
  readonly origins: HeldSlice<string>;
  readonly suggestions: HeldSlice<string>;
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

function choiceLanded(
  answer: AgentAgentAnswer,
  reread: Effect.Effect<{ readonly agent: AgentPage } | { readonly failure: unknown }>,
  { model, effort, contextWindow }: Omit<AgentChooseParams, "agentId">,
): Effect.Effect<AgentAgentAnswer> {
  if (!("failure" in answer) || answer.failure !== AGENT_CALL_FAILURE.UNANSWERED) {
    return Effect.succeed(answer);
  }

  return Effect.map(reread, (page) => {
    const landed =
      "agent" in page &&
      page.agent.model === model &&
      page.agent.effort === effort &&
      page.agent.contextWindow === (contextWindow ?? CONTEXT_WINDOW.LONG);

    if (!landed) return answer;

    const { automationId, ...agent } = page.agent;

    return { agent: automationId === null ? agent : { ...agent, automationId } };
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

function reachesOf(dependencies: Pick<AgentsDependencies, "reaches">): Reaches {
  return dependencies.reaches ?? REACHES_ALL;
}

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
          : keptWhile(keptWorkspaceTools(dependencies.held), (agentId) =>
              reachesOf(dependencies).agent(agentId),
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

    return {
      tools,
      models,
      modelsHold: yield* accountHeld(models, accountId),
      shownAgents,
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
    retryShownPreferences,
    holdPreferences,
    older,
    olderKeep,
    pins,
    searchFibers,
    rereads,
  }: SessionReads,
  {
    repositoryChapters,
    origins,
    suggestions,
    followers,
    threadsOlder,
    managerChats,
    managerThreads,
    managerThreadsHold,
  }: LiveFollows,
  { tools, models, modelsHold, shownAgents }: FetchedReads,
  { parts, repositoryParts }: PartsHeld,
): AgentsComposer {
  const { client, kernel, kept, pullRequests } = dependencies;
  const gate = gateOf(dependencies);
  const gateKept = () => gateClosed(closedBy(dependencies) ?? GATE_CLOSED_BY.NO_ACCOUNT);
  const asked = askedOf(dependencies, http);

  const defaultMachine = ({ agentId, machineId }: DefaultMachinePick) =>
    Effect.tap(asked(client.setDefaultMachine(agentId, machineId)), (answer) =>
      "failure" in answer ? Effect.void : tools.answered(agentId, answer),
    );

  const followersAtOnce =
    <Input extends { readonly agentId: string }>(
      move: (input: Input, accountId: string) => FollowerMove,
      send: (input: Input) => Effect.Effect<AgentFollowersAnswerView>,
    ) =>
    (input: Input): Effect.Effect<AgentFollowersAnswerView> =>
      Effect.suspend(() => {
        const accountId = dependencies.accountId();
        const workspaceId = followers.workspaceOf(input.agentId);

        if (accountId === undefined || workspaceId === undefined) return send(input);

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

  const threadOlder = (
    itemId: string,
    before: string,
    workspaceId: string | undefined,
    continues: string | undefined,
  ) =>
    Effect.gen(function* () {
      const userId = dependencies.accountId();

      if (!gate() || userId === undefined) return olderUnanswered;

      const page = threadPageOf(
        yield* asked(client.liveRead(INBOX_THREAD_READ, { userId, id: itemId, before }, {})),
      );

      if (page === undefined) return olderUnanswered;
      const answer = { messages: page.item.thread ?? [], older: page.older === true };

      if (workspaceId !== undefined && dependencies.accountId() === userId) {
        threadsOlder.paged(new InboxThreadOlderKey({ workspaceId, itemId }), (held) =>
          withThreadPage(held, { before, continues }, answer),
        );
      }

      return answer;
    });

  const olderRead = (
    userId: string,
    workspaceId: string | undefined,
    drawHolders: (rows: TaskListLiveRows) => Effect.Effect<void>,
    before: string | undefined,
  ): Effect.Effect<OlderPageRead | undefined> =>
    Effect.gen(function* () {
      const settledFrom = yield* pins.drawn(userId);

      if (settledFrom === undefined) return undefined;

      const sealed = yield* asked(
        client.liveRead(
          INBOX_OLDER_READ,
          {
            userId,
            ...(before === undefined ? undefined : { before }),
            ...(workspaceId === undefined ? undefined : { workspaceId }),
            [INBOX_RECENT.SETTLED_FROM]: settledFrom,
          },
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

  const olderPage = (before: string | undefined, workspaceId: string | undefined) =>
    Effect.gen(function* () {
      const userId = dependencies.accountId();
      const drawHolders = dependencies.coldMarked?.();

      if (!gate() || userId === undefined || drawHolders === undefined) return olderUnanswered;

      const read = (at: string | undefined) => olderRead(userId, workspaceId, drawHolders, at);

      return yield* olderKeep.page(userId, workspaceId, before, read, drawHolders);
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

  const keptThreadsSaying = (tokens: readonly string[]) => {
    const words = dependencies.keptWords;
    const userId = dependencies.accountId();

    if (userId === undefined) return Effect.succeed(olderUnanswered);

    if (words === undefined) return Effect.succeed(NO_KEPT_THREADS);

    return Effect.tryPromise(() => words.threadsSaying(tokens)).pipe(
      Effect.map((saying) =>
        dependencies.accountId() === userId
          ? { threads: [...saying].map(([threadId, said]) => ({ threadId, said })) }
          : olderUnanswered,
      ),
      Effect.orElseSucceed(() => olderUnanswered),
    );
  };

  const keptThreadRow = (itemId: string) =>
    Effect.flatMap(dependencies.pool.collection(INBOX_THREAD), (collection) =>
      Effect.acquireUseRelease(
        Effect.sync(() =>
          createLiveQueryCollection({
            query: (q) =>
              q.from({ thread: collection }).where(({ thread }) => eq(thread.id, itemId)),
            startSync: true,
            gcTime: 0,
          }),
        ),
        (query) =>
          Effect.promise(async () => {
            await query.preload();
            const [found] = query.toArray;

            return found === undefined
              ? undefined
              : (dependencies.pool.row(INBOX_THREAD, itemId) ??
                  rowOf<PlacedInboxRow, object>(found));
          }),
        (query) => Effect.promise(() => query.cleanup()),
      ),
    );

  const keptThreadNow = (itemId: string) => {
    const userId = dependencies.accountId();

    if (userId === undefined) return Effect.succeed(olderUnanswered);
    const held = dependencies.pool.row(INBOX_THREAD, itemId);

    return Effect.map(held === undefined ? keptThreadRow(itemId) : Effect.succeed(held), (row) => {
      if (dependencies.accountId() !== userId) return olderUnanswered;

      return row === undefined ? {} : { item: threadItemOf(row) };
    });
  };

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

  let messageSearches = NO_MESSAGE_SEARCHES();

  const messagesFound = (searches: MessageSearches, next: MessageSearchAsked) =>
    Effect.gen(function* () {
      const userId = dependencies.accountId();

      if (!gate() || userId === undefined) return olderUnanswered;

      const sealed = yield* asked(
        client.liveRead(MESSAGE_SEARCH_READ, { userId, ...next.params }, {}),
      );

      if (messageSearches !== searches || searches.turns !== next.turn) return SEARCH_REPLACED;

      if ("failure" in sealed || dependencies.accountId() !== userId) return olderUnanswered;
      const rows = decodeMessageHits({ hits: sealed.queries.hits.rows });

      if (Option.isNone(rows)) return olderUnanswered;

      return { hits: rows.value.hits.toSorted((first, second) => first.rank - second.rank) };
    });

  const askMessagesWaiting = (searches: MessageSearches) =>
    Effect.gen(function* () {
      for (;;) {
        const next = searches.waiting;

        if (next === undefined) {
          searches.out = false;

          return;
        }

        searches.waiting = undefined;

        const answer = yield* Effect.onInterrupt(messagesFound(searches, next), () =>
          Deferred.succeed(next.answered, olderUnanswered),
        );

        yield* Deferred.succeed(next.answered, answer);
      }
    });

  const messageSearch = (params: MessageSearchParams) =>
    Effect.gen(function* () {
      const answered = yield* Deferred.make<MessageSearchActAnswer>();
      const searches = messageSearches;
      const replaced = searches.waiting;
      const starts = !searches.out;
      searches.turns += 1;
      searches.waiting = { params, turn: searches.turns, answered };
      searches.out = true;

      if (replaced !== undefined) yield* Deferred.succeed(replaced.answered, SEARCH_REPLACED);

      if (starts) yield* FiberSet.run(searchFibers, askMessagesWaiting(searches));

      return yield* Deferred.await(answered);
    });

  const searchesEnd = Effect.gen(function* () {
    const ended = placeSearches;
    const endedMessages = messageSearches;
    placeSearches = new Map();
    messageSearches = NO_MESSAGE_SEARCHES();

    for (const searches of ended.values()) {
      if (searches.waiting !== undefined) {
        yield* Deferred.succeed(searches.waiting.answered, olderUnanswered);
      }
    }

    if (endedMessages.waiting !== undefined) {
      yield* Deferred.succeed(endedMessages.waiting.answered, olderUnanswered);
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
      kind: AGENT,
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
      Effect.tap(
        Effect.flatMap(asked(client.choose(agentId, choice)), (answer) =>
          choiceLanded(answer, asked(client.agent(agentId)), choice),
        ),
        (answer) => ("failure" in answer ? Effect.void : choiceShown(shownAgents, agentId, choice)),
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
    rewind: (agentId, messageId) => asked(client.rewind(agentId, messageId)),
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

  const chatSentOnce = queues.inTurn(({ agentId, ...request }: AgentChatSendParams) =>
    asked(client.chatSend(agentId, request)),
  );

  const chatReacted = queues.inTurn(
    ({ agentId, messageId, kind, reacted }: ManagerChatReactParams) =>
      asked(client.chatReact(agentId, messageId, { kind, reacted })),
  );

  const chatPinned = queues.inTurn(({ agentId, messageId, pinned }: ManagerChatPinParams) =>
    asked(client.chatPin(agentId, messageId, { pinned })),
  );

  const chatEdited = queues.inTurn(({ agentId, messageId, ...request }: ManagerChatEditParams) =>
    asked(client.chatEdit(agentId, messageId, request)),
  );

  const chatThreadDeleted = queues.inTurn(
    ({ agentId, messageId, clientKey }: ManagerChatThreadDeleteParams) =>
      asked(client.chatThreadDelete(agentId, messageId, { clientKey })),
  );

  const deleted: WriteDeclaration<
    AgentRow,
    FieldChange<AgentRow>,
    { readonly agentId: string },
    AgentDeleteAnswerView
  > = {
    kind: AGENT,
    keys: ({ agentId }) => [agentId],
    change: () => () => ROW_GONE,
    send: ({ agentId }) =>
      Effect.gen(function* () {
        const answer = yield* asked(client.delete(agentId));

        if (!("deleted" in answer)) return { refused: answer };
        yield* kept.forget(keptOfAgent(agentId));
        yield* dependencies.turns?.forgetAgent(agentId) ?? Effect.void;
        yield* transcriptSlice.forget(new TranscriptKey({ agentId, callId: undefined }));
        yield* managerChats.forget(agentId);
        yield* shownAgents.forget(agentId, agentGoneFacts(undefined));

        return { answer, txid: answer.txid };
      }),
  };

  const pinned = agentWrite<AgentPinParams>(
    (request) => (row) => pinStampsAfter(row, request, kernel.now()),
    ({ agentId, ...request }, key) => asked(client.pin(agentId, request, key)),
    { name: AGENT_QUEUED_WRITE.PIN, input: agentPinParamsSchema },
  );

  const markedRead = agentWrite<AgentMarkReadParams>(
    ({ readMark, unreadFrom }) =>
      (row) =>
        unreadFrom === undefined
          ? markedAs(readMark, row, kernel.now())
          : { readThrough: unreadThroughOf(unreadFrom.sentAt), markedUnread: true },
    ({ agentId, readMark, unreadFrom }, key) =>
      asked(client.markRead(agentId, readMark, key, { unreadFrom: unreadFrom?.messageId })),
  );

  const threadWrite = <Input, Answer>(
    keyOf: (input: Input) => string | undefined,
    change: (input: Input) => ThreadsChange,
    send: (input: Input, key: string | undefined) => Effect.Effect<Answer>,
    took: (answer: Answer) => boolean,
    elsewhere: Answer,
    takenAs: (input: Input, answer: Answer) => ThreadsChange = change,
  ) =>
    declaredWrite(
      dependencies.pool,
      heldToAccount(
        {
          kind: MANAGER_THREADS_KIND,
          keys: (input: Input) => {
            const key = keyOf(input);

            return key === undefined ? [] : [key];
          },
          change,
          send: (input: Input, { key }) =>
            Effect.suspend(() => {
              const askedAs = dependencies.accountId();

              return Effect.flatMap(
                send(input, key),
                (answer): Effect.Effect<Written<ThreadsChange, Answer> | Refused<Answer>> =>
                  took(answer)
                    ? Effect.as(managerThreads.taken(askedAs, takenAs(input, answer)), {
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
      ({ thread }) => thread,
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
      ({ thread }) => thread,
      ({ agentId, thread, until, messageId }) =>
        threadReminderChange({ agentId, thread, until, messageId }),
      ({ agentId, thread, until, messageId }, key) =>
        asked(client.remindThread(agentId, thread, reminderBody(until, messageId, undefined), key)),
      (answer) => "thread" in answer,
      { failure: AGENT_CALL_FAILURE.UNANSWERED },
    ),
    done: threadWrite<AgentDoneThreadParams, AgentDoneThreadView>(
      ({ thread }) => thread,
      ({ agentId, thread, done }) => threadDoneChange({ agentId, thread, done }),
      ({ agentId, thread, done }, key) => asked(client.doneThread(agentId, thread, done, key)),
      (answer) => "thread" in answer,
      { failure: AGENT_CALL_FAILURE.UNANSWERED },
      (press, answer) =>
        threadDoneChange("doneThrough" in answer ? { ...press, kept: answer.doneThrough } : press),
    ),
    reacted: threadWrite<ManagerChatReactParams, ManagerChatReactAnswerView>(
      ({ messageId }) => messageId,
      ({ agentId, ...press }) =>
        (page) =>
          threadsWithMessages(page, agentId, (messages) => withReactionPress(messages, press)),
      declaredWrite(dependencies.pool, chatReacted),
      (answer) => !("failure" in answer),
      { failure: AGENT_CALL_FAILURE.UNANSWERED },
    ),
    pinned: threadWrite<ManagerChatPinParams, ManagerChatPinAnswerView>(
      ({ messageId }) => messageId,
      ({ agentId, messageId, pinned, pinnedByName, pinnedById }) =>
        (page) =>
          threadsWithMessages(page, agentId, (messages) =>
            withPinPress(messages, {
              messageId,
              pinned,
              pinnedAt: kernel.now(),
              pinnedByName: pinnedByName ?? null,
              pinnedById: pinnedById ?? null,
            }),
          ),
      declaredWrite(dependencies.pool, chatPinned),
      (answer) => !("failure" in answer) && answer.changed,
      { failure: AGENT_CALL_FAILURE.UNANSWERED },
    ),
  };

  const started: WriteDeclaration<
    AgentRow,
    FieldChange<AgentRow>,
    AgentStartParams,
    AgentAgentAnswer
  > = {
    kind: AGENT,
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

  const readStateSent = (
    itemId: string,
    unread: boolean,
    unreadFrom: AgentInboxReadStateParams["unreadFrom"],
    key: string | undefined,
  ) => {
    if (!unread) return client.markInboxItemRead(itemId, key);

    return unreadFrom === undefined
      ? client.markInboxItemUnread(itemId, key)
      : client.markInboxItemReadMark(
          itemId,
          { readMark: READ_MARK.UNREAD, unreadFrom: unreadFrom.messageId },
          key,
        );
  };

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
        readonly holds?: (input: Input) => boolean;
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

    const handedOff = inboxWrite<AgentInboxHandOffParams, AgentInboxAnsweredView>(
      ({ itemId }) => [itemId],
      ({ itemId, revision }) => {
        const [by, at] = [reader(), kernel.now()];

        return {
          kind: INBOX_CHANGE.SETTLED,
          itemId,
          item: (item) => (item.revision === revision ? handedOffNow(item, by, at) : undefined),
        };
      },
      ({ itemId, ...request }, key) => asked(client.handOffInbox(itemId, request, key)),
    );

    const tookBack = inboxWrite<AgentInboxTakeBackParams, AgentInboxTakenBackView>(
      ({ itemId }) => [itemId],
      ({ itemId }) => {
        const at = kernel.now();

        return { kind: INBOX_CHANGE.REOPENED, itemId, item: (item) => takenBackNow(item, at) };
      },
      ({ itemId, ...request }, key) => asked(client.takeBackInbox(itemId, request, key)),
    );

    const messageChange = ({
      itemId,
      answers,
      revision,
      clientKey: key,
      text,
    }: AgentInboxMessageParams): InboxChange => {
      const [by, at] = [reader(), kernel.now()];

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
    };

    const messageOnce = ({ itemId, ...request }: AgentInboxMessageParams) =>
      asked(client.messageInbox(itemId, request));

    const messaged = inboxWrite<AgentInboxMessageParams, AgentInboxMessagedView>(
      ({ itemId }) => [itemId],
      messageChange,
      messageOnce,
    );

    const queuedMessaged = inboxWrite<AgentInboxMessageParams, AgentInboxMessagedView>(
      ({ itemId }) => [itemId],
      messageChange,
      (params) =>
        Effect.tap(messageOnce(params), (answer) =>
          Effect.sync(() => {
            if (!("failure" in answer)) {
              messageWritten.clearRefused(params.clientKey);
            } else if (writeUntakenOf(answer.cause) !== WRITE_UNTAKEN.UNANSWERED) {
              messageWritten.refusedInbox(params, answer, kernel.now());
            }
          }),
        ),
      {
        name: MESSAGE_QUEUED_WRITE.INBOX_MESSAGE_OUT,
        input: agentInboxMessageParamsSchema,
        queued: () => ({ failure: AGENT_CALL_FAILURE.UNANSWERED }),
        holds: () => true,
      },
    );

    const message = declaredEither(
      (params: AgentInboxMessageParams) => (params.attachments ?? []).length === 0,
      declaredWrite(dependencies.pool, queuedMessaged),
      declaredWrite(dependencies.pool, messaged),
    );

    const messageBeside = (_params: AgentInboxMessageParams) => [
      anyBeside({
        kind,
        keys: ({ itemId }: AgentInboxMessageParams) => [itemId],
        change: messageChange,
        confirmedBy: (answer: AgentInboxMessagedView) =>
          "failure" in answer ? undefined : answer.txid,
      }),
    ];

    const marked = inboxWrite<AgentInboxReadStateParams, AgentInboxReadStateView>(
      ({ itemId }) => [itemId],
      ({ itemId, unread, unreadFrom }) => ({
        kind: INBOX_CHANGE.MARKED,
        itemIds: new Set([itemId]),
        unread,
        readThrough:
          unread && unreadFrom !== undefined ? unreadThroughOf(unreadFrom.sentAt) : undefined,
      }),
      ({ itemId, unread, unreadFrom }, key) =>
        asked(readStateSent(itemId, unread, unreadFrom, key)),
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
      handOff: declaredWrite(dependencies.pool, handedOff),
      message,
      messageOnce,
      messageBeside,
      readState: declaredWrite(dependencies.pool, marked),
      remind: declaredWrite(dependencies.pool, reminded),
      readAll: declaredWrite(dependencies.pool, markedAll),
      queueable: [
        anyWrite(nodded),
        anyWrite(closed),
        anyWrite(queuedMessaged),
        anyWrite(marked),
        anyWrite(reminded),
        anyWrite(markedAll),
      ],
    };
  };

  const messagesStood = dependencies.messagesStood ?? Effect.void;

  const threadStarts = inboxStarts({
    pool: dependencies.pool,
    send: (request) => asked(client.startInboxThread(request)),
    confirm: accountWide.confirm,
    held: accountWide.held,
    tell: (told) => kernel.emit(GATEWAY_EVENT.INBOX_STARTS_CHANGED, carried(told)),
    now: () => kernel.now(),
    on: () => dependencies.messagesOn?.() === true,
    sender: () => dependencies.reader?.(),
    stood: messagesStood,
  });

  const leanWrites = inboxWritesOn(INBOX_THREAD, threadItemOf);
  const wholeWrites = inboxWritesOn(INBOX_ITEM, itemOf);
  const keptLean = () => dependencies.inboxKeeping?.() === INBOX_KEEPING.LEAN;
  const keepingKnown = dependencies.inboxKeepingKnown ?? Effect.void;

  const inboxEither = <Input, Output, Refusal>(
    lean: DeclaredHandler<(input: Input) => Effect.Effect<Output, Refusal>>,
    whole: DeclaredHandler<(input: Input) => Effect.Effect<Output, Refusal>>,
  ): DeclaredHandler<(input: Input) => Effect.Effect<Output, Refusal>> =>
    declaredAfter(keepingKnown, declaredEither(keptLean, lean, whole));

  const messageWritten = messageWrites({
    pool: dependencies.pool,
    on: () => dependencies.messagesOn?.() === true,
    send: declaredWrite(dependencies.pool, chatSent),
    sendOnce: declaredWrite(dependencies.pool, chatSentOnce),
    edit: declaredWrite(dependencies.pool, chatEdited),
    react: threadWritten.reacted,
    pin: threadWritten.pinned,
    messageOnce: (params) => (keptLean() ? leanWrites : wholeWrites).messageOnce(params),
    messageBeside: (params) => (keptLean() ? leanWrites : wholeWrites).messageBeside(params),
    sender: () => dependencies.reader?.(),
    now: kernel.now,
    stood: messagesStood,
    tell: (told) => kernel.emit(GATEWAY_EVENT.MESSAGE_SENDS_CHANGED, carried(told)),
    taskIdOf: (itemId) =>
      dependencies.pool.row(INBOX_THREAD, itemId)?.taskId ??
      dependencies.pool.row(INBOX_ITEM, itemId)?.taskId ??
      null,
  });

  const acts: AgentsActs = {
    CHAPTERS_REPOSITORY_GENERATE: (key) => asked(pullRequests.generateChapters(key)),
    PULL_REQUESTS_CHANGES: (key) => asked(pullRequests.changes(key)),
    PULL_REQUESTS_EDIT_HISTORY: (key) => asked(pullRequests.editHistory(key)),
    PULL_REQUESTS_CONVERSATION_OLDER: repositoryParts.conversationOlder,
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
      agentDefaultWritten(
        (choice) =>
          Effect.flatMap(
            (dependencies.preferenceWorkspace?.shown ?? HOME_PREFERENCES)(),
            (workspaceId) => asked(client.writeDefault(choice, workspaceId)),
          ),
        dependencies.preferenceWorkspace?.rows ?? NO_PREFERENCE_ROWS,
      ),
    ),
    AGENTS_CHAPTERS_PROVIDER_WRITE: declaredWrite(
      dependencies.pool,
      chaptersProviderWritten(
        (provider) => asked(client.writeChaptersProvider(provider)),
        dependencies.preferenceWorkspace?.rows ?? NO_PREFERENCE_ROWS,
      ),
    ),
    AGENTS_SET_DEFAULT_MACHINE: (pick) =>
      Effect.suspend(() =>
        dependencies.agentListed?.(pick.agentId) === undefined
          ? defaultMachine(pick)
          : dependencies.pool.write(defaultMachineSet(defaultMachine), pick),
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
        const laid = (held: AppTranscript | undefined) => olderPageLaid(held, before, answer);

        return { landed: transcriptSlice.paged(key, laid) };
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
    AGENTS_ATTACHMENT_UPLOAD: (request) => asked(client.attachmentUpload(request)),
    AGENTS_CHAT_SEND: managerChats.sending((params) =>
      messageWritten.sends(params)
        ? messageWritten.sent(params)
        : declaredWrite(dependencies.pool, chatSent)(params),
    ),
    AGENTS_CHAT_UNSEND: (params) =>
      Effect.andThen(messageWritten.unsent(params), managerChats.unsend(params)),
    AGENTS_INBOX_UNSEND: (params) =>
      Effect.andThen(messageWritten.inboxUnsent(params), (letGo) =>
        letGo ? threadStarts.letGo(params.clientKey) : Effect.void,
      ),
    AGENTS_CHAT_REACT: managerChats.reacting(messageWritten.reacted),
    AGENTS_CHAT_PIN: managerChats.pinning(messageWritten.pinned),
    AGENTS_CHAT_EDIT: managerChats.editing(messageWritten.edited),
    AGENTS_CHAT_THREAD_DELETE: declaredWrite(dependencies.pool, chatThreadDeleted),
    AGENTS_CHOOSE: declaredWrite(dependencies.pool, chosen),
    AGENTS_RENAME: declaredWrite(dependencies.pool, renamed),
    AGENTS_SERVERS: declaredWrite(dependencies.pool, switched),
    AGENTS_PERMISSION_MODE: declaredWrite(dependencies.pool, moded),
    AGENTS_FACE: declaredWrite(dependencies.pool, faced),
    AGENTS_INSTRUCTIONS: declaredWrite(dependencies.pool, instructed),
    AGENTS_FOLLOWERS: ({ agentId }) => asked(client.followers(agentId)),
    AGENTS_VIEWERS: ({ agentId }) => asked(client.viewers(agentId)),
    AGENTS_MEMBERS: ({ agentId }) => asked(client.members(agentId)),
    AGENTS_ADD_MEMBER: ({ agentId, userId }) => asked(client.addMember(agentId, userId)),
    AGENTS_REMOVE_MEMBER: ({ agentId, userId }) => asked(client.removeMember(agentId, userId)),
    AGENTS_MAKE_PRIVATE: ({ agentId }) => asked(client.makePrivate(agentId)),
    AGENTS_ALLOWED_SERVERS: ({ agentId }) => asked(client.allowedServers(agentId)),
    AGENTS_ALLOW_SERVERS: ({ agentId, allowedServers }) =>
      asked(client.allowServers(agentId, allowedServers)),
    AGENTS_ENVIRONMENT: ({ agentId }) => asked(client.environment(agentId)),
    AGENTS_ENVIRONMENT_SAVE: ({ agentId, ...request }) =>
      asked(client.saveVariables(agentId, request)),
    AGENTS_ENVIRONMENT_DELETE: ({ agentId, name }) => asked(client.deleteVariable(agentId, name)),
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
    AGENTS_MARK_READ: declaredEither(
      ({ thread }) => thread !== undefined,
      threadWritten.marked,
      declaredWrite(dependencies.pool, markedRead),
    ),
    AGENTS_REMIND_THREAD: threadWritten.reminded,
    AGENTS_DONE_THREAD: threadWritten.done,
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
    AGENTS_PORTS: ({ agentId }) => asked(dependencies.ports.list(agentId)),
    AGENTS_PORT_SHARED: ({ agentId }) => asked(dependencies.ports.shared(agentId)),
    AGENTS_PORT_SHARE: ({ agentId, port }) => asked(dependencies.ports.share(agentId, port)),
    AGENTS_PORT_UNSHARE: ({ agentId }) => asked(dependencies.ports.unshare(agentId)),
    AGENTS_RUN_ACTION: ({ agentId, actionId }) => asked(client.runAction(agentId, actionId)),
    AGENTS_RUN_ACTION_STOP: ({ agentId, actionId }) =>
      asked(client.stopRunAction(agentId, actionId)),
    AGENTS_DELETE: declaredWrite(dependencies.pool, deleted),
    AGENTS_PAGE: ({ agentId }) => asked(client.agent(agentId)),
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
    AGENTS_CHAT_VERSIONS: ({ agentId, messageId }) =>
      asked(client.chatVersions(agentId, messageId)),
    AGENTS_CHAT_SENT: ({ agentId, messageId }) => asked(client.chatSent(agentId, messageId)),
    AGENTS_CHAT_SUGGEST: ({ agentId, messageId }) => asked(client.chatSuggest(agentId, messageId)),
    AGENTS_MESSAGE_PREVIEW: ({ agentId, messageId, holderAgentId, holderMessageId }) =>
      asked(
        client.messagePreview(
          agentId,
          messageId,
          holderAgentId === undefined || holderMessageId === undefined
            ? undefined
            : { agentId: holderAgentId, messageId: holderMessageId },
        ),
      ),
    AGENTS_INBOX_ANSWER: inboxEither(leanWrites.answer, wholeWrites.answer),
    AGENTS_INBOX_CLOSE: inboxEither(leanWrites.close, wholeWrites.close),
    AGENTS_INBOX_TAKE_BACK: inboxEither(leanWrites.takeBack, wholeWrites.takeBack),
    AGENTS_INBOX_HAND_OFF: inboxEither(leanWrites.handOff, wholeWrites.handOff),
    AGENTS_INBOX_MESSAGE: declaredAfter(
      keepingKnown,
      messageWritten.messaged(declaredEither(keptLean, leanWrites.message, wholeWrites.message)),
    ),
    AGENTS_INBOX_START: ({ from, ...start }) =>
      from !== undefined
        ? threadStarts.start({ ...start, from })
        : Effect.tap(asked(client.startInboxThread(start)), (answer) =>
            accountWide.confirm("failure" in answer ? undefined : answer.txid),
          ),
    AGENTS_INBOX_READ_STATE: inboxEither(leanWrites.readState, wholeWrites.readState),
    AGENTS_INBOX_REMIND: inboxEither(leanWrites.remind, wholeWrites.remind),
    AGENTS_INBOX_ITEM_HOME: ({ itemId }) => asked(client.inboxItemHome(itemId)),
    AGENTS_INBOX_RANK_NOW: (request) => asked(client.rankInboxNow(request)),
    AGENTS_INBOX_OLDER_PAGE: ({ before, workspaceId }) => olderPage(before, workspaceId),
    AGENTS_INBOX_THREAD_OLDER: ({ itemId, before, workspaceId, continues }) =>
      threadOlder(itemId, before, workspaceId, continues),
    AGENTS_INBOX_THREAD_OLDER_SLID: ({ workspaceId, itemId, ...slid }) =>
      Effect.sync(() => {
        threadsOlder.paged(new InboxThreadOlderKey({ workspaceId, itemId }), (held) =>
          inboxThreadOlderSlidOn(held, slid),
        );
      }),
    AGENTS_INBOX_SEARCH: ({ place, query }) => inboxSearch(place, query),
    AGENTS_MESSAGE_SEARCH: messageSearch,
    AGENTS_INBOX_KEPT_WORDS: ({ tokens }) => keptThreadsSaying(tokens),
    AGENTS_INBOX_KEPT_THREAD: ({ itemId }) => keptThreadNow(itemId),
    AGENTS_INBOX_READ_ALL: inboxEither(leanWrites.readAll, wholeWrites.readAll),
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
    AGENTS_MANAGER_CHAT_PINS_FOLLOW: {
      hold: ({ agentId }) => managerChats.pins.hold(agentId),
      retry: ({ agentId }) => managerChats.pins.retry(agentId),
    },
    AGENTS_MANAGER_THREADS_FOLLOW: {
      hold: () => managerThreadsHold.hold,
      retry: () =>
        Effect.suspend(() => {
          const userId = dependencies.accountId();

          return userId === undefined ? Effect.void : managerThreads.retry(userId);
        }),
    },
    AGENTS_INBOX_THREAD_OLDER_FOLLOW: {
      hold: (key) => threadsOlder.hold(new InboxThreadOlderKey(key)),
    },
    AGENTS_ORIGIN_FOLLOW: {
      hold: ({ agentId }) => origins.hold(agentId),
      retry: ({ agentId }) => origins.retry(agentId),
    },
    AGENTS_SUGGESTION_FOLLOW: {
      hold: ({ agentId }) => suggestions.hold(agentId),
      retry: ({ agentId }) => suggestions.retry(agentId),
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
    AGENTS_INBOX_ITEMS_RETRY: () =>
      Effect.andThen(
        sessionReads.reopen(LIVE_READ.INBOX_ITEMS, followItems),
        dependencies.retryInboxRows ?? Effect.void,
      ),
    AGENTS_PREFERENCES_RETRY: () => retryShownPreferences,
  };

  const tellAccountInbox = (answer: AgentAccountInboxAnswerView) =>
    Effect.sync(() => kernel.emit(GATEWAY_EVENT.ACCOUNT_INBOX_CHANGED, carried(answer)));

  let accountReader: string | undefined;
  let accountAnswered = false;
  let keptShown = false;

  const layKept = Effect.gen(function* () {
    const userId = accountReader;

    if (userId === undefined || accountAnswered || keptShown) return;

    if (Option.isSome(yield* FiberHandle.get(accountLaid))) return;
    const held = yield* accounts.held(userId);

    if (held === undefined || accountAnswered || accountReader !== userId) return;

    const laying = () => !accountAnswered;

    const laid = Stream.runForEach(Stream.takeWhile(keptAnswers(held), laying), (answer) =>
      Effect.andThen(
        Effect.sync(() => {
          keptShown = true;
        }),
        tellAccountInbox({ ...answer, kept: true }),
      ),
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
    yield* messageWritten.reset;
    yield* transcriptSlice.end;
    yield* holders.end;
    yield* repositoryChapters.end;
    yield* origins.end;
    yield* suggestions.end;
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
    yield* FiberSet.clear(rereads);
    older.clear();
    olderKeep.clear();
    pins.clear();
    yield* preferences.end;
    yield* tools.end;
    yield* shownAgents.end;
    yield* models.end;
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
    yield* suggestions.open;
    yield* followers.open;
    yield* threadsOlder.open;
    yield* managerChats.open;
    yield* managerThreadsHold.open;
    yield* modelsHold.open;
    yield* tools.open;
    yield* shownAgents.open;
    yield* parts.open;
    yield* repositoryParts.open;
    yield* layKept;
  });

  return {
    methods,
    acts,
    modelsMoved: models.wake(() => true),
    lifetime: Effect.andThen(threadStarts.watch, messageWritten.watch),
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
    queueable: () => [
      anyWrite(started),
      anyWrite(renamed),
      anyWrite(pinned),
      ...(keptLean() ? leanWrites : wholeWrites).queueable,
      ...messageWritten.queueable,
      ...threadStarts.queueable,
    ],
  };
}
