import type { ChangeMessage, Collection } from "@tanstack/db";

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

type RowMoved<Row extends object> = (change: ChangeMessage<Row, string>) => boolean;

export interface AskedRows<Row extends object> {
  readonly read: (key: string) => Row | undefined;
  readonly listen: (heard: RowHeard) => () => void;
}

function changeSince<Row extends object>(
  key: string,
  was: Row | undefined,
  now: Row | undefined,
): ChangeMessage<Row, string> | undefined {
  if (now === undefined) return was === undefined ? undefined : { key, type: "delete", value: was };

  if (was === undefined) return { key, type: "insert", value: now };

  return was === now ? undefined : { key, type: "update", value: now, previousValue: was };
}

export function askedRows<Row extends object>(
  collection: Collection<Row, string>,
  moved: RowMoved<Row>,
): AskedRows<Row> {
  const asked = new Map<string, Row | undefined>();

  const movedSinceRead = (): boolean =>
    [...asked].some(([key, was]) => {
      const change = changeSince(key, was, collection.get(key));

      return change !== undefined && moved(change);
    });

  return {
    read: (key) => {
      const row = collection.get(key);
      asked.set(key, row);

      return row;
    },
    listen: (heard) => {
      const subscription = collection.subscribeChanges(
        (changes) => {
          if (changes.some((change) => asked.has(change.key) && moved(change))) heard();
        },
        { includeInitialState: false },
      );

      if (movedSinceRead()) heard();

      return () => subscription.unsubscribe();
    },
  };
}

export type RowGroupOf<Row extends object> = (row: Row) => string | null | undefined;

type GroupsHeard = (touched: ReadonlySet<string>) => void;

interface RowGroups {
  readonly members: Map<string, Set<string>>;
  readonly filed: Map<string, string>;
  readonly hearers: Set<GroupsHeard>;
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
  const groups: RowGroups = { members: new Map(), filed: new Map(), hearers: new Set() };

  for (const [key, row] of collection.entries()) fileRow(groups, key, groupOf(row) ?? undefined);
  collection.subscribeChanges(
    (changes) => {
      const touched = new Set<string>();

      for (const change of changes) {
        const was = groups.filed.get(change.key);
        const group = change.type === "delete" ? undefined : (groupOf(change.value) ?? undefined);

        if (was !== undefined) touched.add(was);

        if (group !== undefined) touched.add(group);
        fileRow(groups, change.key, group);
      }

      if (touched.size === 0) return;

      for (const hear of [...groups.hearers]) hear(touched);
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

export function listenToGroups<Row extends object>(
  collection: Collection<Row, string>,
  groupOf: RowGroupOf<Row>,
  heard: GroupsHeard,
): () => void {
  const { hearers } = groupsOf(collection, groupOf);
  hearers.add(heard);

  return () => {
    hearers.delete(heard);
  };
}
