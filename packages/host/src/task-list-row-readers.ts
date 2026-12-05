import type { Collection } from "@tanstack/db";

export type RowHeard = () => void;

const rowReaders = new WeakMap<
  object,
  { readonly readers: Map<string, Set<RowHeard>>; stop: (() => void) | undefined }
>();

export function listenToRow<Row extends object>(
  collection: Collection<Row, string>,
  key: string,
  heard: RowHeard,
): () => void {
  let held = rowReaders.get(collection);

  if (held === undefined) {
    held = { readers: new Map(), stop: undefined };
    rowReaders.set(collection, held);
  }

  const { readers } = held;

  if (held.stop === undefined) {
    const subscription = collection.subscribeChanges(
      (changes) => {
        const told = new Set<RowHeard>();

        for (const change of changes)
          for (const hear of readers.get(change.key) ?? []) told.add(hear);

        for (const hear of told) hear();
      },
      { includeInitialState: false },
    );

    held.stop = () => subscription.unsubscribe();
  }

  const ofKey = readers.get(key) ?? new Set();
  ofKey.add(heard);
  readers.set(key, ofKey);
  const standing = held;

  return () => {
    ofKey.delete(heard);

    if (ofKey.size === 0) readers.delete(key);

    if (readers.size > 0) return;
    standing.stop?.();
    standing.stop = undefined;
  };
}

export type RowGroupOf<Row extends object> = (row: Row) => string | null | undefined;

interface RowGroups {
  readonly members: Map<string, Set<string>>;
  readonly filed: Map<string, string>;
}

const NO_MEMBERS: ReadonlySet<string> = new Set();

const rowGroups = new WeakMap<object, Map<RowGroupOf<never>, RowGroups>>();

function fileRow(groups: RowGroups, key: string, group: string | undefined): void {
  const was = groups.filed.get(key);

  if (was === group) return;

  if (was !== undefined) {
    const filed = groups.members.get(was);
    filed?.delete(key);

    if (filed?.size === 0) groups.members.delete(was);
    groups.filed.delete(key);
  }

  if (group === undefined) return;
  groups.filed.set(key, group);
  groups.members.set(group, (groups.members.get(group) ?? new Set<string>()).add(key));
}

function groupsOf<Row extends object>(
  collection: Collection<Row, string>,
  groupOf: RowGroupOf<Row>,
): RowGroups {
  const byGroup = rowGroups.get(collection) ?? new Map<RowGroupOf<never>, RowGroups>();
  rowGroups.set(collection, byGroup);
  const known = byGroup.get(groupOf);

  if (known !== undefined) return known;
  const groups: RowGroups = { members: new Map(), filed: new Map() };

  for (const [key, row] of collection.entries()) fileRow(groups, key, groupOf(row) ?? undefined);
  collection.subscribeChanges(
    (changes) => {
      for (const change of changes) {
        fileRow(
          groups,
          change.key,
          change.type === "delete" ? undefined : (groupOf(change.value) ?? undefined),
        );
      }
    },
    { includeInitialState: false },
  );
  byGroup.set(groupOf, groups);

  return groups;
}

export function rowKeysInGroup<Row extends object>(
  collection: Collection<Row, string>,
  groupOf: RowGroupOf<Row>,
  group: string,
): ReadonlySet<string> {
  return groupsOf(collection, groupOf).members.get(group) ?? NO_MEMBERS;
}
