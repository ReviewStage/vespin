import {
  type FollowersWritten,
  HOSTED_API_ERROR,
  type HostedTaskClient,
  type TaskCallResult,
  type TaskWritten,
} from "@repo/features";
import {
  type AgentBrowserTab,
  BROWSER_TABS_PLACE,
  type BrowserTabsPlace,
  type BrowserTabsPlaceKind,
  browserTabsPlaceId,
  browserTabsPlaceKind,
} from "@repo/features/agent-browser-tab-wire";
import type { ListedAgent } from "@repo/features/agent-wire";
import {
  PRODUCT_ROW_KIND,
  type ProductRowKind,
  type RecordProductEvent,
} from "@repo/features/analytics";
import {
  AGENT_BROWSER_TABS_READ,
  browserTabsOfLiveRows,
  nextBrowserTabLapse,
  TASK_BROWSER_TABS_READ,
} from "@repo/features/browser-tabs-live";
import { TASK_COMMENTS_READ } from "@repo/features/description-comment-live";
import { sameFailureFacts } from "@repo/features/failure-facts";
import {
  type GitHubRepositoriesAnswer,
  githubRepositoriesAnswerSchema,
  githubRepositoryIssueAnswerSchema,
  githubRepositoryPullRequestAnswerSchema,
} from "@repo/features/github-repositories-wire";
import { WRITE_UNTAKEN } from "@repo/features/keyed-write";
import { issueAddressOf, pullRequestAddressOf } from "@repo/features/link-grammar";
import { LINK_PREVIEW_UNANSWERED } from "@repo/features/link-preview-view";
import type { AnyLiveRead, LiveReadAnswer, LiveReadAsked } from "@repo/features/live-read";
import { type LIVE_READ, LIVE_SIGNED_OUT } from "@repo/features/live-wire";
import {
  PAGE_OWNER,
  type PageLine,
  type PageOwner,
  type PagePlace,
  pageLineSchema,
} from "@repo/features/page-wire";
import { pinStampsAfter } from "@repo/features/pin-order";
import { markedAs, readMarkOf } from "@repo/features/read-mark";
import { SIDEBAR_READ } from "@repo/features/sidebar-live";
import { revisionsOfLiveRows, TASK_HISTORY_READ } from "@repo/features/task-history-live";
import {
  PERSON_PAGE_READ,
  type SettledPageCursor,
  settledPageCursorOf,
  TASK_LIST_READ,
  TASK_PAGE_READ,
  TASK_RELATIONS_READ,
  TASK_ROWS_READ,
  TASK_SEARCH_READ,
  type TaskListLiveRows,
} from "@repo/features/task-list-live";
import { AGENT_PAGES_READ, pagesOfLiveRows, TASK_PAGES_READ } from "@repo/features/task-pages-live";
import { TASK_RECORD_READ } from "@repo/features/task-record-live";
import {
  assigneeAfterChange,
  blocksWork,
  DESCRIPTION_HISTORY_BOUNDS,
  type DescriptionRevisionsAnswer,
  descriptionRevisionLineSchema,
  descriptionRevisionSeqSchema,
  descriptionRevisionsAnswerSchema,
  isTaskSettled,
  startRelationsOf,
  TASK_BLOCK_CHANGE,
  TASK_CREATE_RELATION_KIND,
  TASK_RELATION_KIND,
  type Task,
  type TaskCreateRelationKind,
  type TaskRelationKind,
  type TaskSkillsAnswer,
  taskCreateRequestSchema,
  taskStartDefaults,
  taskStatusColumns,
} from "@repo/features/task-wire";
import {
  type CodeLines,
  FOLLOWER_CALL_FAILURE,
  type FollowerCallFailure,
  HOST_LIVE,
  IDLE_TASKS_VIEW,
  type ListedTasksView,
  listedApart,
  NO_TASK_LIST,
  TASK_CALL_FAILURE,
  TASKS_READ,
  type TasksAddFollowerParams,
  type TasksBlockAnswer,
  type TasksBlockParams,
  type TasksChangeRelationAnswer,
  type TasksChangeRelationParams,
  type TasksCommentAnswer,
  type TasksFollowersAnswer,
  type TasksFollowParams,
  type TasksMarkReadParams,
  type TasksMoveAnswer,
  type TasksMoveParams,
  type TasksPageAnswer,
  type TasksPageParams,
  type TasksPageSourceAnswer,
  type TasksPinParams,
  type TasksRemoveFollowerParams,
  type TasksRenameParams,
  type TasksSetFollowerMachinesParams,
  type TasksSetParentAnswer,
  type TasksSetParentParams,
  type TasksSetRepositoryAnswer,
  type TasksSetRepositoryParams,
  type TasksSetStandingParams,
  type TasksStartAnswer,
  type TasksStartRequest,
  tasksMarkReadParamsSchema,
  tasksPageParamsSchema,
  tasksPinParamsSchema,
  tasksRenameParamsSchema,
  tasksSetStandingParamsSchema,
} from "@repo/features/tasks-view";
import { carried, GATEWAY_EVENT, GATEWAY_METHOD, readParams } from "@repo/gateway";
import { EXPERIMENT, experimentOn, workspaceExperimentChoicesFrom } from "@repo/settings";
import {
  type AnyWrite,
  anyWrite,
  declaredWrite,
  type EntityPool,
  ephemeral,
  type FieldChange,
  NOT_KEPT,
  ROW_GONE,
  type WriteDeclaration,
} from "@repo/sync";
import { keepIdentity, type TaskFollowerWire } from "@repo/wire";
import {
  Cache,
  Clock,
  Data,
  Duration,
  Effect,
  Equal,
  Exit,
  Fiber,
  FiberHandle,
  FiberMap,
  MutableHashMap,
  Option,
  Predicate,
  PubSub,
  Queue,
  Schema,
  Scope,
  Semaphore,
  Stream,
} from "effect";
import * as HttpClient from "effect/http/HttpClient";
import { type AppRepositoryWrites, appRepositoryWrites } from "./app-repository-writes.js";
import {
  type AppLinkStanding,
  type AppPersonPage,
  type AppRepositoryLists,
  EVERY_WORKSPACE,
  NO_BROWSER_TABS,
  NO_KEYS_HELD,
  NO_PAGES,
  TASK_LIST_PARTS,
} from "./app-state.js";
import type { AccountComposer } from "./compose-account.js";
import type {
  OpenTaskLeaving,
  TasksForWorkspaces,
  WorkspacesTasksAct,
} from "./compose-workspaces.js";
import type { Composer } from "./composer.js";
import { type TASKS_ACTS, TASKS_FOLLOWS } from "./contract/index.js";
import {
  CommentSubjectKey,
  commentSubjectOf,
  descriptionCommentReads,
} from "./description-comment-reads.js";
import { descriptionCommentWrites } from "./description-comment-writes.js";
import { droppedRowsCount } from "./dropped-rows.js";
import { lateService } from "./effect/kernel.js";
import { fixtureNewestPage, fixturePage } from "./fixture-stage.js";
import type { HostMethodTable } from "./gateway-door.js";
import { heldFetch, unfetched } from "./held-fetch.js";
import {
  type ExperimentOn,
  gatedKept,
  type HeldKeeping,
  type HeldKept,
  type HeldKeptStore,
  keptHeld,
  keptNested,
  NOT_STORED,
  turningOf,
} from "./held-kept.js";
import { heldTaskReads } from "./held-task-reads.js";
import { type HostActTable, liveTold } from "./host-acts.js";
import type { HostKernel } from "./host-kernel.js";
import {
  DescriptionPictureKey,
  type KeptContent,
  keptOfTask,
  PageVersionKey,
} from "./kept-content.js";
import { keptRevisions } from "./kept-revisions.js";
import { type HeldAnswers, heldSlice, rowWriteOn } from "./live-collection.js";
import {
  confirmWrite,
  FOLLOW_BACKOFF,
  followTakingRows,
  LIVE_RESTART,
  restarting,
  type TxWait,
} from "./live-follow.js";
import { pushLive } from "./live-push.js";
import { pageVersionsKept } from "./page-versions-kept.js";
import { keptPersonPages, PersonPageKey } from "./person-page-reads.js";
import {
  type ListDrawing,
  type PullRequestListing,
  pullRequestListing,
} from "./pull-request-parts.js";
import { type OfflineRefused, TASK_QUEUED_WRITE, untaken } from "./queued-writes.js";
import {
  repositoryFileKey,
  repositoryFileReads,
  repositoryFolderKey,
  repositoryPathsKey,
} from "./repository-file-reads.js";
import type { RunMode } from "./run-mode.js";
import { keptSettledPages, type SettledPageRead, settledPagesKeep } from "./settled-pages-kept.js";
import { sidebarCollections, sidebarWrites } from "./sidebar-collections.js";
import {
  TASK_LIST_KEEPING,
  type TaskListCollections,
  type TaskListKinds,
  taskListCollections,
  taskListKinds,
} from "./task-list-collections.js";
import { followTaskList } from "./task-list-follow.js";
import { type TaskListDrawn, type TaskListMoved, taskListMoved } from "./task-list-moved.js";
import type { PlanRow } from "./task-list-rows.js";
import type { WindowFocus } from "./window-focus.js";
import { followSidebarRows } from "./workspaces-follow.js";

type TaskMarkStamps = Pick<Task, "pinnedAt" | "pinPosition">;

const LINK_READ_KEPT = {
  CAPACITY: 512,
  ANSWERED: Duration.minutes(1),
  UNANSWERED: Duration.minutes(2),
} as const;

class LinkReadKey extends Data.Class<{
  readonly workspaceId: string;
  readonly repository: string;
  readonly number: number;
}> {}

function linkReadKey(asked: {
  readonly workspaceId: string;
  readonly repository: string;
  readonly number: number;
}): LinkReadKey {
  return new LinkReadKey({
    workspaceId: asked.workspaceId,
    repository: asked.repository,
    number: asked.number,
  });
}

class LinkStandingKey extends Data.Class<{
  readonly workspaceId: string;
  readonly address: string;
}> {}

/** How many workspaces keep the standing of the links their descriptions name, the oldest kept let go first, and how many links each keeps. */
const KEPT_LINK_STANDINGS = { WORKSPACES: 16, EACH: 200 } as const;

/**
 * Each link's standing last read, kept by its workspace and within it by
 * the link's address (`keptNested`), behind Instant surfaces in that
 * workspace (`gatedKept`), so a description draws its pull requests' and
 * issues' states at once on a launch while the read asks again.
 */
function keptLinkStandings(
  dependencies: Pick<TasksDependencies, "held" | "instant">,
): HeldKeeping<LinkStandingKey, AppLinkStanding> {
  const store = dependencies.held;

  if (store === undefined) return NOT_STORED;

  return gatedKept(
    keptNested(store, {
      read: "link-standings",
      version: 1,
      entries: KEPT_LINK_STANDINGS.WORKSPACES,
      each: KEPT_LINK_STANDINGS.EACH,
      outerOf: (link: LinkStandingKey) => link.workspaceId,
      innerOf: (link: LinkStandingKey) => link.address,
      schema: Schema.Union([
        githubRepositoryPullRequestAnswerSchema,
        githubRepositoryIssueAnswerSchema,
      ]),
    }),
    (link) => dependencies.instant?.(link.workspaceId) === true,
  );
}

function linkReadKept(exit: Exit.Exit<unknown>): Duration.Duration {
  return Exit.isSuccess(exit) && exit.value !== undefined
    ? LINK_READ_KEPT.ANSWERED
    : LINK_READ_KEPT.UNANSWERED;
}

const BROWSER_TABS_UNANSWERED = { failure: TASK_CALL_FAILURE.UNANSWERED } as const;

const COMMENT_UNANSWERED: TasksCommentAnswer = { failure: TASK_CALL_FAILURE.UNANSWERED };

class PlanSkillsKey extends Data.Class<{
  readonly taskId: string;
  readonly workspaceId: string | undefined;
  readonly repository: string | undefined;
}> {}

class RepositorySkillsKey extends Data.Class<{
  readonly workspaceId: string;
  readonly repository: string | undefined;
}> {}

type SkillsKey = PlanSkillsKey | RepositorySkillsKey;

class PageOwnerKey extends Data.Class<{
  readonly kind: PageOwner["kind"];
  readonly id: string;
}> {}

function pageOwnerOf(place: PagePlace): PageOwnerKey {
  return "taskId" in place
    ? new PageOwnerKey({ kind: PAGE_OWNER.TASK, id: place.taskId })
    : new PageOwnerKey({ kind: PAGE_OWNER.MANAGER, id: place.managerId });
}

class BrowserTabsOwnerKey extends Data.Class<{
  readonly kind: BrowserTabsPlaceKind;
  readonly id: string;
}> {}

function browserTabsOwnerOf(place: BrowserTabsPlace): BrowserTabsOwnerKey {
  return new BrowserTabsOwnerKey({
    kind: browserTabsPlaceKind(place),
    id: browserTabsPlaceId(place),
  });
}

function browserTabsPlaceOf(owner: BrowserTabsOwnerKey): BrowserTabsPlace {
  return owner.kind === BROWSER_TABS_PLACE.TASK ? { taskId: owner.id } : { agentId: owner.id };
}

const EMPTY_DESCRIPTION = { body: "", assumptions: [] } as const satisfies Task["description"];

type StartRequest = Omit<TasksStartRequest, "quiet"> & { readonly id: string };

interface Start {
  readonly request: StartRequest;
  readonly quiet: boolean;
  readonly row: PlanRow | undefined;
}

interface StartOpened {
  readonly asked: number;
  readonly drawn: boolean;
  readonly before: string | undefined;
}

function startMayWait(start: Start): boolean {
  return start.row !== undefined;
}

const startKeptSchema = Schema.Struct({
  request: Schema.Struct({ ...taskCreateRequestSchema.fields, id: Schema.String }),
  quiet: Schema.Boolean,
  row: Schema.UndefinedOr(TASK_LIST_READ.parts.tasks.row),
}).check(Schema.makeFilter(startMayWait));

const OPENED_EARLIER: StartOpened = { asked: -1, drawn: true, before: undefined };

interface LiveUnsealed {
  readonly failure: string;
  readonly gone: boolean;
}

function unsealed(sealed: unknown): sealed is { readonly failure: string } {
  return Predicate.isObjectOrArray(sealed) && "failure" in sealed;
}

export type TasksClient = Pick<
  HostedTaskClient,
  | "open"
  | "create"
  | "delete"
  | "rename"
  | "mark"
  | "block"
  | "setParent"
  | "changeRelation"
  | "pinRepository"
  | "liveRead"
  | "writeTaskSection"
  | "liveRead"
  | "readFile"
  | "readTree"
  | "readSkills"
  | "readRepositoryFile"
  | "linkPreview"
  | "readRepositoryTree"
  | "readRepositorySkills"
  | "readRepositoryPullRequest"
  | "readRepositoryIssue"
  | "openBrowserTab"
  | "find"
  | "readRevisions"
  | "readRevision"
  | "readPageVersion"
  | "readNewestPage"
  | "readPicture"
  | "keepPicture"
  | "startComment"
  | "actOnComment"
  | "restore"
  | "repositories"
  | "setRepository"
  | "setStanding"
  | "move"
  | "edit"
  | "follow"
  | "unfollow"
  | "setFollowerMachines"
  | "addFollower"
  | "removeFollower"
  | "followerMachines"
>;

export interface TasksDependencies {
  kernel: Pick<HostKernel, "emit" | "now" | "createId"> & {
    runMode: Pick<RunMode, "sendsNetwork">;
  };
  account: Pick<AccountComposer, "capabilitiesActive">;
  client: TasksClient;
  accountId: () => string | undefined;
  kept: KeptContent;
  focus: WindowFocus;
  pool: EntityPool;
  offlineRefused: Pick<OfflineRefused, "clear">;
  member: () => { readonly userId: string; readonly name: string } | undefined;
  recordProductEvent: RecordProductEvent;
  taskListKinds?: TaskListKinds;
  held?: HeldKeptStore | undefined;
  /** Where the pages read are kept across a launch (`page-versions-kept.ts`); none keeps them only in memory. */
  keptPageVersions?: HeldKeptStore | undefined;
  /** Whether Instant surfaces is on in the workspace named, or in any of the account's where none is, as the list is account-wide; off where none is named. */
  instant?: ExperimentOn;
  /** Runs once the tasks and agents the local database kept are drawn, so a read that finds its workspace through the list lays what it kept; none runs nothing. */
  keptListDrawn?: Effect.Effect<void>;
}

const TASK_LIST_ROW_KIND = {
  tasks: PRODUCT_ROW_KIND.TASK_LIST_TASKS,
  agents: PRODUCT_ROW_KIND.TASK_LIST_AGENTS,
} as const satisfies Record<"tasks" | "agents", ProductRowKind>;

export interface TasksLinks {
  workspacesRefreshed: Effect.Effect<void>;
}

type TasksActs = Omit<HostActTable<typeof TASKS_ACTS>, WorkspacesTasksAct> &
  HostActTable<typeof TASKS_FOLLOWS>;

export interface TasksComposer extends Composer {
  readonly acts: TasksActs;
  snapshot: () => ListedTasksView;
  link: (links: TasksLinks) => Effect.Effect<void>;
  workspaces: TasksForWorkspaces;
  reset: Effect.Effect<void>;
  open: Effect.Effect<void>;
  listed: (txid: string | undefined) => Effect.Effect<void>;
  queueable: readonly AnyWrite[];
  pullRequestListings: Effect.Effect<Stream.Stream<PullRequestListing>, never, Scope.Scope>;
  agentsListed: () => readonly ListedAgent[] | undefined;
  taskListMoves: Effect.Effect<Stream.Stream<TaskListMoved>, never, Scope.Scope>;
  openedOutside: (id: string) => Effect.Effect<void>;
  inboxNamed: (taskIds: readonly string[], carried?: TaskListLiveRows) => Effect.Effect<void>;
  coldMarked: () => ((rows: TaskListLiveRows) => Effect.Effect<void>) | undefined;
  repositoriesMoved: Effect.Effect<void>;
  /** Lets go of what Instant surfaces drew from a launch before in a workspace it is no longer on in, or the account no longer reads, as the workspaces are drawn anew. */
  instantMoved: Effect.Effect<void>;
}

function pageSourceLines(html: string): CodeLines {
  return html.split("\n").map((text) => (text === "" ? [] : [{ text }]));
}

/** What a move reads of the host as it is asked: whether the account is a member where it lands, and the workspace the task stood in, none where the list does not hold it. */
interface MoveRead {
  readonly member: boolean;
  readonly from: string | undefined;
}

interface RelationSide {
  readonly kind: TaskRelationKind;
  readonly added: boolean;
}

interface RelationReach {
  readonly blocking: readonly string[];
  readonly opened?: { readonly taskId: string; readonly blockedBy: readonly string[] };
}

interface RelationChange {
  readonly taskId: string;
  readonly otherId: string;
  readonly sides: readonly RelationSide[];
  readonly reach: RelationReach;
}

function blockIdsMoved(ids: readonly string[], id: string, added: boolean): string[] {
  const rest = ids.filter((each) => each !== id);

  return added ? [...rest, id] : rest;
}

function blockListFields(
  row: PlanRow,
  waiting: string,
  blocker: string,
  added: boolean,
): Partial<PlanRow> {
  if (row.id === waiting && row.blockedBy !== undefined) {
    return { blockedBy: blockIdsMoved(row.blockedBy, blocker, added) };
  }

  if (row.id === blocker && row.blocks !== undefined) {
    return { blocks: blockIdsMoved(row.blocks, waiting, added) };
  }

  return {};
}

function relationFields(
  { taskId, otherId, reach }: RelationChange,
  side: RelationSide,
  row: PlanRow,
): Partial<PlanRow> {
  switch (side.kind) {
    case TASK_RELATION_KIND.BLOCKED_BY:
    case TASK_RELATION_KIND.BLOCKS: {
      const [waiting, blocker] =
        side.kind === TASK_RELATION_KIND.BLOCKED_BY ? [taskId, otherId] : [otherId, taskId];

      const lists = blockListFields(row, waiting, blocker, side.added);

      if (row.id !== waiting || !reach.blocking.includes(blocker)) return lists;

      const others =
        reach.opened?.taskId === waiting
          ? reach.opened.blockedBy.filter((id) => id !== blocker)
          : undefined;

      if (!side.added && others === undefined) return lists;
      const blocked = side.added || (others ?? []).some((id) => reach.blocking.includes(id));

      return blocked === (row.blocked === true) ? lists : { ...lists, blocked };
    }

    case TASK_RELATION_KIND.SUB_TASK:
    case TASK_RELATION_KIND.PARENT: {
      const [child, parent] =
        side.kind === TASK_RELATION_KIND.SUB_TASK ? [otherId, taskId] : [taskId, otherId];

      if (row.id !== child) return {};

      if (side.added) return { parentTaskId: parent };

      return row.parentTaskId === parent ? { parentTaskId: null } : {};
    }
  }
}

function relationDrawn(change: RelationChange): (row: PlanRow) => Partial<PlanRow> {
  return (row) => {
    const fields: Partial<PlanRow> = {};

    for (const side of change.sides) {
      Object.assign(fields, relationFields(change, side, { ...row, ...fields }));
    }

    return fields;
  };
}

function withNewestPage(
  held: DescriptionRevisionsAnswer | undefined,
  page: DescriptionRevisionsAnswer,
): DescriptionRevisionsAnswer {
  const oldest = page.revisions.at(-1)?.seq;
  const newest = held?.revisions[0]?.seq;

  if (held === undefined || oldest === undefined || page.earlier === undefined) return page;

  if (newest === undefined || oldest > newest) return page;
  const older = held.revisions.filter((line) => line.seq < oldest);

  if (older.length === 0) return page;
  const revisions = [...page.revisions, ...older];

  return held.earlier === undefined ? { revisions } : { revisions, earlier: held.earlier };
}

const NOT_RESTORED = { restored: false } as const;
const RESTORED = { restored: true } as const;

/** How many tasks keep their history and their pages across a launch, and how many pages of its history one keeps behind Instant surfaces. */
const KEPT_TASK_READS = { HISTORIES: 20, PAGES: 40, HISTORY_PAGES: 3 } as const;

/** A history as it is kept with the older pages a reader read beside its newest. */
const keptHistoryPagesSchema = Schema.Struct({
  revisions: Schema.Array(descriptionRevisionLineSchema).check(
    Schema.isMaxLength(DESCRIPTION_HISTORY_BOUNDS.PAGE * KEPT_TASK_READS.HISTORY_PAGES),
  ),
  earlier: Schema.optionalKey(descriptionRevisionSeqSchema),
});

/** The newest `pages` pages of a history, cut where a page ends, so its cursor names where the page older than them is read. */
function keptHistoryPage({ revisions, earlier }: DescriptionRevisionsAnswer, pages = 1) {
  const page = revisions.slice(0, DESCRIPTION_HISTORY_BOUNDS.PAGE * pages);
  const oldest = page.at(-1);

  if (page.length < revisions.length && oldest !== undefined) {
    return { revisions: page, earlier: oldest.seq };
  }

  return earlier === undefined ? { revisions } : { revisions, earlier };
}

/**
 * Each task's history kept in `store`: its newest page, or, for a task
 * `paged` names, as behind Instant surfaces, the older pages a reader read
 * beside it too, under a read of their own, so a page kept under one shape
 * is never read as the other's. Note that both are let go together, so a
 * refusal never leaves either to draw.
 */
function keptHistories(
  store: HeldKeptStore,
  paged: (taskId: string) => boolean,
): HeldKept<string, DescriptionRevisionsAnswer> {
  const newest = keptHeld(store, {
    read: "taskHistory",
    version: 1,
    entries: KEPT_TASK_READS.HISTORIES,
    keyOf: (taskId: string) => taskId,
    schema: descriptionRevisionsAnswerSchema,
    keptOf: (answer: DescriptionRevisionsAnswer) => keptHistoryPage(answer),
    rowsOf: (page): DescriptionRevisionsAnswer => page,
  });

  const pages = keptHeld(store, {
    read: "taskHistoryPages",
    version: 1,
    entries: KEPT_TASK_READS.HISTORIES,
    keyOf: (taskId: string) => taskId,
    schema: keptHistoryPagesSchema,
    keptOf: (answer: DescriptionRevisionsAnswer) =>
      keptHistoryPage(answer, KEPT_TASK_READS.HISTORY_PAGES),
    rowsOf: (kept): DescriptionRevisionsAnswer => kept,
  });

  const keptFor = (taskId: string) => (paged(taskId) ? pages : newest);

  return {
    // Note that the older pages kept behind Instant surfaces are drawn only while it is on, so a hold taken while it read as off lays them as it turns on.
    ...turningOf(newest),
    behindExperiment: true,
    loaded: (taskId) => Effect.suspend(() => keptFor(taskId).loaded(taskId)),
    keep: (taskId, answer) => Effect.suspend(() => keptFor(taskId).keep(taskId, answer)),
    forget: (taskId) => Effect.andThen(newest.forget(taskId), pages.forget(taskId)),
  };
}

function keptPages(store: HeldKeptStore): HeldKept<PageOwnerKey, readonly PageLine[]> {
  return keptHeld(store, {
    read: "taskPages",
    version: 1,
    entries: KEPT_TASK_READS.PAGES,
    keyOf: (owner: PageOwnerKey) => owner.id,
    schema: Schema.Array(pageLineSchema),
    keptOf: (pages: readonly PageLine[]) => pages,
    rowsOf: (pages): readonly PageLine[] => pages,
  });
}

function withOlderPage(
  held: DescriptionRevisionsAnswer,
  before: number,
  page: DescriptionRevisionsAnswer,
): DescriptionRevisionsAnswer | undefined {
  if (held.earlier !== before) return undefined;
  const revisions = [...held.revisions.filter((line) => line.seq >= before), ...page.revisions];

  return page.earlier === undefined ? { revisions } : { revisions, earlier: page.earlier };
}

type RowFollower = Pick<TaskFollowerWire, "userId" | "machines">;

interface ReaderStamp {
  readonly readerId: string | undefined;
}

function rowFollowersOf(row: PlanRow): readonly RowFollower[] | undefined {
  const ids = row.followerIds;

  if (ids === undefined || ids === null) return undefined;
  const machines = row.followerMachines ?? [];

  return ids.map((userId, index) => ({ userId, machines: machines[index] === true }));
}

function rowFollowerFields(followers: readonly RowFollower[]): Partial<PlanRow> {
  return {
    followerIds: followers.map((each) => each.userId),
    followerMachines: followers.map((each) => each.machines),
  };
}

const KEPT_REPOSITORY_LISTS = 20;

function keptRepositoryLists(store: HeldKeptStore): HeldKept<string, GitHubRepositoriesAnswer> {
  return keptHeld(store, {
    read: "repositoryList",
    version: 1,
    entries: KEPT_REPOSITORY_LISTS,
    keyOf: (workspace: string) => workspace,
    schema: githubRepositoriesAnswerSchema,
    keptOf: (answer: GitHubRepositoriesAnswer) => answer,
    rowsOf: (answer): GitHubRepositoriesAnswer => answer,
  });
}

const RESYNC_SETTLE = Duration.seconds(10);

interface ColdPass {
  readonly collections: TaskListCollections;
  readonly mark: ReturnType<TaskListCollections["mark"]>;
  readonly rows: Map<string, TaskListLiveRows>;
}

const NO_COLD_READS = { count: 0, drawMs: 0 } as const;

const INBOX_READS_AT_ONCE = 4;

interface InboxCarried {
  readonly from: TaskListLiveRows;
  readonly byTask: Map<string, TaskListLiveRows>;
}

function carriedByTask(carried: TaskListLiveRows): Map<string, TaskListLiveRows> {
  const agents = new Map<string, TaskListLiveRows["agents"][number][]>();

  for (const agent of carried.agents) {
    if (agent.taskId === null) continue;
    const held = agents.get(agent.taskId);

    if (held === undefined) agents.set(agent.taskId, [agent]);
    else held.push(agent);
  }

  return new Map(
    carried.tasks.map((task) => [task.id, { tasks: [task], agents: agents.get(task.id) ?? [] }]),
  );
}

type TakeAnsweredResult = {
  readonly taskId: string;
  readonly fields: Partial<PlanRow>;
};

export const composeTasks = /* @__PURE__ */ Effect.fn("host/composeTasks")(function* (
  dependencies: TasksDependencies,
): Effect.fn.Return<TasksComposer, never, Scope.Scope | HttpClient.HttpClient> {
  const { kernel, account, client, kept } = dependencies;
  const listKinds = dependencies.taskListKinds ?? taskListKinds(TASK_LIST_KEEPING.WHOLE);
  const countDropped = droppedRowsCount(dependencies.recordProductEvent);
  const http = yield* HttpClient.HttpClient;

  const served = <Answer, Failure>(call: Effect.Effect<Answer, Failure, HttpClient.HttpClient>) =>
    Effect.provideService(call, HttpClient.HttpClient, http);

  const sealedLive = <Read extends AnyLiveRead>(
    read: Read,
    params: LiveReadAsked<Read>,
    poll: boolean,
    after: string | undefined,
  ): Effect.Effect<LiveReadAnswer<Read> | LiveUnsealed> =>
    Effect.map(
      served(client.liveRead(read, params, poll ? { after } : undefined)),
      (sealed): LiveReadAnswer<Read> | LiveUnsealed =>
        unsealed(sealed)
          ? {
              failure: sealed.failure,
              gone:
                sealed.failure === TASK_CALL_FAILURE.NOT_FOUND ||
                sealed.failure === LIVE_SIGNED_OUT.failure,
            }
          : sealed,
    );

  const idleView = (): ListedTasksView => ({ ...IDLE_TASKS_VIEW, ...NO_TASK_LIST });
  const gate = () => kernel.runMode.sendsNetwork && account.capabilitiesActive();

  const pullRequestReads = yield* Cache.makeWith(
    (key: LinkReadKey) =>
      served(
        client.readRepositoryPullRequest(
          { workspaceId: key.workspaceId, repository: key.repository },
          key.number,
        ),
      ),
    { capacity: LINK_READ_KEPT.CAPACITY, timeToLive: linkReadKept },
  );

  const heldSkills = MutableHashMap.empty<SkillsKey, TaskSkillsAnswer>();
  const skillsReads = yield* FiberMap.make<SkillsKey, TaskSkillsAnswer | undefined, never>();

  function readSkillsOf(key: SkillsKey) {
    return Effect.map(
      served(
        key instanceof PlanSkillsKey
          ? client.readSkills(key.taskId)
          : client.readRepositorySkills(
              key.repository === undefined
                ? { workspaceId: key.workspaceId }
                : { workspaceId: key.workspaceId, repository: key.repository },
            ),
      ),
      (answer) => {
        const held = MutableHashMap.get(heldSkills, key);

        if (answer === undefined || !("skills" in answer)) return answer;

        if (Option.isSome(held) && Equal.equals(held.value, answer)) return held.value;
        MutableHashMap.set(heldSkills, key, answer);

        return answer;
      },
    );
  }

  const skillsRead = (key: SkillsKey) =>
    Effect.gen(function* () {
      const out = yield* FiberMap.get(skillsReads, key);

      return Option.isSome(out)
        ? out.value
        : yield* FiberMap.run(skillsReads, key, readSkillsOf(key));
    });

  const issueReads = yield* Cache.makeWith(
    (key: LinkReadKey) =>
      served(
        client.readRepositoryIssue(
          { workspaceId: key.workspaceId, repository: key.repository },
          key.number,
        ),
      ),
    { capacity: LINK_READ_KEPT.CAPACITY, timeToLive: linkReadKept },
  );

  const linkStandingOf = (link: LinkStandingKey) => {
    const { workspaceId, address } = link;
    const pullRequest = pullRequestAddressOf(address);

    if (pullRequest !== undefined) {
      const read = Cache.get(pullRequestReads, linkReadKey({ workspaceId, ...pullRequest }));

      return Effect.map(
        read,
        (answer): Option.Option<AppLinkStanding> => Option.fromUndefinedOr(answer),
      );
    }

    const issue = issueAddressOf(address);

    if (issue === undefined) return Effect.succeed(Option.none<AppLinkStanding>());
    const read = Cache.get(issueReads, linkReadKey({ workspaceId, ...issue }));

    return Effect.map(
      read,
      (answer): Option.Option<AppLinkStanding> => Option.fromUndefinedOr(answer),
    );
  };

  const linkStandings = yield* heldFetch<typeof LIVE_READ.LINK_STANDINGS, LinkStandingKey>({
    kept: keptLinkStandings(dependencies),
    empty: NO_KEYS_HELD,
    path: (link) => [link.workspaceId, link.address],
    gate,
    focus: dependencies.focus,
    fetch: linkStandingOf,
    tell: liveTold(kernel.emit, TASKS_FOLLOWS.TASKS_LINK_STANDING_FOLLOW),
  });

  let repositoryListsFetched: AppRepositoryLists = NO_KEYS_HELD;
  const toldRepositoryLists = liveTold(kernel.emit, TASKS_FOLLOWS.TASKS_REPOSITORIES_FOLLOW);

  const tellRepositoryLists = (): void =>
    toldRepositoryLists(appRepositoryWritten.drawn(repositoryListsFetched));

  const repositoryLists = yield* heldFetch<typeof LIVE_READ.REPOSITORY_LISTS, string>({
    empty: NO_KEYS_HELD,
    path: (workspace) => [workspace],
    gate,
    focus: dependencies.focus,
    fetch: (workspace) =>
      Effect.flatMap(
        served(client.repositories(workspace === EVERY_WORKSPACE ? undefined : workspace)),
        (listed) =>
          listed.ok ? Effect.succeed(Option.some(listed.answer)) : unfetched(listed.cause),
      ),
    kept: dependencies.held === undefined ? NOT_STORED : keptRepositoryLists(dependencies.held),
    refuses: (cause) => cause.refusal === HOSTED_API_ERROR.NOT_FOUND,
    tell: (held: AppRepositoryLists) => {
      repositoryListsFetched = held;
      tellRepositoryLists();
    },
  });

  const repositoryFiles = yield* repositoryFileReads({
    client,
    served,
    gate,
    focus: dependencies.focus,
    accountId: dependencies.accountId,
    kept,
    held: dependencies.held,
    // Note that a task's files are kept only behind Instant surfaces in the workspace the list names it in, and none for a task the list does not hold.
    keeps: (place) => {
      const workspaceId =
        "taskId" in place
          ? view.tasks.find((task) => task.id === place.taskId)?.workspaceId
          : place.workspaceId;

      return workspaceId !== undefined && dependencies.instant?.(workspaceId) === true;
    },
    tellFiles: liveTold(kernel.emit, TASKS_FOLLOWS.TASKS_FILE_FOLLOW),
    tellFolders: liveTold(kernel.emit, TASKS_FOLLOWS.TASKS_FOLDER_FOLLOW),
    tellPaths: liveTold(kernel.emit, TASKS_FOLLOWS.TASKS_PATHS_FOLLOW),
  });

  const repositoriesMovedIn = (workspaceIds: ReadonlySet<string>) =>
    repositoryLists.wake(
      (workspace) => workspace === EVERY_WORKSPACE || workspaceIds.has(workspace),
    );

  // Note that the account's first workspace, listed with no workspace named, is woken rather than laid, since it may be the one checked.
  const appRepositoryWritten: AppRepositoryWrites = yield* appRepositoryWrites({
    pool: dependencies.pool,
    fetched: () => repositoryListsFetched,
    tell: Effect.sync(() => tellRepositoryLists()),
    answered: (workspaceId, listing) =>
      Effect.andThen(
        repositoryLists.answered(workspaceId, listing),
        repositoryLists.wake((workspace) => workspace === EVERY_WORKSPACE),
      ),
  });

  const serial = (yield* Semaphore.make(1)).withPermits(1);
  const late = yield* lateService<TasksLinks>();

  let view: ListedTasksView = idleView();

  /** Whether Instant surfaces is on in the workspace of the task, as the list holds it; off for a task it holds not. */
  const instantForTask = (taskId: string): boolean =>
    experimentOn(
      workspaceExperimentChoicesFrom(
        view.workspaces.find(
          (workspace) =>
            workspace.id === view.tasks.find((task) => task.id === taskId)?.workspaceId,
        )?.experiments,
      ),
      EXPERIMENT.INSTANT_SURFACES,
    );

  /** Whether Instant surfaces is on in the workspace of the task, as the experiment reads it there; off for a task the list holds not. */
  const instantInTask = (taskId: string): boolean => {
    const workspaceId = view.tasks.find((task) => task.id === taskId)?.workspaceId;

    return workspaceId !== undefined && dependencies.instant?.(workspaceId) === true;
  };

  let published: ListedTasksView = view;
  let screenAsks = 0;

  function publish(): void {
    const told = listedApart(published).tasks;
    const { tasks: standing, lists } = listedApart(view);
    const kept = keepIdentity(told, standing);

    if (kept === told && TASK_LIST_PARTS.every((part) => view[part] === published[part])) {
      view = published;

      return;
    }

    view = { ...kept, ...lists };
    published = view;
    kernel.emit(GATEWAY_EVENT.TASKS_CHANGED, carried(view));
  }

  function write(next: Partial<ListedTasksView>): void {
    view = { ...view, ...next };
    publish();
  }

  function closeActive(): void {
    const { activeTaskId: _closed, ...rest } = view;
    view = rest;
    publish();
  }

  function openTaskLeaving(): OpenTaskLeaving {
    const openTaskId = view.activeTaskId;

    return {
      workspaceId: view.tasks.find((task) => task.id === openTaskId)?.workspaceId,
      close: serial(
        Effect.sync(() => {
          if (view.activeTaskId === openTaskId) closeActive();
        }),
      ),
    };
  }

  const historyTxWaits = new Map<string, TxWait>();
  /** The tasks whose history the service answered while it is followed, so the account reaches them now: none read from a kept copy alone, or refused. */
  const historiesAnswered = new Set<string>();

  const keptVersions =
    dependencies.held === undefined ? undefined : keptRevisions(dependencies.held, instantInTask);

  function followHistory(taskId: string, answers: HeldAnswers<DescriptionRevisionsAnswer>) {
    const userId = dependencies.accountId();
    let handed: TxWait | undefined;

    const seal = (poll: boolean, after?: string) =>
      gate() && userId !== undefined
        ? sealedLive(TASK_HISTORY_READ, { id: taskId, userId }, poll, after)
        : Effect.succeed({ ...LIVE_SIGNED_OUT, gone: true });

    const attempt = Effect.gen(function* () {
      const first = yield* seal(false);

      if ("failure" in first && first.failure === TASK_CALL_FAILURE.NOT_FOUND) {
        historiesAnswered.delete(taskId);
        answers.refused();

        if (keptVersions !== undefined) yield* keptVersions.forget(taskId);

        return false;
      }

      if ("failure" in first) {
        answers.unanswered();

        return first.gone !== true;
      }

      yield* followTakingRows(
        {
          poll: (after) => seal(true, after),
          onTxWait: (wait) => {
            if (wait !== undefined) {
              handed = wait;
              historyTxWaits.set(taskId, wait);
            } else if (historyTxWaits.get(taskId) === handed) historyTxWaits.delete(taskId);
          },
        },
        first,
        TASK_HISTORY_READ.rows,
        // Note that behind Instant surfaces the newest page is joined by seq over a copy kept from a launch before too, as over one read this session, so the older versions it drew stand; a page that no longer reaches them takes their place.
        (rows) =>
          Effect.sync(() => {
            historiesAnswered.add(taskId);
            answers.answered(
              withNewestPage(
                answers.kept() && !instantInTask(taskId) ? undefined : answers.rows(),
                revisionsOfLiveRows(rows),
              ),
            );
          }),
      ).pipe(Effect.ignore);
      // Note that a stream that ended, a poll refused among them, says nothing more of the account's reach until it is read again, so no version kept is drawn meanwhile.
      historiesAnswered.delete(taskId);

      return true;
    });

    // Note that a history no longer followed says nothing more of the account's reach, so a version kept is drawn again only once it is followed and answered anew.
    return Effect.ensuring(
      restarting(attempt),
      Effect.sync(() => historiesAnswered.delete(taskId)),
    );
  }

  const heldHistories = yield* heldSlice<typeof LIVE_READ.HISTORY, string>({
    empty: NO_KEYS_HELD,
    path: (taskId) => [taskId],
    gate,
    follow: followHistory,
    tell: liveTold(kernel.emit, TASKS_FOLLOWS.TASKS_HISTORY_FOLLOW),
    kept:
      dependencies.held === undefined
        ? NOT_STORED
        : keptHistories(dependencies.held, instantInTask),
  });

  const decodeBrowserTabs = Schema.decodeUnknownOption(TASK_BROWSER_TABS_READ.rows);

  function followBrowserTabs(
    owner: BrowserTabsOwnerKey,
    answers: HeldAnswers<readonly AgentBrowserTab[]>,
  ) {
    type Rows = typeof TASK_BROWSER_TABS_READ.rows.Type;

    const place = browserTabsPlaceOf(owner);
    const userId = dependencies.accountId();
    const tell = (rows: Rows, now: number) => answers.answered(browserTabsOfLiveRows(rows, now));

    const toldUntilMoved = (rows: Rows) =>
      Effect.gen(function* () {
        let now = yield* Clock.currentTimeMillis;
        tell(rows, now);
        let lapse = nextBrowserTabLapse(rows, now);

        while (lapse !== undefined) {
          yield* Effect.sleep(Duration.millis(lapse - now));
          now = Math.max(lapse, yield* Clock.currentTimeMillis);
          tell(rows, now);
          lapse = nextBrowserTabLapse(rows, now);
        }
      });

    return Effect.scoped(
      Effect.gen(function* () {
        const delivered = yield* Queue.sliding<Rows>(1);
        yield* Effect.forkScoped(
          Stream.runDrain(
            Stream.switchMap(Stream.fromQueue(delivered), (rows) =>
              Stream.fromEffect(toldUntilMoved(rows)),
            ),
          ),
        );

        return yield* pushLive({
          seal: (poll, after) =>
            gate() && userId !== undefined
              ? sealedLive(
                  "taskId" in place ? TASK_BROWSER_TABS_READ : AGENT_BROWSER_TABS_READ,
                  { id: browserTabsPlaceId(place), userId },
                  poll,
                  after,
                )
              : Effect.succeed({ ...LIVE_SIGNED_OUT, gone: true }),
          decode: decodeBrowserTabs,
          publish: (rows) =>
            Effect.sync(() => {
              if (rows === undefined) answers.unanswered();
              else Queue.offerUnsafe(delivered, rows);
            }),
        });
      }),
    );
  }

  const decodePages = Schema.decodeUnknownOption(TASK_PAGES_READ.rows);

  function followPages(owner: PageOwnerKey, answers: HeldAnswers<readonly PageLine[]>) {
    const userId = dependencies.accountId();
    let refused = false;

    return pushLive({
      seal: (poll, after) =>
        gate() && userId !== undefined
          ? Effect.map(
              sealedLive(
                owner.kind === PAGE_OWNER.TASK ? TASK_PAGES_READ : AGENT_PAGES_READ,
                { id: owner.id, userId },
                poll,
                after,
              ),
              (sealed) => {
                refused = "failure" in sealed && sealed.failure === TASK_CALL_FAILURE.NOT_FOUND;

                return sealed;
              },
            )
          : Effect.succeed({ ...LIVE_SIGNED_OUT, gone: true }),
      decode: (rows) => Option.map(decodePages(rows), pagesOfLiveRows),
      publish: (pages) =>
        Effect.sync(() => {
          if (pages !== undefined) return answers.answered(pages);

          return refused ? answers.refused() : answers.unanswered();
        }),
    });
  }

  const heldPageReads = yield* heldSlice<typeof LIVE_READ.PAGES, PageOwnerKey>({
    empty: NO_PAGES,
    path: (owner) => [owner.kind, owner.id],
    gate,
    follow: followPages,
    tell: liveTold(kernel.emit, TASKS_FOLLOWS.TASKS_PAGES_FOLLOW),
    kept: dependencies.held === undefined ? NOT_STORED : keptPages(dependencies.held),
  });

  const heldBrowserTabs = yield* heldSlice<typeof LIVE_READ.BROWSER_TABS, BrowserTabsOwnerKey>({
    kept: ephemeral(NOT_KEPT.PRIVATE),
    empty: NO_BROWSER_TABS,
    path: (owner) => [owner.kind, owner.id],
    gate,
    follow: followBrowserTabs,
    tell: liveTold(kernel.emit, TASKS_FOLLOWS.TASKS_BROWSER_TABS_FOLLOW),
  });

  const comments = yield* descriptionCommentReads({
    pool: dependencies.pool,
    seal: (subject, userId, poll, after, sync) =>
      sealedLive(
        TASK_COMMENTS_READ,
        {
          id: subject.taskId,
          ...(subject.pageId === undefined ? undefined : { page: subject.pageId }),
          userId,
          ...(sync === undefined ? undefined : { sync }),
        },
        poll,
        after,
      ),
    bySync: instantForTask,
    accountId: dependencies.accountId,
    gate,
    tell: liveTold(kernel.emit, TASKS_FOLLOWS.TASKS_COMMENTS_FOLLOW),
    held: dependencies.held,
  });

  const commentWrites = descriptionCommentWrites({
    start: (taskId, start) =>
      gate() ? served(client.startComment(taskId, start)) : Effect.succeed(COMMENT_UNANSWERED),
    act: (taskId, threadId, action) =>
      gate()
        ? served(client.actOnComment(taskId, threadId, action))
        : Effect.succeed(COMMENT_UNANSWERED),
    member: dependencies.member,
    now: kernel.now,
  });

  const documents = yield* heldTaskReads({
    gate,
    accountId: dependencies.accountId,
    open: (taskId) => served(client.open(taskId)),
    recordLive: (taskId, userId, poll, after) =>
      served(
        client.liveRead(TASK_RECORD_READ, { id: taskId, userId }, poll ? { after } : undefined),
      ),
    listed: asListed,
    tell: liveTold(kernel.emit, TASKS_FOLLOWS.TASKS_HELD_FOLLOW),
    held: dependencies.held,
    // Note that a task found gone lets go of its history, its pages, and its description's threads too, held and kept, so no window draws any of them again.
    gone: (taskId) =>
      Effect.all(
        [
          heldHistories.forget(taskId),
          keptVersions?.forget(taskId) ?? Effect.void,
          heldPageReads.forget(new PageOwnerKey({ kind: PAGE_OWNER.TASK, id: taskId })),
          comments.forget(new CommentSubjectKey({ taskId, pageId: undefined })),
          repositoryFiles.forgetTask(taskId),
        ],
        { discard: true },
      ),
  });

  const editWaits = yield* FiberMap.make<string>();

  function withoutAssignee<T extends { readonly assignee?: unknown; readonly manager?: unknown }>(
    standing: T,
  ): Omit<T, "assignee" | "manager"> {
    const { assignee: _assignee, manager: _manager, ...rest } = standing;

    return rest;
  }

  function managerFieldsOf(
    task: Pick<Task, "manager">,
  ): Pick<PlanRow, "managerAgentId" | "managerName" | "managerFace"> {
    return {
      managerAgentId: task.manager?.agentId ?? null,
      managerName: task.manager?.name ?? null,
      managerFace: task.manager?.face ?? null,
    };
  }

  const listFollow = yield* FiberHandle.make<void>();

  let listWait: TxWait | undefined;

  let resyncedAt: number | undefined;

  const listed = (txid: string | undefined): Effect.Effect<void> =>
    Effect.suspend(() => confirmWrite(listWait, txid));

  const planWrite = rowWriteOn<PlanRow>(dependencies.pool, listKinds.plan);

  const listings = yield* Effect.acquireRelease(
    PubSub.unbounded<PullRequestListing>(),
    PubSub.shutdown,
  );

  let drawnBefore: ListDrawing | undefined;

  const moves = yield* Effect.acquireRelease(PubSub.unbounded<TaskListMoved>(), PubSub.shutdown);

  let listedBefore: TaskListDrawn | undefined;

  // Note that the task list is one list of every workspace's tasks, kept and drawn whole, so whether it is kept together and said to stand on kept rows reads Instant surfaces on in any of the account's workspaces.
  const instantSurfaces = (): boolean => dependencies.instant?.() === true;

  const openTaskList = Effect.gen(function* () {
    const scope = yield* Scope.make();

    const collections = yield* Scope.provide(scope)(
      taskListCollections({
        pool: dependencies.pool,
        draw: ({
          list,
          taskAgents,
          agentsListed,
          taskPullRequests,
          agentPullRequests,
          taskAgentPins,
          pendingTasks,
        }) => {
          // Note that the list is said drawn only once its agents are, since every reader of `listed` reads a list of no agents as the account having none.
          const { pendingTasks: _held, listed: _said, ...rest } = view;
          const standing = agentsListed ? { ...rest, listed: true } : rest;
          view = pendingTasks.length === 0 ? standing : { ...standing, pendingTasks };
          write({
            tasks: list.tasks,
            taskAgents,
            taskPullRequests,
            agentPullRequests,
            taskAgentPins,
          });
          documents.relisted();
          const listing = { taskAgents, agentPullRequests };
          PubSub.publishUnsafe(listings, pullRequestListing(drawnBefore, listing));
          drawnBefore = listing;
          const listed = { tasks: list.tasks, taskAgents };
          PubSub.publishUnsafe(moves, taskListMoved(listedBefore, listed));
          listedBefore = listed;
        },
        txWait: () => listWait,
        readAgain: (id) => readTaskRows(id),
        kinds: listKinds,
        keptTogether: instantSurfaces,
        instantIn: (workspaceId) => dependencies.instant?.(workspaceId) === true,
      }),
    );

    return { scope, collections };
  });

  let taskList = yield* openTaskList;
  yield* Effect.addFinalizer(() => Scope.close(taskList.scope, Exit.void));

  const decodeTaskRows = Schema.decodeUnknownOption(TASK_ROWS_READ.rows);
  const decodeTaskPage = Schema.decodeUnknownOption(TASK_PAGE_READ.rows);
  const decodePersonPage = Schema.decodeUnknownOption(PERSON_PAGE_READ.rows);

  /** A workspace's page of settled tasks below `before`, read and drawn into `collections` as cold tasks while it is still the list's; none where the service did not answer it. */
  const settledPageRead = (
    collections: TaskListCollections,
    userId: string,
    workspaceId: string,
    before: SettledPageCursor | undefined,
  ): Effect.Effect<SettledPageRead | undefined> =>
    Effect.gen(function* () {
      const mark = collections.mark();

      const params = {
        workspaceId,
        userId,
        ...(before === undefined
          ? undefined
          : { beforeAt: String(before.finishedAt), beforeId: before.taskId }),
      };

      const sealed = yield* served(client.liveRead(TASK_PAGE_READ, params, {}));

      if ("failure" in sealed) return undefined;
      const { tasks, agents } = sealed.queries;
      const rows = decodeTaskPage({ tasks: tasks.rows, agents: agents.rows });

      if (Option.isNone(rows)) return undefined;

      if (taskList.collections === collections) yield* collections.cold(rows.value, mark);

      return { rows: rows.value, next: settledPageCursorOf(rows.value.tasks) };
    });

  /** The settled pages the list read behind Instant surfaces, and the list they were drawn into. */
  const settledKeep = settledPagesKeep(
    dependencies.held === undefined ? undefined : keptSettledPages(dependencies.held),
  );

  let settledFor: TaskListCollections | undefined;
  const coldReads = yield* FiberMap.make<string>();
  const coldNone = new Set<string>();
  const coldRead = new Set<string>();
  const coldPending = new Set<string>();
  const coldWaiting = new Set<string>();

  /**
   * One person's page read from the service: how many of their tasks and
   * agents it counted, and the newest of theirs, laid into the task list as
   * rows read outside it (`cold`); none where it did not answer, or the
   * list does not stand yet, since a cold read lays nothing before it does.
   */
  const readPersonPage = (
    workspaceId: string,
    personId: string,
  ): Effect.Effect<AppPersonPage | undefined> =>
    Effect.gen(function* () {
      const userId = dependencies.accountId();
      const { collections } = taskList;

      if (!gate() || userId === undefined || view.listStatus !== TASKS_READ.READY) return undefined;
      const mark = collections.mark();

      const sealed = yield* served(
        client.liveRead(PERSON_PAGE_READ, { workspaceId, personId, userId }, {}),
      );

      if ("failure" in sealed) return undefined;
      const { counts, tasks, agents } = sealed.queries;

      const rows = decodePersonPage({
        counts: counts.rows,
        tasks: tasks.rows,
        agents: agents.rows,
      });

      const counted = Option.isNone(rows) ? undefined : rows.value.counts[0];

      if (Option.isNone(rows) || counted === undefined) return undefined;
      const page = { tasks: rows.value.tasks, agents: rows.value.agents };

      if (taskList.collections === collections) yield* collections.cold(page, mark);
      const { assigned, created, agents: started } = counted;

      return { counts: { assigned, created, agents: started } };
    });

  /**
   * Each person's page a window holds under Instant surfaces, by the
   * workspace and the person: read as `TASKS_PERSON_PAGE` reads it, as a
   * window holds it, on each focus, as the task list first stands, and as
   * the page asks again when what the list holds of theirs moves; and its
   * counts kept across a launch. Note that the tasks it reads are laid into
   * the task list alone, never kept beside it: the list keeps their newest
   * itself, and a task kept here would stand against the list's own word.
   */
  const personPages = yield* heldFetch<typeof LIVE_READ.PERSON_PAGE, PersonPageKey>({
    kept: keptPersonPages({
      store: dependencies.held,
      instantIn: (workspaceId) => dependencies.instant?.(workspaceId) === true,
      readerId: dependencies.accountId,
    }),
    empty: NO_KEYS_HELD,
    path: ({ workspaceId, personId }) => [workspaceId, personId],
    gate,
    focus: dependencies.focus,
    fetch: ({ workspaceId, personId }) =>
      Effect.map(readPersonPage(workspaceId, personId), (read) =>
        read === undefined ? Option.none() : Option.some({ counts: read.counts }),
      ),
    tell: liveTold(kernel.emit, TASKS_FOLLOWS.TASKS_PERSON_PAGE_FOLLOW),
  });

  const readableOutside = (): boolean =>
    gate() && dependencies.accountId() !== undefined && view.listStatus === TASKS_READ.READY;

  const readTaskRows = (id: string): Effect.Effect<TaskListLiveRows | undefined> =>
    Effect.gen(function* () {
      const userId = dependencies.accountId();
      const { collections } = taskList;

      if (userId === undefined) return undefined;
      const sealed = yield* served(client.liveRead(TASK_ROWS_READ, { id, userId }, {}));

      if ("failure" in sealed) {
        if (taskList.collections === collections && !inboxAsked.has(id)) coldWaiting.add(id);

        return undefined;
      }

      const { tasks, agents } = sealed.queries;

      return Option.getOrUndefined(decodeTaskRows({ tasks: tasks.rows, agents: agents.rows }));
    });

  const drawCold = (
    collections: TaskListCollections,
    rows: TaskListLiveRows,
    mark: ReturnType<TaskListCollections["mark"]>,
  ): Effect.Effect<void> =>
    Effect.gen(function* () {
      const drawingFrom = yield* Clock.currentTimeMillis;
      yield* collections.cold(rows, mark);
      const drawing = (yield* Clock.currentTimeMillis) - drawingFrom;
      const after = view.coldReads ?? NO_COLD_READS;
      view = { ...view, coldReads: { count: after.count, drawMs: after.drawMs + drawing } };
    });

  const countCold = (): void => {
    const before = view.coldReads ?? NO_COLD_READS;
    view = { ...view, coldReads: { count: before.count + 1, drawMs: before.drawMs } };
  };

  let coldPass: ColdPass | undefined;

  const coldWanted = new Set<string>();

  /** Holds the reads again of tasks a launch before kept to a few at once, as windows restoring their tabs and chips hold many together. */
  const keptReadsAtOnce = (yield* Semaphore.make(INBOX_READS_AT_ONCE)).withPermits(1);

  const readOutside = (id: string, pass?: ColdPass): Effect.Effect<void> =>
    Effect.suspend(() => {
      const { collections } = taskList;
      const held = pass === undefined ? coldPass?.rows.get(id) : undefined;

      if (held !== undefined && coldPass !== undefined) {
        const holding = coldPass;
        holding.rows.delete(id);

        return taskList.collections === holding.collections
          ? drawCold(holding.collections, held, holding.mark)
          : Effect.void;
      }

      // Note that a task a launch before kept is drawn at once as a window first holds it, and only then read again, so a kept task no window holds costs no read; it is read by its own id, held through an agent of it or not, so the answer settles the task and every agent of it.
      return Effect.flatMap(collections.restore(id), (kept) =>
        kept === undefined ? readFresh(id, pass, false) : readFresh(kept, pass, true),
      );
    });

  /** Reads the task `id` names from the service, where the list holds it not or holds it only as a launch before kept it (`kept`), and draws it as a cold task. */
  const readFresh = (id: string, pass: ColdPass | undefined, kept: boolean): Effect.Effect<void> =>
    Effect.suspend(() => {
      const userId = dependencies.accountId();
      const { collections } = taskList;

      if (coldNone.has(id) || collections.holds(id)) return Effect.void;

      if (pass === undefined) coldWanted.add(id);

      if (!readableOutside() || userId === undefined) {
        coldWaiting.add(id);

        return Effect.void;
      }

      const mark = collections.mark();

      const read = Effect.gen(function* () {
        const sealed = yield* served(client.liveRead(TASK_ROWS_READ, { id, userId }, {}));

        if ("failure" in sealed) {
          if (taskList.collections === collections && !inboxAsked.has(id)) coldWaiting.add(id);

          return;
        }

        const { tasks, agents } = sealed.queries;
        const rows = decodeTaskRows({ tasks: tasks.rows, agents: agents.rows });

        if (Option.isNone(rows) || taskList.collections !== collections) return;

        // Note that a read answering no row, as of a task deleted or one the reader can no longer reach, lets go of what a launch before kept of it.
        if (rows.value.tasks.length + rows.value.agents.length === 0) {
          coldNone.add(id);
          yield* collections.coldGone([id]);

          return;
        }

        coldRead.add(id);
        countCold();

        if (pass !== undefined && coldPass === pass && !coldWanted.has(id)) {
          pass.rows.set(id, rows.value);

          return;
        }

        yield* drawCold(collections, rows.value, mark);
      });

      coldPending.add(id);

      const pending = Effect.ensuring(
        kept ? keptReadsAtOnce(read) : read,
        Effect.sync(() => {
          coldPending.delete(id);
          coldWanted.delete(id);
        }),
      );

      return Effect.asVoid(FiberMap.run(coldReads, id, pending, { onlyIfMissing: true }));
    });

  const decodeRelationRows = Schema.decodeUnknownOption(TASK_RELATIONS_READ.rows);
  const relationReads = yield* FiberMap.make<string>();
  const relationsRead = new Set<string>();
  const relationsPending = new Set<string>();
  const relationsWaiting = new Set<string>();

  const relationsOpened = (taskId: string, again: boolean): Effect.Effect<void> =>
    Effect.suspend(() => {
      const userId = dependencies.accountId();
      const { collections } = taskList;

      if (!again && relationsRead.has(taskId)) return Effect.void;

      if (!gate() || userId === undefined || view.listStatus !== TASKS_READ.READY) {
        relationsWaiting.add(taskId);

        return Effect.void;
      }

      const mark = collections.mark();

      const read = Effect.gen(function* () {
        const sealed = yield* served(
          client.liveRead(TASK_RELATIONS_READ, { id: taskId, userId }, {}),
        );

        if ("failure" in sealed) {
          relationsWaiting.add(taskId);

          return;
        }

        const { tasks, agents } = sealed.queries;
        const rows = decodeRelationRows({ tasks: tasks.rows, agents: agents.rows });

        if (Option.isNone(rows) || taskList.collections !== collections) return;
        relationsRead.add(taskId);
        yield* collections.cold(rows.value, mark);
      });

      relationsPending.add(taskId);

      const pending = Effect.ensuring(
        read,
        Effect.sync(() => relationsPending.delete(taskId)),
      );

      return Effect.asVoid(FiberMap.run(relationReads, taskId, pending, { onlyIfMissing: true }));
    });

  const openedOutside = (id: string): Effect.Effect<void> =>
    Effect.suspend(() => {
      inboxAsked.delete(id);

      return readOutside(id);
    });

  let inboxTaskIds: readonly string[] = [];
  let inboxCarried: InboxCarried | undefined;
  let inboxWaiting = false;
  const inboxAsked = new Set<string>();
  const inboxReads = yield* FiberHandle.make<void>();

  /** Waits on the cold read of `id` out now, where one is. */
  const coldReadDone = (id: string): Effect.Effect<void> =>
    Effect.gen(function* () {
      const pending = yield* FiberMap.get(coldReads, id);

      if (Option.isSome(pending)) yield* Fiber.await(pending.value);
    });

  const readForInbox = (id: string, pass: ColdPass): Effect.Effect<void> =>
    Effect.gen(function* () {
      if (!coldPending.has(id) && !taskList.collections.holds(id) && !coldNone.has(id)) {
        inboxAsked.add(id);
      }

      yield* readOutside(id, pass);
      yield* coldReadDone(id);
    });

  const takenCarried = (id: string, pass: ColdPass): boolean => {
    const rows = inboxCarried?.byTask.get(id);

    if (rows === undefined) return false;
    inboxCarried?.byTask.delete(id);

    if (pass.collections.holds(id) || coldPending.has(id)) return true;
    inboxAsked.add(id);
    coldRead.add(id);
    pass.rows.set(id, rows);

    return true;
  };

  const drawPass = (pass: ColdPass): Effect.Effect<void> =>
    Effect.suspend(() => {
      if (coldPass === pass) coldPass = undefined;
      const read = [...pass.rows.values()];
      pass.rows.clear();
      const [first] = read;

      if (first === undefined || taskList.collections !== pass.collections) return Effect.void;

      return drawCold(
        pass.collections,
        {
          ...first,
          tasks: read.flatMap((rows) => rows.tasks),
          agents: read.flatMap((rows) => rows.agents),
        },
        pass.mark,
      );
    });

  const readInboxTasks = Effect.suspend(() => {
    inboxWaiting = !readableOutside();

    if (inboxWaiting) return Effect.void;
    const { collections } = taskList;
    const pass: ColdPass = { collections, mark: collections.mark(), rows: new Map() };
    coldPass = pass;

    const outside = inboxTaskIds.filter((id) => !takenCarried(id, pass));

    return Effect.forEach(outside, (id) => readForInbox(id, pass), {
      concurrency: INBOX_READS_AT_ONCE,
      discard: true,
    }).pipe(Effect.ensuring(drawPass(pass)));
  });

  const inboxNamed = (
    taskIds: readonly string[],
    carried?: TaskListLiveRows,
  ): Effect.Effect<void> =>
    Effect.suspend(() => {
      inboxTaskIds = taskIds;

      if (carried !== undefined && carried !== inboxCarried?.from) {
        inboxCarried = { from: carried, byTask: carriedByTask(carried) };
      }

      return Effect.asVoid(FiberHandle.run(inboxReads, readInboxTasks));
    });

  const coldMarked = (): ((rows: TaskListLiveRows) => Effect.Effect<void>) | undefined => {
    if (!readableOutside()) return undefined;
    const { collections } = taskList;
    const mark = collections.mark();

    return (rows) =>
      taskList.collections === collections ? drawCold(collections, rows, mark) : Effect.void;
  };

  const decodeSearchRows = Schema.decodeUnknownOption(TASK_SEARCH_READ.rows);

  const searched = (query: string): Effect.Effect<void> =>
    Effect.gen(function* () {
      const userId = dependencies.accountId();
      const { collections } = taskList;

      if (!gate() || userId === undefined || view.listStatus !== TASKS_READ.READY) return;
      const mark = collections.mark();
      const sealed = yield* served(client.liveRead(TASK_SEARCH_READ, { query, userId }, {}));

      if ("failure" in sealed) return;
      const { tasks, agents } = sealed.queries;
      const rows = decodeSearchRows({ tasks: tasks.rows, agents: agents.rows });

      if (Option.isNone(rows) || taskList.collections !== collections) return;
      yield* collections.cold(rows.value, mark);
    });

  let listAt: string | undefined;

  const resending = yield* FiberHandle.make<void>();

  const resendQueued = Effect.suspend(() =>
    dependencies.pool.queued().length === 0
      ? Effect.void
      : Effect.asVoid(
          FiberHandle.run(resending, dependencies.pool.resend, { onlyIfMissing: true }),
        ),
  );

  const followList: Effect.Effect<void> = Effect.suspend(() => {
    const userId = dependencies.accountId();

    if (userId === undefined && gate())
      return Effect.andThen(Effect.sleep(LIVE_RESTART), followList);

    return followTaskList({
      from: () => listAt,
      dropped: (part, count) => countDropped(TASK_LIST_ROW_KIND[part], count),
      live: (sync) =>
        userId === undefined
          ? Effect.succeed({ ...LIVE_SIGNED_OUT, gone: true })
          : Effect.map(
              served(
                client.liveRead(
                  TASK_LIST_READ,
                  { userId, ...(sync === undefined ? undefined : { sync }) },
                  {},
                ),
              ),
              (sealed) =>
                "failure" in sealed
                  ? {
                      failure: sealed.failure,
                      ...("cause" in sealed && sealed.cause !== undefined
                        ? { cause: sealed.cause }
                        : undefined),
                      gone: sealed.failure === LIVE_SIGNED_OUT.failure,
                    }
                  : sealed,
            ),
      take: (rows, standing, { taskWorkspaces, liveSince } = {}) =>
        Effect.gen(function* () {
          // Note that a list still drawing its kept rows together finishes first, so the service's first answer never stands a task with only some of its agents drawn.
          if (view.listKept === true) yield* taskList.collections.keptDrawn;
          const stoodBefore = view.listStatus === TASKS_READ.READY;
          const { listFailure: _answered, listKept: _drawn, ...held } = view;
          view = {
            ...held,
            listStatus: TASKS_READ.READY,
            listAnswered: true,
            live: HOST_LIVE.LIVE,
            ...(taskWorkspaces === undefined ? undefined : { taskWorkspaces }),
          };
          const { collections } = taskList;

          const kept =
            standing === undefined
              ? undefined
              : {
                  at: standing.next,
                  ...(view.taskWorkspaces === undefined
                    ? undefined
                    : { taskWorkspaces: view.taskWorkspaces }),
                };

          yield* collections.answer(rows, standing, liveSince, kept);

          if (kept !== undefined) listAt = kept.at;
          const waiting = [...coldWaiting];
          coldWaiting.clear();
          yield* Effect.forEach(waiting, openedOutside, { discard: true });
          const relationsAsked = [...relationsWaiting];
          relationsWaiting.clear();
          yield* Effect.forEach(relationsAsked, (taskId) => relationsOpened(taskId, true), {
            discard: true,
          });

          if (inboxWaiting) yield* FiberHandle.run(inboxReads, readInboxTasks);

          publish();

          // Note that a person's page held before the list stood read nothing, so it is read now.
          if (!stoodBefore) yield* personPages.wake(() => true);
          yield* resendQueued;
        }),
      failed: (cause) => {
        if (view.listStatus === TASKS_READ.FAILED && sameFailureFacts(view.listFailure, cause)) {
          return;
        }

        const { listFailure: _earlier, ...held } = view;
        view = {
          ...held,
          listStatus: TASKS_READ.FAILED,
          ...(cause === undefined ? undefined : { listFailure: cause }),
        };
        publish();
      },
      behind: () => write({ live: HOST_LIVE.CATCHING_UP }),
      onTxWait: (wait) => {
        listWait = wait;
      },
    });
  });

  const resealList = Effect.gen(function* () {
    if (!gate() || Option.isNone(yield* FiberHandle.get(listFollow))) return;
    resyncedAt = yield* Clock.currentTimeMillis;
    yield* FiberHandle.run(listFollow, followList);
  });

  const sidebarFollow = yield* FiberHandle.make<void>();
  let sidebarTxWait: TxWait | undefined;

  const openSidebar = Effect.gen(function* () {
    const scope = yield* Scope.make();

    const collections = yield* Scope.provide(scope)(
      sidebarCollections({
        pool: dependencies.pool,
        draw: write,
        ownerId: dependencies.accountId,
        txWait: () => sidebarTxWait,
      }),
    );

    return { scope, collections };
  });

  let sidebar = yield* openSidebar;
  yield* Effect.addFinalizer(() => Scope.close(sidebar.scope, Exit.void));
  let sidebarAnswered = false;

  const sidebarWritten = sidebarWrites({
    gate,
    pinRepository: (repository, pinned, key) =>
      serial(served(client.pinRepository(repository, pinned, key))),
    writeSection: (each, key) => serial(served(client.writeTaskSection(each, key))),
    collections: () => sidebar.collections,
  });

  const followSidebar = Effect.gen(function* () {
    const userId = dependencies.accountId();

    const seal = (poll: boolean, after?: string) =>
      userId === undefined
        ? Effect.succeed(LIVE_SIGNED_OUT)
        : served(client.liveRead(SIDEBAR_READ, { userId }, poll ? { after } : undefined));

    const attempt = Effect.gen(function* () {
      const sealed = yield* seal(false);

      if ("failure" in sealed) return yield* Effect.fail(sealed.failure);
      yield* followSidebarRows(
        {
          poll: (after) => seal(true, after),
          onTxWait: (wait) => {
            sidebarTxWait = wait;
          },
        },
        sealed,
        (rows) =>
          Effect.andThen(
            sidebar.collections.answer(rows),
            Effect.sync(() => {
              sidebarAnswered = true;
            }),
          ),
      ).pipe(Effect.ignore);

      return yield* Effect.fail(TASK_CALL_FAILURE.UNANSWERED);
    });

    const followed = attempt.pipe(
      Effect.retry({
        schedule: FOLLOW_BACKOFF,
        while: (why) => why !== LIVE_SIGNED_OUT.failure && gate(),
      }),
      Effect.ignore,
    );

    yield* FiberHandle.run(sidebarFollow, followed, { onlyIfMissing: true });
  });

  const standOnLocal = Effect.gen(function* () {
    if (view.listStatus !== TASKS_READ.READY) {
      const { listKept: _earlier, ...held } = view;
      view = held;
      yield* Scope.close(taskList.scope, Exit.void);
      taskList = yield* openTaskList;
      const stored = taskList.collections.stored();
      listAt = stored?.kept?.at;

      if (stored !== undefined) {
        const { kept } = stored;
        const { collections, scope } = taskList;

        // Note that with Instant surfaces the list says at once that it stands on kept rows, so no surface draws a reading line or a skeleton while they are drawn.
        if (instantSurfaces()) write({ listKept: true });

        yield* Effect.forkIn(
          Effect.andThen(
            collections.keptDrawn,
            Effect.suspend(() => {
              if (view.listStatus === TASKS_READ.READY) return Effect.void;
              const { listKept: _drawn, ...held } = view;
              view = held;
              write({
                listStatus: TASKS_READ.READY,
                ...(kept?.taskWorkspaces === undefined
                  ? undefined
                  : { taskWorkspaces: kept.taskWorkspaces }),
              });

              // Note that a person's page held before the list stood read nothing, so it is read now.
              return personPages.wake(() => true);
            }).pipe(Effect.andThen(dependencies.keptListDrawn ?? Effect.void)),
          ),
          scope,
        );
      }
    }

    if (!sidebarAnswered) {
      yield* Scope.close(sidebar.scope, Exit.void);
      sidebar = yield* openSidebar;
    }
  });

  const followAccount = Effect.gen(function* () {
    if (view.listStatus === TASKS_READ.IDLE) write({ listStatus: TASKS_READ.READING });
    yield* FiberHandle.run(listFollow, followList, { onlyIfMissing: true });
    yield* followSidebar;
  });

  function asListed(task: Task): Task {
    const listed = view.tasks.find((row) => row.id === task.id);

    if (listed === undefined) return task;
    const { agents: _agents, ...row } = listed;
    const { updatedAt, description, agentEdits, lastEdit, sectionEdits, blockedBy, blocks } = task;

    return {
      ...row,
      updatedAt,
      description,
      ...(agentEdits === undefined ? undefined : { agentEdits }),
      ...(lastEdit === undefined ? undefined : { lastEdit }),
      ...(sectionEdits === undefined ? undefined : { sectionEdits }),
      ...(row.blockedBy === undefined && blockedBy !== undefined ? { blockedBy } : undefined),
      ...(row.blocks === undefined && blocks !== undefined ? { blocks } : undefined),
    };
  }

  function planFieldsOf(task: Task): Partial<PlanRow> {
    return {
      workspaceId: task.workspaceId,
      name: task.name,
      repository: task.repository,
      updatedAt: task.updatedAt,
      ...(task.status === undefined ? undefined : { status: task.status }),
      ...(task.priority === undefined ? undefined : { priority: task.priority }),
      ...(task.number === undefined ? undefined : { number: task.number }),
      assigneeId: task.assignee?.userId ?? null,
      assigneeName: task.assignee?.name ?? null,
      ...managerFieldsOf(task),
      parentTaskId: task.parentTaskId ?? null,
      pinnedAt: task.pinnedAt ?? null,
      pinPosition: task.pinPosition ?? null,
      ...readMarkOf(task),
      completedAt: task.completedAt ?? null,
    };
  }

  function planRowOf(task: Task): PlanRow | undefined {
    const { ownerId, status, priority, number, origin } = task;

    if (ownerId === undefined || status === undefined || priority === undefined) return undefined;

    if (number === undefined) return undefined;

    return {
      id: task.id,
      workspaceId: task.workspaceId,
      name: task.name,
      repository: task.repository,
      ownerId,
      ownerName: task.createdBy?.name ?? null,
      assigneeId: task.assignee?.userId ?? null,
      assigneeName: task.assignee?.name ?? null,
      ...managerFieldsOf(task),
      pinnedAt: task.pinnedAt ?? null,
      pinPosition: task.pinPosition ?? null,
      ...readMarkOf(task),
      completedAt: task.completedAt ?? null,
      createdAt: task.createdAt,
      updatedAt: task.updatedAt,
      status,
      priority,
      number,
      ...(origin === undefined
        ? undefined
        : { creatorActor: origin.actor, creatorAgentId: origin.agentId ?? null }),
      parentTaskId: task.parentTaskId ?? null,
      ...(task.mode === undefined ? undefined : { mode: task.mode }),
      ...((task.blockedBy ?? []).some(blocksNow) ? { blocked: true } : undefined),
      ...(task.blockedBy === undefined ? undefined : { blockedBy: task.blockedBy }),
      ...(task.blocks === undefined ? undefined : { blocks: task.blocks }),
    };
  }

  /**
   * The fields of a row whose task moves to another workspace, as the service
   * writes them: under no Manager, since a Manager stands in its own
   * workspace, and waiting on nothing and holding nothing up, since its
   * blocks stay behind. Note that its assignee is drawn as it stands, since
   * the host does not hold who is a member where it lands, and the service's
   * answer draws whether it kept them.
   */
  function movedOut(row: PlanRow): Partial<PlanRow> {
    return {
      ...(row.managerAgentId === undefined || row.managerAgentId === null
        ? undefined
        : { managerAgentId: null, managerName: null, managerFace: null }),
      ...(row.blockedBy === undefined ? undefined : { blockedBy: [] }),
      ...(row.blocks === undefined ? undefined : { blocks: [] }),
      ...(row.blocked === true ? { blocked: false } : undefined),
    };
  }

  /** The fields of a row once `gone`, a task it waits on or holds up, leaves its workspace and every block with it. */
  function blocksLeft(row: PlanRow, gone: string): Partial<PlanRow> {
    const blockedBy = row.blockedBy?.includes(gone)
      ? row.blockedBy.filter((id) => id !== gone)
      : undefined;

    const blocks = row.blocks?.includes(gone) ? row.blocks.filter((id) => id !== gone) : undefined;
    const unblocked = blockedBy !== undefined && row.blocked === true && !blockedBy.some(blocksNow);

    return {
      ...(blockedBy === undefined ? undefined : { blockedBy }),
      ...(blocks === undefined ? undefined : { blocks }),
      ...(unblocked ? { blocked: false } : undefined),
    };
  }

  function blocksNow(taskId: string): boolean {
    return blocksWork(view.tasks.find((row) => row.id === taskId));
  }

  function listedName(userId: string): string | undefined {
    for (const row of view.tasks) {
      if (row.createdBy?.userId === userId) return row.createdBy.name;

      if (row.assignee?.userId === userId) return row.assignee.name;
    }

    return undefined;
  }

  function listedManager(agentId: string | null): Pick<Task, "manager"> {
    const manager = view.tasks.find((row) => row.manager?.agentId === agentId)?.manager;

    return manager === undefined ? {} : { manager };
  }

  function startedRow(request: StartRequest): PlanRow | undefined {
    const ownerId = dependencies.accountId();
    const { workspaceId } = request;

    if (workspaceId === undefined || ownerId === undefined) return undefined;
    const relations = startRelationsOf(request);

    const related = (kind: TaskCreateRelationKind) =>
      relations.flatMap((each) => (each.kind === kind ? [each.taskId] : []));

    const listedTask = (taskId: string | undefined) =>
      taskId === undefined ? undefined : view.tasks.find((row) => row.id === taskId);

    const parentTaskId =
      request.parentTaskId ?? related(TASK_CREATE_RELATION_KIND.SUB_TASK_OF).at(0);

    const parent = listedTask(parentTaskId);

    const defaults = taskStartDefaults(request, {
      parent:
        parent === undefined
          ? undefined
          : {
              repository: parent.repository,
              assigneeId: parent.assignee?.userId ?? null,
              managerAgentId: parent.manager?.agentId ?? null,
            },
      child: listedTask(related(TASK_CREATE_RELATION_KIND.PARENT_OF).at(0)),
    });

    const { status, assigneeId } = defaults;
    const managerAgentId = defaults.managerAgentId ?? defaults.inheritedManagerAgentId;
    const now = kernel.now();

    return {
      id: request.id,
      workspaceId,
      name: defaults.name,
      repository: defaults.repository,
      ownerId,
      ownerName: listedName(ownerId) ?? null,
      assigneeId,
      assigneeName: assigneeId === null ? null : (listedName(assigneeId) ?? ""),
      ...managerFieldsOf(listedManager(managerAgentId)),
      pinnedAt: null,
      pinPosition: null,
      completedAt: isTaskSettled(status) ? now : null,
      createdAt: now,
      updatedAt: now,
      status,
      priority: defaults.priority,
      parentTaskId: parentTaskId ?? null,
      ...(request.mode === undefined ? undefined : { mode: request.mode }),
      ...(related(TASK_CREATE_RELATION_KIND.BLOCKED_BY).some(blocksNow)
        ? { blocked: true }
        : undefined),
      blockedBy: related(TASK_CREATE_RELATION_KIND.BLOCKED_BY),
      blocks: related(TASK_CREATE_RELATION_KIND.BLOCKS),
    };
  }

  function startOpened(taskId: string): Effect.Effect<StartOpened> {
    return Effect.gen(function* () {
      screenAsks += 1;
      const opened = { asked: screenAsks, before: view.activeTaskId };
      const listed = view.tasks.find((row) => row.id === taskId);

      if (listed === undefined) return { ...opened, drawn: false };
      const { agents: _agents, ...row } = listed;
      yield* documents.started({ ...row, description: EMPTY_DESCRIPTION });
      write({ activeTaskId: taskId });

      return { ...opened, drawn: true };
    });
  }

  function startedBack(opened: StartOpened, taskId: string): Effect.Effect<void> {
    return Effect.suspend(() => {
      if (screenAsks === opened.asked && view.activeTaskId === taskId) {
        const { activeTaskId: _started, ...rest } = view;
        view = opened.before === undefined ? rest : { ...rest, activeTaskId: opened.before };
        publish();
      }

      return opened.drawn ? documents.unfollow(taskId) : Effect.void;
    });
  }

  function startedAs(opened: StartOpened, task: Task): Effect.Effect<void> {
    return Effect.gen(function* () {
      if (screenAsks !== opened.asked && view.activeTaskId !== task.id) return;
      yield* documents.started(task);

      if (opened.drawn) yield* documents.retry(task.id);
      write({ activeTaskId: task.id });
    });
  }

  function heldOverList(
    taskId: string,
    fields: Partial<PlanRow> | typeof ROW_GONE,
    txid: string | undefined,
  ): Effect.Effect<void> {
    return planWrite(taskId, () => fields, Effect.succeed({ answer: undefined, txid, fields }));
  }

  function takeAnswered(task: Task): TakeAnsweredResult {
    documentTook(task.id, task, (held) => ({ ...withoutAssignee(held), ...task }));

    return { taskId: task.id, fields: planFieldsOf(task) };
  }

  function documentTook(taskId: string, answered: Task, lay: (held: Task) => Task): void {
    documents.written(taskId, (held) => (held === undefined ? answered : lay(held)));
  }

  function marksOf(task: Pick<Task, "pinnedAt" | "pinPosition">): TaskMarkStamps {
    return {
      ...(task.pinnedAt === undefined ? undefined : { pinnedAt: task.pinnedAt }),
      ...(task.pinPosition === undefined ? undefined : { pinPosition: task.pinPosition }),
    };
  }

  function withMarksOf(task: Task, marked: Pick<Task, "pinnedAt" | "pinPosition">): Task {
    const { pinnedAt: _pinned, pinPosition: _position, ...kept } = task;

    return { ...kept, ...marksOf(marked) };
  }

  function takeMarks(task: Task): void {
    documents.written(task.id, (held) =>
      held === undefined ? undefined : withMarksOf(held, task),
    );
  }

  const renamed: WriteDeclaration<PlanRow, FieldChange<PlanRow>, TasksRenameParams, boolean> = {
    kind: listKinds.plan,
    keys: ({ taskId }) => [taskId],
    change:
      ({ name }) =>
      () => ({ name }),
    send: ({ taskId, name }, { key }) =>
      gate()
        ? serial(
            Effect.gen(function* () {
              const renamedAs = yield* served(client.rename(taskId, { name }, key));

              if (!renamedAs.ok) {
                return untaken(renamedAs.failure, {
                  kept: true,
                  refused: false,
                });
              }

              const written = renamedAs.answer;
              const answered = written.task;
              documentTook(taskId, answered, (held) => ({
                ...held,
                name: answered.name,
                description: answered.description,
              }));

              return {
                answer: true,
                txid: written.txid,
                taken: () => planFieldsOf(answered),
              };
            }),
          )
        : Effect.succeed({ refused: false }),
    queue: {
      name: TASK_QUEUED_WRITE.RENAME,
      input: tasksRenameParamsSchema,
      queued: () => true,
    },
  };

  const stood: WriteDeclaration<PlanRow, FieldChange<PlanRow>, TasksSetStandingParams, boolean> = {
    kind: listKinds.plan,
    keys: ({ taskId }) => [taskId],
    change:
      ({ assigneeName, manager, ...standing }) =>
      (row) => {
        const mover = dependencies.member();

        // Note that with no member signed in no mover is drawn assigned, and the service's answer draws who it assigned.
        const assigneeId =
          mover === undefined
            ? standing.assigneeId
            : assigneeAfterChange(standing, row, { moverId: mover.userId });

        return {
          ...(standing.status === undefined || standing.status === row.status
            ? undefined
            : taskStatusColumns(standing.status, kernel.now())),
          ...(standing.priority === undefined ? undefined : { priority: standing.priority }),
          ...(assigneeId === undefined
            ? undefined
            : {
                assigneeId,
                assigneeName:
                  assigneeId === null
                    ? null
                    : assigneeId === standing.assigneeId
                      ? (assigneeName ?? "")
                      : (mover?.name ?? ""),
              }),
          ...(standing.managerAgentId === undefined
            ? undefined
            : {
                managerAgentId: standing.managerAgentId,
                managerName: standing.managerAgentId === null ? null : (manager?.name ?? null),
                managerFace: standing.managerAgentId === null ? null : (manager?.face ?? null),
              }),
        };
      },
    send: ({ taskId, assigneeName: _named, manager: _manager, ...standing }, { key }) =>
      gate()
        ? serial(
            Effect.gen(function* () {
              const stoodAs = yield* served(client.setStanding(taskId, standing, key));

              if (!stoodAs.ok) {
                return untaken(stoodAs.failure, {
                  kept: true,
                  refused: false,
                });
              }

              const answered = stoodAs.answer;
              const { task } = answered;
              documentTook(taskId, task, (held) => ({ ...withoutAssignee(held), ...task }));

              return {
                answer: true,
                txid: answered.txid,
                taken: () => planFieldsOf(task),
              };
            }),
          )
        : Effect.succeed({ refused: false }),
    queue: {
      name: TASK_QUEUED_WRITE.SET_STANDING,
      input: tasksSetStandingParamsSchema,
      queued: () => true,
    },
  };

  const pinned: WriteDeclaration<PlanRow, FieldChange<PlanRow>, TasksPinParams, boolean> = {
    kind: listKinds.plan,
    keys: ({ taskId }) => [taskId],
    change:
      ({ pinned: pin, position }) =>
      (row) =>
        pinStampsAfter(row, { pinned: pin, position }, kernel.now()),
    send: ({ taskId, pinned: pin, position }, { key }) =>
      gate()
        ? serial(
            Effect.gen(function* () {
              const markedAs = yield* served(
                client.mark(
                  taskId,
                  position === undefined ? { pinned: pin } : { pinned: pin, pinPosition: position },
                  key,
                ),
              );

              if (!markedAs.ok) {
                return untaken(markedAs.failure, {
                  kept: true,
                  refused: false,
                });
              }

              const marked = markedAs.answer;
              takeMarks(marked.task);

              return {
                answer: true,
                txid: marked.txid,
                taken: () => planFieldsOf(marked.task),
              };
            }),
          )
        : Effect.succeed({ refused: false }),
    queue: {
      name: TASK_QUEUED_WRITE.PIN,
      input: tasksPinParamsSchema,
      queued: () => true,
    },
  };

  const markedRead: WriteDeclaration<
    PlanRow,
    FieldChange<PlanRow>,
    TasksMarkReadParams,
    boolean
  > = {
    kind: listKinds.plan,
    keys: ({ taskId }) => [taskId],
    change:
      ({ readMark }) =>
      (row) =>
        markedAs(readMark, row, kernel.now()),
    send: ({ taskId, readMark }, { key }) =>
      gate()
        ? serial(
            Effect.gen(function* () {
              const answered = yield* served(client.mark(taskId, { readMark }, key));

              if (!answered.ok) {
                return untaken(answered.failure, {
                  kept: true,
                  refused: false,
                });
              }

              const marked = answered.answer;

              return {
                answer: true,
                txid: marked.txid,
                taken: () => readMarkOf(marked.task),
              };
            }),
          )
        : Effect.succeed({ refused: false }),
    queue: {
      name: TASK_QUEUED_WRITE.MARK_READ,
      input: tasksMarkReadParamsSchema,
      queued: () => true,
    },
  };

  const started: WriteDeclaration<PlanRow, FieldChange<PlanRow>, Start, TasksStartAnswer> = {
    kind: listKinds.plan,
    keys: ({ request, row }) => (row === undefined ? [] : [request.id]),
    change: ({ row }) => (row === undefined ? () => ({}) : { made: row }),
    send: (start, { key, waited }) =>
      gate()
        ? Effect.gen(function* () {
            const { id } = start.request;

            const opened = start.quiet
              ? undefined
              : waited
                ? OPENED_EARLIER
                : yield* startOpened(id);

            return yield* serial(
              Effect.gen(function* () {
                const created = yield* served(
                  client.create(start.request, start.request.agent === undefined ? key : undefined),
                );

                if (!created.ok) {
                  const { failure, localAgentRefusal, cause } = created;
                  const went = created.untaken ?? WRITE_UNTAKEN.REFUSED;

                  const waits =
                    went === WRITE_UNTAKEN.UNANSWERED && key !== undefined && startMayWait(start);

                  if (went === WRITE_UNTAKEN.ALREADY_WRITTEN) {
                    if (opened?.drawn === true && view.activeTaskId === id) {
                      yield* documents.retry(id);
                    }
                  } else if (opened !== undefined && !waits) yield* startedBack(opened, id);

                  return untaken<FieldChange<PlanRow>, TasksStartAnswer>(went, {
                    kept: { taskId: id },
                    refused: {
                      failure,
                      ...(localAgentRefusal === undefined ? undefined : { localAgentRefusal }),
                      ...(cause === undefined ? undefined : { cause }),
                    },
                  });
                }

                const { task, agent, txid } = created.answer;

                if (opened !== undefined) yield* startedAs(opened, task);
                const row = planRowOf(task);

                return {
                  answer: {
                    taskId: task.id,
                    ...(agent === undefined ? undefined : { agentStart: agent }),
                  },
                  txid,
                  ...(row === undefined ? undefined : { taken: { made: row } }),
                };
              }),
            );
          })
        : Effect.succeed({
            refused: { failure: TASK_CALL_FAILURE.UNANSWERED },
          }),
    queue: {
      name: TASK_QUEUED_WRITE.START,
      input: startKeptSchema,
      queued: ({ request }) => ({ taskId: request.id }),
      holds: ({ request }) => request.agent !== undefined,
    },
  };

  const deleted: WriteDeclaration<
    PlanRow,
    FieldChange<PlanRow>,
    { readonly taskId: string },
    boolean
  > = {
    kind: listKinds.plan,
    keys: ({ taskId }) => [taskId],
    change: () => () => ROW_GONE,
    send: ({ taskId }) =>
      gate()
        ? serial(
            Effect.gen(function* () {
              const written = yield* served(client.delete(taskId));

              if (written === undefined) return { refused: false };
              yield* kept.forget(keptOfTask(taskId));

              if (keptVersions !== undefined) yield* keptVersions.forget(taskId);
              yield* documents.gone(taskId);

              if (view.activeTaskId === taskId) closeActive();

              return { answer: true, txid: written.txid };
            }),
          )
        : Effect.succeed({ refused: false }),
  };

  const taskChanged = <Input extends { readonly taskId: string }, Failure, Answer>(declared: {
    readonly keys: (input: Input) => readonly string[];
    readonly drawn: (input: Input) => (row: PlanRow) => Partial<PlanRow> | typeof ROW_GONE;
    readonly call: (
      input: Input,
    ) => Effect.Effect<TaskCallResult<TaskWritten, Failure>, never, HttpClient.HttpClient>;
    readonly answered: (task: Task) => Answer;
    readonly refused: (failure: Failure | typeof TASK_CALL_FAILURE.UNANSWERED) => Answer;
  }): WriteDeclaration<PlanRow, FieldChange<PlanRow>, Input, Answer> => ({
    kind: listKinds.plan,
    keys: declared.keys,
    change: declared.drawn,
    send: (input) =>
      gate()
        ? serial(
            Effect.map(served(declared.call(input)), (changed) => {
              if (!changed.ok) return { refused: declared.refused(changed.failure) };
              const { task, txid } = changed.answer;
              const { fields } = takeAnswered(task);
              const drawn = declared.drawn(input);

              return {
                answer: declared.answered(task),
                txid,
                taken: (row: PlanRow) => {
                  const own = drawn(row);

                  return own === ROW_GONE || row.id !== task.id ? own : { ...own, ...fields };
                },
              };
            }),
          )
        : Effect.succeed({ refused: declared.refused(TASK_CALL_FAILURE.UNANSWERED) }),
  });

  const repositorySet = taskChanged({
    keys: ({ taskId }: TasksSetRepositoryParams) => [taskId],
    drawn:
      ({ repository }) =>
      () => ({ repository }),
    call: ({ taskId, repository }) => client.setRepository(taskId, repository),
    answered: (task): TasksSetRepositoryAnswer => ({ repository: task.repository }),
    refused: (failure): TasksSetRepositoryAnswer => ({ failure }),
  });

  // Note that a move reads where the task stood as it was asked (`from`), since a task moved to its own workspace moves nothing, and its blocks stay.
  const moved = taskChanged({
    keys: ({ taskId, workspaceId, from }: TasksMoveParams & MoveRead) => {
      const listed = view.tasks.find((row) => row.id === taskId);

      if (from === workspaceId) return [taskId];

      return [taskId, ...(listed?.blockedBy ?? []), ...(listed?.blocks ?? [])];
    },
    drawn:
      ({ taskId, workspaceId, member, from }) =>
      (row) => {
        if (row.id !== taskId) return from === workspaceId ? {} : blocksLeft(row, taskId);

        if (!member) return ROW_GONE;

        return row.workspaceId === workspaceId ? {} : { workspaceId, ...movedOut(row) };
      },
    call: ({ taskId, workspaceId }) => client.move(taskId, workspaceId),
    answered: (task): TasksMoveAnswer => ({ workspaceId: task.workspaceId }),
    refused: (failure): TasksMoveAnswer => ({ failure }),
  });

  const blockChanged = taskChanged({
    keys: ({ taskId, block }: TasksBlockParams & { readonly reach: RelationReach }) => [
      taskId,
      block.taskId,
    ],
    drawn: ({ taskId, block, reach }) =>
      relationDrawn({
        taskId,
        otherId: block.taskId,
        sides: [{ kind: block.relation, added: block.change === TASK_BLOCK_CHANGE.ADD }],
        reach,
      }),
    call: ({ taskId, block }) => client.block(taskId, block),
    answered: (task): TasksBlockAnswer => ({
      blockedBy: task.blockedBy ?? [],
      blocks: task.blocks ?? [],
    }),
    refused: (failure): TasksBlockAnswer => ({ failure }),
  });

  const parentSet = taskChanged({
    keys: ({ taskId, parentTaskId }: TasksSetParentParams) =>
      parentTaskId === null ? [taskId] : [taskId, parentTaskId],
    drawn:
      ({ taskId, parentTaskId }) =>
      (row) =>
        row.id === taskId ? { parentTaskId } : {},
    call: ({ taskId, parentTaskId }) => client.setParent(taskId, { parentTaskId }),
    answered: (task): TasksSetParentAnswer => ({ parentTaskId: task.parentTaskId ?? null }),
    refused: (failure): TasksSetParentAnswer => ({ failure }),
  });

  const relationChanged = taskChanged({
    keys: ({ taskId, relation }: TasksChangeRelationParams & { readonly reach: RelationReach }) => [
      taskId,
      relation.taskId,
    ],
    drawn: ({ taskId, relation, reach }) =>
      relationDrawn({
        taskId,
        otherId: relation.taskId,
        sides: [
          { kind: relation.from, added: false },
          { kind: relation.to, added: true },
        ],
        reach,
      }),
    call: ({ taskId, relation }) => client.changeRelation(taskId, relation),
    answered: (task): TasksChangeRelationAnswer => ({
      blockedBy: task.blockedBy ?? [],
      blocks: task.blocks ?? [],
      parentTaskId: task.parentTaskId ?? null,
    }),
    refused: (failure): TasksChangeRelationAnswer => ({ failure }),
  });

  const followersChanged = <Input extends { readonly taskId: string }>(declared: {
    readonly drawn: (input: Input) => (followers: readonly RowFollower[]) => readonly RowFollower[];
    readonly call: (
      input: Input,
    ) => Effect.Effect<
      TaskCallResult<FollowersWritten, FollowerCallFailure>,
      never,
      HttpClient.HttpClient
    >;
  }): WriteDeclaration<PlanRow, FieldChange<PlanRow>, Input, TasksFollowersAnswer> => ({
    kind: listKinds.plan,
    keys: (input) => [input.taskId],
    change: (input) => (row) => {
      const followers = rowFollowersOf(row);

      return row.id !== input.taskId || followers === undefined
        ? {}
        : rowFollowerFields(declared.drawn(input)(followers));
    },
    send: (input) =>
      gate()
        ? serial(
            Effect.map(served(declared.call(input)), (changed) => {
              if (!changed.ok) return { refused: { failure: changed.failure } };
              const { followers, txid } = changed.answer;

              return {
                answer: { followers },
                txid,
                taken: (row: PlanRow) =>
                  row.id === input.taskId ? rowFollowerFields(followers) : {},
              };
            }),
          )
        : Effect.succeed({ refused: { failure: FOLLOWER_CALL_FAILURE.UNANSWERED } }),
  });

  const followed = followersChanged({
    drawn:
      ({ readerId }: TasksFollowParams & ReaderStamp) =>
      (followers) =>
        readerId === undefined || followers.some((each) => each.userId === readerId)
          ? followers
          : [...followers, { userId: readerId, machines: false }],
    call: ({ taskId }) => client.follow(taskId),
  });

  const unfollowed = followersChanged({
    drawn:
      ({ readerId }: TasksFollowParams & ReaderStamp) =>
      (followers) =>
        followers.filter((each) => each.userId !== readerId),
    call: ({ taskId }) => client.unfollow(taskId),
  });

  const machinesSet = followersChanged({
    drawn:
      ({ readerId, machines }: TasksSetFollowerMachinesParams & ReaderStamp) =>
      (followers) =>
        followers.map((each) => (each.userId === readerId ? { ...each, machines } : each)),
    call: ({ taskId, machines }) => client.setFollowerMachines(taskId, machines),
  });

  const followerAdded = followersChanged({
    drawn:
      ({ userId }: TasksAddFollowerParams) =>
      (followers) =>
        followers.some((each) => each.userId === userId)
          ? followers
          : [...followers, { userId, machines: false }],
    call: ({ taskId, userId }) => client.addFollower(taskId, userId),
  });

  const followerRemoved = followersChanged({
    drawn:
      ({ userId }: TasksRemoveFollowerParams) =>
      (followers) =>
        followers.filter((each) => each.userId !== userId),
    call: ({ taskId, userId }) => client.removeFollower(taskId, userId),
  });

  const stampReader = <Read>(read: Read) =>
    Effect.sync(() => ({ ...read, readerId: dependencies.accountId() }));

  function relationReachOf(taskId: string, otherId: string): RelationReach {
    const openId = view.activeTaskId;

    const blockedBy =
      openId === taskId || openId === otherId ? documents.heldTask(openId)?.blockedBy : undefined;

    const opened =
      openId === undefined || blockedBy === undefined ? undefined : { taskId: openId, blockedBy };

    return {
      blocking: [taskId, otherId, ...(blockedBy ?? [])].filter(blocksNow),
      ...(opened === undefined ? undefined : { opened }),
    };
  }

  // Note that pages are kept across a launch only for a task whose workspace has Instant surfaces on, so with it off a page is read as it always was.
  const pagesKept =
    dependencies.keptPageVersions === undefined
      ? undefined
      : pageVersionsKept(dependencies.keptPageVersions, instantForTask);

  /** A revision as the history followed now names it: none where the service has not answered the history this session, or where its task's name is not held. */
  const revisionStanding = ({ taskId, seq }: { readonly taskId: string; readonly seq: number }) => {
    if (!historiesAnswered.has(taskId)) return undefined;
    const revisions = heldHistories.rowsOf(taskId)?.revisions ?? [];
    const line = revisions.find((each) => each.seq === seq);
    const name = view.tasks.find((task) => task.id === taskId)?.name;
    const edited = documents.heldTask(taskId)?.lastEdit?.at;

    if (line === undefined || name === undefined) return undefined;

    // Note that a history behind the description's own last save may name its newest revision as it stood before a save that rewrote it, so that one is read from the service until the history catches up.
    if (line === revisions[0] && edited !== undefined && line.lastEdit.at < edited)
      return undefined;

    return { seq, at: line.lastEdit.at, name };
  };

  const pageRead = (read: TasksPageParams): Effect.Effect<TasksPageAnswer> =>
    Effect.gen(function* () {
      if (!kernel.runMode.sendsNetwork) return fixturePage(read);

      if (!gate()) return { failure: TASK_CALL_FAILURE.UNANSWERED };
      const { pageId, version } = read;

      const place: PagePlace =
        "taskId" in read ? { taskId: read.taskId } : { managerId: read.managerId };

      const owner = pageOwnerOf(place);

      const asked = Effect.map(
        served(client.readPageVersion(place, pageId, version)),
        (page): TasksPageAnswer =>
          page === undefined ? { failure: TASK_CALL_FAILURE.UNANSWERED } : { page },
      );

      return yield* kept.answer(
        new PageVersionKey({ ownerKind: owner.kind, ownerId: owner.id, pageId, version }),
        dependencies.accountId,
        // Note that only a task's page is kept on disk, since what keeps it is its task's workspace.
        pagesKept === undefined || !("taskId" in read)
          ? asked
          : pagesKept.read(read, version, asked),
        (page) => ("page" in page ? page : undefined),
      );
    });

  const newestPageRead = (read: {
    readonly taskId: string;
    readonly pageId: string;
  }): Effect.Effect<TasksPageAnswer> =>
    Effect.gen(function* () {
      if (!kernel.runMode.sendsNetwork) return fixtureNewestPage(read.pageId);

      if (!gate()) return { failure: TASK_CALL_FAILURE.UNANSWERED };

      const asked = Effect.map(
        served(client.readNewestPage({ taskId: read.taskId }, read.pageId)),
        (page): TasksPageAnswer =>
          page === undefined ? { failure: TASK_CALL_FAILURE.UNANSWERED } : { page },
      );

      return yield* pagesKept === undefined ? asked : pagesKept.read(read, undefined, asked);
    });

  // Note that a kept-only read never asks the service, so where nothing is kept, or its workspace keeps no pages, it answers unanswered and the live read beside it draws the page.
  const keptPageRead = (read: {
    readonly taskId: string;
    readonly pageId: string;
  }): Effect.Effect<TasksPageAnswer> =>
    Effect.gen(function* () {
      if (!kernel.runMode.sendsNetwork || pagesKept === undefined || !gate()) {
        return { failure: TASK_CALL_FAILURE.UNANSWERED };
      }

      return (yield* pagesKept.standing(read)) ?? { failure: TASK_CALL_FAILURE.UNANSWERED };
    });

  const taskActs: Omit<HostActTable<typeof TASKS_ACTS>, WorkspacesTasksAct> = {
    TASKS_REFRESH: () =>
      Effect.gen(function* () {
        if (!gate()) return;
        yield* followAccount;
        yield* Effect.flatMap(late.value, (links) => links.workspacesRefreshed);
      }),
    TASKS_OFFLINE_REFUSED_CLEAR: () => Effect.sync(() => dependencies.offlineRefused.clear()),
    TASKS_SELECT: ({ taskId }) =>
      Effect.gen(function* () {
        if (!gate()) return false;
        screenAsks += 1;
        write({ activeTaskId: taskId });
        yield* openedOutside(taskId);

        return true;
      }),
    TASKS_CLOSE: () =>
      Effect.gen(function* () {
        screenAsks += 1;
        yield* serial(Effect.sync(closeActive));
      }),
    TASKS_TREE: (asked) =>
      Effect.gen(function* () {
        if (!gate()) return { failure: TASK_CALL_FAILURE.UNANSWERED };

        const folder = {
          path: asked.path,
          ...(asked.recursive === undefined ? undefined : { recursive: asked.recursive }),
        };

        const answer = yield* served(
          "taskId" in asked
            ? client.readTree(asked.taskId, folder)
            : client.readRepositoryTree(asked, folder),
        );

        return answer ?? { failure: TASK_CALL_FAILURE.UNANSWERED };
      }),
    TASKS_LINK_PREVIEW: ({ url }) =>
      gate() ? served(client.linkPreview(url)) : Effect.succeed(LINK_PREVIEW_UNANSWERED),
    TASKS_SKILLS: (asked) =>
      Effect.gen(function* () {
        if (!gate()) return { failure: TASK_CALL_FAILURE.UNANSWERED };

        const listed =
          "taskId" in asked ? view.tasks.find((each) => each.id === asked.taskId) : undefined;

        const key: SkillsKey =
          "taskId" in asked
            ? new PlanSkillsKey({
                taskId: asked.taskId,
                workspaceId: listed?.workspaceId,
                repository: listed?.repository ?? undefined,
              })
            : new RepositorySkillsKey({
                workspaceId: asked.workspaceId,
                repository: asked.repository,
              });

        const held = MutableHashMap.get(heldSkills, key);
        const read = yield* skillsRead(key);
        const answer = Option.isSome(held) ? held.value : yield* Fiber.join(read);

        return answer ?? { failure: TASK_CALL_FAILURE.UNANSWERED };
      }),
    TASKS_BROWSER_TAB_OPEN: (read) =>
      gate() ? served(client.openBrowserTab(read)) : Effect.succeed(BROWSER_TABS_UNANSWERED),
    TASKS_FIND: (read) =>
      Effect.gen(function* () {
        if (!gate()) return { failure: TASK_CALL_FAILURE.UNANSWERED };
        const found = yield* served(client.find(read.workspace, read.number));

        if (!found.ok) {
          return {
            failure:
              found.failure === TASK_CALL_FAILURE.NOT_FOUND
                ? TASK_CALL_FAILURE.NOT_FOUND
                : TASK_CALL_FAILURE.UNANSWERED,
          };
        }

        const taskId = found.answer;
        yield* openedOutside(taskId);

        return { taskId };
      }),
    TASKS_SEARCH: ({ query }) => searched(query),
    TASKS_RELATIONS_READ: ({ taskId }) => relationsOpened(taskId, false),
    TASKS_LOAD: ({ taskId }) => openedOutside(taskId),
    TASKS_SETTLED_PAGE: ({ workspaceId, before }) =>
      Effect.gen(function* () {
        const userId = dependencies.accountId();
        const { collections } = taskList;

        if (!gate() || userId === undefined || view.listStatus !== TASKS_READ.READY) {
          return { failure: TASK_CALL_FAILURE.UNANSWERED };
        }

        const read = (at: SettledPageCursor | undefined) =>
          settledPageRead(collections, userId, workspaceId, at);

        if (dependencies.instant?.(workspaceId) !== true) {
          const landed = yield* read(before);

          if (landed === undefined) return { failure: TASK_CALL_FAILURE.UNANSWERED };

          return landed.next === undefined ? {} : { next: landed.next };
        }

        // Note that behind Instant surfaces the pages read are kept and drawn at once on the next launch, read again before the list pages on past them (`settled-pages-kept.ts`), for as long as the list they were drawn into stands.
        if (settledFor !== collections) {
          settledKeep.clear();
          settledFor = collections;
        }

        const drawn = (draw: (now: TaskListCollections) => Effect.Effect<void>) =>
          Effect.suspend(() =>
            taskList.collections === collections ? draw(collections) : Effect.void,
          );

        const answer = yield* settledKeep.page(workspaceId, before, {
          read,
          drawKept: (rows) => drawn((now) => now.cold(rows, now.mark())),
          gone: (taskIds) => drawn((now) => now.coldGone(taskIds)),
        });

        if ("failed" in answer) return { failure: TASK_CALL_FAILURE.UNANSWERED };

        return answer;
      }),
    TASKS_PERSON_PAGE: ({ workspaceId, personId }) =>
      Effect.map(
        readPersonPage(workspaceId, personId),
        (read) => read ?? { failure: TASK_CALL_FAILURE.UNANSWERED },
      ),
    TASKS_REVISIONS: ({ taskId, before }) =>
      Effect.gen(function* () {
        if (!gate()) return { failure: TASK_CALL_FAILURE.UNANSWERED };
        const page = yield* served(client.readRevisions(taskId, before));

        if (page === undefined || before === undefined) {
          return page ?? { failure: TASK_CALL_FAILURE.UNANSWERED };
        }

        // Note that behind Instant surfaces an older page is laid as a page of the read, over the service's rows as well as those drawn, so the history keeps it across a launch.
        if (instantInTask(taskId)) {
          heldHistories.paged(taskId, (held) =>
            held === undefined ? undefined : withOlderPage(held, before, page),
          );

          return page;
        }

        const held = heldHistories.rowsOf(taskId);
        const laid = held === undefined ? undefined : withOlderPage(held, before, page);

        if (laid !== undefined) heldHistories.lay(taskId, laid);

        return page;
      }),
    TASKS_REVISION: (read) =>
      Effect.gen(function* () {
        if (!gate()) return { failure: TASK_CALL_FAILURE.UNANSWERED };
        const asked = served(client.readRevision(read.taskId, read.seq));

        const revision = yield* keptVersions === undefined
          ? asked
          : keptVersions.read(read.taskId, read.seq, () => revisionStanding(read), asked);

        return revision === undefined ? { failure: TASK_CALL_FAILURE.UNANSWERED } : { revision };
      }),
    TASKS_PAGE_SOURCE: (read) =>
      Effect.map(
        pageRead(read),
        (answer): TasksPageSourceAnswer =>
          "page" in answer ? { lines: pageSourceLines(answer.page.html) } : answer,
      ),
    TASKS_PAGE_HTML: ({ version, kept: keptOnly, ...read }) =>
      keptOnly === true
        ? keptPageRead(read)
        : version === undefined
          ? newestPageRead(read)
          : pageRead({ ...read, version }),
    TASKS_PICTURE_READ: (read) =>
      gate()
        ? kept.answer(
            new DescriptionPictureKey({ taskId: read.taskId, attachmentId: read.attachmentId }),
            dependencies.accountId,
            served(client.readPicture(read.taskId, read.attachmentId)),
            (answer) => ("base64" in answer ? answer : undefined),
          )
        : Effect.succeed({ failure: TASK_CALL_FAILURE.UNANSWERED }),
    TASKS_COMMENT_START: declaredWrite(dependencies.pool, commentWrites.started),
    TASKS_COMMENT_ACT: declaredWrite(dependencies.pool, commentWrites.acted),
    TASKS_PICTURE_KEEP: (read) =>
      gate()
        ? served(client.keepPicture(read.taskId, read.picture))
        : Effect.succeed({ failure: TASK_CALL_FAILURE.UNANSWERED }),
    TASKS_RESTORE: ({ taskId, seq }) =>
      Effect.gen(function* () {
        if (!gate()) return NOT_RESTORED;

        const restored = yield* serial(
          Effect.gen(function* () {
            const answer = yield* served(client.restore(taskId, seq));

            if (answer === undefined) return undefined;

            return { ...answer, held: takeAnswered(answer.task) };
          }),
        );

        if (restored === undefined) return NOT_RESTORED;
        const { held, txid } = restored;
        yield* Effect.all(
          [
            confirmWrite(historyTxWaits.get(taskId), txid),
            heldOverList(held.taskId, held.fields, txid),
          ],
          { concurrency: "unbounded" },
        );

        if (txid === undefined) return RESTORED;
        const [head, replaced] = heldHistories.rowsOf(taskId)?.revisions ?? [];

        return head?.restoredFrom?.seq === seq && replaced !== undefined
          ? { restored: true, replaced: replaced.seq }
          : RESTORED;
      }),
    TASKS_START: declaredWrite(dependencies.pool, started, {
      read: ({ quiet, ...asked }) =>
        Effect.sync((): Start => {
          const request = { ...asked, id: asked.id ?? kernel.createId() };

          return { request, quiet: quiet === true, row: gate() ? startedRow(request) : undefined };
        }),
    }),
    TASKS_DELETE: declaredWrite(dependencies.pool, deleted),
    TASKS_RENAME: declaredWrite(dependencies.pool, renamed),
    TASKS_SET_STANDING: declaredWrite(dependencies.pool, stood),
    TASKS_PIN: declaredWrite(dependencies.pool, pinned),
    TASKS_MARK_READ: declaredWrite(dependencies.pool, markedRead),
    TASKS_PIN_REPOSITORY: declaredWrite(dependencies.pool, sidebarWritten.pinned, {
      read: (read) => Effect.sync(() => ({ ...read, at: kernel.now() })),
    }),
    TASKS_WRITE_SECTION: declaredWrite(dependencies.pool, sidebarWritten.sectionsWritten, {
      read: (read) =>
        Effect.sync(() => ({ ...read, ownerId: dependencies.accountId(), at: kernel.now() })),
    }),
    TASKS_SET_REPOSITORY: declaredWrite(dependencies.pool, repositorySet),
    TASKS_MOVE: declaredWrite(dependencies.pool, moved, {
      read: (read) =>
        Effect.sync(() => ({
          ...read,
          from: view.tasks.find((row) => row.id === read.taskId)?.workspaceId,
          member:
            view.workspacesStatus !== TASKS_READ.READY ||
            view.workspaces.some((workspace) => workspace.id === read.workspaceId),
        })),
    }),
    TASKS_BLOCK: declaredWrite(dependencies.pool, blockChanged, {
      read: (read) =>
        Effect.sync(() => ({ ...read, reach: relationReachOf(read.taskId, read.block.taskId) })),
    }),
    TASKS_SET_PARENT: declaredWrite(dependencies.pool, parentSet),
    TASKS_FOLLOW: declaredWrite(dependencies.pool, followed, { read: stampReader }),
    TASKS_UNFOLLOW: declaredWrite(dependencies.pool, unfollowed, { read: stampReader }),
    TASKS_SET_FOLLOWER_MACHINES: declaredWrite(dependencies.pool, machinesSet, {
      read: stampReader,
    }),
    TASKS_ADD_FOLLOWER: declaredWrite(dependencies.pool, followerAdded),
    TASKS_REMOVE_FOLLOWER: declaredWrite(dependencies.pool, followerRemoved),
    TASKS_FOLLOWER_MACHINES: ({ taskId }) =>
      gate()
        ? served(client.followerMachines(taskId))
        : Effect.succeed({ failure: TASK_CALL_FAILURE.UNANSWERED }),
    TASKS_CHANGE_RELATION: declaredWrite(dependencies.pool, relationChanged, {
      read: (read) =>
        Effect.sync(() => ({
          ...read,
          reach: relationReachOf(read.taskId, read.relation.taskId),
        })),
    }),
    TASKS_EDIT: ({ taskId, edit }) =>
      Effect.gen(function* () {
        if (!gate()) return { failure: TASK_CALL_FAILURE.UNANSWERED };

        const edited = yield* serial(
          Effect.gen(function* () {
            const written = yield* served(client.edit(taskId, edit));

            if (!written.ok) return { answer: { failure: written.failure } };
            const answer = written.answer;

            if ("conflict" in answer) return { answer: { conflict: answer.conflict } };

            if ("refused" in answer) return { answer: { failure: answer.refused } };

            return {
              answer: { saved: true } as const,
              held: takeAnswered(answer.task),
              txid: answer.txid,
            };
          }),
        );

        if (edited.held !== undefined) {
          const { held, txid } = edited;
          yield* FiberMap.run(
            editWaits,
            taskId,
            Effect.all(
              [documents.confirmed(taskId, txid), heldOverList(held.taskId, held.fields, txid)],
              { concurrency: "unbounded" },
            ),
          );
        }

        return edited.answer;
      }),
  };

  const methods: HostMethodTable = {
    [GATEWAY_METHOD.TASKS_RESYNC]: () =>
      Effect.gen(function* () {
        const at = yield* Clock.currentTimeMillis;

        if (resyncedAt !== undefined && at - resyncedAt < Duration.toMillis(RESYNC_SETTLE)) {
          return {};
        }

        yield* resealList;

        return {};
      }),
    [GATEWAY_METHOD.TASKS_REGAINED]: () =>
      Effect.gen(function* () {
        yield* dependencies.focus.raise;
        yield* resealList;

        return {};
      }),
    [GATEWAY_METHOD.TASKS_PAGE]: (params) =>
      Effect.gen(function* () {
        const read = yield* readParams(
          tasksPageParamsSchema,
          params,
          "reading a page names its task, the page, and its version",
        );

        return carried<TasksPageAnswer>(yield* pageRead(read));
      }),
  };

  const taskFollows: HostActTable<typeof TASKS_FOLLOWS> = {
    TASKS_PERSON_PAGE_FOLLOW: {
      hold: (key) => personPages.hold(new PersonPageKey(key)),
      retry: (key) => personPages.retry(new PersonPageKey(key)),
    },
    TASKS_REPOSITORIES_FOLLOW: {
      hold: ({ workspaceId }) => repositoryLists.hold(workspaceId ?? EVERY_WORKSPACE),
      retry: ({ workspaceId }) => repositoryLists.retry(workspaceId ?? EVERY_WORKSPACE),
    },
    TASKS_FILE_FOLLOW: {
      hold: (file) => repositoryFiles.files.hold(repositoryFileKey(file)),
      retry: (file) => repositoryFiles.files.retry(repositoryFileKey(file)),
    },
    TASKS_FOLDER_FOLLOW: {
      hold: (folder) => repositoryFiles.folders.hold(repositoryFolderKey(folder)),
      retry: (folder) => repositoryFiles.folders.retry(repositoryFolderKey(folder)),
    },
    TASKS_PATHS_FOLLOW: {
      hold: (place) => repositoryFiles.paths.hold(repositoryPathsKey(place)),
      retry: (place) => repositoryFiles.paths.retry(repositoryPathsKey(place)),
    },
    TASKS_LINK_STANDING_FOLLOW: { hold: (link) => linkStandings.hold(new LinkStandingKey(link)) },
    TASKS_BROWSER_TABS_FOLLOW: { hold: (place) => heldBrowserTabs.hold(browserTabsOwnerOf(place)) },
    TASKS_PAGES_FOLLOW: { hold: (place) => heldPageReads.hold(pageOwnerOf(place)) },
    TASKS_HELD_FOLLOW: {
      hold: ({ taskId }) =>
        Effect.andThen(
          Effect.andThen(openedOutside(taskId), relationsOpened(taskId, true)),
          documents.hold(taskId),
        ),
      retry: ({ taskId }) => (gate() ? documents.retry(taskId) : Effect.void),
    },
    TASKS_HISTORY_FOLLOW: {
      hold: ({ taskId }) => heldHistories.hold(taskId),
      retry: ({ taskId }) => (gate() ? heldHistories.retry(taskId) : Effect.void),
    },
    TASKS_COMMENTS_FOLLOW: {
      hold: (scope) => comments.hold(commentSubjectOf(scope)),
      retry: (scope) => comments.retry(commentSubjectOf(scope)),
    },
  };

  return {
    acts: { ...taskActs, ...taskFollows },
    methods,
    snapshot: () => view,
    link: (links) => Effect.asVoid(late.set(links)),
    // Note that a workspace drawn anew may turn Instant surfaces off, or be one the account no longer reads, so the settled tasks a launch before kept of it that drew and no page has said of since are let go.
    instantMoved: Effect.suspend(() => {
      const { collections } = taskList;

      // Note that the cold tasks a launch before kept of a workspace Instant surfaces is now off in, which no read has answered since, are let go as well.
      const coldKept = collections.instantMoved;

      if (settledFor !== collections) return coldKept;

      return Effect.andThen(
        coldKept,
        settledKeep.instantMoved(
          (workspaceId) => dependencies.instant?.(workspaceId) === true,
          (taskIds) =>
            taskList.collections === collections ? collections.coldGone(taskIds) : Effect.void,
        ),
      );
    }),
    workspaces: {
      view: () => view,
      draw: write,
      repositoriesMovedIn,
      appRepositoryWritten,
      openTaskLeaving,
    },
    open: Effect.gen(function* () {
      yield* heldPageReads.open;
      yield* heldBrowserTabs.open;
      yield* heldHistories.open;
      yield* comments.open;
      yield* linkStandings.open;
      yield* personPages.open;
      yield* repositoryLists.open;
      yield* repositoryFiles.files.open;
      yield* repositoryFiles.folders.open;
      yield* repositoryFiles.paths.open;
      yield* documents.open;

      if (!gate()) return;
      yield* standOnLocal;
      yield* followAccount;
    }),
    listed,
    queueable: [
      anyWrite(started),
      anyWrite(renamed),
      anyWrite(stood),
      anyWrite(pinned),
      anyWrite(sidebarWritten.pinned),
      anyWrite(sidebarWritten.sectionsWritten),
    ],
    pullRequestListings: Effect.map(PubSub.subscribe(listings), Stream.fromSubscription),
    agentsListed: () => listedBefore?.taskAgents,
    taskListMoves: Effect.map(PubSub.subscribe(moves), (subscription) => {
      const drawn = listedBefore;
      const following = Stream.fromSubscription(subscription);

      return drawn === undefined
        ? following
        : Stream.concat(Stream.succeed<TaskListMoved>({ whole: true, drawn }), following);
    }),
    openedOutside,
    inboxNamed,
    coldMarked,
    repositoriesMoved: repositoryLists.reread(() => true),
    reset: Effect.gen(function* () {
      yield* Cache.invalidateAll(pullRequestReads);
      yield* Cache.invalidateAll(issueReads);
      yield* FiberMap.clear(skillsReads);
      MutableHashMap.clear(heldSkills);
      yield* heldPageReads.end;
      yield* heldBrowserTabs.end;
      yield* heldHistories.end;
      yield* comments.end;
      yield* linkStandings.end;
      yield* personPages.end;
      yield* repositoryLists.end;
      yield* repositoryFiles.files.end;
      yield* repositoryFiles.folders.end;
      yield* repositoryFiles.paths.end;
      yield* appRepositoryWritten.letGo;
      yield* FiberMap.clear(editWaits);
      yield* documents.end;
      yield* FiberHandle.clear(listFollow);

      for (const id of [...coldRead, ...coldPending]) if (!inboxAsked.has(id)) coldWaiting.add(id);

      yield* FiberHandle.clear(inboxReads);
      inboxTaskIds = [];
      inboxCarried = undefined;
      inboxWaiting = false;
      inboxAsked.clear();
      yield* FiberMap.clear(coldReads);

      for (const id of [...relationsRead, ...relationsPending]) relationsWaiting.add(id);

      yield* FiberMap.clear(relationReads);
      relationsRead.clear();

      coldRead.clear();
      coldNone.clear();
      yield* Scope.close(taskList.scope, Exit.void);
      listedBefore = undefined;
      taskList = yield* openTaskList;
      yield* FiberHandle.clear(sidebarFollow);
      yield* Scope.close(sidebar.scope, Exit.void);
      sidebar = yield* openSidebar;
      sidebarAnswered = false;
      listAt = undefined;
      yield* serial(
        Effect.sync(() => {
          view = idleView();
          publish();
        }),
      );
    }),
    lifetime: Effect.void,
  };
});
