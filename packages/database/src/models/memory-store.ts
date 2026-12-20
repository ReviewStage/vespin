import { isWireUuid } from "@repo/features";
import { AGENT_KIND } from "@repo/features/agent-wire";
import { MEMORY_BOUNDS } from "@repo/features/memory-wire";
import { and, count, desc, eq, inArray, isNotNull, isNull, or, type SQL, sql } from "drizzle-orm";
import { DateTime, Effect, Option, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { TXID_RETURNING, TxidRowSchema } from "../core/txid.js";
import { agentTable } from "../schemas/agent.js";
import { memory, memoryRecall } from "../schemas/memory.js";
import { task } from "../schemas/task.js";
import { InstantColumnSchema } from "./columns.js";
import { lockOrganizationRow } from "./organization-store.js";
import { agentVisibleTo } from "./workspace-store.js";

export type MemoryStoreEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

export const MEMORY_OUTCOME = {
  KEPT: "kept",
  ALREADY_KEPT: "already_kept",
  CORRECTED: "corrected",
  NOT_FOUND: "not_found",
  ID_TAKEN: "id_taken",
  PINS_FULL: "pins_full",
} as const;

export const MEMORY_FORGET = {
  FORGOTTEN: "forgotten",
  NOT_PERMITTED: "not_permitted",
} as const;

type MemoryForget = (typeof MEMORY_FORGET)[keyof typeof MEMORY_FORGET];

export const MEMORY_SCOPE = {
  WORKSPACE: "workspace",
  MANAGER: "manager",
  WORKSPACE_AND_MANAGER: "workspace_and_manager",
} as const;

export type MemoryScope =
  | { readonly kind: typeof MEMORY_SCOPE.WORKSPACE }
  | {
      readonly kind: typeof MEMORY_SCOPE.MANAGER | typeof MEMORY_SCOPE.WORKSPACE_AND_MANAGER;
      readonly managerId: string;
    };

export type MemoryKeepScope = Exclude<
  MemoryScope,
  { readonly kind: typeof MEMORY_SCOPE.WORKSPACE_AND_MANAGER }
>;

export const WORKSPACE_MEMORIES = {
  kind: MEMORY_SCOPE.WORKSPACE,
} as const satisfies MemoryKeepScope;

export interface MemoryForgot {
  readonly outcome: MemoryForget;
  readonly txid?: string;
}

type MemoryWritten =
  | typeof MEMORY_OUTCOME.KEPT
  | typeof MEMORY_OUTCOME.ALREADY_KEPT
  | typeof MEMORY_OUTCOME.CORRECTED;

export interface MemorySource {
  readonly agentId: string;
  readonly messageId: string | null;
}

export interface StoredMemory {
  readonly id: string;
  readonly userId: string | null;
  readonly agentId: string | null;
  readonly messageId: string | null;
  readonly managerId: string | null;
  readonly text: string;
  readonly createdAt: number;
  readonly updatedAt: number;
  readonly pinnedAt: number | null;
}

export type MemoryOutcome =
  | {
      readonly kind: MemoryWritten;
      readonly memory: StoredMemory;
      readonly evicted: readonly StoredMemory[];
    }
  | { readonly kind: typeof MEMORY_OUTCOME.NOT_FOUND }
  | { readonly kind: typeof MEMORY_OUTCOME.ID_TAKEN }
  | { readonly kind: typeof MEMORY_OUTCOME.PINS_FULL };

export type MemorySourceRead = MemorySource &
  (
    | { readonly taskId: string; readonly taskName: string }
    | { readonly taskId: null; readonly managerName: string }
  );

export interface MemoryForgetter {
  readonly userId: string;
  readonly manages: boolean;
}

const MemoryRowSchema = Schema.Struct({
  id: Schema.String,
  userId: Schema.NullOr(Schema.String),
  agentId: Schema.NullOr(Schema.String),
  messageId: Schema.NullOr(Schema.String),
  managerId: Schema.NullOr(Schema.String),
  text: Schema.String,
  createdAt: InstantColumnSchema,
  updatedAt: InstantColumnSchema,
  pinnedAt: Schema.NullOr(InstantColumnSchema),
});

const ROW_COLUMNS = {
  id: memory.id,
  userId: memory.userId,
  agentId: memory.agentId,
  messageId: memory.messageId,
  managerId: memory.managerId,
  text: memory.text,
  createdAt: memory.createdAt,
  updatedAt: memory.updatedAt,
  pinnedAt: memory.pinnedAt,
};

const ScopeSchema = Schema.Struct({
  managerId: Schema.NullOr(Schema.String),
  workspace: Schema.Boolean,
});

const MemoryKeySchema = Schema.Struct({
  organizationId: Schema.String,
  id: Schema.String,
  scope: ScopeSchema,
});

const MemoryWriterFields = {
  userId: Schema.NullOr(Schema.String),
  agentId: Schema.NullOr(Schema.String),
  messageId: Schema.NullOr(Schema.String),
};

function inScope(scope: typeof ScopeSchema.Type): SQL | undefined {
  const own = scope.managerId === null ? undefined : eq(memory.managerId, scope.managerId);

  return scope.workspace ? or(isNull(memory.managerId), own) : own;
}

const findMemories = SqlSchema.findAll({
  Request: Schema.Struct({ organizationId: Schema.String, scope: ScopeSchema }),
  Result: MemoryRowSchema,
  execute: (key) =>
    Database.use((db) =>
      db
        .select(ROW_COLUMNS)
        .from(memory)
        .where(and(eq(memory.organizationId, key.organizationId), inScope(key.scope)))
        .orderBy(desc(memory.updatedAt), desc(memory.createdAt)),
    ),
});

const findPinnedMemories = SqlSchema.findAll({
  Request: Schema.Struct({ organizationId: Schema.String, scope: ScopeSchema }),
  Result: MemoryRowSchema,
  execute: (key) =>
    Database.use((db) =>
      db
        .select(ROW_COLUMNS)
        .from(memory)
        .where(
          and(
            eq(memory.organizationId, key.organizationId),
            isNotNull(memory.pinnedAt),
            inScope(key.scope),
          ),
        )
        .orderBy(desc(memory.pinnedAt), desc(memory.id))
        .limit(MEMORY_BOUNDS.MAX_PINNED),
    ),
});

const countPinnedMemories = SqlSchema.findAll({
  Request: Schema.String,
  Result: Schema.Struct({ count: Schema.Number }),
  execute: (organizationId) =>
    Database.use((db) =>
      db
        .select({ count: count() })
        .from(memory)
        .where(and(eq(memory.organizationId, organizationId), isNotNull(memory.pinnedAt))),
    ),
});

const MEMORY_MATCH = {
  SHORTEST_PREFIX: 4,
  MOST_WORDS: 64,
} as const;

const SEARCHABLE_WORD = /^[\p{L}\p{N}]+$/u;

export const MEMORY_UNSEARCHABLE = {
  NONE: "none",
  RECENT: "recent",
} as const;

export type MemoryUnsearchable = (typeof MEMORY_UNSEARCHABLE)[keyof typeof MEMORY_UNSEARCHABLE];

const findMatchingMemories = SqlSchema.findAll({
  Request: Schema.Struct({
    organizationId: Schema.String,
    scope: ScopeSchema,
    query: Schema.String,
    limit: Schema.Number,
    orRecent: Schema.Boolean,
  }),
  Result: MemoryRowSchema,
  execute: (key) =>
    Database.use((db) => {
      const asked = sql`to_tsquery('english', ${key.query})`;
      const unsearchable = sql`(${key.orRecent} and numnode(${asked}) = 0)`;

      return db
        .select(ROW_COLUMNS)
        .from(memory)
        .where(
          and(
            eq(memory.organizationId, key.organizationId),
            inScope(key.scope),
            or(sql`${memory.search} @@ ${asked}`, unsearchable),
          ),
        )
        .orderBy(
          desc(sql`ts_rank_cd(${memory.search}, ${asked})`),
          desc(memory.updatedAt),
          desc(memory.createdAt),
        )
        .limit(key.limit);
    }),
});

const countScopedMemories = SqlSchema.findAll({
  Request: Schema.Struct({ organizationId: Schema.String, scope: ScopeSchema }),
  Result: Schema.Struct({ count: Schema.Number }),
  execute: (key) =>
    Database.use((db) =>
      db
        .select({ count: count() })
        .from(memory)
        .where(and(eq(memory.organizationId, key.organizationId), inScope(key.scope))),
    ),
});

const PoolSchema = Schema.Struct({
  organizationId: Schema.String,
  managerId: Schema.NullOr(Schema.String),
});

function inPool(pool: typeof PoolSchema.Type): SQL | undefined {
  return and(
    eq(memory.organizationId, pool.organizationId),
    pool.managerId === null ? isNull(memory.managerId) : eq(memory.managerId, pool.managerId),
  );
}

const countPoolMemories = SqlSchema.findAll({
  Request: PoolSchema,
  Result: Schema.Struct({ count: Schema.Number }),
  execute: (pool) =>
    Database.use((db) => db.select({ count: count() }).from(memory).where(inPool(pool))),
});

const findLeastRecentlyUsed = SqlSchema.findAll({
  Request: Schema.Struct({ ...PoolSchema.fields, limit: Schema.Number }),
  Result: MemoryRowSchema,
  execute: (key) =>
    Database.use((db) => {
      const lastRecalled = sql`(select max(${memoryRecall.recalledAt}) from ${memoryRecall} where ${memoryRecall.memoryId} = ${memory.id})`;

      return db
        .select(ROW_COLUMNS)
        .from(memory)
        .where(and(inPool(key), isNull(memory.pinnedAt)))
        .orderBy(sql`greatest(${memory.updatedAt}, ${lastRecalled})`, memory.createdAt, memory.id)
        .limit(key.limit);
    }),
});

const deleteMemories = SqlSchema.findAll({
  Request: Schema.Struct({ ...PoolSchema.fields, ids: Schema.Array(Schema.String) }),
  Result: MemoryRowSchema,
  execute: (key) =>
    Database.use((db) =>
      db
        .delete(memory)
        .where(and(inPool(key), inArray(memory.id, [...key.ids])))
        .returning(ROW_COLUMNS),
    ),
});

const findMemoryHoldingId = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: Schema.Struct({ ...MemoryRowSchema.fields, organizationId: Schema.String }),
  execute: (id) =>
    Database.use((db) =>
      db
        .select({ ...ROW_COLUMNS, organizationId: memory.organizationId })
        .from(memory)
        .where(eq(memory.id, id)),
    ),
});

const findMemory = SqlSchema.findOneOption({
  Request: MemoryKeySchema,
  Result: MemoryRowSchema,
  execute: (key) =>
    Database.use((db) =>
      db
        .select(ROW_COLUMNS)
        .from(memory)
        .where(
          and(
            eq(memory.organizationId, key.organizationId),
            eq(memory.id, key.id),
            inScope(key.scope),
          ),
        ),
    ),
});

const findManager = SqlSchema.findOneOption({
  Request: Schema.Struct({ organizationId: Schema.String, managerId: Schema.String }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: (key) =>
    Database.use((db) =>
      db
        .select({ id: agentTable.id })
        .from(agentTable)
        .where(
          and(
            eq(agentTable.id, key.managerId),
            eq(agentTable.organizationId, key.organizationId),
            eq(agentTable.kind, AGENT_KIND.MANAGER),
          ),
        ),
    ),
});

const insertMemory = SqlSchema.findOneOption({
  Request: Schema.Struct({
    id: Schema.optionalKey(Schema.String),
    organizationId: Schema.String,
    ...MemoryWriterFields,
    managerId: Schema.NullOr(Schema.String),
    text: Schema.String,
    now: Schema.Date,
    pinned: Schema.Boolean,
  }),
  Result: MemoryRowSchema,
  execute: (write) =>
    Database.use((db) =>
      db
        .insert(memory)
        .values({
          ...(write.id === undefined ? undefined : { id: write.id }),
          organizationId: write.organizationId,
          userId: write.userId,
          agentId: write.agentId,
          messageId: write.messageId,
          managerId: write.managerId,
          text: write.text,
          createdAt: write.now,
          updatedAt: write.now,
          pinnedAt: write.pinned ? write.now : null,
        })
        .returning(ROW_COLUMNS),
    ),
});

const updateMemory = SqlSchema.findOneOption({
  Request: Schema.Struct({
    ...MemoryKeySchema.fields,
    ...MemoryWriterFields,
    text: Schema.String,
    now: Schema.Date,
    updatedAt: Schema.Date,
    pinned: Schema.optionalKey(Schema.Boolean),
  }),
  Result: MemoryRowSchema,
  execute: (write) =>
    Database.use((db) =>
      db
        .update(memory)
        .set({
          text: write.text,
          userId: write.userId,
          agentId: write.agentId,
          messageId: write.messageId,
          updatedAt: write.updatedAt,
          ...(write.pinned === undefined
            ? undefined
            : {
                pinnedAt: write.pinned
                  ? sql`coalesce(${memory.pinnedAt}, ${write.now})`
                  : sql`null`,
              }),
        })
        .where(
          and(
            eq(memory.organizationId, write.organizationId),
            eq(memory.id, write.id),
            inScope(write.scope),
          ),
        )
        .returning(ROW_COLUMNS),
    ),
});

const deleteMemory = SqlSchema.findAll({
  Request: MemoryKeySchema,
  Result: TxidRowSchema,
  execute: (key) =>
    Database.use((db) =>
      db
        .delete(memory)
        .where(
          and(
            eq(memory.organizationId, key.organizationId),
            eq(memory.id, key.id),
            inScope(key.scope),
          ),
        )
        .returning(TXID_RETURNING),
    ),
});

const MemorySourceRowSchema = Schema.Struct({
  id: Schema.String,
  agentId: Schema.String,
  messageId: Schema.NullOr(Schema.String),
  taskId: Schema.NullOr(Schema.String),
  taskName: Schema.NullOr(Schema.String),
  agentName: Schema.String,
});

const findMemorySources = SqlSchema.findAll({
  Request: Schema.Struct({
    readerId: Schema.String,
    organizationId: Schema.String,
    ids: Schema.Array(Schema.String),
  }),
  Result: MemorySourceRowSchema,
  execute: (key) =>
    Database.use((db) =>
      db
        .select({
          id: memory.id,
          agentId: agentTable.id,
          messageId: memory.messageId,
          taskId: task.id,
          taskName: task.name,
          agentName: sql<string>`coalesce(${agentTable.title}, ${agentTable.model})`,
        })
        .from(memory)
        .innerJoin(agentTable, eq(agentTable.id, memory.agentId))
        .leftJoin(task, eq(task.id, agentTable.taskId))
        .where(
          and(
            eq(memory.organizationId, key.organizationId),
            inArray(memory.id, [...key.ids]),
            agentVisibleTo(key.readerId),
            or(isNotNull(task.id), eq(agentTable.kind, AGENT_KIND.MANAGER)),
          ),
        ),
    ),
});

function sourceReadOf(row: typeof MemorySourceRowSchema.Type): MemorySourceRead {
  const { agentId, messageId } = row;

  return row.taskId === null || row.taskName === null
    ? { agentId, messageId, taskId: null, managerName: row.agentName }
    : { agentId, messageId, taskId: row.taskId, taskName: row.taskName };
}

function storedOf(row: typeof MemoryRowSchema.Type): StoredMemory {
  return {
    id: row.id,
    userId: row.userId,
    agentId: row.agentId,
    messageId: row.messageId,
    managerId: row.managerId,
    text: row.text,
    createdAt: row.createdAt.getTime(),
    updatedAt: row.updatedAt.getTime(),
    pinnedAt: row.pinnedAt === null ? null : row.pinnedAt.getTime(),
  };
}

function outcomeOf(
  kind: MemoryWritten,
  row: Option.Option<typeof MemoryRowSchema.Type>,
  evicted: readonly StoredMemory[] = [],
): MemoryOutcome {
  return Option.match(row, {
    onNone: () => ({ kind: MEMORY_OUTCOME.NOT_FOUND }),
    onSome: (kept) => ({ kind, memory: storedOf(kept), evicted }),
  });
}

function makeRoom(pool: typeof PoolSchema.Type): MemoryStoreEffect<readonly StoredMemory[]> {
  return Effect.gen(function* () {
    const [held] = yield* countPoolMemories(pool);
    const over = (held?.count ?? 0) - MEMORY_BOUNDS.MAX_MEMORIES + 1;

    if (over <= 0) return [];
    const least = yield* findLeastRecentlyUsed({ ...pool, limit: over });

    const deleted = yield* deleteMemories({ ...pool, ids: least.map((row) => row.id) });

    return deleted.map(storedOf);
  });
}

function sameWords(text: string): string {
  return text
    .toLowerCase()
    .replace(/\s+/gu, " ")
    .trim()
    .replace(/[.!]+$/u, "");
}

function scopeKey(scope: MemoryScope): typeof ScopeSchema.Type {
  switch (scope.kind) {
    case MEMORY_SCOPE.WORKSPACE:
      return { managerId: null, workspace: true };
    case MEMORY_SCOPE.MANAGER:
      return { managerId: scope.managerId, workspace: false };
    case MEMORY_SCOPE.WORKSPACE_AND_MANAGER:
      return { managerId: scope.managerId, workspace: true };
  }
}

export function listMemories(
  organizationId: string,
  scope: MemoryScope = WORKSPACE_MEMORIES,
): MemoryStoreEffect<readonly StoredMemory[]> {
  return Effect.map(findMemories({ organizationId, scope: scopeKey(scope) }), (rows) =>
    rows.map(storedOf),
  );
}

function searchQueryOf(words: readonly string[]): string {
  return [...new Set(words.map((word) => word.toLowerCase()))]
    .filter((word) => SEARCHABLE_WORD.test(word))
    .slice(0, MEMORY_MATCH.MOST_WORDS)
    .map((word) => (word.length >= MEMORY_MATCH.SHORTEST_PREFIX ? `${word}:*` : word))
    .join(" | ");
}

export function matchMemories(
  organizationId: string,
  words: readonly string[],
  limit: number,
  scope: MemoryScope = WORKSPACE_MEMORIES,
  unsearchable: MemoryUnsearchable = MEMORY_UNSEARCHABLE.NONE,
): MemoryStoreEffect<readonly StoredMemory[]> {
  const query = searchQueryOf(words);

  if (query === "") return Effect.succeed([]);
  const orRecent = unsearchable === MEMORY_UNSEARCHABLE.RECENT;

  return Effect.map(
    findMatchingMemories({ organizationId, scope: scopeKey(scope), query, limit, orRecent }),
    (rows) => rows.map(storedOf),
  );
}

export function listPinnedMemories(
  organizationId: string,
  scope: MemoryScope = WORKSPACE_MEMORIES,
): MemoryStoreEffect<readonly StoredMemory[]> {
  return Effect.map(findPinnedMemories({ organizationId, scope: scopeKey(scope) }), (rows) =>
    rows.map(storedOf),
  );
}

export function sameMemoryWords(one: string, other: string): boolean {
  return sameWords(one) === sameWords(other);
}

function pinsFull(
  organizationId: string,
  pinned: boolean | undefined,
  touched: readonly (StoredMemory | undefined)[],
): MemoryStoreEffect<boolean> {
  if (pinned !== true || touched.some((kept) => kept !== undefined && kept.pinnedAt !== null)) {
    return Effect.succeed(false);
  }

  return Effect.map(
    countPinnedMemories(organizationId),
    ([held]) => (held?.count ?? 0) >= MEMORY_BOUNDS.MAX_PINNED,
  );
}

export function countMemoriesIn(
  organizationId: string,
  scope: MemoryScope = WORKSPACE_MEMORIES,
): MemoryStoreEffect<number> {
  return Effect.map(
    countScopedMemories({ organizationId, scope: scopeKey(scope) }),
    ([held]) => held?.count ?? 0,
  );
}

export function rememberMemory(
  organizationId: string,
  userId: string,
  text: string,
  replaces: string | undefined,
  source?: MemorySource,
  scope: MemoryKeepScope = WORKSPACE_MEMORIES,
  id?: string,
  pinned?: boolean,
): MemoryStoreEffect<MemoryOutcome> {
  const writer = {
    userId,
    agentId: source?.agentId ?? null,
    messageId: source?.messageId ?? null,
  };

  const key = scopeKey(scope);

  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        const workspace = yield* lockOrganizationRow(organizationId);

        if (Option.isNone(workspace)) return { kind: MEMORY_OUTCOME.NOT_FOUND } as const;

        if (key.managerId !== null) {
          const manager = yield* findManager({ organizationId, managerId: key.managerId });

          if (Option.isNone(manager)) return { kind: MEMORY_OUTCOME.NOT_FOUND } as const;
        }

        const held = id === undefined ? Option.none() : yield* findMemoryHoldingId(id);

        if (Option.isSome(held)) {
          const own =
            held.value.organizationId === organizationId &&
            held.value.userId === userId &&
            held.value.managerId === key.managerId;

          return own
            ? outcomeOf(MEMORY_OUTCOME.ALREADY_KEPT, held)
            : ({ kind: MEMORY_OUTCOME.ID_TAKEN } as const);
        }

        const every = (yield* findMemories({ organizationId, scope: key })).map(storedOf);
        const now = yield* DateTime.nowAsDate;
        const same = every.find((kept) => sameWords(kept.text) === sameWords(text));

        const target =
          replaces === undefined
            ? undefined
            : every.find((kept) => kept.id === replaces.toLowerCase());

        const pinOnly =
          pinned !== undefined &&
          target !== undefined &&
          (source === undefined || target.text === text);

        if (yield* pinsFull(organizationId, pinned, pinOnly ? [target] : [target, same])) {
          return { kind: MEMORY_OUTCOME.PINS_FULL } as const;
        }

        if (replaces !== undefined) {
          if (target === undefined) return { kind: MEMORY_OUTCOME.NOT_FOUND } as const;

          if (pinOnly) {
            const kept = yield* updateMemory({
              organizationId,
              id: target.id,
              scope: key,
              userId: target.userId,
              agentId: target.agentId,
              messageId: target.messageId,
              text: target.text,
              now,
              updatedAt: new Date(target.updatedAt),
              pinned,
            });

            return outcomeOf(MEMORY_OUTCOME.ALREADY_KEPT, kept);
          }

          if (same !== undefined && same.id !== target.id) {
            yield* deleteMemory({ organizationId, id: target.id, scope: key });
          }

          const id = same?.id ?? target.id;
          const keepPin = pinned ?? (target.pinnedAt === null ? undefined : true);

          const kept = yield* updateMemory({
            organizationId,
            id,
            scope: key,
            ...writer,
            text,
            now,
            updatedAt: now,
            ...(keepPin === undefined ? undefined : { pinned: keepPin }),
          });

          return outcomeOf(MEMORY_OUTCOME.CORRECTED, kept);
        }

        if (same !== undefined) {
          const kept = yield* updateMemory({
            organizationId,
            id: same.id,
            scope: key,
            userId: same.userId,
            agentId: same.agentId,
            messageId: same.messageId,
            text,
            now,
            updatedAt: now,
            ...(pinned === undefined ? undefined : { pinned }),
          });

          return outcomeOf(MEMORY_OUTCOME.ALREADY_KEPT, kept);
        }

        const evicted = yield* makeRoom({ organizationId, managerId: key.managerId });

        const kept = yield* insertMemory({
          ...(id === undefined ? undefined : { id }),
          organizationId,
          ...writer,
          managerId: key.managerId,
          text,
          now,
          pinned: pinned === true,
        });

        return outcomeOf(MEMORY_OUTCOME.KEPT, kept, evicted);
      }),
    ),
  );
}

export function readMemorySources(
  readerId: string,
  organizationId: string,
  ids: readonly string[],
): MemoryStoreEffect<ReadonlyMap<string, MemorySourceRead>> {
  if (ids.length === 0) return Effect.succeed(new Map());

  return Effect.map(
    findMemorySources({ readerId, organizationId, ids }),
    (rows) => new Map(rows.map((row) => [row.id, sourceReadOf(row)])),
  );
}

export function forgetMemory(
  organizationId: string,
  id: string,
  by: MemoryForgetter,
  scope: MemoryScope = WORKSPACE_MEMORIES,
): MemoryStoreEffect<MemoryForgot> {
  const key = scopeKey(scope);

  if (!isWireUuid(id)) return Effect.succeed({ outcome: MEMORY_FORGET.FORGOTTEN });

  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        if (Option.isNone(yield* lockOrganizationRow(organizationId))) {
          return { outcome: MEMORY_FORGET.FORGOTTEN };
        }

        const found = yield* findMemory({ organizationId, id, scope: key });

        if (Option.isNone(found)) return { outcome: MEMORY_FORGET.FORGOTTEN };

        if (found.value.userId !== by.userId && !by.manages) {
          return { outcome: MEMORY_FORGET.NOT_PERMITTED };
        }

        const [deleted] = yield* deleteMemory({ organizationId, id, scope: key });

        return deleted === undefined
          ? { outcome: MEMORY_FORGET.FORGOTTEN }
          : { outcome: MEMORY_FORGET.FORGOTTEN, txid: deleted.txid };
      }),
    ),
  );
}
