import {
  PAGE_OWNER,
  type PageLine,
  type PageOwner,
  pageLineSchema,
} from "@repo/features/page-wire";
import { type EntityPool, type RowCollection, type RowKind, readByField } from "@repo/sync";
import { createLiveQueryCollection, eq } from "@tanstack/db";
import { Effect, Order, Schema, type Scope } from "effect";
import type { HeldKeeping, HeldKept } from "./held-kept.js";
import { pooledSets, windowRows } from "./pooled-kept.js";
import { SWITCHED_STORED } from "./sync-switches.js";

interface PageOwnerOf {
  readonly kind: PageOwner["kind"];
  readonly id: string;
}

const pooledPageSchema = Schema.Struct({
  ...pageLineSchema.fields,
  taskId: Schema.optionalKey(Schema.String),
  agentId: Schema.optionalKey(Schema.String),
});

export type PooledPage = typeof pooledPageSchema.Type;

const WARMED_TASK = "";

function taskPagesWindow(collection: RowCollection<PooledPage, string>, taskId: string) {
  return createLiveQueryCollection({
    query: (q) => q.from({ page: collection }).where(({ page }) => eq(page.taskId, taskId)),
    startSync: true,
    gcTime: 0,
  });
}

export const PAGE: RowKind<PooledPage, never> = {
  key: (page) => page.id,
  stored: SWITCHED_STORED.PAGE,
  byKeys: readByField<PooledPage>("id"),
  indexed: [{ field: (page) => page.taskId }, { field: (page) => page.agentId }],
  drawn: () => undefined,
  first: (rows) => taskPagesWindow(rows, WARMED_TASK),
};

const isPooledPage = Schema.is(pooledPageSchema);

const NEWEST_FIRST: Order.Order<PooledPage> = Order.combine(
  Order.mapInput(Order.flip(Order.Number), (page: PooledPage) => page.at),
  Order.mapInput(Order.String, (page: PooledPage) => page.id),
);

function pagesOnDisk(
  pool: EntityPool,
  collection: RowCollection<PooledPage, string>,
  owner: PageOwnerOf,
): Effect.Effect<readonly PooledPage[]> {
  return Effect.map(
    windowRows(
      pool,
      PAGE,
      { where: owner.kind === PAGE_OWNER.TASK ? { taskId: owner.id } : { agentId: owner.id } },
      () =>
        createLiveQueryCollection({
          query: (q) =>
            q
              .from({ page: collection })
              .where(({ page }) =>
                owner.kind === PAGE_OWNER.TASK
                  ? eq(page.taskId, owner.id)
                  : eq(page.agentId, owner.id),
              ),
          startSync: true,
          gcTime: 0,
        }),
    ),
    (found) => found.filter(isPooledPage),
  );
}

function lineOf({ taskId: _taskId, agentId: _agentId, ...line }: PooledPage): PageLine {
  return line;
}

function pooledOf(owner: PageOwnerOf, page: PageLine): PooledPage {
  return owner.kind === PAGE_OWNER.TASK
    ? { ...page, taskId: owner.id }
    : { ...page, agentId: owner.id };
}

export function pooledPages<Key extends PageOwnerOf>(
  pool: EntityPool,
  beside: HeldKeeping<Key, readonly PageLine[]>,
): Effect.Effect<HeldKept<Key, readonly PageLine[]>, never, Scope.Scope> {
  return pooledSets(
    pool,
    {
      kind: PAGE,
      unread: "host.pages.pooledUnread",
      onDisk: (collection, owner) => pagesOnDisk(pool, collection, owner),
      stored: pooledOf,
      line: lineOf,
      order: NEWEST_FIRST,
    },
    beside,
  );
}
