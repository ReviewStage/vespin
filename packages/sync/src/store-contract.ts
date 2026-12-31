import { TASK_SETTLED } from "@repo/wire/tasks";
import type { Effect } from "effect";

export const ENTITY_KIND = {
  TURN: "turn",
  MESSAGE: "message",
  PLAN: "plan",
  AGENT: "agent",
} as const;

export type EntityKind = (typeof ENTITY_KIND)[keyof typeof ENTITY_KIND];

export interface TurnColumns {
  readonly id: string;
  readonly agentId: string;
  readonly call: string;
  readonly seq: number;
}

export interface MessageColumns {
  readonly id: string;
  readonly agentId: string | null;
  readonly itemId: string | null;
  readonly threadRoot: string | null;
  readonly topLevel: boolean;
  readonly seq: number;
}

export interface PlanColumns {
  readonly id: string;
  readonly workspaceId: string;
  readonly parentTaskId?: string | null;
  readonly status: string;
  readonly createdAt: number;
}

export interface AgentColumns {
  readonly id: string;
  readonly workspaceId: string;
  readonly taskId: string | null;
  readonly archivedAt: number | null;
  readonly createdAt: number;
}

export interface EntityRows {
  readonly turn: TurnColumns;
  readonly message: MessageColumns;
  readonly plan: PlanColumns;
  readonly agent: AgentColumns;
}

export const TURN_VIEWPORT = { TRANSCRIPT: "transcript" } as const;

export const MESSAGE_VIEWPORT = { CHAT: "chat", THREAD: "thread", ITEM: "item" } as const;

export const PLAN_VIEWPORT = { OPEN: "open", CHILDREN: "children" } as const;

export const AGENT_VIEWPORT = { WORKSPACE: "workspace", TASK: "task" } as const;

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
    | { readonly by: typeof MESSAGE_VIEWPORT.ITEM; readonly itemId: string };
  readonly plan:
    | { readonly by: typeof PLAN_VIEWPORT.OPEN; readonly workspaceId: string }
    | { readonly by: typeof PLAN_VIEWPORT.CHILDREN; readonly parentTaskId: string };
  readonly agent:
    | { readonly by: typeof AGENT_VIEWPORT.WORKSPACE; readonly workspaceId: string }
    | { readonly by: typeof AGENT_VIEWPORT.TASK; readonly taskId: string };
}

export interface ViewportScope<Kind extends EntityKind = EntityKind> {
  readonly kind: Kind;
  readonly where: ViewportWheres[Kind];
}

export interface ViewportCursor {
  readonly at: number;
  readonly id: string;
}

export interface ViewportQuery<Kind extends EntityKind = EntityKind> extends ViewportScope<Kind> {
  readonly limit: number;
  readonly after?: ViewportCursor | undefined;
}

export type ViewportResult<Row> = { readonly rows: readonly Row[] } & (
  | { readonly hasMore: true; readonly nextCursor: ViewportCursor }
  | { readonly hasMore: false; readonly nextCursor: undefined }
);

export interface QueryEngine<Rows extends EntityRows, Failure> {
  readonly viewport: <Kind extends EntityKind>(
    query: ViewportQuery<Kind>,
  ) => Effect.Effect<ViewportResult<Rows[Kind]>, Failure>;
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

interface ScopeReplacement<Rows extends EntityRows, Kind extends LastingScopeKind>
  extends TakenRows {
  readonly scope: ViewportScope<Kind>;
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

export interface InvalidationScope {
  readonly kind: EntityKind;
  readonly scopeId: string;
}

export const EVERY_SCOPE = "all";

export const INVALIDATION_SOURCE = { SYNC: "sync", OPTIMISTIC: "optimistic" } as const;

type InvalidationSource = (typeof INVALIDATION_SOURCE)[keyof typeof INVALIDATION_SOURCE];

export interface InvalidationEvent {
  readonly kind: EntityKind;
  readonly scopes: ReadonlySet<InvalidationScope["scopeId"]> | typeof EVERY_SCOPE;
  readonly keys: readonly string[];
  readonly source: InvalidationSource;
}

const SETTLED: ReadonlySet<string> = new Set(TASK_SETTLED);

export function invalidates(event: InvalidationEvent, scope: InvalidationScope): boolean {
  return (
    event.kind === scope.kind && (event.scopes === EVERY_SCOPE || event.scopes.has(scope.scopeId))
  );
}

type HeldBy = {
  readonly [Kind in EntityKind]: (where: ViewportWheres[Kind], row: EntityRows[Kind]) => boolean;
};

const HELD_BY: HeldBy = {
  turn: (where, row) => row.agentId === where.agentId && row.call === where.call,
  message: (where, row) => {
    switch (where.by) {
      case MESSAGE_VIEWPORT.CHAT:
        return row.agentId === where.agentId && row.topLevel;
      case MESSAGE_VIEWPORT.THREAD:
        return row.agentId === where.agentId && row.threadRoot === where.root;
      case MESSAGE_VIEWPORT.ITEM:
        return row.itemId === where.itemId;
    }
  },
  plan: (where, row) => {
    switch (where.by) {
      case PLAN_VIEWPORT.OPEN:
        return row.workspaceId === where.workspaceId && !SETTLED.has(row.status);
      case PLAN_VIEWPORT.CHILDREN:
        return row.parentTaskId === where.parentTaskId;
    }
  },
  agent: (where, row) => {
    switch (where.by) {
      case AGENT_VIEWPORT.WORKSPACE:
        return row.workspaceId === where.workspaceId && row.archivedAt === null;
      case AGENT_VIEWPORT.TASK:
        return row.taskId === where.taskId;
    }
  },
};

type PlacedAt = {
  readonly [Kind in EntityKind]: (row: EntityRows[Kind]) => number;
};

const PLACED_AT: PlacedAt = {
  turn: (row) => row.seq,
  message: (row) => row.seq,
  plan: (row) => row.createdAt,
  agent: (row) => row.createdAt,
};

const DIRECTION = { turn: -1, message: -1, plan: -1, agent: 1 } as const satisfies Record<
  EntityKind,
  1 | -1
>;

function byId(one: string, other: string): number {
  if (one === other) return 0;

  return one < other ? -1 : 1;
}

export function viewportCursorOf<Kind extends EntityKind>(
  kind: Kind,
  row: EntityRows[Kind],
): ViewportCursor {
  return { at: PLACED_AT[kind](row), id: row.id };
}

export function scopeHolds<Kind extends EntityKind>(
  { kind, where }: ViewportScope<Kind>,
  row: EntityRows[Kind],
): boolean {
  return HELD_BY[kind](where, row);
}

export function viewportSort<Kind extends EntityKind>(
  kind: Kind,
): (one: EntityRows[Kind], other: EntityRows[Kind]) => number {
  const placedAt = PLACED_AT[kind];
  const direction = DIRECTION[kind];

  return (one, other) => direction * (placedAt(one) - placedAt(other) || byId(one.id, other.id));
}

export function viewportPredicate<Kind extends EntityKind>(
  query: ViewportQuery<Kind>,
): (row: EntityRows[Kind]) => boolean {
  const { kind, after } = query;

  if (after === undefined) return (row) => scopeHolds(query, row);
  const placedAt = PLACED_AT[kind];
  const direction = DIRECTION[kind];

  return (row) =>
    scopeHolds(query, row) && direction * (placedAt(row) - after.at || byId(row.id, after.id)) > 0;
}
