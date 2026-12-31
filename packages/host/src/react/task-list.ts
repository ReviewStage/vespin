import type { Collection } from "@tanstack/db";
import { useCallback, useRef, useState, useSyncExternalStore } from "react";
import { type ReadWindow, readWindow } from "../read-window.js";
import type { TaskListCollections } from "../task-list-following.js";
import {
  listenToGroups,
  listenToRow,
  type RowGroupOf,
  rowKeysInGroup,
} from "../task-list-row-readers.js";
import { useHostData } from "./host-data.js";

export function useTaskListCollections(): TaskListCollections {
  return useHostData().taskList;
}

const NO_ROWS: readonly never[] = [];

const LISTEN_TO_NOTHING = (): (() => void) => () => {};

interface GroupsHeld<Row> {
  readonly ready: boolean;
  readonly failed: boolean;
  readonly members: readonly Row[];
  readonly read: ReadWindow<Row>;
}

function sameRows<Row>(one: readonly Row[], other: readonly Row[]): boolean {
  return one.length === other.length && one.every((row, at) => row === other[at]);
}

function useSameKeys(keys: readonly string[]): readonly string[] {
  const [held, hold] = useState(keys);
  const same = sameRows(held, keys);

  if (!same) hold(keys);

  return same ? held : keys;
}

export function useTaskListRow<Row extends object>(
  collection: Collection<Row, string>,
  key: string | undefined,
): Row | undefined {
  const subscribe = useCallback(
    (heard: () => void) => {
      if (key === undefined) return LISTEN_TO_NOTHING();

      return listenToRow(collection, key, heard);
    },
    [collection, key],
  );

  const read = (): Row | undefined => (key === undefined ? undefined : collection.get(key));

  return useSyncExternalStore(subscribe, read, read);
}

export function useTaskListRowsOf<Row extends object>(
  collection: Collection<Row, string>,
  asked: readonly string[],
): readonly Row[] {
  const keys = useSameKeys(asked);
  const held = useRef<readonly Row[]>(NO_ROWS);

  const subscribe = useCallback(
    (heard: () => void) => {
      const stops = [...new Set(keys)].map((key) => listenToRow(collection, key, heard));

      return () => {
        for (const stop of stops) stop();
      };
    },
    [collection, keys],
  );

  const read = (): readonly Row[] => {
    const rows = keys.flatMap((key) => {
      const row = collection.get(key);

      return row === undefined ? [] : [row];
    });

    const last = held.current;

    if (sameRows(last, rows)) return last;
    held.current = rows;

    return rows;
  };

  return useSyncExternalStore(subscribe, read, read);
}

export function useTaskListGroupsRead<Row extends object>(
  collection: Collection<Row, string>,
  groupOf: RowGroupOf<Row>,
  asked: readonly string[],
  order: (one: Row, other: Row) => number,
): ReadWindow<Row> {
  const groups = useSameKeys(asked);
  const held = useRef<GroupsHeld<Row> | undefined>(undefined);

  const read = useCallback((): ReadWindow<Row> => {
    const ready = collection.isReady();
    const failed = collection.status === "error" || collection.status === "crashed";

    const members = !ready
      ? NO_ROWS
      : groups.flatMap((group) =>
          [...rowKeysInGroup(collection, groupOf, group)].flatMap((key) => {
            const row = collection.get(key);

            return row === undefined ? [] : [row];
          }),
        );

    const last = held.current;

    if (
      last !== undefined &&
      last.ready === ready &&
      last.failed === failed &&
      sameRows(last.members, members)
    )
      return last.read;

    const rows = members.toSorted(order);
    const next = readWindow({ enabled: true, ready, failed, rows }, undefined);
    held.current = { ready, failed, members, read: next };

    return next;
  }, [collection, groupOf, groups, order]);

  const subscribe = useCallback(
    (heard: () => void) => {
      const hear = (): void => {
        const was = held.current?.read;

        if (read() !== was) heard();
      };

      const stopGroups = listenToGroups(collection, groupOf, (touched) => {
        if (groups.some((group) => touched.has(group))) hear();
      });

      const stopStatus = collection.on("status:change", hear);

      return () => {
        stopGroups();
        stopStatus();
      };
    },
    [collection, groupOf, groups, read],
  );

  return useSyncExternalStore(subscribe, read, read);
}
