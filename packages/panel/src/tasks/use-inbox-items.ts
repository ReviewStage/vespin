import { inboxRowOf, inboxThreadOfRow } from "@repo/features/inbox-digest";
import type { InboxItem } from "@repo/features/inbox-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import type { AppInboxItems, AppState } from "@repo/host/app-state";
import { selectInboxReader } from "@repo/host/app-state-reads";
import { HELD_STANDING, type HeldRead } from "@repo/host/held-read";
import {
  inboxItemOfPlaced,
  inboxItemsOfRows,
  type PlacedInboxRow,
  threadOfRows,
} from "@repo/host/inbox-rows";
import { POOL_INDEX, POOL_KIND, type PoolRow } from "@repo/host/pool-rows";
import { inboxItemsQuery, useInboxItemsRetry, useRead } from "@repo/host/react";
import { type ReadWindow, WINDOW_READ } from "@repo/host/read-window";
import { type QueryClient, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo } from "react";
import { usePoolRows } from "../pool-rows.js";
import { appStateIn, useAppStateSlice } from "../use-app-state.js";

export const INBOX_ITEMS_REACH = {
  ATTENTION: POOL_INDEX.ATTENTION,
  WHOLE: POOL_INDEX.WHOLE,
} as const;

export type InboxItemsReach = (typeof INBOX_ITEMS_REACH)[keyof typeof INBOX_ITEMS_REACH];

const READING: HeldRead<never> = { standing: HELD_STANDING.NEVER };

const FAILED: HeldRead<never> = { standing: HELD_STANDING.NEVER_FAILED };

function heldOfWindow(window: ReadWindow<PlacedInboxRow>): HeldRead<AppInboxItems> {
  switch (window.status) {
    case WINDOW_READ.READING:
      return READING;
    case WINDOW_READ.FAILED:
      return FAILED;
    case WINDOW_READ.ROWS:
      return { standing: HELD_STANDING.LIVE, value: inboxItemsOfRows(window.rows) };
  }
}

const threadFollowers = new WeakMap<QueryClient, Map<string, number>>();

const followedKey = (index: string, value: string): string => JSON.stringify([index, value]);

function followedBy(client: QueryClient, index: string, value: string): boolean {
  return threadFollowers.get(client)?.has(followedKey(index, value)) === true;
}

function useThreadsFollowed(reach: InboxItemsReach, readerId: string | undefined): void {
  const client = useQueryClient();

  useEffect(() => {
    if (readerId === undefined) return undefined;
    const followers = threadFollowers.get(client) ?? new Map<string, number>();
    threadFollowers.set(client, followers);
    const key = followedKey(reach, readerId);
    followers.set(key, (followers.get(key) ?? 0) + 1);

    return () => {
      const left = (followers.get(key) ?? 0) - 1;

      if (left > 0) followers.set(key, left);
      else followers.delete(key);
    };
  }, [client, reach, readerId]);
}

function followedRows(client: QueryClient, state: AppState): readonly (readonly PoolRow[])[] {
  const readerId = selectInboxReader(state);
  const held = state[LIVE_READ.POOL_ROWS][POOL_KIND.INBOX_THREAD] ?? {};

  return Object.entries(held).flatMap(([index, byValue]) =>
    Object.entries(byValue).flatMap(([value, read]) =>
      read.rows !== undefined &&
      ((index === POOL_INDEX.ATTENTION && value === readerId) || followedBy(client, index, value))
        ? [read.rows]
        : [],
    ),
  );
}

export interface KeptInboxItem {
  readonly item: InboxItem;
  readonly taskId: string | null;
}

export function inboxItemHeldAt(
  state: AppState,
  client: QueryClient,
  itemId: string,
): KeptInboxItem | undefined {
  const found = followedRows(client, state)
    .map((rows) => rows.find((row) => row.id === itemId))
    .find((row) => row !== undefined);

  if (found === undefined) return undefined;
  // SAFETY: the pool lays an inboxThread key's rows from that kind alone (`heldPoolRows`).
  const placed = found as PlacedInboxRow;

  return { item: inboxItemOfPlaced(placed), taskId: placed.taskId };
}

export function keptInboxItemIn(client: QueryClient, itemId: string): KeptInboxItem | undefined {
  const state = appStateIn(client);

  return state === undefined ? undefined : inboxItemHeldAt(state, client, itemId);
}

export function selectInboxStored(state: AppState): boolean {
  return state[LIVE_READ.INBOX_ITEMS].stored === true;
}

export function useInboxItems(reach: InboxItemsReach, asked = true): HeldRead<AppInboxItems> {
  const stored = useAppStateSlice(selectInboxStored);
  const readerId = useAppStateSlice(selectInboxReader);
  const lean = stored === true;
  const fed = useRead(inboxItemsQuery(!lean));
  const keptFor = lean && asked ? readerId : undefined;
  const window = usePoolRows(POOL_KIND.INBOX_THREAD, reach, keptFor);
  useThreadsFollowed(reach, keptFor);
  const kept = useMemo(() => heldOfWindow(window), [window]);

  return lean ? kept : fed;
}

export function useRetryInboxItems(): () => void {
  const ask = useInboxItemsRetry();

  return useCallback(() => void ask().catch(() => undefined), [ask]);
}

export function useKeptThread(item: InboxItem | undefined): InboxItem | undefined {
  const stored = useAppStateSlice(selectInboxStored);
  const lacking = stored === true && item?.thread === undefined ? item?.id : undefined;
  const window = usePoolRows(POOL_KIND.INBOX_MESSAGE, POOL_INDEX.THREAD, lacking);
  const rows = window.status === WINDOW_READ.ROWS && window.settled ? window.rows : undefined;

  return useMemo(
    () =>
      item === undefined || lacking === undefined
        ? item
        : {
            ...item,
            thread: inboxThreadOfRow(
              inboxRowOf(item).digest,
              rows === undefined ? undefined : threadOfRows(rows),
            ),
          },
    [item, lacking, rows],
  );
}
