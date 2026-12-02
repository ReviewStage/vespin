import type {
  HostedAgentClient,
  HostedAgentPortsClient,
  HostedPullRequestClient,
} from "@repo/features";
import { ACCOUNT_INBOX_OUTSIDE, type AccountInboxAnswer } from "@repo/features/account-inbox-wire";
import { ACCOUNT_PREFERENCES_READ } from "@repo/features/account-preferences-live";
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
  agentInboxAnswerParamsSchema,
  agentInboxCloseParamsSchema,
  agentInboxReadAllParamsSchema,
  agentInboxReadStateParamsSchema,
  agentInboxRemindParamsSchema,
  agentPinParamsSchema,
  agentRenameParamsSchema,
  agentStartParamsSchema,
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
import { GATE_CLOSED_BY } from "@repo/features/failure-facts";
import { GITHUB_IMAGE_SOURCE, githubImageOf } from "@repo/features/github-image";
import {
  ACCOUNT_INBOX_READ,
  INBOX_ITEMS_READ,
  INBOX_OLDER_READ,
  INBOX_SEARCH_READ,
  inboxOfLiveRows,
  TASK_INBOX_READ,
} from "@repo/features/inbox-live";
import type { AgentInboxSearchAnswer, InboxSearchPlace } from "@repo/features/inbox-service-search";
import type { InboxItem, InboxItemRemindRequest } from "@repo/features/inbox-wire";
import {
  acknowledgedNow,
  answeredNow,
  asksOpen,
  closedNow,
  type InboxReader,
  takenBackNow,
} from "@repo/features/inbox-writes";
import { WRITE_UNTAKEN, writeUntakenOf } from "@repo/features/keyed-write";
import { commitShaSchema } from "@repo/features/link-grammar";
import { LIVE_READ, type LiveRead } from "@repo/features/live-wire";
import { MANAGER_CHAT_READ } from "@repo/features/manager-chat-live";
import { MANAGER_THREADS_READ } from "@repo/features/manager-threads-live";
import type { ModelsAnswer } from "@repo/features/models-wire";
import { REPOSITORY_PULL_REQUEST_CHAPTERS_READ } from "@repo/features/pull-request-chapters-live";
import { REPOSITORY_PULL_REQUEST_MOVED_READ } from "@repo/features/pull-request-moved-live";
import type { RepositoryPullRequestPartParams } from "@repo/features/pull-request-view";
import { markedAs, unreadThroughOf } from "@repo/features/read-mark";
import { agentGoneFacts, isAgentGone } from "@repo/features/shown-agent-read";
import type { TaskListLiveRows } from "@repo/features/task-list-live";
import type { TaskSummary } from "@repo/features/task-wire";
import { PLAYABLE_VIDEO_TYPE } from "@repo/features/video-signature";
import type { WorkspaceToolsAnswer } from "@repo/features/workspace-tools-wire";
import { carried, GATEWAY_EVENT, GATEWAY_METHOD } from "@repo/gateway";
import {
  type AnyWrite,
  anyWrite,
  declaredWrite,
  type EntityPool,
  type FieldChange,
  ROW_GONE,
  type RowKind,
  type WriteDeclaration,
} from "@repo/sync";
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
import { type AccountInboxes, accountInboxes, followAccountInbox } from "./account-inbox-follow.js";
import { type AccountItemsPart, followAccountItems } from "./account-items-follow.js";
import {
  agentDefaultWritten,
  chaptersProviderWritten,
  heldAccountPreferences,
  keptAccountPreferences,
} from "./account-preferences-follow.js";
import { type AgentQueues, agentQueues, type OutboxSends } from "./agent-queue-writes.js";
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
import type { HostMethodTable } from "./gateway-door.js";
import {
  type AccountHeld,
  accountHeld,
  type HeldFetch,
  heldFetch,
  unfetched,
} from "./held-fetch.js";
import { type HeldKept, type HeldKeptStore, keptHeld } from "./held-kept.js";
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
import { type HeldManagerChats, heldManagerChats } from "./manager-chat-follow.js";
import { type HeldManagerThreads, heldManagerThreads } from "./manager-threads-follow.js";
import { heldAgentOrigins } from "./origin-follow.js";
import {
  agentPullRequests,
  type PullRequestListing,
  type PullRequestParts,
  pullRequestRefusals,
  type RepositoryPullRequestKey,
  type RepositoryPullRequestPartsDependencies,
  repositoryKeyOf,
  repositoryPullRequestParts,
} from "./pull-request-parts.js";
import { untaken } from "./queued-writes.js";
import {
  holderInboxes,
  InboxScopeKey,
  type ScopeInboxes,
  scopeInboxes,
} from "./scope-inbox-follow.js";
import { TASK_LIST_KEEPING, type TaskListKinds, taskListKinds } from "./task-list-collections.js";
import type { AgentRow } from "./task-list-rows.js";
import {
  followTranscript,
  HELD_BYTES,
  HELD_BYTES_EACH,
  HELD_TRANSCRIPTS,
  heldTranscript,
  keptTranscripts,
  type TranscriptFollows,
  TranscriptKey,
  transcriptDenied,
  transcriptFollows,
  windowsPage,
  withGapPage,
  withOlderPage,
} from "./transcript-follow.js";
import { sentUntilAnswered } from "./unanswered-resend.js";
import type { WindowFocus } from "./window-focus.js";

/**
 * The names the agents' waiting writes are kept under. Note that each is
 * byte for byte the Gateway method the write was once asked through,
 * because a kept write is read back by its name.
 */
const AGENT_QUEUED_WRITE = {
  START: "agents.start",
  RENAME: "agents.rename",
  PIN: "agents.pin",
} as const;

/**
 * compose-agents.ts -- a task's coding agents, asked of the service on the window's behalf: the models, the account's default, the agents, one started, one's transcript, one messaged, one's model changed, one stopped, what one published, the task's inbox, one item of it answered, and what waits across the account. The account's own asks are `compose-account-asks.ts`'s.
 *
 * Nothing is held here but the transcripts' subscriptions, the held
 * inboxes' (`scope-inbox-follow.ts`), told on their live follow's slice
 * (`liveTold`) to the app state every window draws, and the reads the host
 * fetches for the windows that hold them (`held-fetch.ts`): the models,
 * a pull request's parts, and an agent's own tools, each told the same way. The window holds the agents it draws and the cursor it reads
 * from, asks when a task opens, when it starts or stops an agent, and while
 * an agent's tab shows its running transcript, and every ask is one call of
 * the service answered whole. An agent's or a worker's transcript is held
 * for the windows whose tab shows it and the few let go lately
 * (`heldSlice`), followed on the service's held poll of what its pages are
 * read from (`transcript-follow.ts`) only while a window holds it, and told
 * on its live follow's slice to the app state every window draws; a
 * sign-out lets every one go. What waits across the account is followed the same way, on the
 * account's own live read (`account-inbox-follow.ts`), heard as
 * `ACCOUNT_INBOX_CHANGED` events by main's notices rather than a window
 * (`agent-notices.ts`). Every item the account reaches is followed whole
 * on one read of its own (`account-items-follow.ts`) for the signed-in
 * session (`accountReads`), from the gate opening (`open`) until a
 * sign-out, told as `INBOX_ITEMS_CHANGED` events to the app state every
 * window draws. A picture a tool answered an agent, an inbox item's
 * attachment, and an image of a pull request that never changes under its
 * address are answered to the window that asked and kept in this process's
 * memory for the account (`kept-content.ts`), never in app state, so one
 * shown again asks the service nothing. Behind a
 * closed account gate, or on a run that sends nothing, every ask answers
 * unanswered (`account-gate.ts`).
 */

/** The service's side of the agents, as this concern asks it. */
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

/** The service's side of a pull request named by its repository and number, as a Pull request tab asks it with no agent. */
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

/**
 * The models the service last answered the account signed in, kept where
 * the host keeps that account's settings, so a launch draws the model and
 * Runs on pickers as they last stood while the service is asked again; a
 * held read's kept answers (`heldSlice`'s `kept`), keyed by the account.
 */
export type KeptModels = HeldKept<string, ModelsAnswer>;

export interface AgentsDependencies extends AccountGateDependencies {
  kernel: Pick<HostKernel, "emit" | "now"> & AccountGateDependencies["kernel"];
  client: AgentClient;
  /** The service's side of a pull request a Pull request tab names by its repository and number. */
  pullRequests: PullRequestClient;
  /** The service's side of an agent's ports and its shared link, asked on the window's behalf. */
  ports: Pick<HostedAgentPortsClient, "list" | "shared" | "share" | "unshare">;
  /** The account signed in now, by its id, which every live read names; none where nobody is. */
  accountId: () => string | undefined;
  /** The content this host keeps under keys it never changes under, which a picture's, an attachment's, and an image's reads answer from (`kept-content.ts`). */
  kept: KeptContent;
  /** The windows coming forward, on which every fetched read a window holds is asked again. */
  focus: WindowFocus;
  /** The models last answered the account signed in, kept across a launch (`KeptModels`); none keeps nothing, so a launch draws them once the service answers. */
  keptModels?: KeptModels;
  /** Where the account keeps its held reads' last answers across a launch (`LocalCopy.held`), each Manager's chat a window opened among them; none keeps nothing past the session. */
  held?: HeldKeptStore | undefined;
  /** Where the account keeps its Manager threads' newest page across a launch: the phone's store alone for now, since the desktop's panel draws the threads read with no standing of its own and would take a kept page's marks as the service's; none keeps nothing past the session. */
  keptManagerThreads?: HeldKeptStore | undefined;
  /**
   * Where the account keeps the pull requests' parts and chapters across a
   * launch, on a platform whose screens draw a kept read as kept (the
   * iPhone's, `heldAnswer`); none keeps nothing past the session, as the
   * panel, which draws every read as the service's, keeps none.
   */
  keptPullRequests?: HeldKeptStore | undefined;
  /** The member signed in now, as an answer or a close drawn before the service says how it stands names them; none where nobody is. */
  reader?: () => InboxReader | undefined;
  /** Whether the windows draw a chat's and a transcript's gaps (`DrawsGaps`); none lays a newest page past what is held in its place. */
  drawsGaps?: boolean;
  /** How the platform keeps the Inbox's items in the pool: lean, beside their messages, where it keeps collections on disk, as the iPhone does; whole where none is said. */
  inboxKeeping?: InboxKeeping;
  /** The kinds the task list's plans and agents stand in (`taskListKinds`), every write to an agent drawn over the agents'; in memory where none is named. */
  taskListKinds?: TaskListKinds;
  /** The words the kept Inbox messages say, which a search reads, where the Inbox is kept lean (`LocalCopy.words`). */
  keptWords?: KeptWords;
  /**
   * Waits for a write's transaction to arrive on the task list followed
   * live, which holds every agent's row (`TasksComposer.listed`), so a
   * Start is answered once the list carries it; none waits for nothing.
   */
  listed?: (txid: string | undefined) => Effect.Effect<void>;
  /** What each drawing of the task list moved, from the caller's listening on (`TasksComposer.pullRequestListings`), on which the Pull request tabs' parts are asked again; none moves nothing. */
  pullRequestListings?: Effect.Effect<Stream.Stream<PullRequestListing>, never, Scope.Scope>;
  /**
   * The sync engine's pool, which an agent's row of the task list stands in
   * and a rename, an archive, a pin, a change of model, or a switch of MCP
   * servers is drawn over (`task-list-collections.ts`).
   */
  pool: EntityPool;
  /** The agent as the task list shows it now, which a rename or a pin waiting for the service answers its caller with; none where the list shows no such agent. */
  agentListed?: (agentId: string) => AgentSummary | undefined;
  /** Reads an agent a window opens into the task list with its task where the list holds neither (`TasksComposer.openedOutside`); none reads nothing. */
  openedOutside?: (agentId: string) => Effect.Effect<void>;
  /** Reads the tasks the account's Inbox holds items of into the task list where it holds them not, drawing those its answer carried the rows of rather than reading them (`TasksComposer.inboxNamed`); none reads nothing. */
  inboxNamed?: (
    taskIds: readonly string[],
    carried: TaskListLiveRows | undefined,
  ) => Effect.Effect<void>;
  /** Marks the task list now and answers how to draw rows read after the mark into it as cold tasks (`TasksComposer.coldMarked`), as the older Inbox items' tasks and agents are; none while it cannot be read outside of, and none where nothing draws them. */
  coldMarked?: () => ((rows: TaskListLiveRows) => Effect.Effect<void>) | undefined;
  /** The task list's summaries of the tasks named, of those it holds now, which the account's kept Inbox keeps beside its items (`account-items-follow.ts`); none keeps none. */
  tasksListed?: (taskIds: readonly string[]) => readonly TaskSummary[];
  /** Counts a product event, as the rows the account's items read left out are counted (`dropped-rows.ts`). */
  recordProductEvent: RecordProductEvent;
}

/** One page of the account's older items as its parts decode, none where one does not. */
const decodeOlderPage = Schema.decodeUnknownOption(INBOX_OLDER_READ.rows);

/** The rows of a read past the feed, an older page's or a search's, which carry the same parts. */
type PastFeedRows = typeof INBOX_OLDER_READ.rows.Type;

/** The items a search found as their parts decode, none where one does not. */
const decodeSearchHits = Schema.decodeUnknownOption(INBOX_SEARCH_READ.rows);

/** The kind each part of the account's items read counts its dropped rows as. */
const ACCOUNT_ITEMS_ROW_KIND = {
  stamps: PRODUCT_ROW_KIND.INBOX_STAMPS,
  items: PRODUCT_ROW_KIND.INBOX_ITEMS,
  messages: PRODUCT_ROW_KIND.INBOX_MESSAGES,
  files: PRODUCT_ROW_KIND.INBOX_FILES,
} as const satisfies Record<AccountItemsPart, ProductRowKind>;

/** The tasks an account inbox answer holds items of, once each: those with an item waiting on the reader first, as they are counted, then every other holding one. */
function inboxTaskIds(answer: AccountInboxAnswer): readonly string[] {
  return [
    ...new Set([
      ...answer.items.flatMap((item) => (item.taskId === null ? [] : [item.taskId])),
      ...answer.tasks.map((task) => task.taskId),
    ]),
  ];
}

/** The acts this composer answers: the Inbox's, every agent act but This Mac's and the hosts', which their own concerns answer, and a pull request's chapters generated; and every agent's live follow but the hosts' and their beats', the Inbox's, and a pull request's chapters. */
type AgentsActs = HostActTable<typeof AGENT_INBOX_ACTS> &
  HostActTable<typeof AGENT_INBOX_FOLLOWS> &
  HostActTable<Omit<typeof AGENT_ACTS, "HOSTS_THIS_MAC_SET" | AccountAsksAgentAct>> &
  HostActTable<Omit<typeof AGENT_FOLLOWS, AccountAsksAgentFollow>> &
  HostActTable<typeof CHAPTERS_ACTS> &
  HostActTable<typeof CHAPTERS_FOLLOWS> &
  HostActTable<typeof PULL_REQUEST_ACTS> &
  HostActTable<typeof PULL_REQUEST_FOLLOWS>;

export interface AgentsComposer extends Composer {
  /** The Inbox's acts, the agents' acts, and a pull request's chapters generated, answered directly as the panel's port asks them. */
  readonly acts: AgentsActs;
  /** The models asked again where a window holds them, as the account's keys moving asks (`compose-account-asks.ts`). */
  readonly modelsMoved: Effect.Effect<void>;
  /** The session's account reads opened for the account signed in, as the gate opening opens them. */
  readonly open: Effect.Effect<void>;
  /** The account's Inbox follow alone, which the gate opening opens first where the platform keeps the Inbox on disk; `open` opens it too, which does nothing where it stands. */
  readonly openInbox: Effect.Effect<void>;
  /** Every transcript's, every plan's inbox's, the account inbox's, and the account's items' subscription let go, as a sign-out lets them go. */
  readonly reset: Effect.Effect<void>;
  /** The row writes this composer declares that may wait for the service, which a queue kept on disk is laid back by. */
  readonly queueable: readonly AnyWrite[];
  /** The messages the service refused, and those on their way to a Manager's chat, as the account's local database keeps them (`local-copy.ts`). */
  readonly refused: {
    /** The signed-in account's, as the database keeps them. */
    readonly kept: () => readonly unknown[];
    /** Each moving of them, which has the database keep them again. */
    readonly moves: Stream.Stream<void>;
    /** The account's, as the database kept them, laid back as a sign-in opens it. */
    readonly restored: (account: string, kept: readonly unknown[]) => Effect.Effect<void>;
    /** Every one let go, as a sign-out lets the database go. */
    readonly forgotten: Effect.Effect<void>;
  };
}

/**
 * The names the Inbox's writes that may wait are queued under, which were
 * their Gateway methods' ids. Note that each is kept byte for byte, and
 * a reminder keeps Snooze's, because a write queued offline is kept on disk
 * by its name, and one under a name no host declares is dropped.
 */
const INBOX_QUEUED_WRITE = {
  ANSWER: "agents.inboxAnswer",
  CLOSE: "agents.inboxClose",
  READ_STATE: "agents.inboxReadState",
  REMIND: "agents.inboxSnooze",
  READ_ALL: "agents.inboxReadAll",
} as const;

/** A reminder's body as the service takes it: its message named only where one is and the reminder is set, and the instant a cleared one came due at only where one is named, so a clear, or a reminder on the whole thread, sends what a client before either sent. */
function reminderBody(
  until: number | null,
  messageId: string | undefined,
  dueAt: number | undefined,
): InboxItemRemindRequest {
  if (until === null) return dueAt === undefined ? { until } : { until, dueAt };

  return messageId === undefined ? { until } : { until, messageId };
}

/** The transcript a window holds, as the slice keys it. */
function transcriptKeyOf({ agentId, callId }: AgentTranscriptKey): TranscriptKey {
  return new TranscriptKey({ agentId, callId });
}

/** How each part of a pull request named by its repository and number is told: on its own slice, which its follow declares beside the pull request's. */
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
  };
}

/** Whether a commit names a read, by the rule a File tab's read at a commit is held to. */
const isCommitSha = Schema.is(commitShaSchema);

/**
 * Whether an image of a pull request never changes under its address: an
 * upload, by its asset's id, or a file at a commit. A file on a branch, or a
 * public image, may. Note that the ref is checked here, because
 * `githubImageOf` leaves it as written, and a branch kept as if it were a
 * commit would answer what it held once.
 */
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

    // Note that a transcript's follow runs on the fiber of the window's hold, which carries none of the platform's seams the composer was built beside, so the loop stalls are taken here and handed on to it.
    const loopStalls = yield* Effect.serviceOption(PlatformLoopStalls);

    /** `follow` beside the platform's loop stalls, where it hears them. */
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

    // Note that a transcript no window holds stops following, its messages standing for a window that steps back to it, since a working agent nobody looks at would otherwise stream its journal on.
    const transcriptSlice = yield* heldSlice<typeof LIVE_READ.TRANSCRIPT, TranscriptKey>({
      empty: NO_TRANSCRIPTS,
      path: (key) => [key.agentId, key.callId ?? OWN_TRANSCRIPT],
      gate,
      // The window draws a followed page, so its heavy parts come cut, each fetched whole as it opens; an agent's own carries its queue, which stands in the pool.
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
      kept: dependencies.held === undefined ? undefined : keptTranscripts(dependencies.held),
      denied: transcriptDenied,
    });

    const accountWide = accountWideReads();

    const inboxes = yield* scopeInboxes({
      seal: (scope, poll, userId, after) =>
        asked(
          client.liveRead(TASK_INBOX_READ, { id: scope.id, userId }, poll ? { after } : undefined),
        ),
      accountId: dependencies.accountId,
      pool: dependencies.pool,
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

    const searchFibers = yield* FiberSet.make<void>();

    const holders = yield* holderInboxes(inboxes, {
      gate,
      tell: liveTold(dependencies.kernel.emit, AGENT_INBOX_FOLLOWS.AGENTS_INBOX_FOLLOW),
    });

    // Note that the parts and the chapters share one refusals, and one store where the platform keeps them, so a refusal either hears reaches both.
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
    });

    const managerThreads = yield* heldManagerThreads({
      seal: (userId, poll, after) =>
        asked(client.liveRead(MANAGER_THREADS_READ, { userId }, poll ? { after } : undefined)),
      accountId: dependencies.accountId,
      gate,
      now: dependencies.kernel.now,
      tell: liveTold(dependencies.kernel.emit, AGENT_FOLLOWS.AGENTS_MANAGER_THREADS_FOLLOW),
      held: dependencies.keptManagerThreads,
    });

    const managerThreadsHold = yield* accountHeld(managerThreads, dependencies.accountId);

    // Note that a session's reads close before the window is told it holds none, so nothing the last account drew lands after.
    const sessionReads = yield* accountReads<LiveRead>(
      () => (gate() ? dependencies.accountId() : undefined),
      tellItems(UNREAD),
    );

    // Note that the older items stand beside the pool for as long as the session's feed does, on the account's database it stands on.
    const followItems = (userId: string) =>
      Effect.scoped(Effect.andThen(older.stand, followAccount(userId)));

    const followAccount = (userId: string) =>
      followAccountItems(
        {
          // Note that the items are always read polled, their rows inline, and past a sync id the service holds the read until something moves.
          seal: (account, sync) =>
            asked(
              client.liveRead(
                INBOX_ITEMS_READ,
                { userId: account, ...(sync === undefined ? undefined : { sync }) },
                {},
              ),
            ),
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

    // Note that the row is held for the session rather than by a window, so the read stands until the session's reads close.
    const holdPreferences = (userId: string) =>
      Effect.scoped(Effect.andThen(preferences.hold(userId), Effect.never));

    const accountFollow = yield* FiberHandle.make();
    const mainThreadsHold = yield* FiberHandle.make();
    const fetched = yield* fetchedReads(dependencies, asked);

    const parts = yield* agentPullRequests({
      gate,
      focus: dependencies.focus,
      ask: (agentId) => asked(client.pullRequest(agentId)),
      listings: dependencies.pullRequestListings ?? Effect.succeed(Stream.empty),
      tell: liveTold(dependencies.kernel.emit, AGENT_FOLLOWS.AGENTS_PULL_REQUEST_FOLLOW),
    });

    const { pullRequests } = dependencies;

    // Note that a pull request named by its repository has no agent, so it is followed by what GitHub says of it alone.
    const repositoryParts = yield* repositoryPullRequestParts({
      gate,
      focus: dependencies.focus,
      ask: {
        pullRequest: (key) => asked(pullRequests.overviewPullRequest(key)),
        checks: (key) => asked(pullRequests.overviewChecks(key)),
        conversation: (key) => asked(pullRequests.overviewConversation(key)),
        published: (key) => asked(pullRequests.pullRequest(key)),
        reviewOptions: (key) => asked(pullRequests.reviewOptions(key)),
        viewed: (key) => asked(pullRequests.viewed(key)),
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
      tell: repositoryPartsTold(dependencies.kernel.emit),
    });

    return composed(
      dependencies,
      http,
      { transcripts, slice: transcriptSlice, queues },
      { inboxes, holders, accountWide },
      { accounts, followed: accountFollow, threadsHeld: mainThreadsHold },
      { reads: sessionReads, followItems, preferences, holdPreferences, older, searchFibers },
      { repositoryChapters, origins, managerChats, managerThreads, managerThreadsHold },
      fetched,
      { parts, repositoryParts },
    );
  });
}

/** The transcripts' subscriptions the windows share, and the held lifetime over the transcripts the windows hold. */
interface Transcripts {
  readonly transcripts: TranscriptFollows;
  readonly slice: HeldSlice<TranscriptKey> & HeldRows<TranscriptKey, AppTranscript>;
  /** Each agent's queue in the pool, fed from its own transcript, and the change of one. */
  readonly queues: AgentQueues;
}

/** The scopes' subscriptions the windows share, and the held lifetime over them. */
interface ScopeFollows {
  readonly inboxes: ScopeInboxes;
  readonly holders: HeldSlice<InboxScopeKey>;
  /** The account's own reads, which a thread started, drawing nothing, waits on. */
  readonly accountWide: AccountWideReads;
}

/** The account's subscriptions, and the one follow main asked for. */
interface AccountFollow {
  readonly accounts: AccountInboxes;
  readonly followed: FiberHandle.FiberHandle;
  /** Main's own hold on the Manager chat threads, for the Dock. */
  readonly threadsHeld: FiberHandle.FiberHandle;
}

/** The session's account reads, and the follow of every item the account reaches among them. */
interface SessionReads {
  readonly reads: AccountReads<LiveRead>;
  readonly followItems: (userId: string) => Effect.Effect<void>;
  /** The account's preferences row, held for the session by `holdPreferences`. */
  readonly preferences: HeldSlice<string>;
  readonly holdPreferences: (userId: string) => Effect.Effect<void>;
  /** The account's settled items older than its feed holds, the pages All read of them, and the items each place's search found, held for the session. */
  readonly older: OlderInboxItems;
  /** The fibers asking each place's searches of the service, one a place at a time. */
  readonly searchFibers: FiberSet.FiberSet<void>;
}

/** Words a place asks the service for, and the asker waiting on their answer. */
interface SearchAsked {
  readonly query: string;
  readonly answered: Deferred.Deferred<AgentInboxSearchAnswer>;
}

/** Where one place's searches stand: the words it asks now, the words waiting for the search out to answer, and whether a search is out. */
interface PlaceSearches {
  latest: string | undefined;
  waiting: SearchAsked | undefined;
  out: boolean;
}

/** What an asker hears of words newer words from the place replaced, before they were asked or while they were out. */
const SEARCH_REPLACED = { replaced: true } as const;

/** The live follows' reads the windows hold (`contract/live-follow.ts`), each held through its stream's scope. */
interface LiveFollows {
  /** Every pull request's chapters named by its repository and number, by the workspace, the repository, and the number. */
  readonly repositoryChapters: HeldSlice<RepositoryPullRequestKey>;
  /** Every agent's origin, by the agent. */
  readonly origins: HeldSlice<string>;
  /** Every Manager's chat, its newest page and the older pages read past it, by the agent. */
  readonly managerChats: HeldManagerChats;
  /** The Manager chat threads the account is in, their newest page, by the account. */
  readonly managerThreads: HeldManagerThreads;
  /** The windows' hold on the threads, under the account signed in. */
  readonly managerThreadsHold: AccountHeld;
}

/** The pull requests the windows hold: what each agent published, and every Pull request tab's parts by the repository and number. */
interface PartsHeld {
  readonly parts: PullRequestParts<{ readonly agentId: string }>;
  readonly repositoryParts: PullRequestParts<RepositoryPullRequestPartParams>;
}

/** The reads the host fetches for the windows that hold them, and the windows' holds on them. */
interface FetchedReads {
  /** Our own tools each agent is offered, by the agent. */
  readonly tools: HeldFetch<string, WorkspaceToolsAnswer>;
  /** The models a coding agent may run on as the account is offered them, and its devices, by the account. */
  readonly models: HeldFetch<string, ModelsAnswer>;
  /** The windows' hold on the models, under the account signed in. */
  readonly modelsHold: AccountHeld;
  /** Each agent the task list doesn't hold that a window draws, as its own read answers it, by the agent. */
  readonly shownAgents: HeldFetch<string, AgentPage>;
}

/** How many agents' own reads are kept across a launch, the oldest kept let go first. */
const KEPT_SHOWN_AGENTS = 40;

/** What an agent's own read keeps on disk: all it says of the agent but the run that started it, whose prompt and webhook payload a page never draws from what was kept. */
function keptAgentOf({ origin: _origin, ...agent }: AgentPage): AgentPage {
  return agent;
}

/**
 * Lays a model choice the service took on the agent's own read where a
 * window holds it, so a page of an agent the list doesn't hold, which no
 * pool row draws, shows the reader's pick at once, its context window gone
 * where the choice names none; its next read confirms it. Nothing where the
 * read holds no agent.
 */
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

/** Each agent's own read kept in `store` across a launch, so its page names it, and says whether it is a Manager, before the service answers. */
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

/**
 * The fetched reads behind the gate, each told whole on its slice. Note
 * that the models are asked for the account signed in now alone, since the
 * service answers that account's.
 */
function fetchedReads(
  dependencies: AgentsDependencies,
  asked: Asked,
): Effect.Effect<FetchedReads, never, Scope.Scope> {
  return Effect.gen(function* () {
    const { client, kernel, focus, accountId } = dependencies;
    const gate = gateOf(dependencies);

    const tools = yield* heldFetch<typeof LIVE_READ.WORKSPACE_TOOLS, string>({
      empty: NO_KEYS_HELD,
      path: (agentId) => [agentId],
      gate,
      focus,
      fetch: (agentId) =>
        Effect.map(asked(client.workspaceTools(agentId)), (answer) =>
          "failure" in answer ? Option.none() : Option.some(answer),
        ),
      tell: liveTold(kernel.emit, AGENT_FOLLOWS.AGENTS_WORKSPACE_TOOLS_FOLLOW),
    });

    /** The models the service answers, asked anew each time. */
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
      // Note that the models are kept where every window of the account keeps them, as the web's tabs share the settings file, so each answer is kept in the order it came.
      kept:
        dependencies.keptModels === undefined
          ? undefined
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
      kept: dependencies.held === undefined ? undefined : keptShownAgents(dependencies.held),
      // Note that an agent the service no longer finds, deleted or out of the account's reach, lets go of what the device kept of it, so its page says it could not be read rather than naming it for good.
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

/** The composer's one table, built from its seams; nothing here starts anything but a transcript's or a scope's inbox subscription, while a window reads it. */
function composed(
  dependencies: AgentsDependencies,
  http: HttpClient.HttpClient,
  { transcripts, slice: transcriptSlice, queues }: Transcripts,
  { inboxes, holders, accountWide }: ScopeFollows,
  /** What waits across the account, and main's one follow of it. */
  { accounts, followed: accountFollow, threadsHeld: mainThreadsHold }: AccountFollow,
  /** The session's account reads, every item the account reaches and its preferences among them. */
  {
    reads: sessionReads,
    followItems,
    preferences,
    holdPreferences,
    older,
    searchFibers,
  }: SessionReads,
  /** The pull requests' chapters, the agents' origins, the Managers' chats, and the Manager threads the account is in the windows hold. */
  { repositoryChapters, origins, managerChats, managerThreads, managerThreadsHold }: LiveFollows,
  { tools, models, modelsHold, shownAgents }: FetchedReads,
  /** The parts of the pull requests the windows' Pull request tabs hold. */
  { parts, repositoryParts }: PartsHeld,
): AgentsComposer {
  const { client, kernel, kept, pullRequests } = dependencies;
  const listKinds = dependencies.taskListKinds ?? taskListKinds(TASK_LIST_KEEPING.WHOLE);
  const gate = gateOf(dependencies);
  /** What a follow the gate keeps from the service is told; no account where the gate stands open but names none. */
  const gateKept = () => gateClosed(closedBy(dependencies) ?? GATE_CLOSED_BY.NO_ACCOUNT);
  const asked = askedOf(dependencies, http);

  /** Content the service answers under a key it never changes under: asked behind the gate, as every ask is, and kept once it carries some. */
  const keptAsked = <Key extends KeptKey, Answer>(
    key: Key,
    call: Effect.Effect<Answer, never, HttpClient.HttpClient>,
    carries: (answer: Answer | GateClosed) => KeptAnswer<Key> | undefined,
  ) => (gate() ? kept.answer(key, dependencies.accountId, asked(call), carries) : asked(call));

  const listed = dependencies.listed ?? (() => Effect.void);

  /** What the window hears of an older page the service did not answer, or the host could not read in. */
  const olderUnanswered = { failure: AGENT_CALL_FAILURE.UNANSWERED } as const;

  /**
   * A page of the account's settled items older than its feed holds, past
   * the page `before` names, read into the session's older items
   * (`inbox-older-items.ts`), and the tasks and agents they stand on into
   * the task list as cold tasks where it holds them not, so an Inbox groups
   * the page under them; answered the cursor the next page reads past, held
   * nowhere, once both are drawn. Note that the list is marked before the
   * page is asked, as any read outside it is, so a task its follow lets go
   * meanwhile is not drawn back by the page; and that a page answered after
   * its account signed out is drawn nowhere.
   */
  const olderPage = (before: string | undefined) =>
    Effect.gen(function* () {
      const userId = dependencies.accountId();
      const drawHolders = dependencies.coldMarked?.();

      if (!gate() || userId === undefined || drawHolders === undefined) return olderUnanswered;

      const sealed = yield* asked(
        client.liveRead(
          INBOX_OLDER_READ,
          { userId, ...(before === undefined ? undefined : { before }) },
          {},
        ),
      );

      if ("failure" in sealed) return olderUnanswered;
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

      if (placed === undefined) return olderUnanswered;
      older.took(placed);

      return sealed.next === undefined ? {} : { next: sealed.next };
    });

  /**
   * The items a read past the feed answered, an older page or a search's
   * hits, each on its plan, once the tasks and agents they stand on are
   * drawn into the task list as cold tasks where it holds them not
   * (`drawHolders`), so an Inbox groups them under them; none where the
   * rows did not decode, or the account `userId` names signed out meanwhile.
   */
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

  /** Where each place's searches stand, by the place; a sign-out lets every one go. */
  let placeSearches = new Map<InboxSearchPlace, PlaceSearches>();

  /** Whether `query` is still the words `at` asks, its `searches` not let go by a sign-out since, so an answer to them may be drawn. */
  const stillAsked = (at: InboxSearchPlace, searches: PlaceSearches, query: string) =>
    placeSearches.get(at) === searches && searches.latest === query;

  /**
   * The items the service's search finds by `query` (`INBOX_SEARCH_READ`),
   * of any age, read into the session's found items for `at`, and the tasks
   * and agents they stand on into the task list as cold tasks, as an older
   * page's are; answered once both are drawn. An answer to words the place
   * no longer asks draws nothing and answers that they were replaced. Words
   * the service did not answer find nothing for the place, so the items its
   * words before found never stand for these. Note that the list is marked
   * before the search is asked, as for an older page.
   */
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

  /**
   * Asks the service each of `at`'s words waiting, in turn, one search out
   * at a time, each asker answered as its search lands, until none waits.
   * Note that the search out is never interrupted for newer words, since a
   * statement the socket asked runs to its end on the service whatever the
   * host does (`live-wire.ts` carries no cancel), so newer words wait for it
   * rather than running beside it; and that its asker hears it unanswered
   * where a sign-out interrupts it.
   */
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

  /**
   * A place's search, as a window asks it (`AGENTS_INBOX_SEARCH`): its words
   * asked of the service (`searchFound`), at once where the place has no
   * search out, else once the one out answers, only the place's latest
   * words waiting, so a place holds at most one search on the service; or,
   * with no words, the place's search and what it found let go. Answered as
   * its search lands, or, replaced, as newer words take its place
   * (`SEARCH_REPLACED`); an answer to words the place no longer asks is
   * drawn nowhere.
   */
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

      // Note that the search is marked out before its fiber runs, so words asked meanwhile wait for it.
      if (!searches.out) {
        searches.out = true;
        yield* FiberSet.run(searchFibers, askWaiting(at, searches));
      }

      return yield* Deferred.await(answered);
    });

  /** Lets every place's search go, as a sign-out does: each search out interrupted, and each asker waiting answered unanswered. */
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

  /**
   * A write to an agent's row of the task list, as the agents' own writes
   * declare it: drawn at once over the row, sent as `send` asks, and kept on
   * the transaction the service names, or refused.
   */
  const agentWrite = <Input extends { readonly agentId: string }>(
    change: (input: Input) => FieldChange<AgentRow>,
    send: (input: Input, key: string | undefined) => Effect.Effect<AgentAgentAnswer>,
    queue?: { readonly name: string; readonly input: Schema.Codec<Input, unknown> },
  ): WriteDeclaration<AgentRow, FieldChange<AgentRow>, Input, AgentAgentAnswer> => {
    // Note that a write that waits, or one the service took already, answers the agent as the list shows it, which a window reads as kept.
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

  /** A change of model, drawn on the agent's row at once, on the model's whole window where it names none. */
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

  /** A rename, drawn on the agent's row at once, an empty title clearing it. */
  const renamed = agentWrite<AgentRenameParams>(
    (request) => () => ({ title: request.title.length === 0 ? null : request.title }),
    ({ agentId, ...request }, key) => asked(client.rename(agentId, request, key)),
    { name: AGENT_QUEUED_WRITE.RENAME, input: agentRenameParamsSchema },
  );

  /** A switch of MCP servers, drawn on the agent's row at once, the whole list of those off. */
  const switched = agentWrite<AgentServersParams>(
    (request) => () => ({ disabledServers: request.disabledServers }),
    ({ agentId, ...request }) => asked(client.switchServers(agentId, request)),
  );

  /** A change of permission mode, drawn on the agent's row at once, which the agent takes from its next turn. */
  const moded = agentWrite<AgentPermissionModeParams>(
    (request) => () => ({ permissionMode: request.permissionMode }),
    ({ agentId, ...request }) => asked(client.choosePermissionMode(agentId, request)),
  );

  /** A change of a Manager's face, drawn on the agent's row at once, so every place it is drawn draws the new one. */
  const faced = agentWrite<AgentFaceParams>(
    (request) => () => ({ face: request.face }),
    ({ agentId, ...request }) => asked(client.changeFace(agentId, request)),
  );

  /** A Manager's instructions written whole, which no row draws, so nothing is drawn before the service answers. */
  const instructed = agentWrite<AgentInstructionsParams>(
    () => () => ({}),
    ({ agentId, ...request }) => asked(client.changeInstructions(agentId, request)),
  );

  /**
   * An archive, drawn on the agent's row at once, stamped now by the member,
   * a dialog's that asked first among them. Note that an agent archived
   * closes its transcript and its workers', and a Manager's chat, that no
   * window holds any longer, and lets go of their content kept; one a window
   * holds stays drawn.
   */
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

  /** How the agent's messages on their way reach the service: each write of the row goes through the one client. */
  const outboxSends: OutboxSends = {
    queue: (agentId, change) => asked(client.changeQueue(agentId, change)),
    message: (agentId, request) => asked(client.message(agentId, request)),
    rewind: (agentId, messageId, restoreFiles) =>
      asked(client.rewind(agentId, messageId, restoreFiles)),
  };

  /** A change of an agent's queue, drawn over its own transcript's queue at once and standing until a page carries it. */
  const queued = queues.queue(outboxSends);

  /** A message sent, drawn on its way at once and standing until its row, or the queue the service holds it in, lands. */
  const sent = queues.message(outboxSends);

  /** A rewind, sent after every write of the agent's asked before it. */
  const rewound = queues.rewind(outboxSends);

  /**
   * A person's message to a Manager's chat, after every write of the agent's
   * asked before it, so the Manager takes the lines in the order they were
   * sent; one the service did not answer is sent again under its key while
   * its sender stays signed in (`sentUntilAnswered`), holding the writes
   * asked after it.
   */
  const chatSent = queues.inTurn(({ agentId, ...request }: AgentChatSendParams) => {
    const sender = dependencies.accountId();

    return sentUntilAnswered(asked(client.chatSend(agentId, request)), {
      still: () => sender !== undefined && dependencies.accountId() === sender,
    });
  });

  /** A member's reaction to a message of a Manager's chat, after every write of the agent's asked before it, so a reaction given and taken back lands in the order it was pressed; its emoji is the host's to draw by, never sent. */
  const chatReacted = queues.inTurn(
    ({ agentId, messageId, kind, reacted }: ManagerChatReactParams) =>
      asked(client.chatReact(agentId, messageId, { kind, reacted })),
  );

  /** A member's edit of their own message of a Manager's chat, after every write of the agent's asked before it, so the Manager is told of its messages and edits in the order they were written. */
  const chatEdited = queues.inTurn(({ agentId, messageId, ...request }: ManagerChatEditParams) =>
    asked(client.chatEdit(agentId, messageId, request)),
  );

  /** A suggestion in an agent's reply sent from its draft, after every write of the agent's asked before it, so the agent takes the lines in the order they were sent. */
  const pressed = queues.inTurn((params: ReplyButtonPressParams) =>
    asked(client.pressReplyButton(params)),
  );

  /**
   * An agent deleted once its question was answered, drawn gone from the
   * list at once and kept once the list carries it; a refusal puts it back.
   * Note that an agent deleted lets go of its content kept, and its
   * workers'.
   */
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
        // Note that what the device kept of the agent's transcript, chat, and own read goes with it, so a link to it never draws the messages deleted, or names the agent.
        yield* transcriptSlice.forget(new TranscriptKey({ agentId, callId: undefined }));
        yield* managerChats.forget(agentId);
        yield* shownAgents.forget(agentId, agentGoneFacts(undefined));

        return { answer, txid: answer.txid };
      }),
  };

  /** A pin, drawn on the agent's row at once, newest pinned and standing where it was dragged, and kept once the list carries it. */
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

  /**
   * A look at a Manager's chat, drawn on the reader's mark of its row at
   * once, never moved back, or Mark unread from one of its messages, drawn
   * just before it; each kept once the list carries the service's instant.
   * Note that a look at one of its threads draws nothing on the row, since
   * the row's mark is the whole chat's, which the thread's leaves alone; it
   * is drawn on the thread's own row of the account's Manager threads as it
   * is sent, and put back by reading them again where the service refuses it.
   */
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
   * The reader's reminder on one thread of a Manager's chat set or cleared,
   * which draws nothing on the agent's row, whose mark is the whole chat's,
   * and is drawn on the thread's own row of the account's Manager threads
   * as it is sent, put back by reading them again where the service refuses
   * it; kept on the transaction the service names.
   */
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

  /**
   * A Start, on a task or from another agent, which draws no row, since
   * only the service names its agent, which the list then carries. Where
   * the service did not answer, it waits as the row writes waiting do and
   * holds its window's call until it is sent, so the window draws the Start
   * as under way until its agent or its refusal comes. Note that the press's
   * own key in its request keeps one sent again to one agent, which the
   * service answers with, so it carries no key of the pool's.
   */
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
        // A Start from another agent that names no task goes on that agent's task.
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

  /** The member signed in now, whom a write drawn before the service answers names. */
  const reader = () => dependencies.reader?.();

  /** What the service answered of a write on items: its transaction, the item it names, and whether it was kept, as a nod or a close is only where taken. */
  const writtenOf = (
    answer:
      | { readonly failure: unknown; readonly cause?: Parameters<typeof writeUntakenOf>[0] }
      | { readonly txid?: string; readonly item?: InboxItem; readonly taken?: boolean },
  ): InboxWritten =>
    "failure" in answer
      ? { txid: undefined, item: undefined, kept: false }
      : { txid: answer.txid, item: answer.item, kept: answer.taken !== false };

  /**
   * The Inbox's writes over the kind its rows are kept in, as the platform
   * keeps them (`InboxKeeping`): one set of declarations, each change drawn
   * over a row as its kind draws it, handed out as the acts the port asks
   * and the writes that may wait. Note that the kind's row is named in here
   * alone, so the acts read the same whichever kind the platform keeps.
   */
  const inboxWritesOn = <Row extends PlacedInboxFields>(
    kind: RowKind<Row, InboxChange>,
    itemOfRow: (row: Row) => InboxItem,
  ) => {
    /**
     * A member's write on inbox items, as the inbox's writes declare it: its
     * change drawn at once over every read holding its items
     * (`inbox-collections.ts`), sent as `send` asks, and kept, refused, or
     * landed on the service's item as its answer says. One that may wait
     * (`queue`) is sent under its idempotency key and, where the service did
     * not answer it, goes on standing and is sent again once it answers, its
     * caller answered at once what `queue.queued` says, as if it were kept.
     */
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

    /** A nod or a close that waits, answered as taken over the item as the reads now draw it, or unanswered where none holds it. */
    const settledAs = ({ itemId }: { readonly itemId: string }): AgentInboxAnsweredView => {
      const row = dependencies.pool.row(kind, itemId);

      if (row !== undefined) return { item: itemOfRow(row), taken: true };
      // Note that a plan's read holds its threads whole, apart from a lean feed, so a thread it alone holds is answered as that read draws it.
      const whole = dependencies.pool.row(INBOX_ITEM, itemId);

      return whole === undefined
        ? { failure: AGENT_CALL_FAILURE.UNANSWERED }
        : { item: itemOf(whole), taken: true };
    };

    // Note that who and when are read once a write is asked, since its change is drawn again over each answer a read takes while it stands.
    /** A nod to an item, settling it. */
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

    /** An open item closed without an answer, settling it. Note that a close an older build queued held names `held`, which goes no further. */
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

    /**
     * The reader's own nod or close taken back, as their Undo asks, drawn open
     * at once and landing as the service answers it: still settled where it
     * refused, its agent told or the item moved on. It is keyed by its item,
     * so it goes after the nod or close it takes back where that is still out.
     */
    const tookBack = inboxWrite<AgentInboxTakeBackParams, AgentInboxTakenBackView>(
      ({ itemId }) => [itemId],
      ({ itemId }) => {
        const at = kernel.now();

        return { kind: INBOX_CHANGE.REOPENED, itemId, item: (item) => takenBackNow(item, at) };
      },
      ({ itemId, ...request }, key) => asked(client.takeBackInbox(itemId, request, key)),
    );

    /**
     * A message on an item's thread. Note that a reply carrying an answer
     * settles the ask while it stands open, where a plain one only leaves the
     * item read, its words drawn by the window's own box while they go. An
     * item whose ask the service has answered already, as one the agent has
     * posted over since and so opened again, is left as it is, or the reply
     * would be drawn a second time under its key below the agent's post.
     */
    const messaged = inboxWrite<AgentInboxMessageParams, AgentInboxMessagedView>(
      ({ itemId }) => [itemId],
      ({ itemId, answers, clientKey: key, text }) => {
        if (answers === undefined) {
          return { kind: INBOX_CHANGE.MARKED, itemIds: new Set([itemId]), unread: false };
        }

        const [by, at] = [reader(), kernel.now()];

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

    /** An item marked read or unread. */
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

    /** An item's reminder set for an instant, or canceled, drawn at once; whether it is read stands as it was. */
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
        // Note that a thread a plan's read alone holds is read whole, as `settledAs` reads it.
        queued: ({ itemId }) => ({
          id: itemId,
          unread:
            (dependencies.pool.row(kind, itemId) ?? dependencies.pool.row(INBOX_ITEM, itemId))
              ?.unread === true,
        }),
      },
    );

    /** Every item the inbox lists marked read. */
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

  const inboxWrites =
    dependencies.inboxKeeping === INBOX_KEEPING.LEAN
      ? inboxWritesOn(INBOX_THREAD, threadItemOf)
      : inboxWritesOn(INBOX_ITEM, itemOf);

  /** The agent's or worker's transcript a follow names, and the key its subscription and follow are held under. */

  /** The Inbox's acts, the agents' (`AGENT_ACTS`), and a pull request's chapters generated (`CHAPTERS_ACTS`), answered as the panel's port asks them. */
  const acts: AgentsActs = {
    CHAPTERS_REPOSITORY_GENERATE: (key) => asked(pullRequests.generateChapters(key)),
    // A pull request named by its repository and number (`PULL_REQUEST_ACTS`), asked with no agent.
    PULL_REQUESTS_CHANGES: (key) => asked(pullRequests.changes(key)),
    PULL_REQUESTS_ACTION: ({ request, ...key }) => asked(pullRequests.action(key, request)),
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
    // The agent's tools as the write answers them are laid on their slice at once, so its chip reads the new default.
    AGENTS_SET_DEFAULT_MACHINE: ({ agentId, machineId }) =>
      Effect.tap(asked(client.setDefaultMachine(agentId, machineId)), (answer) =>
        "failure" in answer ? Effect.void : tools.answered(agentId, answer),
      ),
    AGENTS_LIST: ({ taskId, includeArchived }) => asked(client.list(taskId, includeArchived)),
    AGENTS_WORKSPACE_LIST: (listed) => asked(client.listWorkspace(listed)),
    AGENTS_START: (start) =>
      Effect.gen(function* () {
        const answer = yield* dependencies.pool.write(started, start);

        // Note that a Start answers once the task list carries its agent, because the window draws
        // a task's agents from the list alone, so the tab it opens finds its agent there.
        if ("txid" in answer) yield* listed(answer.txid);

        return answer;
      }),
    AGENTS_CREATE_MANAGER: (request) => asked(client.createManager(request)),
    // Note that the page is read at once, since Copy transcript waits on no hold.
    AGENTS_MESSAGES: ({ agentId, after, callId }) =>
      Effect.map(asked(client.messagesNow(agentId, after, callId)), windowsPage),
    AGENTS_TRANSCRIPT_OLDER: ({ agentId, callId, before }) =>
      Effect.gen(function* () {
        const answer = yield* asked(client.messagesBefore(agentId, before, callId, true));

        if ("failure" in answer) return answer;
        const key = new TranscriptKey({ agentId, callId });
        // Note that the page is laid only while the messages held still begin where it was asked, so one answering after a newer page took their place leaves no gap.
        const held = transcriptSlice.rowsOf(key);
        const gap = held?.gaps?.find((each) => each.before === before);

        const laid =
          held !== undefined && gap !== undefined
            ? withGapPage(held, gap, answer)
            : withOlderPage(held, before, answer);

        if (laid !== undefined) transcriptSlice.lay(key, laid);

        return { landed: laid !== undefined };
      }),
    AGENTS_MANAGER_CHAT_OLDER: ({ agentId, before }) => managerChats.older(agentId, before),
    // Note that a send answers as the service does, while the line stands drawn on its way until its row lands.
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
    // Note that a message to a Manager's chat stands drawn on the chat on its way, until its row lands there.
    AGENTS_CHAT_SEND: managerChats.sending(declaredWrite(dependencies.pool, chatSent)),
    AGENTS_CHAT_UNSEND: managerChats.unsend,
    // Note that a reaction the service takes is written into the chat held, so it stands before the chat's next read carries it.
    AGENTS_CHAT_REACT: managerChats.reacting(declaredWrite(dependencies.pool, chatReacted)),
    // Note that an edit the service takes is written into the chat held, so its words stand before the chat's next read carries them.
    AGENTS_CHAT_EDIT: managerChats.editing(declaredWrite(dependencies.pool, chatEdited)),
    AGENTS_CHOOSE: declaredWrite(dependencies.pool, chosen),
    AGENTS_RENAME: declaredWrite(dependencies.pool, renamed),
    AGENTS_SERVERS: declaredWrite(dependencies.pool, switched),
    AGENTS_PERMISSION_MODE: declaredWrite(dependencies.pool, moded),
    AGENTS_FACE: declaredWrite(dependencies.pool, faced),
    AGENTS_INSTRUCTIONS: declaredWrite(dependencies.pool, instructed),
    // Note that a Manager's followers are asked of the service as its Settings shows them and held nowhere here, so each write answers them whole for the window to draw.
    AGENTS_FOLLOWERS: ({ agentId }) => asked(client.followers(agentId)),
    AGENTS_FOLLOW: ({ agentId }) => asked(client.follow(agentId, true)),
    AGENTS_UNFOLLOW: ({ agentId }) => asked(client.follow(agentId, false)),
    AGENTS_SET_FOLLOWER_MACHINES: ({ agentId, machines }) =>
      asked(client.setFollowerMachines(agentId, machines)),
    AGENTS_ADD_FOLLOWER: ({ agentId, userId }) =>
      asked(client.changeFollower(agentId, userId, true)),
    AGENTS_REMOVE_FOLLOWER: ({ agentId, userId }) =>
      asked(client.changeFollower(agentId, userId, false)),
    // Note that an answer draws nothing on the agent's row, whose ask the service takes off as it settles, so it is asked and answered alone.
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
    AGENTS_MARK_READ: declaredWrite(dependencies.pool, markedRead),
    AGENTS_REMIND_THREAD: declaredWrite(dependencies.pool, remindedThread),
    // Note that a repository added draws nothing on the agent's row, which lists no repositories, so it is asked and answered alone.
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
    // Note that a button in a reply is asked of the service on each act and held nowhere here, since its press is the service's to keep.
    AGENTS_REPLY_BUTTON: (params) => asked(client.replyButton(params)),
    AGENTS_REPLY_BUTTON_PRESS: declaredWrite(dependencies.pool, pressed),
    // Note that an agent's ports and its link are asked of the service on each act and held nowhere here, because the plug reads them again while its menu stands open.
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
    // The Inbox's acts (`AGENT_INBOX_ACTS`): each row write drawn over the pool the moment it is asked.
    AGENTS_INBOX_ANSWER: inboxWrites.answer,
    AGENTS_INBOX_CLOSE: inboxWrites.close,
    AGENTS_INBOX_TAKE_BACK: inboxWrites.takeBack,
    AGENTS_INBOX_MESSAGE: inboxWrites.message,
    AGENTS_INBOX_START: (start) =>
      Effect.tap(asked(client.startInboxThread(start)), (answer) =>
        accountWide.confirm("failure" in answer ? undefined : answer.txid),
      ),
    AGENTS_INBOX_READ_STATE: inboxWrites.readState,
    AGENTS_INBOX_REMIND: inboxWrites.remind,
    AGENTS_INBOX_ITEM_HOME: ({ itemId }) => asked(client.inboxItemHome(itemId)),
    AGENTS_INBOX_OLDER_PAGE: ({ before }) => olderPage(before),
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
    // A Manager's chat is held for a window while its page shows it.
    AGENTS_MANAGER_CHAT_FOLLOW: {
      hold: ({ agentId }) => managerChats.hold(agentId),
      retry: ({ agentId }) => managerChats.retry(agentId),
    },
    // The Manager chat threads the account is in are held for the windows while the Inbox shows them, under the account signed in.
    AGENTS_MANAGER_THREADS_FOLLOW: {
      hold: () => managerThreadsHold.hold,
      retry: () =>
        Effect.suspend(() => {
          const userId = dependencies.accountId();

          return userId === undefined ? Effect.void : managerThreads.retry(userId);
        }),
    },
    // An agent's origin is held for a window while its page shows it.
    AGENTS_ORIGIN_FOLLOW: {
      hold: ({ agentId }) => origins.hold(agentId),
      retry: ({ agentId }) => origins.retry(agentId),
    },
    CHAPTERS_REPOSITORY_FOLLOW: {
      hold: (key) => repositoryChapters.hold(repositoryKeyOf(key)),
      retry: (key) => repositoryChapters.retry(repositoryKeyOf(key)),
    },
    // The models are held for the windows while any draws a model or a device, under the account signed in.
    AGENTS_MODELS_FOLLOW: {
      hold: () => modelsHold.hold,
      retry: () =>
        Effect.suspend(() => {
          const userId = dependencies.accountId();

          return userId === undefined ? Effect.void : models.retry(userId);
        }),
    },
    // A transcript is held for a window while its tab shows it.
    AGENTS_TRANSCRIPT: {
      // An agent a window opens that the task list does not hold is read into it beside its transcript.
      hold: (transcript) =>
        Effect.andThen(
          dependencies.openedOutside?.(transcript.agentId) ?? Effect.void,
          transcriptSlice.hold(transcriptKeyOf(transcript)),
        ),
      retry: (transcript) => transcriptSlice.retry(transcriptKeyOf(transcript)),
    },
    // What an agent published is held for the windows while its card shows.
    AGENTS_PULL_REQUEST_FOLLOW: { hold: parts.hold, retry: parts.retry },
    // A Pull request tab's parts of a pull request named by its repository and number, held as an agent's are.
    PULL_REQUESTS_PART_FOLLOW: { hold: repositoryParts.hold, retry: repositoryParts.retry },
    // An agent's own tools are held for the windows while its servers popover shows.
    AGENTS_WORKSPACE_TOOLS_FOLLOW: {
      hold: ({ agentId }) => tools.hold(agentId),
      retry: ({ agentId }) => tools.retry(agentId),
    },
    // An agent the task list doesn't hold is held by its own read for the windows while its page shows, and kept across a launch.
    AGENTS_SHOWN_FOLLOW: {
      hold: ({ agentId }) => shownAgents.hold(agentId),
      retry: ({ agentId }) => shownAgents.retry(agentId),
    },
    // A task's inbox is held for the windows while the Inbox shows it.
    AGENTS_INBOX_FOLLOW: {
      hold: (scope) => holders.hold(new InboxScopeKey({ kind: scope.kind, id: scope.id })),
      retry: (scope) => holders.retry(new InboxScopeKey({ kind: scope.kind, id: scope.id })),
    },
    // The session's inbox items, followed again at once, as Try again asks.
    AGENTS_INBOX_ITEMS_RETRY: () => sessionReads.reopen(LIVE_READ.INBOX_ITEMS, followItems),
    // The account's preferences, read again at once for the account signed in, as Try again asks.
    AGENTS_PREFERENCES_RETRY: () =>
      Effect.suspend(() => {
        const userId = dependencies.accountId();

        return userId === undefined ? Effect.void : preferences.retry(userId);
      }),
  };

  const methods: HostMethodTable = {
    // What waits across the account is followed for main's notices, never a window, so it is no live follow: told on its own event, and let go as the notices ask.
    [GATEWAY_METHOD.AGENTS_ACCOUNT_INBOX_FOLLOW]: () =>
      Effect.gen(function* () {
        const tell = (answer: AgentAccountInboxAnswerView) =>
          Effect.sync(() => kernel.emit(GATEWAY_EVENT.ACCOUNT_INBOX_CHANGED, carried(answer)));

        // Note that the tasks an answer names are read into the list where it holds them not, those it carried the rows of drawn from them, so the Inbox lists and counts their items.
        const told = (answer: AccountInboxAnswer, outside: TaskListLiveRows | undefined) =>
          Effect.andThen(
            dependencies.inboxNamed?.(inboxTaskIds(answer), outside) ?? Effect.void,
            tell(answer),
          );

        const userId = dependencies.accountId();

        const follow =
          gate() && userId !== undefined
            ? followAccountInbox(accounts, userId, told)
            : tell(gateKept());

        yield* FiberHandle.run(accountFollow, follow);

        return {};
      }),
    [GATEWAY_METHOD.AGENTS_ACCOUNT_INBOX_UNFOLLOW]: () =>
      Effect.as(FiberHandle.clear(accountFollow), {}),
    // Note that main's hold is one hold among the windows', taken under the account signed in and anew at each sign-in (`accountHeld`), so the Dock counts the threads with no window open.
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

  // Note that the windows' holds stand through a sign-out, so a session signing in follows them anew (`open`).
  const reset = Effect.gen(function* () {
    yield* transcriptSlice.end;
    yield* holders.end;
    yield* repositoryChapters.end;
    yield* origins.end;
    yield* managerChats.end;
    yield* managerThreads.end;
    yield* FiberHandle.clear(accountFollow);

    for (const key of yield* RcMap.keys(transcripts)) yield* RcMap.invalidate(transcripts, key);
    yield* kept.clear;

    for (const scope of yield* RcMap.keys(inboxes)) yield* RcMap.invalidate(inboxes, scope);

    for (const userId of yield* RcMap.keys(accounts)) yield* RcMap.invalidate(accounts, userId);
    yield* sessionReads.end;
    yield* searchesEnd;
    older.clear();
    yield* preferences.end;
    yield* tools.end;
    yield* shownAgents.end;
    yield* models.end;
    yield* parts.end;
    yield* repositoryParts.end;
  });

  const openInbox = sessionReads.open(LIVE_READ.INBOX_ITEMS, followItems);

  // Note that the models are held anew under whoever signed in, in place of the hold before, rather than followed again under the account they were held for.
  const open = Effect.gen(function* () {
    yield* openInbox;
    yield* sessionReads.open(LIVE_READ.ACCOUNT_PREFERENCES, holdPreferences);
    yield* transcriptSlice.open;
    yield* holders.open;
    yield* repositoryChapters.open;
    yield* origins.open;
    yield* managerChats.open;
    yield* managerThreadsHold.open;
    yield* modelsHold.open;
    yield* tools.open;
    yield* shownAgents.open;
    yield* parts.open;
    yield* repositoryParts.open;
  });

  return {
    methods,
    acts,
    modelsMoved: models.wake(() => true),
    lifetime: Effect.void,
    open,
    openInbox,
    reset,
    // Note that the messages on their way to a Manager's chat are kept beside the refused agent messages, each under a shape the other never reads, so one table keeps both.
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
    queueable: [anyWrite(started), anyWrite(renamed), anyWrite(pinned), ...inboxWrites.queueable],
  };
}
