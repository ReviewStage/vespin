import { KEPT_BY_SCOPE, type RowCollection, scopedCollection } from "@repo/sync";
import {
  BasicIndex,
  type Collection,
  createCollection,
  type SyncConfig,
  type UtilsRecord,
  type WithVirtualProps,
} from "@tanstack/db";
import { Effect, type Scope } from "effect";
import { type ListMove, listMoveLog } from "./list-moves.js";

export type QueryCollection<Row extends object> = Collection<
  WithVirtualProps<Row, string | number>,
  string | number
>;

type SyncWriter<Row extends object> = Parameters<SyncConfig<Row, string>["sync"]>[0];

type DrawnChange<Row extends object> =
  | { readonly type: "insert" | "update"; readonly value: Row }
  | { readonly type: "delete"; readonly key: string };

export interface DrawnRows<Row extends object> {
  readonly collection: RowCollection<Row, string>;
  readonly drawn: (keys: readonly string[], rowOf: (key: string) => Row | undefined) => void;
}

export function drawnRows<Row extends object>(
  getKey: (row: Row) => string,
): Effect.Effect<DrawnRows<Row>, never, Scope.Scope> {
  return Effect.gen(function* () {
    let writer: SyncWriter<Row> | undefined;
    const held = new Map<string, Row>();

    const collection = yield* scopedCollection(() =>
      createCollection<Row, string>({
        getKey,
        gcTime: KEPT_BY_SCOPE,
        startSync: true,
        autoIndex: "eager",
        defaultIndexType: BasicIndex,
        sync: {
          rowUpdateMode: "full",
          sync: (handed) => {
            writer = handed;
            handed.begin();
            handed.commit();
            handed.markReady();

            return () => {
              writer = undefined;
            };
          },
        },
      }),
    );

    const drawn = (keys: readonly string[], rowOf: (key: string) => Row | undefined): void => {
      const changes = [...new Set(keys)].flatMap((key): DrawnChange<Row>[] => {
        const was = held.get(key);
        const row = rowOf(key);

        if (row === was) return [];

        if (row === undefined) return was === undefined ? [] : [{ type: "delete", key }];

        return [{ type: was === undefined ? "insert" : "update", value: row }];
      });

      if (writer === undefined || changes.length === 0) return;
      writer.begin();

      for (const change of changes) {
        writer.write(change);

        if (change.type === "delete") held.delete(change.key);
        else held.set(getKey(change.value), change.value);
      }

      writer.commit();
    };

    return { collection, drawn };
  });
}

export function listedOf<Row extends object, Value>(
  collection: Collection<Row, string | number, UtilsRecord>,
  pick: (row: Row) => Value | undefined,
): Effect.Effect<() => readonly Value[], never, Scope.Scope> {
  return Effect.gen(function* () {
    const log = listMoveLog<Value>();
    let listed: readonly Value[] | undefined;
    let listedKeys: readonly (string | number)[] = [];
    let moved = new Map<string | number, ListMove<Value>>();

    const subscription = collection.subscribeChanges(
      (changes) => {
        listed = undefined;

        for (const change of changes) {
          const stood = change.type === "delete" ? change.value : change.previousValue;

          const was = moved.has(change.key)
            ? moved.get(change.key)?.was
            : stood === undefined
              ? undefined
              : pick(stood);

          moved.set(change.key, {
            was,
            now: change.type === "delete" ? undefined : pick(change.value),
          });
        }
      },
      { includeInitialState: false },
    );

    yield* Effect.addFinalizer(() => Effect.sync(() => subscription.unsubscribe()));

    const build = (): readonly Value[] => {
      const values: Value[] = [];
      const keys: (string | number)[] = [];
      let reordered = false;

      for (const [key, row] of collection.entries()) {
        const value = pick(row);

        if (value === undefined) continue;
        reordered ||= listedKeys[keys.length] !== key;
        keys.push(key);
        values.push(value);
      }

      reordered ||= keys.length !== listedKeys.length;
      listedKeys = keys;
      log.drawn(values, moved, reordered);
      moved = new Map();

      return values;
    };

    return () => {
      listed ??= build();

      return listed;
    };
  });
}
