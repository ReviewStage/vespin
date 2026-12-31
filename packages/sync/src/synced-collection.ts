import {
  type Collection,
  type CollectionConfig,
  createCollection,
  type LoadSubsetOptions,
  type SyncConfig,
  type UtilsRecord,
  type VirtualRowProps,
  whenSyncAccepted,
} from "@tanstack/db";
import { Deferred, Effect, Equal, type Scope } from "effect";

export const KEPT_BY_SCOPE = 0;

export type RowCollection<Row extends object, Key extends string> = Collection<
  Row,
  Key,
  UtilsRecord,
  never
>;

export type RowCollectionConfig<Row extends object, Key extends string> = CollectionConfig<
  Row,
  Key,
  never,
  UtilsRecord
>;

export type KeepCollection = <Row extends object, Key extends string>(
  config: RowCollectionConfig<Row, Key>,
) => RowCollectionConfig<Row, Key>;

export interface CollectionMark {
  readonly name: string;
  readonly value: unknown;
}

type RowChange<Row extends object, Key extends string> =
  | { readonly type: "insert"; readonly value: Row }
  | { readonly type: "update"; readonly value: Row }
  | { readonly type: "delete"; readonly key: Key };

type PersistedRead<Row extends object, Key extends string> = (
  options: LoadSubsetOptions,
) => Promise<readonly { readonly key: Key; readonly value: Row }[] | undefined>;

type SyncWriter<Row extends object, Key extends string> = Parameters<
  SyncConfig<Row, Key>["sync"]
>[0];

export function rowChanges<Row extends object, Key extends string>(
  held: ReadonlyMap<Key, Row>,
  next: ReadonlyMap<Key, Row>,
): RowChange<Row, Key>[] {
  const gone = [...held.keys()].flatMap((key) =>
    next.has(key) ? [] : [{ type: "delete" as const, key }],
  );

  const moved = [...next].flatMap(([key, row]): RowChange<Row, Key>[] => {
    const was = held.get(key);

    if (was === undefined) return [{ type: "insert", value: row }];

    return Equal.equals(was, row) ? [] : [{ type: "update", value: row }];
  });

  return [...gone, ...moved];
}

const readRows = new WeakMap<object, object>();

export function rowOf<Row extends object, Stored extends object>(stored: Stored): Row {
  let read = readRows.get(stored);

  if (read === undefined) {
    // SAFETY: a stored row holds the row's own fields, each one of its values, beside TanStack's virtual fields, which are left out here.
    const fields = stored as Readonly<Partial<Record<string, Row[keyof Row]>>>;
    const copy: Partial<Record<string, Row[keyof Row]>> = {};

    for (const name of Object.keys(fields)) {
      const value = fields[name];

      if (value !== undefined && !name.startsWith("$")) copy[name] = value;
    }

    read = copy;
    readRows.set(stored, read);
  }

  // SAFETY: only the virtual fields and keys left undefined are dropped, neither of which a row of ours carries.
  return read as Row;
}

export function placedRow<Row extends object>(
  collection: RowCollection<Row, string>,
  read: VirtualRowProps,
): Row {
  return collection.base.get(String(read.$key)) ?? rowOf<Row, VirtualRowProps>(read);
}

export function scopedCollection<Made extends { cleanup(): Promise<void> }>(
  make: () => Made,
): Effect.Effect<Made, never, Scope.Scope> {
  return Effect.acquireRelease(Effect.sync(make), (made) => Effect.promise(() => made.cleanup()));
}

export interface SyncedCollection<Row extends object, Key extends string> {
  readonly collection: RowCollection<Row, Key>;
  readonly kept: boolean;
  readonly held: () => ReadonlyMap<Key, Row>;
  readonly take: (next: ReadonlyMap<Key, Row>, marks?: readonly CollectionMark[]) => readonly Key[];
  readonly patch: (
    upserted: ReadonlyMap<Key, Row>,
    deleted: readonly Key[],
    marks?: readonly CollectionMark[],
  ) => readonly Key[];
  readonly replace: (
    rows: ReadonlyMap<Key, Row>,
    marks?: readonly CollectionMark[],
  ) => readonly Key[];
  readonly mark: (name: string) => CollectionMark | undefined;
  readonly row: (key: Key) => Row | undefined;
  readonly accepted: () => Effect.Effect<void>;
  readonly adopt: (rows: readonly Row[]) => readonly Key[];
  readonly deleted: (key: Key) => boolean;
  readonly over: (stored: readonly Row[], matches: (row: Row) => boolean) => ReadonlyMap<Key, Row>;
  readonly read: (options: LoadSubsetOptions) => Effect.Effect<ReadonlyMap<Key, Row> | undefined>;
}

export function syncedCollection<Row extends object, Key extends string>(
  getKey: (row: Row) => Key,
  keep?: KeepCollection,
): Effect.Effect<SyncedCollection<Row, Key>, never, Scope.Scope> {
  return Effect.gen(function* () {
    let writer: SyncWriter<Row, Key> | undefined;
    let held = new Map<Key, Row>();
    const gone = new Set<Key>();
    let whole = false;
    const handedSync = yield* Deferred.make<void>();
    let durable: Promise<unknown> = Promise.resolve();
    let unaccepted = 0;

    const config: RowCollectionConfig<Row, Key> = {
      getKey,
      gcTime: KEPT_BY_SCOPE,
      startSync: true,
      sync: {
        rowUpdateMode: "full",
        sync: (handed) => {
          writer = handed;
          handed.begin();
          handed.commit();
          handed.markReady();
          Deferred.doneUnsafe(handedSync, Effect.void);

          return () => {
            writer = undefined;
          };
        },
      },
    };

    const collection = yield* Effect.acquireRelease(
      Effect.sync(() => createCollection<Row, Key>(keep === undefined ? config : keep(config))),
      (made) =>
        Effect.promise(async () => {
          await durable;
          await made.cleanup({ dependents: true });
        }),
    );

    const failed = (): void => {
      if (collection.status !== "error" && collection.status !== "crashed") return;
      const cause = collection.health.error?.cause;
      Deferred.doneUnsafe(
        handedSync,
        Effect.die(new Error("the kept collection failed as it started", { cause })),
      );
    };

    const unwatch = collection.on("status:change", failed);
    failed();
    yield* Effect.ensuring(Deferred.await(handedSync), Effect.sync(unwatch));

    const written = (
      changes: readonly RowChange<Row, Key>[],
      marks: readonly CollectionMark[] = [],
      truncated = false,
    ): readonly Key[] | undefined => {
      if (writer === undefined || (changes.length === 0 && marks.length === 0 && !truncated)) {
        return undefined;
      }

      writer.begin();

      if (truncated) writer.truncate();

      for (const change of changes) writer.write(change);

      for (const mark of marks) writer.metadata?.collection.set(mark.name, mark.value);
      const receipt = writer.commit();

      const accepted = keep === undefined ? true : whenSyncAccepted(receipt);

      if (accepted !== true) {
        unaccepted += 1;

        const settled = accepted.finally(() => {
          unaccepted -= 1;
        });

        durable = Promise.allSettled([durable, settled]);
      }

      for (const change of changes) {
        if (change.type === "delete") gone.add(change.key);
        else gone.delete(getKey(change.value));
      }

      return changes.map((change) =>
        change.type === "delete" ? change.key : getKey(change.value),
      );
    };

    const persistedRead = (): PersistedRead<Row, Key> | undefined => {
      if (keep === undefined) return undefined;

      // SAFETY: the persistence core's patch gives a kept collection `readPersistedRows`, which answers the rows this collection wrote to disk by key, or undefined where the read failed; a collection kept some other way leaves it undefined.
      return collection.utils.readPersistedRows as PersistedRead<Row, Key> | undefined;
    };

    const read = (options: LoadSubsetOptions): Effect.Effect<ReadonlyMap<Key, Row> | undefined> => {
      const reader = persistedRead();

      if (reader === undefined) return Effect.undefined;

      return Effect.tryPromise(() => reader(options)).pipe(
        Effect.map((rows) =>
          rows === undefined ? undefined : new Map(rows.map((row) => [row.key, row.value])),
        ),
        Effect.orElseSucceed(() => undefined),
      );
    };

    const take = (
      next: ReadonlyMap<Key, Row>,
      marks?: readonly CollectionMark[],
    ): readonly Key[] => {
      const keys = written(rowChanges(held, next), marks);

      if (keys === undefined) return [];
      held = new Map(next);

      return keys;
    };

    const replace = (
      rows: ReadonlyMap<Key, Row>,
      marks?: readonly CollectionMark[],
    ): readonly Key[] => {
      if (keep === undefined) return take(rows, marks);

      const inserted = [...rows.values()].map((row) => ({ type: "insert" as const, value: row }));
      const keys = written(inserted, marks, true);

      if (keys === undefined) return [];
      whole = true;
      gone.clear();
      const left = [...held.keys()].filter((key) => !rows.has(key));
      held = new Map(rows);

      return [...keys, ...left];
    };

    const patch = (
      upserted: ReadonlyMap<Key, Row>,
      deleted: readonly Key[],
      marks?: readonly CollectionMark[],
    ): readonly Key[] => {
      const changes: RowChange<Row, Key>[] = deleted.flatMap((key) =>
        keep !== undefined || held.has(key) ? [{ type: "delete" as const, key }] : [],
      );

      for (const [key, row] of upserted) {
        const was = held.get(key);

        if (was === undefined) changes.push({ type: "insert", value: row });
        else if (!Equal.equals(was, row)) changes.push({ type: "update", value: row });
      }

      const keys = written(changes, marks);

      if (keys === undefined) return [];

      for (const change of changes) {
        if (change.type === "delete") held.delete(change.key);
        else held.set(getKey(change.value), change.value);
      }

      return keys;
    };

    return {
      collection,
      kept: keep !== undefined,
      held: () => held,
      take,
      patch,
      replace,
      mark: (name) => {
        const value = writer?.metadata?.collection.get(name);

        return value === undefined ? undefined : { name, value };
      },
      row: (key) => {
        const taken = keep === undefined ? undefined : held.get(key);

        if (taken !== undefined || (keep !== undefined && (whole || gone.has(key)))) return taken;

        return collection.base.get(key);
      },
      accepted: () => {
        if (unaccepted === 0) return Effect.void;
        const written = durable;

        return Effect.promise(() => written);
      },
      adopt: (rows) =>
        rows.flatMap((row) => {
          const key = getKey(row);

          if (gone.has(key) || (whole && !held.has(key))) return [];

          if (!held.has(key)) held.set(key, row);

          return [key];
        }),
      deleted: (key) => gone.has(key),
      over: (stored, matches) => {
        const laid = new Map<Key, Row>();

        for (const row of stored) {
          const key = getKey(row);

          if (!held.has(key) && !gone.has(key) && !whole) laid.set(key, row);
        }

        for (const [key, row] of held) if (matches(row)) laid.set(key, row);

        return laid;
      },
      read,
    };
  });
}
