import { AGENT_KIND } from "@repo/wire/agents";
import { INBOX_STATUS } from "@repo/wire/inbox";
import { TASK_SETTLED } from "@repo/wire/tasks";
import type { Effect } from "effect";

export const ENTITY_KIND = {
  TURN: "turn",
  MESSAGE: "message",
  PLAN: "plan",
  AGENT: "agent",
  MANAGER_THREAD: "manager_thread",
  TRANSCRIPT_HEAD: "transcript_head",
  INBOX_THREAD: "inbox_thread",
  INBOX_MESSAGE: "inbox_message",
  TASK_RECORD: "task_record",
  COMMENT_THREAD: "comment_thread",
  PAGE: "page",
  REVISION: "revision",
} as const;

export type EntityKind = (typeof ENTITY_KIND)[keyof typeof ENTITY_KIND];

export type ViewportKind = Exclude<
  EntityKind,
  typeof ENTITY_KIND.TRANSCRIPT_HEAD | typeof ENTITY_KIND.TASK_RECORD | typeof ENTITY_KIND.REVISION
>;

export const UNSEQUENCED = Number.MAX_SAFE_INTEGER;

export interface TurnColumns {
  readonly id: string;
  readonly agentId: string;
  readonly call: string;
  readonly seq: number;
}

interface AskedBy {
  readonly agentId?: string | undefined;
}

export interface MessageColumns {
  readonly id: string;
  readonly agentId: string | null;
  readonly itemId: string | null;
  readonly chatId: string | null;
  readonly threadRoot: string | null;
  readonly topLevel: boolean;
  readonly seq: number;
  readonly clientKey: string | null;
  readonly pinnedAt: number | null;
  readonly item?: AskedBy | null | undefined;
}

interface AskedIn {
  readonly agentId: string;
}

export interface PlanColumns {
  readonly id: string;
  readonly workspaceId: string;
  readonly parentTaskId?: string | null;
  readonly number?: number | undefined;
  readonly status: string;
  readonly pinnedAt?: number | null;
  readonly createdAt: number;
  readonly updatedAt: number;
  readonly ownerId?: string | null;
  readonly assigneeId?: string | null;
  readonly creatorAgentId?: string | null;
  readonly managerAgentId?: string | null;
  readonly fromMessage?: AskedIn | null | undefined;
}

export interface AgentColumns {
  readonly id: string;
  readonly workspaceId: string;
  readonly taskId: string | null;
  readonly kind?: string | undefined;
  readonly archivedAt: number | null;
  readonly createdAt: number;
  readonly starterId: string;
  readonly worksFor?: readonly string[] | null;
  readonly startedByAgentId?: string | null;
  readonly fromMessage?: AskedIn | null | undefined;
}

interface ManagerThreadColumns {
  readonly id: string;
  readonly agentId: string;
  readonly latestSeq: number;
}

interface KeyedColumns {
  readonly id: string;
}

export interface InboxThreadColumns {
  readonly id: string;
  readonly agentId: string;
  readonly taskId: string | null;
  readonly status: string;
  readonly unread?: boolean | undefined;
  readonly remindAt?: number | undefined;
  readonly updatedAt: number;
}

export interface InboxMessageColumns {
  readonly id: string;
  readonly threadId: string;
  readonly createdAt: number;
}

export interface CommentThreadColumns {
  readonly id: string;
  readonly taskId?: string | null;
  readonly page?: { readonly id: string } | null | undefined;
  readonly createdAt: number;
}

export interface PageColumns {
  readonly id: string;
  readonly taskId?: string | null;
  readonly agentId?: string | null;
  readonly at: number;
}

export interface EntityRows {
  readonly turn: TurnColumns;
  readonly message: MessageColumns;
  readonly plan: PlanColumns;
  readonly agent: AgentColumns;
  readonly manager_thread: ManagerThreadColumns;
  readonly transcript_head: KeyedColumns;
  readonly inbox_thread: InboxThreadColumns;
  readonly inbox_message: InboxMessageColumns;
  readonly task_record: KeyedColumns;
  readonly comment_thread: CommentThreadColumns;
  readonly page: PageColumns;
  readonly revision: KeyedColumns;
}

export const TURN_VIEWPORT = { TRANSCRIPT: "transcript" } as const;

export const MESSAGE_VIEWPORT = {
  CHAT: "chat",
  THREAD: "thread",
  ROOT: "root",
  ITEM: "item",
  PINNED: "pinned",
  ASKED: "asked",
  UNSENT: "unsent",
} as const;

export const PLAN_VIEWPORT = {
  OPEN: "open",
  PINNED: "pinned",
  OPEN_OR_PINNED: "open_or_pinned",
  CHILDREN: "children",
  WORKSPACE: "workspace",
  RECENT: "recent",
  NUMBER: "number",
  PERSON: "person",
  ABOUT_AGENT: "about_agent",
  ASKED_IN: "asked_in",
} as const;

export const AGENT_VIEWPORT = {
  WORKSPACE: "workspace",
  WITH_ARCHIVED: "with_archived",
  MANAGERS: "managers",
  TASK: "task",
  WORKING_FOR: "working_for",
  STARTED_BY: "started_by",
  ASKED_IN: "asked_in",
} as const;

export const MANAGER_THREAD_VIEWPORT = { WHOLE: "whole", AGENT: "agent" } as const;

export const INBOX_THREAD_VIEWPORT = {
  ATTENTION: "attention",
  WHOLE: "whole",
  AGENT: "agent",
  TASK: "task",
} as const;

export const INBOX_MESSAGE_VIEWPORT = { THREAD: "thread" } as const;

export const COMMENT_THREAD_VIEWPORT = { TASK: "task", PAGE: "page" } as const;

export const PAGE_VIEWPORT = { TASK: "task", AGENT: "agent" } as const;

interface MaybeInWorkspace {
  readonly workspaceId: string | undefined;
}

interface ViewportWheres {
  readonly turn: {
    readonly by: typeof TURN_VIEWPORT.TRANSCRIPT;
    readonly agentId: string;
    readonly call: string;
  };
  readonly message:
    | { readonly by: typeof MESSAGE_VIEWPORT.CHAT; readonly agentId: string }
    | {
        readonly by: typeof MESSAGE_VIEWPORT.THREAD;
        readonly agentId: string;
        readonly root: string;
      }
    | {
        readonly by: typeof MESSAGE_VIEWPORT.ROOT;
        readonly agentId: string;
        readonly root: string;
      }
    | { readonly by: typeof MESSAGE_VIEWPORT.ITEM; readonly itemId: string }
    | { readonly by: typeof MESSAGE_VIEWPORT.PINNED; readonly agentId: string }
    | { readonly by: typeof MESSAGE_VIEWPORT.ASKED; readonly agentId: string }
    | { readonly by: typeof MESSAGE_VIEWPORT.UNSENT };
  readonly plan:
    | { readonly by: typeof PLAN_VIEWPORT.OPEN; readonly workspaceId: string }
    | { readonly by: typeof PLAN_VIEWPORT.PINNED; readonly workspaceId: string }
    | { readonly by: typeof PLAN_VIEWPORT.CHILDREN; readonly parentTaskId: string }
    | ({ readonly by: typeof PLAN_VIEWPORT.OPEN_OR_PINNED } & MaybeInWorkspace)
    | ({ readonly by: typeof PLAN_VIEWPORT.WORKSPACE } & MaybeInWorkspace)
    | { readonly by: typeof PLAN_VIEWPORT.RECENT; readonly since: number }
    | { readonly by: typeof PLAN_VIEWPORT.NUMBER; readonly number: number }
    | ({ readonly by: typeof PLAN_VIEWPORT.PERSON; readonly userId: string } & MaybeInWorkspace)
    | ({
        readonly by: typeof PLAN_VIEWPORT.ABOUT_AGENT;
        readonly agentId: string;
      } & MaybeInWorkspace)
    | { readonly by: typeof PLAN_VIEWPORT.ASKED_IN; readonly agentId: string };
  readonly agent:
    | ({ readonly by: typeof AGENT_VIEWPORT.WORKSPACE } & MaybeInWorkspace)
    | ({ readonly by: typeof AGENT_VIEWPORT.WITH_ARCHIVED } & MaybeInWorkspace)
    | { readonly by: typeof AGENT_VIEWPORT.MANAGERS; readonly workspaceId: string }
    | { readonly by: typeof AGENT_VIEWPORT.TASK; readonly taskId: string }
    | ({
        readonly by: typeof AGENT_VIEWPORT.WORKING_FOR;
        readonly userId: string;
      } & MaybeInWorkspace)
    | { readonly by: typeof AGENT_VIEWPORT.STARTED_BY; readonly agentId: string }
    | { readonly by: typeof AGENT_VIEWPORT.ASKED_IN; readonly agentId: string };
  readonly manager_thread:
    | { readonly by: typeof MANAGER_THREAD_VIEWPORT.WHOLE }
    | { readonly by: typeof MANAGER_THREAD_VIEWPORT.AGENT; readonly agentId: string };
  readonly inbox_thread:
    | { readonly by: typeof INBOX_THREAD_VIEWPORT.ATTENTION }
    | { readonly by: typeof INBOX_THREAD_VIEWPORT.WHOLE }
    | { readonly by: typeof INBOX_THREAD_VIEWPORT.AGENT; readonly agentId: string }
    | { readonly by: typeof INBOX_THREAD_VIEWPORT.TASK; readonly taskId: string };
  readonly inbox_message: {
    readonly by: typeof INBOX_MESSAGE_VIEWPORT.THREAD;
    readonly threadId: string;
  };
  readonly comment_thread:
    | { readonly by: typeof COMMENT_THREAD_VIEWPORT.TASK; readonly taskId: string }
    | { readonly by: typeof COMMENT_THREAD_VIEWPORT.PAGE; readonly pageId: string };
  readonly page:
    | { readonly by: typeof PAGE_VIEWPORT.TASK; readonly taskId: string }
    | { readonly by: typeof PAGE_VIEWPORT.AGENT; readonly agentId: string };
}

export interface ViewportScope<Kind extends ViewportKind = ViewportKind> {
  readonly kind: Kind;
  readonly where: ViewportWheres[Kind];
}

export interface ViewportCursor {
  readonly at: number;
  readonly id: string;
}

export interface ViewportQuery<Kind extends ViewportKind = ViewportKind>
  extends ViewportScope<Kind> {
  readonly limit: number;
  readonly after?: ViewportCursor | undefined;
}

export type ViewportResult<Row> = { readonly rows: readonly Row[] } & (
  | { readonly hasMore: true; readonly nextCursor: ViewportCursor }
  | { readonly hasMore: false; readonly nextCursor: undefined }
);

export interface QueryEngine<Rows extends EntityRows, Failure> {
  readonly viewport: <Kind extends ViewportKind>(
    query: ViewportQuery<Kind>,
  ) => Effect.Effect<ViewportResult<Rows[Kind]>, Failure>;
  readonly count: <Kind extends ViewportKind>(
    scope: ViewportScope<Kind>,
  ) => Effect.Effect<number, Failure>;
  readonly threadsSaying: (
    tokens: readonly string[],
  ) => Effect.Effect<ReadonlyMap<string, readonly string[]>, Failure>;
}

export interface SyncCursorName {
  readonly read: string;
  readonly workspace: string | undefined;
}

export interface SyncCursor extends SyncCursorName {
  readonly value: string;
}

interface TakenRows {
  readonly takenAt?: bigint | undefined;
  readonly cursor?: SyncCursor | undefined;
}

export interface KindWriteBatch<Rows extends EntityRows, Kind extends EntityKind>
  extends TakenRows {
  readonly kind: Kind;
  readonly upserts: readonly Rows[Kind][];
  readonly deletes: readonly string[];
}

export type EntityWriteBatch<Rows extends EntityRows> = {
  [Kind in EntityKind]: KindWriteBatch<Rows, Kind>;
}[EntityKind];

type LastingScopeKind = typeof ENTITY_KIND.TURN | typeof ENTITY_KIND.MESSAGE;

type PickedMessages =
  | typeof MESSAGE_VIEWPORT.ROOT
  | typeof MESSAGE_VIEWPORT.PINNED
  | typeof MESSAGE_VIEWPORT.ASKED
  | typeof MESSAGE_VIEWPORT.UNSENT;

interface ScopeReplacement<Rows extends EntityRows, Kind extends LastingScopeKind>
  extends TakenRows {
  readonly scope: {
    readonly kind: Kind;
    readonly where: Exclude<ViewportWheres[Kind], { readonly by: PickedMessages }>;
  };
  readonly rows: readonly Rows[Kind][];
}

export interface RowStore<Rows extends EntityRows, Failure> {
  readonly getByKeys: <Kind extends EntityKind>(
    kind: Kind,
    keys: readonly string[],
  ) => Effect.Effect<ReadonlyMap<string, Rows[Kind]>, Failure>;
  readonly commit: (batches: readonly EntityWriteBatch<Rows>[]) => Effect.Effect<void, Failure>;
  readonly replaceScope: <Kind extends LastingScopeKind>(
    replacement: ScopeReplacement<Rows, Kind>,
  ) => Effect.Effect<void, Failure>;
  readonly getCursor: (name: SyncCursorName) => Effect.Effect<string | undefined, Failure>;
  readonly reset: Effect.Effect<void, Failure>;
}

const SETTLED: ReadonlySet<string> = new Set(TASK_SETTLED);

function isOpen({ status }: PlanColumns): boolean {
  return !SETTLED.has(status);
}

function isPinned({ pinnedAt }: PlanColumns): boolean {
  return (pinnedAt ?? null) !== null;
}

function inWorkspace(where: MaybeInWorkspace, row: { readonly workspaceId: string }): boolean {
  return where.workspaceId === undefined || row.workspaceId === where.workspaceId;
}

function workedForBy({ worksFor, starterId }: AgentColumns): readonly string[] {
  return worksFor ?? [starterId];
}

type HeldBy = {
  readonly [Kind in ViewportKind]: (where: ViewportWheres[Kind], row: EntityRows[Kind]) => boolean;
};

const HELD_BY: HeldBy = {
  turn: (where, row) => row.agentId === where.agentId && row.call === where.call,
  message: (where, row) => {
    switch (where.by) {
      case MESSAGE_VIEWPORT.CHAT:
        return row.agentId === where.agentId && row.topLevel;
      case MESSAGE_VIEWPORT.THREAD:
        return row.agentId === where.agentId && row.threadRoot === where.root;
      case MESSAGE_VIEWPORT.ROOT:
        return row.agentId === where.agentId && row.chatId === where.root;
      case MESSAGE_VIEWPORT.ITEM:
        return row.itemId === where.itemId;
      case MESSAGE_VIEWPORT.PINNED:
        return row.agentId === where.agentId && row.pinnedAt !== null;
      case MESSAGE_VIEWPORT.ASKED:
        return row.item?.agentId === where.agentId;
      case MESSAGE_VIEWPORT.UNSENT:
        return row.seq === UNSEQUENCED && row.itemId !== null;
    }
  },
  plan: (where, row) => {
    switch (where.by) {
      case PLAN_VIEWPORT.OPEN:
        return row.workspaceId === where.workspaceId && isOpen(row);
      case PLAN_VIEWPORT.PINNED:
        return row.workspaceId === where.workspaceId && isPinned(row);
      case PLAN_VIEWPORT.CHILDREN:
        return row.parentTaskId === where.parentTaskId;
      case PLAN_VIEWPORT.OPEN_OR_PINNED:
        return inWorkspace(where, row) && (isOpen(row) || isPinned(row));
      case PLAN_VIEWPORT.WORKSPACE:
        return inWorkspace(where, row);
      case PLAN_VIEWPORT.RECENT:
        return row.updatedAt >= where.since || isOpen(row);
      case PLAN_VIEWPORT.NUMBER:
        return row.number === where.number;
      case PLAN_VIEWPORT.PERSON:
        return (
          inWorkspace(where, row) &&
          (row.assigneeId === where.userId || row.ownerId === where.userId)
        );
      case PLAN_VIEWPORT.ABOUT_AGENT:
        return (
          inWorkspace(where, row) &&
          (row.creatorAgentId === where.agentId || row.managerAgentId === where.agentId)
        );
      case PLAN_VIEWPORT.ASKED_IN:
        return row.fromMessage?.agentId === where.agentId;
    }
  },
  agent: (where, row) => {
    switch (where.by) {
      case AGENT_VIEWPORT.WORKSPACE:
        return inWorkspace(where, row) && row.archivedAt === null;
      case AGENT_VIEWPORT.WITH_ARCHIVED:
        return inWorkspace(where, row);
      case AGENT_VIEWPORT.MANAGERS:
        return (
          row.workspaceId === where.workspaceId &&
          row.kind === AGENT_KIND.MANAGER &&
          row.taskId === null &&
          row.archivedAt === null
        );
      case AGENT_VIEWPORT.TASK:
        return row.taskId === where.taskId;
      case AGENT_VIEWPORT.WORKING_FOR:
        return (
          inWorkspace(where, row) &&
          row.archivedAt === null &&
          workedForBy(row).includes(where.userId)
        );
      case AGENT_VIEWPORT.STARTED_BY:
        return row.startedByAgentId === where.agentId && row.archivedAt === null;
      case AGENT_VIEWPORT.ASKED_IN:
        return row.fromMessage?.agentId === where.agentId;
    }
  },
  manager_thread: (where, row) =>
    where.by === MANAGER_THREAD_VIEWPORT.WHOLE || row.agentId === where.agentId,
  inbox_thread: (where, row) => {
    switch (where.by) {
      case INBOX_THREAD_VIEWPORT.ATTENTION:
        return (
          row.status === INBOX_STATUS.OPEN || Boolean(row.unread) || (row.remindAt ?? null) !== null
        );
      case INBOX_THREAD_VIEWPORT.WHOLE:
        return true;
      case INBOX_THREAD_VIEWPORT.AGENT:
        return row.agentId === where.agentId;
      case INBOX_THREAD_VIEWPORT.TASK:
        return row.taskId === where.taskId;
    }
  },
  inbox_message: (where, row) => row.threadId === where.threadId,
  comment_thread: (where, row) => {
    switch (where.by) {
      case COMMENT_THREAD_VIEWPORT.TASK:
        return row.taskId === where.taskId && row.page == null;
      case COMMENT_THREAD_VIEWPORT.PAGE:
        return row.page?.id === where.pageId;
    }
  },
  page: (where, row) =>
    where.by === PAGE_VIEWPORT.TASK ? row.taskId === where.taskId : row.agentId === where.agentId,
};

type PlacedAt = {
  readonly [Kind in ViewportKind]: (row: EntityRows[Kind]) => number;
};

const PLACED_AT: PlacedAt = {
  turn: (row) => row.seq,
  message: (row) => row.seq,
  plan: (row) => row.createdAt,
  agent: (row) => row.createdAt,
  manager_thread: (row) => row.latestSeq,
  inbox_thread: (row) => row.updatedAt,
  inbox_message: (row) => row.createdAt,
  comment_thread: (row) => row.createdAt,
  page: (row) => row.at,
};

const DIRECTION = {
  turn: -1,
  message: -1,
  plan: -1,
  agent: 1,
  manager_thread: -1,
  inbox_thread: -1,
  inbox_message: -1,
  comment_thread: 1,
  page: -1,
} as const satisfies Record<ViewportKind, 1 | -1>;

function byId(one: string, other: string): number {
  if (one === other) return 0;

  return one < other ? -1 : 1;
}

export function viewportCursorOf<Kind extends ViewportKind>(
  kind: Kind,
  row: EntityRows[Kind],
): ViewportCursor {
  return { at: PLACED_AT[kind](row), id: row.id };
}

export function scopeHolds<Kind extends ViewportKind>(
  { kind, where }: ViewportScope<Kind>,
  row: EntityRows[Kind],
): boolean {
  return HELD_BY[kind](where, row);
}

function workspaceIds({ workspaceId }: MaybeInWorkspace): readonly string[] {
  return workspaceId === undefined ? [] : [workspaceId];
}

type ScopeIds = {
  readonly [Kind in ViewportKind]: (where: ViewportWheres[Kind]) => readonly string[];
};

const SCOPE_ID: ScopeIds = {
  turn: ({ by, agentId, call }) => [by, agentId, call],
  message: (where) => {
    switch (where.by) {
      case MESSAGE_VIEWPORT.CHAT:
      case MESSAGE_VIEWPORT.PINNED:
      case MESSAGE_VIEWPORT.ASKED:
        return [where.by, where.agentId];
      case MESSAGE_VIEWPORT.UNSENT:
        return [where.by];
      case MESSAGE_VIEWPORT.ROOT:
      case MESSAGE_VIEWPORT.THREAD:
        return [where.by, where.agentId, where.root];
      case MESSAGE_VIEWPORT.ITEM:
        return [where.by, where.itemId];
    }
  },
  plan: (where) => {
    switch (where.by) {
      case PLAN_VIEWPORT.OPEN:
      case PLAN_VIEWPORT.PINNED:
      case PLAN_VIEWPORT.OPEN_OR_PINNED:
      case PLAN_VIEWPORT.WORKSPACE:
        return [where.by, ...workspaceIds(where)];
      case PLAN_VIEWPORT.CHILDREN:
        return [where.by, where.parentTaskId];
      case PLAN_VIEWPORT.RECENT:
        return [where.by];
      case PLAN_VIEWPORT.NUMBER:
        return [where.by, String(where.number)];
      case PLAN_VIEWPORT.PERSON:
        return [where.by, where.userId, ...workspaceIds(where)];
      case PLAN_VIEWPORT.ABOUT_AGENT:
        return [where.by, where.agentId, ...workspaceIds(where)];
      case PLAN_VIEWPORT.ASKED_IN:
        return [where.by, where.agentId];
    }
  },
  agent: (where) => {
    switch (where.by) {
      case AGENT_VIEWPORT.WORKSPACE:
      case AGENT_VIEWPORT.WITH_ARCHIVED:
      case AGENT_VIEWPORT.MANAGERS:
        return [where.by, ...workspaceIds(where)];
      case AGENT_VIEWPORT.TASK:
        return [where.by, where.taskId];
      case AGENT_VIEWPORT.WORKING_FOR:
        return [where.by, where.userId, ...workspaceIds(where)];
      case AGENT_VIEWPORT.STARTED_BY:
      case AGENT_VIEWPORT.ASKED_IN:
        return [where.by, where.agentId];
    }
  },
  manager_thread: (where) =>
    where.by === MANAGER_THREAD_VIEWPORT.AGENT ? [where.by, where.agentId] : [where.by],
  inbox_thread: (where) => {
    switch (where.by) {
      case INBOX_THREAD_VIEWPORT.ATTENTION:
      case INBOX_THREAD_VIEWPORT.WHOLE:
        return [where.by];
      case INBOX_THREAD_VIEWPORT.AGENT:
        return [where.by, where.agentId];
      case INBOX_THREAD_VIEWPORT.TASK:
        return [where.by, where.taskId];
    }
  },
  inbox_message: ({ by, threadId }) => [by, threadId],
  comment_thread: (where) =>
    where.by === COMMENT_THREAD_VIEWPORT.TASK ? [where.by, where.taskId] : [where.by, where.pageId],
  page: (where) =>
    where.by === PAGE_VIEWPORT.TASK ? [where.by, where.taskId] : [where.by, where.agentId],
};

export function viewportScopeId<Kind extends ViewportKind>({
  kind,
  where,
}: ViewportScope<Kind>): string {
  return JSON.stringify(SCOPE_ID[kind](where));
}

export function rowScopeId(id: string): string {
  return JSON.stringify(["row", id]);
}

export const INBOX_SEARCH_SCOPE_ID = JSON.stringify(["search"]);

function viewportIdsNear<Kind extends ViewportKind>(
  kind: Kind,
  near: (row: EntityRows[Kind]) => readonly ViewportWheres[Kind][],
): (row: EntityRows[Kind]) => readonly string[] {
  return (row) =>
    near(row)
      .filter((where) => HELD_BY[kind](where, row))
      .map((where) => viewportScopeId({ kind, where }));
}

const inboxMessageViewportIds = viewportIdsNear(ENTITY_KIND.INBOX_MESSAGE, ({ threadId }) => [
  { by: INBOX_MESSAGE_VIEWPORT.THREAD, threadId },
]);

function each<Value extends string | number, Where>(
  values: readonly (Value | null | undefined)[],
  whereOf: (value: Value) => Where,
): readonly Where[] {
  return values.flatMap((value) => (value == null ? [] : [whereOf(value)]));
}

type ViewportIds = {
  readonly [Kind in EntityKind]: (row: EntityRows[Kind]) => readonly string[];
};

const VIEWPORT_IDS: ViewportIds = {
  turn: viewportIdsNear(ENTITY_KIND.TURN, ({ agentId, call }) => [
    { by: TURN_VIEWPORT.TRANSCRIPT, agentId, call },
  ]),
  message: viewportIdsNear(ENTITY_KIND.MESSAGE, ({ agentId, itemId, chatId, threadRoot, item }) => [
    { by: MESSAGE_VIEWPORT.UNSENT },
    ...(agentId === null
      ? []
      : [
          { by: MESSAGE_VIEWPORT.CHAT, agentId },
          { by: MESSAGE_VIEWPORT.PINNED, agentId },
        ]),
    ...(agentId === null || threadRoot === null
      ? []
      : [{ by: MESSAGE_VIEWPORT.THREAD, agentId, root: threadRoot }]),
    ...(agentId === null || chatId === null
      ? []
      : [{ by: MESSAGE_VIEWPORT.ROOT, agentId, root: chatId }]),
    ...each([item?.agentId], (askedBy) => ({ by: MESSAGE_VIEWPORT.ASKED, agentId: askedBy })),
    ...(itemId === null ? [] : [{ by: MESSAGE_VIEWPORT.ITEM, itemId }]),
  ]),
  plan: viewportIdsNear(ENTITY_KIND.PLAN, (row) => [
    { by: PLAN_VIEWPORT.OPEN, workspaceId: row.workspaceId },
    { by: PLAN_VIEWPORT.PINNED, workspaceId: row.workspaceId },
    { by: PLAN_VIEWPORT.RECENT, since: Number.NEGATIVE_INFINITY },
    ...each([row.parentTaskId], (parentTaskId) => ({ by: PLAN_VIEWPORT.CHILDREN, parentTaskId })),
    ...each([row.number], (number) => ({ by: PLAN_VIEWPORT.NUMBER, number })),
    ...each([row.fromMessage?.agentId], (agentId) => ({ by: PLAN_VIEWPORT.ASKED_IN, agentId })),
    ...[row.workspaceId, undefined].flatMap((workspaceId) => [
      { by: PLAN_VIEWPORT.OPEN_OR_PINNED, workspaceId },
      { by: PLAN_VIEWPORT.WORKSPACE, workspaceId },
      ...each([row.assigneeId, row.ownerId], (userId) => ({
        by: PLAN_VIEWPORT.PERSON,
        userId,
        workspaceId,
      })),
      ...each([row.creatorAgentId, row.managerAgentId], (agentId) => ({
        by: PLAN_VIEWPORT.ABOUT_AGENT,
        agentId,
        workspaceId,
      })),
    ]),
  ]),
  agent: viewportIdsNear(ENTITY_KIND.AGENT, (row) => [
    { by: AGENT_VIEWPORT.MANAGERS, workspaceId: row.workspaceId },
    ...each([row.taskId], (taskId) => ({ by: AGENT_VIEWPORT.TASK, taskId })),
    ...each([row.startedByAgentId], (agentId) => ({ by: AGENT_VIEWPORT.STARTED_BY, agentId })),
    ...each([row.fromMessage?.agentId], (agentId) => ({ by: AGENT_VIEWPORT.ASKED_IN, agentId })),
    ...[row.workspaceId, undefined].flatMap((workspaceId) => [
      { by: AGENT_VIEWPORT.WORKSPACE, workspaceId },
      { by: AGENT_VIEWPORT.WITH_ARCHIVED, workspaceId },
      ...workedForBy(row).map((userId) => ({
        by: AGENT_VIEWPORT.WORKING_FOR,
        userId,
        workspaceId,
      })),
    ]),
  ]),
  manager_thread: viewportIdsNear(ENTITY_KIND.MANAGER_THREAD, ({ agentId }) => [
    { by: MANAGER_THREAD_VIEWPORT.WHOLE },
    { by: MANAGER_THREAD_VIEWPORT.AGENT, agentId },
  ]),
  transcript_head: () => [],
  inbox_thread: viewportIdsNear(ENTITY_KIND.INBOX_THREAD, ({ agentId, taskId }) => [
    { by: INBOX_THREAD_VIEWPORT.ATTENTION },
    { by: INBOX_THREAD_VIEWPORT.WHOLE },
    { by: INBOX_THREAD_VIEWPORT.AGENT, agentId },
    ...(taskId === null ? [] : [{ by: INBOX_THREAD_VIEWPORT.TASK, taskId }]),
  ]),
  inbox_message: (row) => [...inboxMessageViewportIds(row), INBOX_SEARCH_SCOPE_ID],
  task_record: () => [],
  comment_thread: viewportIdsNear(ENTITY_KIND.COMMENT_THREAD, (row) => [
    ...each([row.taskId], (taskId) => ({ by: COMMENT_THREAD_VIEWPORT.TASK, taskId })),
    ...each([row.page?.id], (pageId) => ({ by: COMMENT_THREAD_VIEWPORT.PAGE, pageId })),
  ]),
  page: viewportIdsNear(ENTITY_KIND.PAGE, (row) => [
    ...each([row.taskId], (taskId) => ({ by: PAGE_VIEWPORT.TASK, taskId })),
    ...each([row.agentId], (agentId) => ({ by: PAGE_VIEWPORT.AGENT, agentId })),
  ]),
  revision: () => [],
};

export function scopeIdsOf<Kind extends EntityKind>(
  kind: Kind,
  row: EntityRows[Kind],
): readonly string[] {
  return [rowScopeId(row.id), ...VIEWPORT_IDS[kind](row)];
}

export function replacedBy(laid: MessageColumns, landed: MessageColumns): boolean {
  return (
    laid.seq === UNSEQUENCED &&
    landed.seq !== UNSEQUENCED &&
    laid.clientKey !== null &&
    laid.clientKey === landed.clientKey &&
    laid.agentId === landed.agentId &&
    (laid.itemId === null || laid.itemId === landed.itemId)
  );
}

export function viewportSort<Kind extends ViewportKind>(
  kind: Kind,
): (one: EntityRows[Kind], other: EntityRows[Kind]) => number {
  const placedAt = PLACED_AT[kind];
  const direction = DIRECTION[kind];

  return (one, other) => direction * (placedAt(one) - placedAt(other) || byId(one.id, other.id));
}

export function viewportPredicate<Kind extends ViewportKind>(
  query: ViewportQuery<Kind>,
): (row: EntityRows[Kind]) => boolean {
  const { kind, after } = query;

  if (after === undefined) return (row) => scopeHolds(query, row);
  const placedAt = PLACED_AT[kind];
  const direction = DIRECTION[kind];

  return (row) =>
    scopeHolds(query, row) && direction * (placedAt(row) - after.at || byId(row.id, after.id)) > 0;
}
