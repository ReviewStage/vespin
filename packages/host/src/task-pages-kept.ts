import {
  PAGE_OWNER,
  type PageLine,
  type PageOwner,
  pageLineSchema,
} from "@repo/features/page-wire";
import {
  type EntityPool,
  ephemeral,
  type HeldRows,
  NOT_KEPT,
  type RowCollection,
  type RowKind,
  rowOf,
} from "@repo/sync";
import { createLiveQueryCollection, eq } from "@tanstack/db";
import { Effect, Order, Schema, Scope, Semaphore } from "effect";
import type { HeldKeeping, HeldKept } from "./held-kept.js";
import { pooledOrElse } from "./pooled-kept.js";
import { SWITCHED_STORED } from "./sync-switches.js";

interface PageOwnerOf {
  readonly kind: PageOwner["kind"];
  readonly id: string;
}

const pooledPageSchema = Schema.Struct({ ...pageLineSchema.fields, taskId: Schema.String });

type PooledPage = typeof pooledPageSchema.Type;

const PAGE: RowKind<PooledPage, never> = {
  key: (page) => page.id,
  stored: SWITCHED_STORED.PAGE,
  indexed: [(page) => page.taskId],
  drawn: () => undefined,
};

const isPooledPage = Schema.is(pooledPageSchema);

const orElse = pooledOrElse("host.taskPages.pooledUnread");

const NEWEST_FIRST: Order.Order<PageLine> = Order.combine(
  Order.mapInput(Order.flip(Order.Number), (page: PageLine) => page.at),
  Order.mapInput(Order.String, (page: PageLine) => page.id),
);

interface Stood {
  readonly collection: RowCollection<PooledPage, string>;
  readonly rows: HeldRows<PooledPage>;
}

function pagesOnDisk(
  collection: RowCollection<PooledPage, string>,
  taskId: string,
): Effect.Effect<readonly PooledPage[]> {
  return Effect.scoped(
    Effect.gen(function* () {
      const query = yield* Effect.acquireRelease(
        Effect.sync(() =>
          createLiveQueryCollection({
            query: (q) => q.from({ page: collection }).where(({ page }) => eq(page.taskId, taskId)),
            startSync: true,
            gcTime: 0,
          }),
        ),
        (made) => Effect.promise(() => made.cleanup()),
      );

      yield* Effect.promise(() => query.preload());

      return query.toArray.map((found) => rowOf<PooledPage, object>(found)).filter(isPooledPage);
    }),
  );
}

function lineOf({ taskId: _taskId, ...line }: PooledPage): PageLine {
  return line;
}

export function pooledTaskPages<Key extends PageOwnerOf>(
  pool: EntityPool,
  beside: HeldKeeping<Key, readonly PageLine[]>,
): Effect.Effect<HeldKept<Key, readonly PageLine[]>, never, Scope.Scope> {
  return Effect.gen(function* () {
    const scope = yield* Effect.scope;
    const turns = yield* Semaphore.make(1);
    let stood: Stood | undefined;
    const kept = "ephemeral" in beside ? undefined : beside;

    const standing = turns.withPermits(1)(
      Effect.gen(function* () {
        const collection = yield* pool.collection(PAGE);

        if (stood?.collection === collection) return stood;

        const rows = yield* Scope.provide(scope)(
          pool.stand(PAGE, {
            redraw: () => Effect.void,
            confirmation: () => undefined,
            kept: ephemeral(NOT_KEPT.POOL),
            owns: true,
          }),
        );

        stood = { collection, rows };

        return stood;
      }),
    );

    const onDisk = () => pool.standing(PAGE)?.onDisk === true;

    const pooled = (taskId: string) =>
      Effect.gen(function* () {
        const { collection } = yield* standing;

        if (!onDisk()) return undefined;
        const pages = yield* pagesOnDisk(collection, taskId);

        return pages.length === 0 ? undefined : pages.map(lineOf).toSorted(NEWEST_FIRST);
      });

    const goneOf = (taskId: string, held: ReadonlySet<string>) =>
      Effect.gen(function* () {
        const { collection } = yield* standing;
        const pages = yield* pagesOnDisk(collection, taskId);

        return pages.map((page) => page.id).filter((id) => !held.has(id));
      });

    const besideLoaded = (owner: Key) => kept?.loaded(owner) ?? Effect.undefined;

    const besideKept = (owner: Key, pages: readonly PageLine[]) =>
      kept?.keep(owner, pages) ?? Effect.void;

    const besideForgot = (owner: Key) => kept?.forget(owner) ?? Effect.void;

    return {
      loaded: (owner) =>
        owner.kind !== PAGE_OWNER.TASK
          ? besideLoaded(owner)
          : orElse(
              Effect.flatMap(pooled(owner.id), (pages) =>
                pages !== undefined ? Effect.succeed(pages) : besideLoaded(owner),
              ),
              besideLoaded(owner),
            ),
      keep: (owner, pages) =>
        owner.kind !== PAGE_OWNER.TASK
          ? besideKept(owner, pages)
          : orElse(
              Effect.gen(function* () {
                const { rows } = yield* standing;

                if (!onDisk()) return yield* besideKept(owner, pages);
                const gone = yield* goneOf(owner.id, new Set(pages.map((page) => page.id)));
                yield* rows.answer(
                  pages.map((page) => ({ ...page, taskId: owner.id })),
                  { gone },
                );
              }),
              besideKept(owner, pages),
            ),
      forget: (owner) =>
        owner.kind !== PAGE_OWNER.TASK
          ? besideForgot(owner)
          : Effect.andThen(
              orElse(
                Effect.gen(function* () {
                  const { rows } = yield* standing;

                  if (!onDisk()) return;
                  const gone = yield* goneOf(owner.id, new Set());

                  if (gone.length > 0) yield* rows.answer([], { gone });
                }),
                Effect.void,
              ),
              besideForgot(owner),
            ),
    };
  });
}
