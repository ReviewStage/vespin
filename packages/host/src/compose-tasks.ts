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
import {
  MEDIA_COMMENTS_READ,
  PAGE_COMMENTS_READ,
  TASK_COMMENTS_READ,
} from "@repo/features/description-comment-live";
import type { DescriptionEditRequest } from "@repo/features/description-edit";
import { type FailureFacts, refusedFacts, sameFailureFacts } from "@repo/features/failure-facts";
import {
  type GitHubRepositoriesAnswer,
  githubRepositoriesAnswerSchema,
  githubRepositoryIssueAnswerSchema,
  githubRepositoryPullRequestAnswerSchema,
} from "@repo/features/github-repositories-wire";
import { WRITE_UNTAKEN } from "@repo/features/keyed-write";
import { issueAddressOf, pullRequestAddressOf } from "@repo/features/link-grammar";
import { LINK_PREVIEW_UNANSWERED } from "@repo/features/link-preview-view";
import {
  type AnyLiveRead,
  type LiveReadAnswer,
  type LiveReadAsked,
  liveRowsInSlices,
} from "@repo/features/live-read";
import {
  type LIVE_READ,
  LIVE_SIGNED_OUT,
  pagedSyncParams,
  type SealedLiveQueryWire,
} from "@repo/features/live-wire";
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
import { SYNC_FAMILY, type SyncSwitch } from "@repo/features/sync-families";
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
  type DescriptionRevisionsAnswer,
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
import { taskAsListed } from "@repo/features/tasks-model";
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
  type TasksEditAnswer,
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
  type tasksSettledPageAnswerSchema,
} from "@repo/features/tasks-view";
import { GATEWAY_EVENT, GATEWAY_METHOD, readParams } from "@repo/gateway";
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
  Deferred,
  Duration,
  Effect,
  Equal,
  Exit,
  Fiber,
  FiberHandle,
  FiberMap,
  FiberSet,
  MutableHashMap,
  MutableHashSet,
  Option,
  Predicate,
  PubSub,
  Queue,
  RcMap,
  Schema,
  Scope,
  Semaphore,
  Stream,
} from "effect";
import * as HttpClient from "effect/http/HttpClient";
import { gateOf } from "./account-gate.js";
import { type AppRepositoryWrites, appRepositoryWrites } from "./app-repository-writes.js";
import {
  type AppLinkStanding,
  type AppPersonPage,
  type AppRepositoryLists,
  type AppSettledRun,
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
import type { DescriptionDraft, DraftStore } from "./description-drafts.js";
import { descriptionDrafts } from "./description-drafts.js";
import { descriptionWrites, draftOf } from "./description-writes.js";
import { droppedRowsCount } from "./dropped-rows.js";
import { lateService } from "./effect/kernel.js";
import { fixtureNewestPage, fixturePage } from "./fixture-stage.js";
import type { HostMethodTable } from "./gateway-door.js";
import { heldFetch, unfetched } from "./held-fetch.js";
import {
  type HeldKeeping,
  type HeldKept,
  type HeldKeptStore,
  keptHeld,
  keptNested,
  keptWhile,
  NOT_STORED,
  type Reaches,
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
  firstRead,
  followTakingRows,
  LIVE_GONE,
  LIVE_RESTART,
  restarting,
  type SyncStanding,
  syncIdOf,
  type TxWait,
} from "./live-follow.js";
import { pushLive } from "./live-push.js";
import { pageVersionsKept } from "./page-versions-kept.js";
import { pooledPages } from "./pages-kept.js";
import { keptPersonPages, PersonPageKey, type PersonSet, personSet } from "./person-page-reads.js";
import { switchedKept } from "./pooled-kept.js";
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
import { keptHistories, pooledRevisions } from "./revisions-kept.js";
import type { RunMode } from "./run-mode.js";
import { keptSettledPages, type SettledPageRead, settledPagesKeep } from "./settled-pages-kept.js";
import { sidebarCollections, sidebarWrites } from "./sidebar-collections.js";
import {
  type ColdHold,
  PLAN,
  type TaskListCollections,
  taskListCollections,
} from "./task-list-collections.js";
import { followTaskList } from "./task-list-follow.js";
import { type TaskListDrawn, type TaskListMoved, taskListMoved } from "./task-list-moved.js";
import type { PlanRow } from "./task-list-rows.js";
import { TASK_RECORD } from "./task-record-kept.js";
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

const KEPT_LINK_STANDINGS = { WORKSPACES: 16, EACH: 200 } as const;

function keptLinkStandings(
  dependencies: Pick<TasksDependencies, "held">,
  reachesWorkspace: (workspaceId: string) => boolean,
): HeldKeeping<LinkStandingKey, AppLinkStanding> {
  const store = dependencies.held;

  if (store === undefined) return NOT_STORED;

  const kept = keptNested(store, {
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
  });

  return keptWhile(kept, (link) => reachesWorkspace(link.workspaceId));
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
    : new PageOwnerKey({ kind: PAGE_OWNER.AGENT, id: place.agentId });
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
  readonly cause?: FailureFacts;
}

function unsealed(
  sealed: unknown,
): sealed is { readonly failure: string; readonly cause?: FailureFacts } {
  return Predicate.isObjectOrArray(sealed) && "failure" in sealed;
}

function liveUnsealed(sealed: {
  readonly failure: string;
  readonly cause?: FailureFacts;
}): LiveUnsealed {
  const gone =
    sealed.failure === TASK_CALL_FAILURE.NOT_FOUND || sealed.failure === LIVE_SIGNED_OUT.failure;

  return {
    failure: sealed.failure,
    gone,
    ...(sealed.cause === undefined ? undefined : { cause: sealed.cause }),
  };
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
  | "startMediaComment"
  | "startPageComment"
  | "actOnThread"
  | "markCommentRead"
  | "commentVersions"
  | "mediaCommentCounts"
  | "readCommentFile"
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
  held?: HeldKeptStore | undefined;
  keptPageVersions?: HeldKeptStore | undefined;
  syncs?: (family: SyncSwitch) => boolean;
  drafts?: DraftStore | undefined;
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
  listLaid: Effect.Effect<void>;
  queueable: readonly AnyWrite[];
  draftsOpened: Effect.Effect<void>;
  draftsResent: Effect.Effect<void>;
  draftsForgotten: Effect.Effect<void>;
  pullRequestListings: Effect.Effect<Stream.Stream<PullRequestListing>, never, Scope.Scope>;
  agentsListed: () => readonly ListedAgent[] | undefined;
  reaches: Reaches;
  taskListMoves: Effect.Effect<Stream.Stream<TaskListMoved>, never, Scope.Scope>;
  openedOutside: (id: string) => Effect.Effect<void>;
  inboxNamed: (taskIds: readonly string[], carried?: TaskListLiveRows) => Effect.Effect<void>;
  coldMarked: () => ((rows: TaskListLiveRows) => Effect.Effect<void>) | undefined;
  repositoriesMoved: Effect.Effect<void>;
}

function pageSourceLines(html: string): CodeLines {
  return html.split("\n").map((text) => (text === "" ? [] : [{ text }]));
}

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

const RESTORED = { restored: true } as const;

const WRITE_OUTCOME = { KEPT: "kept", REFUSED: "refused" } as const;

type WriteOutcome =
  | (typeof WRITE_OUTCOME)[keyof typeof WRITE_OUTCOME]
  | { readonly theirs: string };

function editOutcome(answer: TasksEditAnswer): WriteOutcome {
  if ("saved" in answer) return WRITE_OUTCOME.KEPT;

  return "conflict" in answer ? { theirs: answer.conflict.current } : WRITE_OUTCOME.REFUSED;
}

const KEPT_TASK_READS = { PAGES: 40 } as const;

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

interface ColdHolds {
  readonly rows: Map<string, ColdHold>;
  readonly relations: Map<string, ColdHold>;
  readonly settled: Map<string, ColdHold>;
  readonly people: MutableHashMap.MutableHashMap<PersonPageKey, ColdHold>;
}

function coldHolds(): ColdHolds {
  return {
    rows: new Map(),
    relations: new Map(),
    settled: new Map(),
    people: MutableHashMap.empty(),
  };
}

const TASK_SET_ROWS = liveRowsInSlices(TASK_ROWS_READ.parts);

const PERSON_PAGE_ROWS = liveRowsInSlices(PERSON_PAGE_READ.parts);

type PersonPageRows = typeof PERSON_PAGE_READ.rows.Type;

function countsOf({ assigned, created, agents }: PersonPageRows["counts"][number]) {
  return { assigned, created, agents };
}

type SettledRunAnswer = typeof tasksSettledPageAnswerSchema.Type;

function wholeCursorOf(sealed: {
  readonly queries: { readonly tasks: SealedLiveQueryWire };
}): string | undefined {
  const { sync } = sealed.queries.tasks;

  return sync?.page === undefined ? sync?.next : undefined;
}

function heldIn(
  holds: Map<string, ColdHold>,
  key: string,
  collections: TaskListCollections,
): ColdHold {
  const held = holds.get(key);

  if (held !== undefined) return held;
  const hold = collections.coldHold();
  holds.set(key, hold);

  return hold;
}

function personHeld(holds: ColdHolds, key: PersonPageKey, collections: TaskListCollections) {
  const held = MutableHashMap.get(holds.people, key);

  if (Option.isSome(held)) return held.value;
  const hold = collections.coldHold();
  MutableHashMap.set(holds.people, key, hold);

  return hold;
}

const DESCRIPTION_QUEUED: ReadonlySet<string> = new Set([
  TASK_QUEUED_WRITE.EDIT_DESCRIPTION,
  TASK_QUEUED_WRITE.RESTORE_DESCRIPTION,
]);

const isTaskInput = Schema.is(Schema.Struct({ taskId: Schema.String }));

export const composeTasks = /* @__PURE__ */ Effect.fn("host/composeTasks")(function* (
  dependencies: TasksDependencies,
): Effect.fn.Return<TasksComposer, never, Scope.Scope | HttpClient.HttpClient> {
  const { kernel, client, kept } = dependencies;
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
        unsealed(sealed) ? liveUnsealed(sealed) : sealed,
    );

  const idleView = (): ListedTasksView => ({ ...IDLE_TASKS_VIEW, ...NO_TASK_LIST });
  const gate = gateOf(dependencies);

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
    kept: keptLinkStandings(dependencies, (workspaceId) => reaches.workspace(workspaceId)),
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
    reaches: (place) =>
      "taskId" in place ? reaches.task(place.taskId) : reaches.workspace(place.workspaceId),
    tellFiles: liveTold(kernel.emit, TASKS_FOLLOWS.TASKS_FILE_FOLLOW),
    tellFolders: liveTold(kernel.emit, TASKS_FOLLOWS.TASKS_FOLDER_FOLLOW),
    tellPaths: liveTold(kernel.emit, TASKS_FOLLOWS.TASKS_PATHS_FOLLOW),
  });

  const repositoriesMovedIn = (workspaceIds: ReadonlySet<string>) =>
    repositoryLists.wake(
      (workspace) => workspace === EVERY_WORKSPACE || workspaceIds.has(workspace),
    );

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
  let listLaid = Deferred.makeUnsafe<void>();

  const taskListed = (taskId: string): boolean => view.tasks.some((task) => task.id === taskId);

  const reaches: Reaches = {
    workspace: (workspaceId) =>
      view.listAnswered !== true || view.workspaces.some((each) => each.id === workspaceId),
    task: (taskId) => view.listAnswered !== true || taskListed(taskId),
    agent: (agentId) =>
      view.listAnswered !== true ||
      (listedBefore?.taskAgents ?? []).some((agent) => agent.id === agentId),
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
    kernel.emit(GATEWAY_EVENT.TASKS_CHANGED, view);

    if (view.listStatus === TASKS_READ.READY) laid();
  }

  function laid(): void {
    Deferred.doneUnsafe(listLaid, Effect.void);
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
  const historiesAnswered = new Set<string>();

  const keptVersions =
    dependencies.held === undefined
      ? undefined
      : keptRevisions(dependencies.held, (taskId) => reaches.task(taskId));

  function followHistory(taskId: string, answers: HeldAnswers<DescriptionRevisionsAnswer>) {
    const userId = dependencies.accountId();
    let handed: TxWait | undefined;

    const seal = (poll: boolean, after?: string) =>
      gate() && userId !== undefined
        ? sealedLive(TASK_HISTORY_READ, { id: taskId, userId }, poll, after)
        : Effect.succeed<LiveUnsealed>({ ...LIVE_SIGNED_OUT, gone: true });

    const attempt = Effect.gen(function* () {
      const first = yield* firstRead(seal(false));

      if ("failure" in first && first.failure === TASK_CALL_FAILURE.NOT_FOUND) {
        historiesAnswered.delete(taskId);
        answers.refused(refusedFacts(first.failure, first.cause));

        if (keptVersions !== undefined) yield* keptVersions.forget(taskId);

        return false;
      }

      if ("failure" in first) {
        answers.unanswered(first.cause);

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
        (rows) =>
          Effect.sync(() => {
            historiesAnswered.add(taskId);
            answers.answered(withNewestPage(answers.rows(), revisionsOfLiveRows(rows)));
          }),
      ).pipe(Effect.ignore);
      historiesAnswered.delete(taskId);

      return true;
    });

    return Effect.ensuring(
      restarting(attempt),
      Effect.sync(() => historiesAnswered.delete(taskId)),
    );
  }

  const syncsTasks = () => dependencies.syncs?.(SYNC_FAMILY.TASKS.switch) === true;
  const wholeSyncParams = () => (syncsTasks() ? pagedSyncParams("", undefined) : undefined);

  const legacyHistories: HeldKeeping<string, DescriptionRevisionsAnswer> =
    dependencies.held === undefined ? NOT_STORED : keptHistories(dependencies.held);

  const heldHistories = yield* heldSlice<typeof LIVE_READ.HISTORY, string>({
    empty: NO_KEYS_HELD,
    path: (taskId) => [taskId],
    gate,
    follow: followHistory,
    tell: liveTold(kernel.emit, TASKS_FOLLOWS.TASKS_HISTORY_FOLLOW),
    kept: switchedKept(
      syncsTasks,
      yield* pooledRevisions(dependencies.pool, legacyHistories),
      legacyHistories,
    ),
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
          rows: ("taskId" in place ? TASK_BROWSER_TABS_READ : AGENT_BROWSER_TABS_READ).rows,
          decode: (rows) => decodeBrowserTabs(rows),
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
      rows: (owner.kind === PAGE_OWNER.TASK ? TASK_PAGES_READ : AGENT_PAGES_READ).rows,
      decode: (rows) => Option.map(decodePages(rows), pagesOfLiveRows),
      publish: (pages, cause) =>
        Effect.sync(() => {
          if (pages !== undefined) return answers.answered(pages);

          return refused
            ? answers.refused(refusedFacts(TASK_CALL_FAILURE.NOT_FOUND, cause))
            : answers.unanswered(cause);
        }),
    });
  }

  const legacyPages: HeldKeeping<PageOwnerKey, readonly PageLine[]> =
    dependencies.held === undefined ? NOT_STORED : keptPages(dependencies.held);

  const heldPageReads = yield* heldSlice<typeof LIVE_READ.PAGES, PageOwnerKey>({
    empty: NO_PAGES,
    path: (owner) => [owner.kind, owner.id],
    gate,
    follow: followPages,
    tell: liveTold(kernel.emit, TASKS_FOLLOWS.TASKS_PAGES_FOLLOW),
    kept: switchedKept(syncsTasks, yield* pooledPages(dependencies.pool, legacyPages), legacyPages),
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
      subject.taskId === undefined && subject.pageId !== undefined
        ? sealedLive(
            PAGE_COMMENTS_READ,
            {
              id: subject.pageId,
              userId,
              ...(sync === undefined ? undefined : { sync }),
            },
            poll,
            after,
          )
        : subject.pageId === undefined && subject.mediaId !== undefined
          ? sealedLive(
              MEDIA_COMMENTS_READ,
              {
                id: subject.mediaId,
                userId,
                ...(sync === undefined ? undefined : { sync }),
              },
              poll,
              after,
            )
          : sealedLive(
              TASK_COMMENTS_READ,
              {
                id: subject.taskId ?? "",
                ...(subject.pageId === undefined ? undefined : { page: subject.pageId }),
                ...(subject.mediaId === undefined ? undefined : { media: subject.mediaId }),
                userId,
                ...(sync === undefined ? undefined : { sync }),
              },
              poll,
              after,
            ),
    accountId: dependencies.accountId,
    gate,
    tell: liveTold(kernel.emit, TASKS_FOLLOWS.TASKS_COMMENTS_FOLLOW),
    held: dependencies.held,
    synced: { on: syncsTasks },
  });

  const commentWrites = descriptionCommentWrites({
    start: (taskId, start) =>
      !gate()
        ? Effect.succeed(COMMENT_UNANSWERED)
        : taskId === undefined
          ? served(
              "page" in start ? client.startPageComment(start) : client.startMediaComment(start),
            )
          : served(client.startComment(taskId, start)),
    act: (taskId, threadId, action) =>
      !gate()
        ? Effect.succeed(COMMENT_UNANSWERED)
        : taskId === undefined
          ? served(client.actOnThread(threadId, action))
          : served(client.actOnComment(taskId, threadId, action)),
    mark: (threadId, readMark) =>
      gate()
        ? served(client.markCommentRead(threadId, readMark))
        : Effect.succeed({ failure: TASK_CALL_FAILURE.UNANSWERED }),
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
    synced: {
      pool: dependencies.pool,
      on: syncsTasks,
    },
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

  const laidBodies = new Map<string, string>();

  function bodyLaid(taskId: string, body: string): void {
    documents.written(taskId, (held) =>
      held === undefined || held.description.body === body
        ? held
        : { ...held, description: { ...held.description, body } },
    );
  }

  function drawPending(taskId: string): void {
    const pending = dependencies.pool.standing(TASK_RECORD)?.pending.get(taskId);

    if (pending === undefined || pending === ROW_GONE) return;
    laidBodies.set(taskId, pending.description.body);
    bodyLaid(taskId, pending.description.body);
  }

  function takenBackTo(taskId: string, outcome: WriteOutcome): string | undefined {
    const laid = laidBodies.get(taskId);
    laidBodies.delete(taskId);

    if (outcome === WRITE_OUTCOME.KEPT) return undefined;

    if (outcome !== WRITE_OUTCOME.REFUSED) return outcome.theirs;
    const base = dependencies.pool.row(TASK_RECORD, taskId);

    return documents.heldTask(taskId)?.description.body === laid
      ? base?.description.body
      : undefined;
  }

  function takenBack(taskId: string, outcome: WriteOutcome): void {
    if (dependencies.pool.standing(TASK_RECORD)?.pending.has(taskId) === true) return;
    const body = takenBackTo(taskId, outcome);

    if (body !== undefined) bodyLaid(taskId, body);
  }

  const editsDrawn = yield* RcMap.make({
    lookup: (taskId: string) =>
      Effect.gen(function* () {
        const held = documents.heldTask(taskId);

        if (held === undefined) return;

        const rows = yield* dependencies.pool.stand(TASK_RECORD, {
          redraw: (keys) =>
            Effect.sync(() => (keys.includes(taskId) ? drawPending(taskId) : undefined)),
          confirmation: () => undefined,
          kept: ephemeral(NOT_KEPT.POOL),
          owns: true,
        });

        yield* rows.answer([held], { gone: [] });
      }),
  });

  function drawnWhileWritten<Answer, Refusal>(
    taskId: string,
    write: Effect.Effect<Answer, Refusal>,
    outcomeOf: (answer: Answer) => WriteOutcome,
  ): Effect.Effect<Answer, Refusal> {
    return Effect.scoped(
      Effect.andThen(
        RcMap.get(editsDrawn, taskId),
        Effect.tap(write, (answer) => Effect.sync(() => takenBack(taskId, outcomeOf(answer)))),
      ),
    );
  }

  const drafts = yield* descriptionDrafts(dependencies.pool, dependencies.drafts);
  const resends = yield* FiberSet.make();

  const descriptionWritten = descriptionWrites({
    conflicted: drafts.kept,
    edit: (taskId, edit, key) =>
      gate()
        ? serial(served(client.edit(taskId, edit, key)))
        : Effect.succeed({ ok: false, failure: TASK_CALL_FAILURE.UNANSWERED }),
    restore: (taskId, seq, key) =>
      gate()
        ? serial(served(client.restore(taskId, seq, key)))
        : Effect.succeed({ ok: false, failure: TASK_CALL_FAILURE.UNANSWERED }),
    restored: (task, txid, seq) =>
      Effect.gen(function* () {
        const held = takeAnswered(task);
        yield* Effect.all(
          [
            confirmWrite(historyTxWaits.get(task.id), txid),
            heldOverList(held.taskId, held.fields, txid),
          ],
          { concurrency: "unbounded" },
        );

        if (txid === undefined) return RESTORED;
        const [head, replaced] = heldHistories.rowsOf(task.id)?.revisions ?? [];

        return head?.restoredFrom?.seq === seq && replaced !== undefined
          ? { restored: true, replaced: replaced.seq }
          : RESTORED;
      }),
    reread: (taskId) =>
      Effect.map(served(client.open(taskId)), (opened) => (opened.ok ? opened.answer : undefined)),
    saved: (task, txid) =>
      Effect.suspend(() => {
        const held = takeAnswered(task);

        return Effect.andThen(
          drafts.settled(task.id, task.description.body),
          Effect.asVoid(
            FiberMap.run(
              editWaits,
              task.id,
              Effect.all(
                [documents.confirmed(task.id, txid), heldOverList(held.taskId, held.fields, txid)],
                { concurrency: "unbounded" },
              ),
            ),
          ),
        );
      }),
  });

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

  const planWrite = rowWriteOn<PlanRow>(dependencies.pool, PLAN);

  const listings = yield* Effect.acquireRelease(
    PubSub.unbounded<PullRequestListing>(),
    PubSub.shutdown,
  );

  let drawnBefore: ListDrawing | undefined;

  const moves = yield* Effect.acquireRelease(PubSub.unbounded<TaskListMoved>(), PubSub.shutdown);

  let listedBefore: TaskListDrawn | undefined;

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
      }),
    );

    return { scope, collections, holds: coldHolds() };
  });

  let taskList = yield* openTaskList;
  yield* Effect.addFinalizer(() => Scope.close(taskList.scope, Exit.void));

  const decodeTaskRows = Schema.decodeUnknownOption(TASK_ROWS_READ.rows);
  const decodeTaskPage = Schema.decodeUnknownOption(TASK_PAGE_READ.rows);
  const decodePersonPage = Schema.decodeUnknownOption(PERSON_PAGE_READ.rows);

  const settledPageRead = (
    collections: TaskListCollections,
    userId: string,
    workspaceId: string,
    before: SettledPageCursor | undefined,
    synced: (cursor: string) => void,
  ): Effect.Effect<SettledPageRead | undefined> =>
    Effect.gen(function* () {
      const mark = collections.mark();

      const params = {
        workspaceId,
        userId,
        ...(before === undefined
          ? wholeSyncParams()
          : { beforeAt: String(before.finishedAt), beforeId: before.taskId }),
      };

      const sealed = yield* served(client.liveRead(TASK_PAGE_READ, params, {}));

      if ("failure" in sealed) return undefined;
      const { tasks, agents } = sealed.queries;
      const rows = decodeTaskPage({ tasks: tasks.rows, agents: agents.rows });

      if (Option.isNone(rows)) return undefined;
      const cursor = before === undefined ? wholeCursorOf(sealed) : undefined;

      if (cursor !== undefined) synced(cursor);

      if (taskList.collections === collections) {
        yield* heldIn(taskList.holds.settled, workspaceId, collections).answered(
          rows.value,
          mark,
          false,
        );
      }

      return { rows: rows.value, next: settledPageCursorOf(rows.value.tasks) };
    });

  const settledKeep = settledPagesKeep(
    dependencies.held === undefined
      ? undefined
      : keptWhile(keptSettledPages(dependencies.held), (workspaceId) =>
          reaches.workspace(workspaceId),
        ),
  );

  let settledFor: TaskListCollections | undefined;
  const coldReads = yield* FiberMap.make<string>();
  const coldNone = new Set<string>();
  const coldRead = new Set<string>();
  const coldPending = new Set<string>();
  const coldWaiting = new Set<string>();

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

      if (taskList.collections === collections) {
        const key = new PersonPageKey({ workspaceId, personId });
        yield* personHeld(taskList.holds, key, collections).answered(page, mark, true);
      }

      const { assigned, created, agents: started } = counted;

      return { counts: { assigned, created, agents: started } };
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

  const drawCold = (draw: Effect.Effect<void>): Effect.Effect<void> =>
    Effect.gen(function* () {
      const drawingFrom = yield* Clock.currentTimeMillis;
      yield* draw;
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

  const keptReadsAtOnce = (yield* Semaphore.make(INBOX_READS_AT_ONCE)).withPermits(1);

  const readOutside = (id: string, pass?: ColdPass): Effect.Effect<void> =>
    Effect.suspend(() => {
      const { collections } = taskList;
      const held = pass === undefined ? coldPass?.rows.get(id) : undefined;

      if (held !== undefined && coldPass !== undefined) {
        const holding = coldPass;
        holding.rows.delete(id);

        return taskList.collections === holding.collections
          ? drawCold(
              heldIn(taskList.holds.rows, id, holding.collections).answered(
                held,
                holding.mark,
                true,
              ),
            )
          : Effect.void;
      }

      return Effect.flatMap(collections.restore(id), (kept) =>
        kept === undefined ? readFresh(id, pass, false) : readFresh(kept, pass, true),
      );
    });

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
        const sealed = yield* served(
          client.liveRead(TASK_ROWS_READ, { id, userId, ...wholeSyncParams() }, {}),
        );

        if ("failure" in sealed) {
          if (taskList.collections === collections && !inboxAsked.has(id)) coldWaiting.add(id);

          return;
        }

        const { tasks, agents } = sealed.queries;
        const rows = decodeTaskRows({ tasks: tasks.rows, agents: agents.rows });

        if (Option.isNone(rows) || taskList.collections !== collections) return;
        const cursor = wholeCursorOf(sealed);

        if (cursor !== undefined) rowsCursors.set(id, cursor);

        if (rows.value.tasks.length + rows.value.agents.length === 0) {
          coldNone.add(id);
          yield* heldIn(taskList.holds.rows, id, collections).gone([id]);

          return;
        }

        coldRead.add(id);
        countCold();

        if (pass !== undefined && coldPass === pass && !coldWanted.has(id)) {
          pass.rows.set(id, rows.value);

          return;
        }

        yield* drawCold(
          heldIn(taskList.holds.rows, id, collections).answered(rows.value, mark, true),
        );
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

  const rowsCursors = new Map<string, string>();
  const relationsCursors = new Map<string, string>();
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
          client.liveRead(TASK_RELATIONS_READ, { id: taskId, userId, ...wholeSyncParams() }, {}),
        );

        if ("failure" in sealed) {
          relationsWaiting.add(taskId);

          return;
        }

        const { tasks, agents } = sealed.queries;
        const rows = decodeRelationRows({ tasks: tasks.rows, agents: agents.rows });

        if (Option.isNone(rows) || taskList.collections !== collections) return;
        const cursor = wholeCursorOf(sealed);

        if (cursor !== undefined) relationsCursors.set(taskId, cursor);
        relationsRead.add(taskId);
        yield* heldIn(taskList.holds.relations, taskId, collections).answered(
          rows.value,
          mark,
          true,
        );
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

  const coldReadDone = (id: string): Effect.Effect<void> =>
    Effect.gen(function* () {
      const pending = yield* FiberMap.get(coldReads, id);

      if (Option.isSome(pending)) yield* Fiber.await(pending.value);
    });

  const relationsDone = (taskId: string): Effect.Effect<void> =>
    Effect.gen(function* () {
      const pending = yield* FiberMap.get(relationReads, taskId);

      if (Option.isSome(pending)) yield* Fiber.await(pending.value);
    });

  const followedTasks = new Map<string, number>();
  const followsWaiting = new Set<string>();
  const rowFollows = yield* FiberMap.make<string>();
  const relationFollows = yield* FiberMap.make<string>();
  const followedAt = new Map<string, bigint>();

  const newestOf = (rows: TaskListLiveRows, at: bigint | undefined): TaskListLiveRows => {
    if (at === undefined) return rows;
    const newer = (row: { readonly id: string }) => (followedAt.get(row.id) ?? -1n) <= at;
    const fresh = { tasks: rows.tasks.filter(newer), agents: rows.agents.filter(newer) };

    for (const row of [...fresh.tasks, ...fresh.agents]) followedAt.set(row.id, at);

    return fresh;
  };

  const followedSet = (
    read: typeof TASK_ROWS_READ | typeof TASK_RELATIONS_READ,
    taskId: string,
    cursors: Map<string, string>,
    holdOf: (holds: ColdHolds, collections: TaskListCollections) => ColdHold,
    collections: TaskListCollections,
    userId: string,
  ): Effect.Effect<void> => {
    let failed = false;

    const asked = (sync: string, page: string | undefined) =>
      Effect.map(
        served(
          client.liveRead(
            read,
            {
              id: taskId,
              userId,
              ...(failed ? pagedSyncParams("", undefined) : pagedSyncParams(sync, page)),
            },
            {},
          ),
        ),
        (sealed) => {
          failed = "failure" in sealed;

          return "failure" in sealed
            ? { failure: sealed.failure, gone: sealed.failure === LIVE_SIGNED_OUT.failure }
            : sealed;
        },
      );

    const take = (carried: TaskListLiveRows, standing: SyncStanding | undefined) =>
      Effect.gen(function* () {
        if (taskList.collections !== collections) return;
        const hold = holdOf(taskList.holds, collections);
        const delta = standing?.past !== undefined && standing.carried === undefined;
        const rows = newestOf(carried, syncIdOf(standing));
        const gone = delta ? standing.gone.filter(hold.holds) : [];

        for (const row of rows.tasks) coldNone.delete(row.id);

        yield* drawCold(hold.answered(rows, collections.mark(), !delta));

        if (gone.length > 0) yield* hold.gone(gone);

        if (standing !== undefined && standing.next !== "") cursors.set(taskId, standing.next);
      });

    const attempt = Effect.gen(function* () {
      const first = yield* firstRead(asked(cursors.get(taskId) ?? "", undefined));

      if ("failure" in first) return first.gone !== true;

      return yield* followTakingRows(
        { poll: (_after, _cursor, sync, page) => asked(sync ?? "", page) },
        first,
        TASK_SET_ROWS,
        take,
      ).pipe(
        Effect.as(false),
        Effect.catch((broken) =>
          Effect.sync(() => {
            failed = true;

            return broken.reason !== LIVE_GONE;
          }),
        ),
      );
    });

    return restarting(attempt);
  };

  const rowsFollowed = (taskId: string): Effect.Effect<void> =>
    Effect.suspend(() => {
      const userId = dependencies.accountId();
      const { collections } = taskList;

      if (
        !syncsTasks() ||
        !followedTasks.has(taskId) ||
        collections.listed(taskId) ||
        userId === undefined
      ) {
        return Effect.void;
      }

      const follow = Effect.andThen(
        coldReadDone(taskId),
        followedSet(
          TASK_ROWS_READ,
          taskId,
          rowsCursors,
          (holds, now) => heldIn(holds.rows, taskId, now),
          collections,
          userId,
        ),
      );

      return Effect.asVoid(FiberMap.run(rowFollows, taskId, follow, { onlyIfMissing: true }));
    });

  const followTask = (taskId: string): Effect.Effect<void> =>
    Effect.suspend(() => {
      const userId = dependencies.accountId();
      const { collections } = taskList;

      if (!syncsTasks()) return Effect.void;

      if (!readableOutside() || userId === undefined) {
        followsWaiting.add(taskId);

        return Effect.void;
      }

      const relations = Effect.andThen(
        relationsDone(taskId),
        followedSet(
          TASK_RELATIONS_READ,
          taskId,
          relationsCursors,
          (holds, now) => heldIn(holds.relations, taskId, now),
          collections,
          userId,
        ),
      );

      return Effect.andThen(
        FiberMap.run(relationFollows, taskId, relations, { onlyIfMissing: true }),
        rowsFollowed(taskId),
      );
    });

  const taskFollowed = (taskId: string): Effect.Effect<void, never, Scope.Scope> =>
    Effect.gen(function* () {
      followedTasks.set(taskId, (followedTasks.get(taskId) ?? 0) + 1);
      yield* Effect.addFinalizer(() =>
        Effect.gen(function* () {
          const left = (followedTasks.get(taskId) ?? 1) - 1;

          if (left > 0) {
            followedTasks.set(taskId, left);

            return;
          }

          followedTasks.delete(taskId);
          followsWaiting.delete(taskId);
          yield* FiberMap.remove(rowFollows, taskId);
          yield* FiberMap.remove(relationFollows, taskId);
        }),
      );
      yield* followTask(taskId);
    });

  const personCursors = MutableHashMap.empty<PersonPageKey, string>();
  const personSets = MutableHashMap.empty<PersonPageKey, PersonSet>();
  const peopleWaiting = MutableHashSet.empty<PersonPageKey>();

  const personAsked = (key: PersonPageKey, userId: string, sync: string, page?: string) =>
    Effect.map(
      served(
        client.liveRead(
          PERSON_PAGE_READ,
          {
            workspaceId: key.workspaceId,
            personId: key.personId,
            userId,
            ...(MutableHashMap.has(personCursors, key)
              ? pagedSyncParams(sync, page)
              : pagedSyncParams("", undefined)),
          },
          {},
        ),
      ),
      (sealed) => {
        if (!("failure" in sealed)) return sealed;
        MutableHashMap.remove(personCursors, key);

        return { failure: sealed.failure, gone: sealed.failure === LIVE_SIGNED_OUT.failure };
      },
    );

  const personSetOf = (key: PersonPageKey): PersonSet =>
    Option.getOrElse(MutableHashMap.get(personSets, key), () => {
      const made = personSet(key.personId);
      MutableHashMap.set(personSets, key, made);

      return made;
    });

  const personTaken =
    (key: PersonPageKey, answers: HeldAnswers<AppPersonPage>, collections: TaskListCollections) =>
    (carried: PersonPageRows, standing: SyncStanding | undefined) =>
      Effect.gen(function* () {
        if (taskList.collections !== collections) return;
        const hold = personHeld(taskList.holds, key, collections);
        const delta = standing?.past !== undefined && standing.carried === undefined;
        const counted = carried.counts[0];
        const counts = counted === undefined ? answers.rows()?.counts : countsOf(counted);
        const rows = newestOf(carried, syncIdOf(standing));
        const gone = delta ? standing.gone : [];
        const { kept, released, short } = personSetOf(key).answered(rows, !delta, gone, counts);

        const answered = {
          tasks: rows.tasks.filter((task) => kept.has(task.id)),
          agents: rows.agents.filter((agent) => kept.has(agent.taskId ?? "")),
        };

        yield* drawCold(hold.answered(answered, collections.mark(), !delta));
        const left = [...gone, ...released].filter(hold.holds);

        if (left.length > 0) yield* hold.gone(left);

        if (counted !== undefined && counts !== undefined) answers.answered({ counts });

        if (short) MutableHashMap.remove(personCursors, key);
        else if (standing !== undefined && standing.next !== "") {
          MutableHashMap.set(personCursors, key, standing.next);
        }
      });

  const followedPerson = (
    key: PersonPageKey,
    answers: HeldAnswers<AppPersonPage>,
  ): Effect.Effect<void> =>
    Effect.suspend(() => {
      const userId = dependencies.accountId();

      if (!readableOutside() || userId === undefined) {
        MutableHashSet.add(peopleWaiting, key);

        return Effect.void;
      }

      if (answers.rows() === undefined || answers.kept()) MutableHashMap.remove(personCursors, key);
      const take = personTaken(key, answers, taskList.collections);

      const attempt = Effect.gen(function* () {
        const cursor = Option.getOrElse(MutableHashMap.get(personCursors, key), () => "");
        const first = yield* firstRead(personAsked(key, userId, cursor));

        if ("failure" in first) {
          answers.unanswered();

          return first.gone !== true;
        }

        return yield* followTakingRows(
          { poll: (_after, _cursor, sync, page) => personAsked(key, userId, sync ?? "", page) },
          first,
          PERSON_PAGE_ROWS,
          take,
        ).pipe(
          Effect.as(false),
          Effect.catch((broken) =>
            Effect.sync(() => {
              MutableHashMap.remove(personCursors, key);

              return broken.reason !== LIVE_GONE;
            }),
          ),
        );
      });

      return restarting(attempt);
    });

  const personRead = (key: PersonPageKey, answers: HeldAnswers<AppPersonPage>) =>
    Effect.suspend(() => {
      if (!readableOutside()) {
        MutableHashSet.add(peopleWaiting, key);

        return Effect.void;
      }

      return Effect.map(readPersonPage(key.workspaceId, key.personId), (read) =>
        read === undefined ? answers.unanswered() : answers.answered(read),
      );
    });

  const personFetched = (
    key: PersonPageKey,
    answers: HeldAnswers<AppPersonPage>,
  ): Effect.Effect<void> =>
    Effect.scoped(
      Effect.gen(function* () {
        const focused = yield* dependencies.focus.heard;

        yield* Stream.make(undefined).pipe(
          Stream.concat(focused),
          Stream.runForEach(() => personRead(key, answers)),
        );
      }),
    );

  const personHeldBy = (
    key: PersonPageKey,
    answers: HeldAnswers<AppPersonPage>,
  ): Effect.Effect<void> =>
    syncsTasks() ? followedPerson(key, answers) : personFetched(key, answers);

  const personPages = yield* heldSlice<typeof LIVE_READ.PERSON_PAGE, PersonPageKey>({
    kept: keptWhile(
      keptPersonPages({ store: dependencies.held, readerId: dependencies.accountId }),
      (key) => reaches.workspace(key.workspaceId),
    ),
    empty: NO_KEYS_HELD,
    path: ({ workspaceId, personId }) => [workspaceId, personId],
    gate,
    follow: personHeldBy,
    pause: true,
    tell: liveTold(kernel.emit, TASKS_FOLLOWS.TASKS_PERSON_PAGE_FOLLOW),
  });

  const settledCursors = new Map<string, string>();
  const settledWaiting = new Set<string>();
  const settledRunReads = yield* FiberMap.make<string, SettledRunAnswer, never>();
  const settledRunsOn = new Map<string, TaskListCollections>();

  const settledRun = (
    workspaceId: string,
    before: SettledPageCursor | undefined,
    userId: string,
    collections: TaskListCollections,
  ): Effect.Effect<SettledRunAnswer> =>
    Effect.gen(function* () {
      if (settledFor !== collections) {
        settledKeep.clear();
        settledCursors.clear();
        settledFor = collections;
      }

      let fresh: string | undefined;

      const read = (at: SettledPageCursor | undefined) =>
        settledPageRead(collections, userId, workspaceId, at, (cursor) => {
          fresh = cursor;
        });

      const drawn = (draw: (now: TaskListCollections) => Effect.Effect<void>) =>
        Effect.suspend(() =>
          taskList.collections === collections ? draw(collections) : Effect.void,
        );

      const answer = yield* settledKeep.page(workspaceId, before, {
        read,
        drawKept: (rows) =>
          drawn((now) =>
            heldIn(taskList.holds.settled, workspaceId, now).answered(rows, now.mark(), false),
          ),
        gone: (taskIds) =>
          drawn((now) => heldIn(taskList.holds.settled, workspaceId, now).gone(taskIds)),
      });

      if ("failed" in answer) {
        if (before === undefined) settledCursors.delete(workspaceId);

        return { failure: TASK_CALL_FAILURE.UNANSWERED };
      }

      if (fresh !== undefined && settledFor === collections) {
        settledCursors.set(workspaceId, fresh);
      }

      return answer;
    });

  const settledRunRead = (
    workspaceId: string,
    userId: string,
    collections: TaskListCollections,
  ): Effect.Effect<SettledRunAnswer> =>
    Effect.gen(function* () {
      const pending = yield* FiberMap.get(settledRunReads, workspaceId);
      const joined = settledRunsOn.get(workspaceId) === collections;
      settledRunsOn.set(workspaceId, collections);

      const reading =
        Option.isSome(pending) && joined
          ? pending.value
          : yield* FiberMap.run(
              settledRunReads,
              workspaceId,
              settledRun(workspaceId, undefined, userId, collections),
            );

      const read = yield* Fiber.await(reading);

      return Exit.isSuccess(read) ? read.value : { failure: TASK_CALL_FAILURE.UNANSWERED };
    });

  const settledAsked = (workspaceId: string, userId: string, sync: string, page?: string) =>
    Effect.map(
      served(
        client.liveRead(
          TASK_PAGE_READ,
          { workspaceId, userId, ...pagedSyncParams(sync, page) },
          {},
        ),
      ),
      (sealed) => {
        if (!("failure" in sealed)) return sealed;
        settledCursors.delete(workspaceId);

        return { failure: sealed.failure, gone: sealed.failure === LIVE_SIGNED_OUT.failure };
      },
    );

  const settledTaken =
    (
      workspaceId: string,
      answers: HeldAnswers<AppSettledRun>,
      collections: TaskListCollections,
      userId: string,
    ) =>
    (carried: TaskListLiveRows, standing: SyncStanding | undefined) =>
      Effect.gen(function* () {
        if (taskList.collections !== collections) return;

        const delta =
          standing?.past !== undefined &&
          standing.carried === undefined &&
          settledCursors.has(workspaceId);

        if (!delta) {
          settledCursors.delete(workspaceId);
          yield* settledRunRead(workspaceId, userId, collections);
          answers.answered(settledKeep.end(workspaceId) ?? {});

          return;
        }

        const hold = heldIn(taskList.holds.settled, workspaceId, collections);
        const rows = newestOf(carried, syncIdOf(standing));
        const moved = yield* settledKeep.moved(workspaceId, rows, standing.gone);
        yield* drawCold(hold.answered(moved.taken, collections.mark(), false));
        const left = moved.left.filter(hold.holds);

        if (left.length > 0) yield* hold.gone(left);

        if (standing.next !== "") settledCursors.set(workspaceId, standing.next);

        if (moved.short) yield* settledRunRead(workspaceId, userId, collections);
        answers.answered(settledKeep.end(workspaceId) ?? {});
      });

  const settledFollowedFrom = (
    workspaceId: string,
    userId: string,
    cursor: string,
    take: ReturnType<typeof settledTaken>,
  ): Effect.Effect<boolean> =>
    Effect.gen(function* () {
      const first = yield* firstRead(settledAsked(workspaceId, userId, cursor));

      if ("failure" in first) return first.gone !== true;

      return yield* followTakingRows(
        {
          poll: (_after, _cursor, sync, page) =>
            settledAsked(workspaceId, userId, sync ?? "", page),
        },
        first,
        TASK_SET_ROWS,
        take,
      ).pipe(
        Effect.as(false),
        Effect.catch((broken) =>
          Effect.sync(() => {
            settledCursors.delete(workspaceId);

            return broken.reason !== LIVE_GONE;
          }),
        ),
      );
    });

  const settledFollowAttempt = (
    workspaceId: string,
    answers: HeldAnswers<AppSettledRun>,
    userId: string,
  ): Effect.Effect<boolean> =>
    Effect.gen(function* () {
      const { collections } = taskList;

      const run = settledCursors.has(workspaceId)
        ? undefined
        : yield* settledRunRead(workspaceId, userId, collections);

      const failed = run !== undefined && "failure" in run;
      const cursor = settledCursors.get(workspaceId);

      if (failed) answers.unanswered();
      else answers.answered(settledKeep.end(workspaceId) ?? {});

      if (failed || cursor === undefined) return failed;
      const take = settledTaken(workspaceId, answers, collections, userId);

      return yield* settledFollowedFrom(workspaceId, userId, cursor, take);
    });

  const followedSettled = (
    workspaceId: string,
    answers: HeldAnswers<AppSettledRun>,
  ): Effect.Effect<void> =>
    Effect.suspend(() => {
      const userId = dependencies.accountId();

      if (readableOutside() && userId !== undefined) {
        return restarting(settledFollowAttempt(workspaceId, answers, userId));
      }

      settledWaiting.add(workspaceId);

      return Effect.void;
    });

  const settledHeld = (
    workspaceId: string,
    answers: HeldAnswers<AppSettledRun>,
  ): Effect.Effect<void> =>
    syncsTasks() ? followedSettled(workspaceId, answers) : Effect.sync(() => answers.answered({}));

  const settledRuns = yield* heldSlice<typeof LIVE_READ.TASK_PAGE, string>({
    kept: NOT_STORED,
    empty: NO_KEYS_HELD,
    path: (workspaceId) => [workspaceId],
    gate,
    follow: settledHeld,
    pause: true,
    tell: liveTold(kernel.emit, TASKS_FOLLOWS.TASKS_SETTLED_FOLLOW),
  });

  const setsWoken = Effect.suspend(() => {
    const people = [...peopleWaiting];
    const settled = [...settledWaiting];
    MutableHashSet.clear(peopleWaiting);
    settledWaiting.clear();

    return Effect.andThen(
      Effect.forEach(people, personPages.retry, { discard: true }),
      Effect.forEach(settled, settledRuns.retry, { discard: true }),
    );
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

      const { collections } = pass;

      return drawCold(
        collections.coldHeldBy(
          {
            ...first,
            tasks: read.flatMap((rows) => rows.tasks),
            agents: read.flatMap((rows) => rows.agents),
          },
          pass.mark,
          (taskId) => heldIn(taskList.holds.rows, taskId, collections),
        ),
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
      taskList.collections === collections ? drawCold(collections.cold(rows, mark)) : Effect.void;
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

  let resendAgain = false;

  const runResend: Effect.Effect<void> = Effect.gen(function* () {
    if (!gate() || dependencies.pool.queued().length === 0) return;
    resendAgain = false;
    yield* dependencies.pool.resend;

    if (resendAgain && gate() && dependencies.pool.queued().length > 0) {
      resendAgain = false;
      yield* dependencies.pool.resend;
    }
  });

  const resendQueued = Effect.suspend(() => {
    if (!gate() || dependencies.pool.queued().length === 0) return Effect.void;
    resendAgain = true;

    return Effect.asVoid(FiberHandle.run(resending, runResend, { onlyIfMissing: true }));
  });

  yield* Effect.forkScoped(Stream.runForEach(yield* dependencies.focus.heard, () => resendQueued));

  const followList: Effect.Effect<void> = Effect.suspend(() => {
    const userId = dependencies.accountId();

    if (userId === undefined && gate())
      return Effect.andThen(Effect.sleep(LIVE_RESTART), followList);

    return followTaskList({
      from: () => listAt,
      dropped: (part, count) => countDropped(TASK_LIST_ROW_KIND[part], count),
      live: (sync, page) =>
        userId === undefined
          ? Effect.succeed({ ...LIVE_SIGNED_OUT, gone: true })
          : Effect.map(
              served(
                client.liveRead(
                  TASK_LIST_READ,
                  {
                    userId,
                    ...pagedSyncParams(sync, page),
                  },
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
          yield* taskList.collections.keptRestored;

          if (listAt !== undefined && taskList.collections.unrestored()) {
            listAt = undefined;
            yield* Effect.forkDetach(resealList);

            return;
          }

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
          const followsAsked = [...followsWaiting];
          followsWaiting.clear();
          yield* Effect.forEach(followsAsked, followTask, { discard: true });
          yield* Effect.forEach([...followedTasks.keys()], rowsFollowed, { discard: true });

          if (inboxWaiting) yield* FiberHandle.run(inboxReads, readInboxTasks);

          publish();

          if (!stoodBefore) yield* setsWoken;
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
      const sealed = yield* firstRead(seal(false));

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

      if (stored === undefined) laid();

      if (stored !== undefined) {
        const { kept } = stored;
        const { collections, scope } = taskList;

        write({ listKept: true });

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

              return setsWoken;
            }),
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
    return taskAsListed(
      task,
      view.tasks.find((row) => row.id === task.id),
    );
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
      ...(task.fromMessage === undefined ? undefined : { fromMessage: task.fromMessage }),
      parentTaskId: task.parentTaskId ?? null,
      ...(task.mode === undefined ? undefined : { mode: task.mode }),
      ...((task.blockedBy ?? []).some(blocksNow) ? { blocked: true } : undefined),
      ...(task.blockedBy === undefined ? undefined : { blockedBy: task.blockedBy }),
      ...(task.blocks === undefined ? undefined : { blocks: task.blocks }),
    };
  }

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
    kind: PLAN,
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
    kind: PLAN,
    keys: ({ taskId }) => [taskId],
    change:
      ({ assigneeName, manager, ...standing }) =>
      (row) => {
        const mover = dependencies.member();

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
    kind: PLAN,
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
    kind: PLAN,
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
    kind: PLAN,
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
    kind: PLAN,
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
    kind: PLAN,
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
    kind: PLAN,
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
              if (!changed.ok) {
                const { failure, cause } = changed;

                return { refused: cause === undefined ? { failure } : { failure, cause } };
              }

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

  const pagesKept =
    dependencies.keptPageVersions === undefined
      ? undefined
      : pageVersionsKept(dependencies.keptPageVersions, taskListed);

  const revisionStanding = ({ taskId, seq }: { readonly taskId: string; readonly seq: number }) => {
    if (!historiesAnswered.has(taskId)) return undefined;
    const revisions = heldHistories.rowsOf(taskId)?.revisions ?? [];
    const line = revisions.find((each) => each.seq === seq);
    const name = view.tasks.find((task) => task.id === taskId)?.name;
    const edited = documents.heldTask(taskId)?.lastEdit?.at;

    if (line === undefined || name === undefined) return undefined;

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
        "taskId" in read ? { taskId: read.taskId } : { agentId: read.agentId };

      const owner = pageOwnerOf(place);

      const asked = Effect.map(
        served(client.readPageVersion(place, pageId, version)),
        (page): TasksPageAnswer =>
          page === undefined ? { failure: TASK_CALL_FAILURE.UNANSWERED } : { page },
      );

      return yield* kept.answer(
        new PageVersionKey({ ownerKind: owner.kind, ownerId: owner.id, pageId, version }),
        dependencies.accountId,
        pagesKept === undefined || !("taskId" in read)
          ? asked
          : pagesKept.read(read, version, asked),
        (page) => ("page" in page ? page : undefined),
      );
    });

  const newestPageRead = (place: PagePlace, pageId: string): Effect.Effect<TasksPageAnswer> =>
    Effect.gen(function* () {
      if (!kernel.runMode.sendsNetwork) return fixtureNewestPage(pageId);

      if (!gate() || !("taskId" in place)) return { failure: TASK_CALL_FAILURE.UNANSWERED };
      const read = { taskId: place.taskId, pageId };

      const asked = Effect.map(
        served(client.readNewestPage(place, pageId)),
        (page): TasksPageAnswer =>
          page === undefined ? { failure: TASK_CALL_FAILURE.UNANSWERED } : { page },
      );

      return yield* pagesKept === undefined ? asked : pagesKept.read(read, undefined, asked);
    });

  const keptPageRead = (place: PagePlace, pageId: string): Effect.Effect<TasksPageAnswer> =>
    Effect.gen(function* () {
      if (
        !kernel.runMode.sendsNetwork ||
        pagesKept === undefined ||
        !gate() ||
        !("taskId" in place)
      ) {
        return { failure: TASK_CALL_FAILURE.UNANSWERED };
      }

      const standing = yield* pagesKept.standing({ taskId: place.taskId, pageId });

      return standing ?? { failure: TASK_CALL_FAILURE.UNANSWERED };
    });

  const taskActs: Omit<HostActTable<typeof TASKS_ACTS>, WorkspacesTasksAct> = {
    TASKS_REFRESH: () =>
      Effect.gen(function* () {
        if (!gate()) return;
        yield* followAccount;
        yield* Effect.flatMap(late.value, (links) => links.workspacesRefreshed);
      }),
    TASKS_OFFLINE_REFUSED_CLEAR: () => Effect.sync(() => dependencies.offlineRefused.clear()),
    TASKS_DESCRIPTION_DRAFT_SETTLE: ({ taskId, draft }) => drafts.settled(taskId, draft),
    TASKS_DESCRIPTION_DRAFT_KEEP: ({ taskId, edit }) =>
      drafts.waiting({
        id: taskId,
        draft: edit.description.value,
        base: edit.description.base,
        ...(edit.comments !== undefined && { anchors: edit.comments }),
      }),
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

        if (before !== undefined)
          return yield* settledRun(workspaceId, before, userId, collections);
        const followed = settledFor === collections && settledCursors.has(workspaceId);
        const run = followed && settledRuns.rowsOf(workspaceId) !== undefined;
        const end = run ? settledKeep.end(workspaceId) : undefined;

        return end ?? (yield* settledRunRead(workspaceId, userId, collections));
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

        heldHistories.paged(taskId, (held) =>
          held === undefined ? undefined : withOlderPage(held, before, page),
        );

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
    TASKS_PAGE_HTML: ({ place, pageId, version, kept: keptOnly }) =>
      keptOnly === true
        ? keptPageRead(place, pageId)
        : version === undefined
          ? newestPageRead(place, pageId)
          : pageRead({ ...place, pageId, version }),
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
    TASKS_COMMENT_MARK_READ: declaredWrite(dependencies.pool, commentWrites.marked),
    TASKS_COMMENT_VERSIONS: ({ threadId, entryId }) =>
      gate()
        ? served(client.commentVersions(threadId, entryId))
        : Effect.succeed({ failure: TASK_CALL_FAILURE.UNANSWERED }),
    TASKS_MEDIA_COMMENT_COUNTS: ({ ids }) =>
      gate()
        ? served(client.mediaCommentCounts(ids))
        : Effect.succeed({ failure: TASK_CALL_FAILURE.UNANSWERED }),
    TASKS_COMMENT_FILE_READ: ({ fileId }) =>
      gate()
        ? served(client.readCommentFile(fileId))
        : Effect.succeed({ failure: TASK_CALL_FAILURE.UNANSWERED }),
    TASKS_PICTURE_KEEP: (read) =>
      gate()
        ? served(client.keepPicture(read.taskId, read.picture))
        : Effect.succeed({ failure: TASK_CALL_FAILURE.UNANSWERED }),
    TASKS_RESTORE: declaredWrite(dependencies.pool, descriptionWritten.restored, {
      read: (read: { readonly taskId: string; readonly seq: number }) =>
        Effect.map(
          keptVersions === undefined
            ? Effect.succeed(undefined)
            : keptVersions.read(
                read.taskId,
                read.seq,
                () => revisionStanding(read),
                Effect.succeed(undefined),
              ),
          (revision) =>
            revision === undefined ? read : { ...read, body: revision.description.body },
        ),
      within: ({ taskId }, write) =>
        drawnWhileWritten(taskId, write, (answer) =>
          answer.restored ? WRITE_OUTCOME.KEPT : WRITE_OUTCOME.REFUSED,
        ),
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
    TASKS_EDIT: declaredWrite(dependencies.pool, descriptionWritten.edited, {
      within: ({ taskId }, write) => drawnWhileWritten(taskId, write, editOutcome),
    }),
  };

  const descriptionQueued = (taskId: string) =>
    dependencies.pool
      .queued()
      .some(
        (entry) =>
          DESCRIPTION_QUEUED.has(entry.name) &&
          isTaskInput(entry.input) &&
          entry.input.taskId === taskId,
      );

  const queueLetGo = (taskId: string) =>
    Effect.scoped(
      Effect.gen(function* () {
        const moved = yield* Stream.toPull(dependencies.pool.queueMoves);

        while (descriptionQueued(taskId)) yield* Effect.ignore(moved);
      }),
    );

  function draftSent(draft: DescriptionDraft): Effect.Effect<void, unknown> {
    const { id: taskId, draft: value, base, anchors } = draft;
    const description = { base, value };

    const edit: DescriptionEditRequest =
      anchors === undefined
        ? { description, exactBase: true }
        : { description, comments: anchors, exactBase: true };

    return Effect.flatMap(taskActs.TASKS_EDIT({ taskId, edit }), (answer) => {
      if (!("conflict" in answer)) return Effect.void;

      return answer.conflict.current === value
        ? drafts.settled(taskId, value)
        : Effect.asVoid(drafts.kept(draftOf(taskId, edit, answer.conflict)));
    });
  }

  function resentDraft(draft: DescriptionDraft): Effect.Effect<void> {
    return Effect.ignore(
      Effect.gen(function* () {
        yield* queueLetGo(draft.id);

        const still = (yield* drafts.waited).find(
          (each) => each.id === draft.id && each.draft === draft.draft,
        );

        if (still !== undefined) yield* draftSent(still);
      }),
    );
  }

  const methods: HostMethodTable = {
    [GATEWAY_METHOD.TASKS_RESYNC]: () =>
      Effect.gen(function* () {
        yield* resendQueued;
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
        yield* resendQueued;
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

        return yield* pageRead(read);
      }),
  };

  const taskFollows: HostActTable<typeof TASKS_FOLLOWS> = {
    TASKS_SETTLED_FOLLOW: { hold: ({ workspaceId }) => settledRuns.hold(workspaceId) },
    TASKS_PERSON_PAGE_FOLLOW: {
      hold: (key) => personPages.hold(new PersonPageKey(key)),
      retry: (key) =>
        Effect.suspend(() => {
          const page = new PersonPageKey(key);
          MutableHashMap.remove(personCursors, page);

          return personPages.retry(page);
        }),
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
          Effect.andThen(openedOutside(taskId), relationsOpened(taskId, !syncsTasks())),
          Effect.andThen(taskFollowed(taskId), documents.hold(taskId)),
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
    workspaces: {
      view: () => view,
      reaches,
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
      yield* settledRuns.open;
      yield* repositoryLists.open;
      yield* repositoryFiles.files.open;
      yield* repositoryFiles.folders.open;
      yield* repositoryFiles.paths.open;
      yield* documents.open;

      if (!gate()) return laid();
      yield* standOnLocal;
      yield* followAccount;
    }),
    listed,
    listLaid: Effect.suspend(() => Deferred.await(listLaid)),
    draftsOpened: drafts.opened,
    draftsResent: Effect.flatMap(drafts.waited, (waiting) =>
      Effect.forEach(waiting, (draft) => FiberSet.run(resends, resentDraft(draft)), {
        discard: true,
      }),
    ),
    draftsForgotten: Effect.andThen(FiberSet.clear(resends), drafts.forgotten),
    queueable: [
      anyWrite(started),
      anyWrite(renamed),
      anyWrite(descriptionWritten.edited),
      anyWrite(descriptionWritten.restored),
      anyWrite(stood),
      anyWrite(pinned),
      anyWrite(sidebarWritten.pinned),
      anyWrite(sidebarWritten.sectionsWritten),
    ],
    pullRequestListings: Effect.map(PubSub.subscribe(listings), Stream.fromSubscription),
    agentsListed: () => listedBefore?.taskAgents,
    reaches,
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
      yield* settledRuns.end;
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

      for (const taskId of followedTasks.keys()) followsWaiting.add(taskId);

      yield* FiberMap.clear(rowFollows);
      yield* FiberMap.clear(relationFollows);
      followedAt.clear();
      rowsCursors.clear();
      relationsCursors.clear();
      MutableHashMap.clear(personCursors);
      MutableHashMap.clear(personSets);
      MutableHashSet.clear(peopleWaiting);
      yield* FiberMap.clear(settledRunReads);
      settledRunsOn.clear();
      settledCursors.clear();
      settledWaiting.clear();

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
          laid();
          listLaid = Deferred.makeUnsafe<void>();
        }),
      );
    }),
    lifetime: Effect.void,
  };
});
