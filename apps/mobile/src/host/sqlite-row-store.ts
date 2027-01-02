import type { SqlStatement } from "@repo/host/account-sql";
import type { SqliteRow, SqliteValue } from "@repo/host/kept-sqlite";
import {
  EVERY_SCOPE,
  INVALIDATION_SOURCE,
  type InvalidationBus,
  type InvalidationEvent,
} from "@repo/sync";
import {
  AGENT_VIEWPORT,
  COMMENT_THREAD_VIEWPORT,
  ENTITY_KIND,
  type EntityKind,
  type EntityRows,
  INBOX_THREAD_VIEWPORT,
  type KindWriteBatch,
  MANAGER_THREAD_VIEWPORT,
  MESSAGE_VIEWPORT,
  PAGE_VIEWPORT,
  PLAN_VIEWPORT,
  type QueryEngine,
  type RowStore,
  type SyncCursor,
  type SyncCursorName,
  scopeIdsOf,
  UNSEQUENCED,
  type ViewportKind,
  type ViewportQuery,
  type ViewportResult,
  type ViewportScope,
  viewportCursorOf,
} from "@repo/sync/store-contract";
import { AGENT_KIND } from "@repo/wire/agents";
import { INBOX_KEPT_WORDS_MOST_TOKENS } from "@repo/wire/inbox";
import { Data, Effect, Predicate } from "effect";
import { type AccountTable, rowUpserted } from "./account-schema.js";
import type { SyncedTables } from "./account-sqlite.js";

class AccountSqliteFailed extends Data.TaggedError("AccountSqliteFailed")<{
  readonly cause: unknown;
}> {}

interface Condition {
  readonly sql: string;
  readonly params: readonly SqliteValue[];
}

interface Matching extends Condition {
  readonly from?: string;
  readonly also?: Condition;
}

type NestedField<Row> = {
  readonly [Field in keyof Row & string]-?: Row[Field] extends FieldValue ? never : Field;
}[keyof Row & string];

interface KindTable<Row> {
  readonly name: AccountTable;
  readonly columns: Readonly<Record<Exclude<keyof Row & string, NestedField<Row>>, string>>;
  readonly nested: Readonly<Record<NestedField<Row>, (row: Row) => SqliteRow>>;
}

interface ViewportTable<Kind extends ViewportKind> {
  readonly placedAt: string;
  readonly newestFirst: boolean;
  readonly matching: (where: ViewportScope<Kind>["where"]) => Matching;
}

type KindTables = { readonly [Kind in EntityKind]: KindTable<EntityRows[Kind]> };

type ViewportTables = { readonly [Kind in ViewportKind]: ViewportTable<Kind> };

const TABLE: KindTables = {
  turn: {
    name: "turns",
    columns: { id: "id", agentId: "agent_id", call: "call", seq: "seq" },
    nested: {},
  },
  message: {
    name: "messages",
    columns: {
      id: "id",
      agentId: "agent_id",
      itemId: "item_id",
      chatId: "chat_id",
      threadRoot: "thread_root",
      topLevel: "top_level",
      seq: "seq",
      clientKey: "client_key",
      pinnedAt: "pinned_at",
    },
    nested: { item: ({ item }) => ({ item_agent_id: item?.agentId ?? null }) },
  },
  plan: {
    name: "tasks",
    columns: {
      id: "id",
      workspaceId: "workspace_id",
      parentTaskId: "parent_task_id",
      number: "number",
      status: "status",
      pinnedAt: "pinned_at",
      createdAt: "created_at",
      updatedAt: "updated_at",
      ownerId: "owner_id",
      assigneeId: "assignee_user_id",
      creatorAgentId: "origin_agent_id",
      managerAgentId: "manager_agent_id",
    },
    nested: {
      fromMessage: ({ fromMessage }) => ({ from_message_agent_id: fromMessage?.agentId ?? null }),
    },
  },
  agent: {
    name: "agents",
    columns: {
      id: "id",
      workspaceId: "workspace_id",
      taskId: "task_id",
      kind: "kind",
      archivedAt: "archived_at",
      createdAt: "created_at",
      starterId: "started_by_user_id",
      startedByAgentId: "started_by_agent_id",
    },
    nested: {
      fromMessage: ({ fromMessage }) => ({ from_message_agent_id: fromMessage?.agentId ?? null }),
      worksFor: () => ({}),
    },
  },
  manager_thread: {
    name: "manager_threads",
    columns: { id: "id", agentId: "agent_id", latestSeq: "latest_seq" },
    nested: {},
  },
  transcript_head: { name: "transcript_heads", columns: { id: "id" }, nested: {} },
  inbox_thread: {
    name: "inbox_threads",
    columns: {
      id: "id",
      agentId: "agent_id",
      taskId: "task_id",
      status: "status",
      unread: "unread",
      remindAt: "remind_at",
      updatedAt: "updated_at",
    },
    nested: {},
  },
  inbox_message: {
    name: "inbox_messages",
    columns: { id: "id", threadId: "thread_id", createdAt: "created_at" },
    nested: {},
  },
  task_record: { name: "task_records", columns: { id: "id" }, nested: {} },
  comment_thread: {
    name: "comment_threads",
    columns: { id: "id", taskId: "task_id", createdAt: "created_at" },
    nested: { page: ({ page }) => ({ page_id: page?.id ?? null }) },
  },
  page: {
    name: "pages",
    columns: { id: "id", taskId: "task_id", agentId: "agent_id", at: "at" },
    nested: {},
  },
  revision: { name: "revisions", columns: { id: "id" }, nested: {} },
};

const WORKED_FOR = `(
  SELECT agent_works_for.user_id, agent_works_for.created_at, agent_works_for.agent_id AS id,
    agents.workspace_id, agents.payload
  FROM agent_works_for JOIN agents ON agents.id = agent_works_for.agent_id
)`;

function within(workspaceId: string | undefined, { sql, params }: Condition): Condition {
  return workspaceId === undefined
    ? { sql: `created_at >= 0 AND ${sql}`, params }
    : { sql: `workspace_id = ? AND ${sql}`, params: [workspaceId, ...params] };
}

const EVERY_ROW: Condition = { sql: "created_at >= 0", params: [] };

const VIEWED: ViewportTables = {
  turn: {
    placedAt: "seq",
    newestFirst: true,
    matching: ({ agentId, call }) => ({
      sql: "agent_id = ? AND call = ?",
      params: [agentId, call],
    }),
  },
  message: {
    placedAt: "seq",
    newestFirst: true,
    matching: (where) => {
      switch (where.by) {
        case MESSAGE_VIEWPORT.CHAT:
          return { sql: "agent_id = ? AND top_level = 1", params: [where.agentId] };
        case MESSAGE_VIEWPORT.THREAD:
          return { sql: "agent_id = ? AND thread_root = ?", params: [where.agentId, where.root] };
        case MESSAGE_VIEWPORT.ROOT:
          return { sql: "agent_id = ? AND chat_id = ?", params: [where.agentId, where.root] };
        case MESSAGE_VIEWPORT.ITEM:
          return { sql: "item_id = ?", params: [where.itemId] };
        case MESSAGE_VIEWPORT.PINNED:
          return { sql: "agent_id = ? AND pinned_at IS NOT NULL", params: [where.agentId] };
        case MESSAGE_VIEWPORT.ASKED:
          return { sql: "item_agent_id = ?", params: [where.agentId] };
        case MESSAGE_VIEWPORT.UNSENT:
          return { sql: `seq = ${UNSEQUENCED} AND item_id IS NOT NULL`, params: [] };
      }
    },
  },
  plan: {
    placedAt: "created_at",
    newestFirst: true,
    matching: (where) => {
      switch (where.by) {
        case PLAN_VIEWPORT.OPEN:
          return { sql: "workspace_id = ? AND is_settled = 0", params: [where.workspaceId] };
        case PLAN_VIEWPORT.PINNED:
          return { sql: "workspace_id = ? AND pinned_at IS NOT NULL", params: [where.workspaceId] };
        case PLAN_VIEWPORT.CHILDREN:
          return { sql: "parent_task_id = ?", params: [where.parentTaskId] };
        case PLAN_VIEWPORT.OPEN_OR_PINNED:
          return {
            ...within(where.workspaceId, { sql: "is_settled = 0", params: [] }),
            also: within(where.workspaceId, {
              sql: "pinned_at IS NOT NULL AND +is_settled = 1",
              params: [],
            }),
          };
        case PLAN_VIEWPORT.WORKSPACE:
          return where.workspaceId === undefined
            ? EVERY_ROW
            : {
                ...within(where.workspaceId, { sql: "is_settled = 0", params: [] }),
                also: within(where.workspaceId, { sql: "is_settled = 1", params: [] }),
              };
        case PLAN_VIEWPORT.RECENT:
          return {
            sql: "created_at >= 0 AND (updated_at >= ? OR is_settled = 0)",
            params: [where.since],
          };
        case PLAN_VIEWPORT.NUMBER:
          return { sql: "number = ?", params: [where.number] };
        case PLAN_VIEWPORT.PERSON:
          return {
            ...within(where.workspaceId, { sql: "assignee_user_id = ?", params: [where.userId] }),
            also: within(where.workspaceId, {
              sql: "owner_id = ? AND assignee_user_id IS NOT ?",
              params: [where.userId, where.userId],
            }),
          };
        case PLAN_VIEWPORT.ABOUT_AGENT:
          return {
            ...within(where.workspaceId, { sql: "origin_agent_id = ?", params: [where.agentId] }),
            also: within(where.workspaceId, {
              sql: "manager_agent_id = ? AND origin_agent_id IS NOT ?",
              params: [where.agentId, where.agentId],
            }),
          };
        case PLAN_VIEWPORT.ASKED_IN:
          return { sql: "from_message_agent_id = ?", params: [where.agentId] };
      }
    },
  },
  agent: {
    placedAt: "created_at",
    newestFirst: false,
    matching: (where) => {
      switch (where.by) {
        case AGENT_VIEWPORT.WORKSPACE:
          return within(where.workspaceId, { sql: "archived_at IS NULL", params: [] });
        case AGENT_VIEWPORT.WITH_ARCHIVED:
          return within(where.workspaceId, EVERY_ROW);
        case AGENT_VIEWPORT.MANAGERS:
          return {
            sql: "workspace_id = ? AND kind = ? AND archived_at IS NULL AND task_id IS NULL",
            params: [where.workspaceId, AGENT_KIND.MANAGER],
          };
        case AGENT_VIEWPORT.TASK:
          return { sql: "task_id = ?", params: [where.taskId] };
        case AGENT_VIEWPORT.WORKING_FOR:
          return {
            ...within(where.workspaceId, { sql: "user_id = ?", params: [where.userId] }),
            from: WORKED_FOR,
          };
        case AGENT_VIEWPORT.STARTED_BY:
          return {
            sql: "started_by_agent_id = ? AND archived_at IS NULL",
            params: [where.agentId],
          };
        case AGENT_VIEWPORT.ASKED_IN:
          return { sql: "from_message_agent_id = ?", params: [where.agentId] };
      }
    },
  },
  manager_thread: {
    placedAt: "latest_seq",
    newestFirst: true,
    matching: (where) => {
      switch (where.by) {
        case MANAGER_THREAD_VIEWPORT.WHOLE:
          return { sql: "latest_seq >= 0", params: [] };
        case MANAGER_THREAD_VIEWPORT.AGENT:
          return { sql: "agent_id = ?", params: [where.agentId] };
      }
    },
  },
  inbox_thread: {
    placedAt: "updated_at",
    newestFirst: true,
    matching: (where) => {
      switch (where.by) {
        case INBOX_THREAD_VIEWPORT.ATTENTION:
          return { sql: "needs_attention = 1", params: [] };
        case INBOX_THREAD_VIEWPORT.WHOLE:
          return { sql: "updated_at >= 0", params: [] };
        case INBOX_THREAD_VIEWPORT.AGENT:
          return { sql: "agent_id = ?", params: [where.agentId] };
        case INBOX_THREAD_VIEWPORT.TASK:
          return { sql: "task_id = ?", params: [where.taskId] };
      }
    },
  },
  inbox_message: {
    placedAt: "created_at",
    newestFirst: true,
    matching: ({ threadId }) => ({ sql: "thread_id = ?", params: [threadId] }),
  },
  comment_thread: {
    placedAt: "created_at",
    newestFirst: false,
    matching: (where) => {
      switch (where.by) {
        case COMMENT_THREAD_VIEWPORT.TASK:
          return { sql: "task_id = ? AND page_id IS NULL", params: [where.taskId] };
        case COMMENT_THREAD_VIEWPORT.PAGE:
          return { sql: "page_id = ?", params: [where.pageId] };
      }
    },
  },
  page: {
    placedAt: "at",
    newestFirst: true,
    matching: (where) => {
      switch (where.by) {
        case PAGE_VIEWPORT.TASK:
          return { sql: "task_id = ?", params: [where.taskId] };
        case PAGE_VIEWPORT.AGENT:
          return { sql: "agent_id = ?", params: [where.agentId] };
      }
    },
  },
};

const NO_WORKSPACE = "";

const CURSOR_MOVED =
  "INSERT OR REPLACE INTO sync_cursors (read, workspace, table_name, cursor) VALUES (?, ?, ?, ?)";

const CURSOR_READ = "SELECT cursor FROM sync_cursors WHERE read = ? AND workspace = ?";

const STORE_KINDS = Object.values(ENTITY_KIND);

const RESET: readonly SqlStatement[] = STORE_KINDS.flatMap((kind) => [
  { sql: `DELETE FROM ${TABLE[kind].name}` },
  { sql: "DELETE FROM sync_cursors WHERE table_name = ?", params: [TABLE[kind].name] },
]);

interface NeededColumns {
  readonly turn: SqliteRow;
  readonly message: SqliteRow;
  readonly plan: SqliteRow;
  readonly agent: SqliteRow;
  readonly manager_thread: SqliteRow;
  readonly transcript_head: SqliteRow;
  readonly inbox_thread: SqliteRow;
  readonly inbox_message: SqliteRow & { readonly words: string };
  readonly task_record: SqliteRow;
  readonly comment_thread: SqliteRow;
  readonly page: SqliteRow;
  readonly revision: SqliteRow;
}

type HostColumns<Rows extends EntityRows> = {
  readonly [Kind in EntityKind]: (row: Rows[Kind]) => NeededColumns[Kind];
};

type BusKinds = { readonly [Kind in EntityKind]: InvalidationEvent["kind"] };

export interface SqliteRowStoreOptions<Rows extends EntityRows> {
  readonly database: SyncedTables;
  readonly bus: Pick<InvalidationBus, "emit">;
  readonly kinds: BusKinds;
  readonly hostColumns: HostColumns<Rows>;
}

export type SqliteRowStore<Rows extends EntityRows> = RowStore<Rows, AccountSqliteFailed>;

export type SqliteQueryEngine<Rows extends EntityRows> = QueryEngine<Rows, AccountSqliteFailed>;

type Invalidated = Map<EntityKind, { readonly scopes: Set<string>; readonly keys: Set<string> }>;

interface HeldRead {
  readonly kind: EntityKind;
  readonly statement: SqlStatement;
}

function attempted<A>(step: () => Promise<A>): Effect.Effect<A, AccountSqliteFailed> {
  return Effect.tryPromise({ try: step, catch: (cause) => new AccountSqliteFailed({ cause }) });
}

function rowOf<Row>({ payload }: SqliteRow): Row {
  // SAFETY: the store alone writes these tables, and each payload it reads is a row of its table's kind, or that row's contract fields.
  return JSON.parse(String(payload)) as Row;
}

type FieldValue = SqliteValue | boolean | undefined;

function sqliteValue(value: FieldValue): SqliteValue {
  return Predicate.isBoolean(value) ? Number(value) : (value ?? null);
}

function contractColumns<Kind extends EntityKind>(kind: Kind, row: EntityRows[Kind]): SqliteRow {
  const values = new Map<string, FieldValue>(Object.entries(row));
  const { columns, nested }: KindTables[Kind] = TABLE[kind];
  const nestedColumns: readonly ((row: EntityRows[Kind]) => SqliteRow)[] = Object.values(nested);

  return Object.assign(
    Object.fromEntries(
      Object.entries(columns).map(([field, column]) => [column, sqliteValue(values.get(field))]),
    ),
    ...nestedColumns.map((columnsOf) => columnsOf(row)),
  );
}

function listed(keys: readonly string[]): string {
  return `(${keys.map(() => "?").join(", ")})`;
}

function markOf(takenAt: bigint | undefined): string | null {
  return takenAt === undefined ? null : String(takenAt);
}

function deleted(kind: EntityKind, { sql, params }: Condition, takenAt: bigint | undefined) {
  const mark = markOf(takenAt);
  const from = `DELETE FROM ${TABLE[kind].name} WHERE ${sql}`;

  return mark === null
    ? { sql: from, params }
    : { sql: `${from} AND (taken_at IS NULL OR taken_at <= ?)`, params: [...params, mark] };
}

function keyed(keys: readonly string[]): Condition {
  return { sql: "id IN (SELECT value FROM json_each(?))", params: [JSON.stringify(keys)] };
}

function cursorMoved(kind: EntityKind, cursor: SyncCursor | undefined): readonly SqlStatement[] {
  return cursor === undefined
    ? []
    : [
        {
          sql: CURSOR_MOVED,
          params: [cursor.read, cursor.workspace ?? NO_WORKSPACE, TABLE[kind].name, cursor.value],
        },
      ];
}

function heldRead(kind: EntityKind, { sql, params }: Condition): HeldRead {
  const { name, columns, nested } = TABLE[kind];

  const fields = [
    ...Object.entries(columns).map(([field, column]) => `'${field}', ${column}`),
    ...Object.keys(nested).map((field) => `'${field}', json_extract(payload, '$.${field}')`),
  ];

  return {
    kind,
    statement: {
      sql: `SELECT json_object(${fields.join(", ")}) AS payload FROM ${name} WHERE ${sql}`,
      params,
    },
  };
}

function heldByKeys(kind: EntityKind, keys: readonly string[]): readonly HeldRead[] {
  return keys.length === 0 ? [] : [heldRead(kind, keyed(keys))];
}

function clientKeysOf(
  kind: EntityKind,
  rows: readonly EntityRows[EntityKind][],
): readonly string[] {
  return kind === ENTITY_KIND.MESSAGE
    ? rows.flatMap((row) => ("clientKey" in row && row.clientKey !== null ? [row.clientKey] : []))
    : [];
}

function sentUnder(clientKeys: readonly string[]): Condition {
  return {
    sql: `seq = ${UNSEQUENCED} AND client_key IN ${listed(clientKeys)}`,
    params: clientKeys,
  };
}

function heldSent(clientKeys: readonly string[]): readonly HeldRead[] {
  return clientKeys.length === 0 ? [] : [heldRead(ENTITY_KIND.MESSAGE, sentUnder(clientKeys))];
}

function replacedDropped(clientKeys: readonly string[]): readonly SqlStatement[] {
  if (clientKeys.length === 0) return [];
  const { sql, params } = sentUnder(clientKeys);

  return [
    {
      sql: `DELETE FROM messages WHERE ${sql} AND EXISTS (
  SELECT 1 FROM messages AS landed
  WHERE landed.client_key = messages.client_key AND landed.seq <> ${UNSEQUENCED}
    AND landed.agent_id IS messages.agent_id
    AND (messages.item_id IS NULL OR landed.item_id = messages.item_id)
)`,
      params,
    },
  ];
}

function noted<Kind extends EntityKind>(
  invalidated: Invalidated,
  kind: Kind,
  rows: readonly EntityRows[Kind][],
): void {
  if (rows.length === 0) return;
  const { scopes, keys } = invalidated.get(kind) ?? { scopes: new Set(), keys: new Set() };

  for (const row of rows) {
    keys.add(row.id);

    for (const scope of scopeIdsOf(kind, row)) scopes.add(scope);
  }

  invalidated.set(kind, { scopes, keys });
}

export function sqliteRowStore<Rows extends EntityRows>({
  database,
  bus,
  kinds,
  hostColumns,
}: SqliteRowStoreOptions<Rows>): SqliteRowStore<Rows> {
  const upserted = <Kind extends EntityKind>(
    kind: Kind,
    row: Rows[Kind],
    takenAt: bigint | undefined,
  ) =>
    rowUpserted(TABLE[kind].name, {
      ...hostColumns[kind](row),
      ...contractColumns(kind, row),
      taken_at: markOf(takenAt),
      payload: JSON.stringify(row),
    });

  const written = <Kind extends EntityKind>({
    kind,
    upserts,
    deletes,
    takenAt,
    cursor,
  }: KindWriteBatch<Rows, Kind>): readonly SqlStatement[] => [
    ...upserts.map((row) => upserted(kind, row, takenAt)),
    ...(deletes.length === 0 ? [] : [deleted(kind, keyed(deletes), takenAt)]),
    ...replacedDropped(clientKeysOf(kind, upserts)),
    ...cursorMoved(kind, cursor),
  ];

  const committed = (
    held: readonly HeldRead[],
    statements: readonly SqlStatement[],
    invalidated: Invalidated,
  ) =>
    Effect.uninterruptible(
      Effect.map(
        attempted(() =>
          database.writeOver(
            held.map(({ statement }) => statement),
            statements,
          ),
        ),
        (answers) => {
          for (const [index, { kind }] of held.entries()) {
            noted(
              invalidated,
              kind,
              (answers[index] ?? []).map((row) => rowOf<EntityRows[typeof kind]>(row)),
            );
          }

          for (const [kind, { scopes, keys }] of invalidated) {
            bus.emit({
              kind: kinds[kind],
              scopes,
              keys: [...keys],
              source: INVALIDATION_SOURCE.SYNC,
            });
          }
        },
      ),
    );

  return {
    getByKeys: <Kind extends EntityKind>(kind: Kind, keys: readonly string[]) =>
      keys.length === 0
        ? Effect.succeed(new Map<string, Rows[Kind]>())
        : Effect.map(
            attempted(() => {
              const { sql, params } = keyed(keys);

              return database.read(
                `SELECT id, payload FROM ${TABLE[kind].name} WHERE ${sql}`,
                params,
              );
            }),
            (rows) => new Map(rows.map((row) => [String(row.id), rowOf<Rows[Kind]>(row)])),
          ),
    commit: (batches) =>
      Effect.suspend(() => {
        const invalidated: Invalidated = new Map();

        for (const { kind, upserts } of batches) noted(invalidated, kind, upserts);

        return committed(
          batches.flatMap(({ kind, upserts, deletes }) => [
            ...heldByKeys(kind, [...upserts.map((row) => row.id), ...deletes]),
            ...heldSent(clientKeysOf(kind, upserts)),
          ]),
          batches.flatMap((batch) => written(batch)),
          invalidated,
        );
      }),
    replaceScope: ({ scope, rows, takenAt, cursor }) =>
      Effect.suspend(() => {
        const { kind } = scope;
        const invalidated: Invalidated = new Map();
        const answered = rows.map((row) => row.id);
        const matching = VIEWED[kind].matching(scope.where);
        const landed = { ...matching, sql: `${matching.sql} AND seq <> ${UNSEQUENCED}` };
        noted(invalidated, kind, rows);

        const gone = {
          sql: `${landed.sql} AND id NOT IN ${listed(answered)}`,
          params: [...landed.params, ...answered],
        };

        return committed(
          [
            heldRead(kind, landed),
            ...heldByKeys(kind, answered),
            ...heldSent(clientKeysOf(kind, rows)),
          ],
          [
            deleted(kind, gone, takenAt),
            ...written({ kind, upserts: rows, deletes: [], takenAt, cursor }),
          ],
          invalidated,
        );
      }),
    getCursor: ({ read, workspace }: SyncCursorName) =>
      Effect.map(
        attempted(() => database.read(CURSOR_READ, [read, workspace ?? NO_WORKSPACE])),
        ([row]) => (Predicate.isString(row?.cursor) ? row.cursor : undefined),
      ),
    reset: Effect.uninterruptible(
      Effect.map(
        attempted(() => database.write(RESET)),
        () => {
          for (const kind of STORE_KINDS) {
            bus.emit({
              kind: kinds[kind],
              scopes: EVERY_SCOPE,
              keys: [],
              source: INVALIDATION_SOURCE.SYNC,
            });
          }
        },
      ),
    ),
  };
}

function armsOf<Kind extends ViewportKind>({ kind, where }: ViewportScope<Kind>) {
  const matching = VIEWED[kind].matching(where);
  const { from = TABLE[kind].name, also } = matching;

  return [matching, ...(also === undefined ? [] : [also])].map(({ sql, params }) => ({
    sql: `FROM ${from} WHERE ${sql}`,
    params,
  }));
}

function viewportRead<Kind extends ViewportKind>({
  kind,
  where,
  limit,
  after,
}: ViewportQuery<Kind>): Condition {
  const { placedAt, newestFirst } = VIEWED[kind];
  const arms = armsOf({ kind, where });

  const past =
    after === undefined ? "" : ` AND (${placedAt}, id) ${newestFirst ? "<" : ">"} (?, ?)`;

  const order = newestFirst ? "DESC" : "ASC";

  return {
    sql: `${arms.map(({ sql }) => `SELECT ${placedAt}, id, payload ${sql}${past}`).join(" UNION ALL ")} ORDER BY ${placedAt} ${order}, id ${order} LIMIT ?`,
    params: [
      ...arms.flatMap(({ params }) => [
        ...params,
        ...(after === undefined ? [] : [after.at, after.id]),
      ]),
      limit + 1,
    ],
  };
}

const NONE_SAYING: ReadonlyMap<string, readonly string[]> = new Map();

const TRIGRAM_CHARACTERS = 3;

function shorterThanTrigram(token: string): boolean {
  return Array.from(token).length < TRIGRAM_CHARACTERS;
}

function threadsSayingRead(tokens: readonly string[]): Condition {
  const says = tokens.map((_, place) => `instr(inbox_messages.words, ?${place + 1}) > 0`);
  const said = says.map((says, place) => `MAX(${says}) * ${2 ** place}`).join(" + ");
  const any = `(${says.join(" OR ")})`;

  if (tokens.some(shorterThanTrigram)) {
    return {
      sql: `SELECT thread_id, ${said} AS said FROM inbox_messages WHERE ${any} GROUP BY thread_id`,
      params: tokens,
    };
  }

  return {
    sql: `SELECT inbox_messages.thread_id, ${says.map((says, place) => `(${says}) * ${2 ** place}`).join(" + ")} AS said
FROM inbox_messages_fts JOIN inbox_messages ON inbox_messages.message_row = inbox_messages_fts.rowid
WHERE inbox_messages_fts MATCH ?${tokens.length + 1} AND ${any}`,
    params: [...tokens, tokens.map((token) => `"${token.replaceAll('"', '""')}"`).join(" OR ")],
  };
}

export function sqliteQueryEngine<Rows extends EntityRows>(
  database: Pick<SyncedTables, "read">,
): SqliteQueryEngine<Rows> {
  return {
    viewport: <Kind extends ViewportKind>(query: ViewportQuery<Kind>) =>
      Effect.map(
        attempted(() => {
          const { sql, params } = viewportRead(query);

          return database.read(sql, params);
        }),
        (found): ViewportResult<Rows[Kind]> => {
          const rows = found.slice(0, query.limit).map((row) => rowOf<Rows[Kind]>(row));
          const last = rows.at(-1);

          return last === undefined || found.length === rows.length
            ? { rows, hasMore: false, nextCursor: undefined }
            : { rows, hasMore: true, nextCursor: viewportCursorOf(query.kind, last) };
        },
      ),
    count: <Kind extends ViewportKind>({ kind, where }: ViewportScope<Kind>) =>
      Effect.map(
        attempted(() => {
          const arms = armsOf({ kind, where });

          return database.read(
            arms.map(({ sql }) => `SELECT COUNT(*) AS counted ${sql}`).join(" UNION ALL "),
            arms.flatMap(({ params }) => params),
          );
        }),
        (counts) => counts.reduce((sum, { counted }) => sum + Number(counted), 0),
      ),
    threadsSaying: (typed) => {
      const tokens = typed.slice(0, INBOX_KEPT_WORDS_MOST_TOKENS);

      if (tokens.length === 0) return Effect.succeed(NONE_SAYING);

      return Effect.map(
        attempted(() => {
          const { sql, params } = threadsSayingRead(tokens);

          return database.read(sql, params);
        }),
        (rows) => {
          const bits = new Map<string, number>();

          for (const { thread_id, said } of rows) {
            const thread = String(thread_id);
            bits.set(thread, (bits.get(thread) ?? 0) | Number(said));
          }

          return new Map(
            Array.from(bits, ([thread, said]) => [
              thread,
              tokens.filter((_, place) => (said & (2 ** place)) !== 0),
            ]),
          );
        },
      );
    },
  };
}
