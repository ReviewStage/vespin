import { INBOX_SCOPE_KIND } from "@repo/features/agent-view";
import { inboxItemOfRow, inboxRowOf, inboxThreadOfRow } from "@repo/features/inbox-digest";
import { inboxInOrder } from "@repo/features/inbox-live";
import type { InboxItem } from "@repo/features/inbox-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import type { AppInboxItems, AppState } from "@repo/host/app-state";
import { selectInboxReader } from "@repo/host/app-state-reads";
import { HELD_STANDING, type HeldRead } from "@repo/host/held-read";
import { type PlacedInboxRow, threadOfRows } from "@repo/host/inbox-rows";
import { POOL_INDEX, POOL_KIND, type PoolRow } from "@repo/host/pool-rows";
import { type ReadWindow, WINDOW_READ } from "@repo/host/read-window";
import { type QueryClient, useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { inboxItemsQuery, useHeld } from "../live-reads.js";
import { usePoolRows } from "../pool-rows.js";
import { appStateIn, appStateQuery } from "../use-app-state.js";

export const INBOX_ITEMS_REACH = {
  ATTENTION: POOL_INDEX.ATTENTION,
  WHOLE: POOL_INDEX.WHOLE,
} as const;

export type InboxItemsReach = (typeof INBOX_ITEMS_REACH)[keyof typeof INBOX_ITEMS_REACH];

const READING: HeldRead<never> = { standing: HELD_STANDING.NEVER };

const FAILED: HeldRead<never> = { standing: HELD_STANDING.NEVER_FAILED };

const placedItems = new WeakMap<PlacedInboxRow, InboxItem>();

function itemOfPlaced(placed: PlacedInboxRow): InboxItem {
  const kept = placedItems.get(placed);

  if (kept !== undefined) return kept;
  const { taskId: _placed, ...row } = placed;
  const item = inboxItemOfRow(row);
  placedItems.set(placed, item);

  return item;
}

function inOrder(
  lists: ReadonlyMap<string, readonly InboxItem[]>,
): Readonly<Record<string, readonly InboxItem[]>> {
  return Object.fromEntries([...lists].map(([holder, items]) => [holder, inboxInOrder(items)]));
}

const groupedRows = new WeakMap<readonly PlacedInboxRow[], AppInboxItems>();

function itemsOfRows(rows: readonly PlacedInboxRow[]): AppInboxItems {
  const kept = groupedRows.get(rows);

  if (kept !== undefined) return kept;
  const grouped = groupedOf(rows);
  groupedRows.set(rows, grouped);

  return grouped;
}

function groupedOf(rows: readonly PlacedInboxRow[]): AppInboxItems {
  const tasks = new Map<string, InboxItem[]>();
  const agents = new Map<string, InboxItem[]>();

  for (const row of rows) {
    const [lists, holder] = row.taskId === null ? [agents, row.agentId] : [tasks, row.taskId];
    const list = lists.get(holder) ?? [];
    list.push(itemOfPlaced(row));
    lists.set(holder, list);
  }

  return { [INBOX_SCOPE_KIND.TASK]: inOrder(tasks), agents: inOrder(agents) };
}

function heldOfWindow(window: ReadWindow<PlacedInboxRow>): HeldRead<AppInboxItems> {
  switch (window.status) {
    case WINDOW_READ.READING:
      return READING;
    case WINDOW_READ.FAILED:
      return FAILED;
    case WINDOW_READ.ROWS:
      return { standing: HELD_STANDING.LIVE, value: itemsOfRows(window.rows) };
  }
}

function followedBy(client: QueryClient, index: string, value: string): boolean {
  const queryKey = [LIVE_READ.POOL_ROWS, POOL_KIND.INBOX_THREAD, index, value];

  return client.getQueryCache().find({ queryKey, exact: true })?.isActive() === true;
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

export function keptInboxItemIn(client: QueryClient, itemId: string): KeptInboxItem | undefined {
  const state = appStateIn(client);

  if (state === undefined) return undefined;

  const found = followedRows(client, state)
    .map((rows) => rows.find((row) => row.id === itemId))
    .find((row) => row !== undefined);

  if (found === undefined) return undefined;
  // SAFETY: the pool lays an inboxThread key's rows from that kind alone (`heldPoolRows`).
  const placed = found as PlacedInboxRow;

  return { item: itemOfPlaced(placed), taskId: placed.taskId };
}

export function selectInboxStored(state: AppState): boolean {
  return state[LIVE_READ.INBOX_ITEMS].stored === true;
}

export function useInboxItems(reach: InboxItemsReach, asked = true): HeldRead<AppInboxItems> {
  const { data: stored } = useQuery({ ...appStateQuery, select: selectInboxStored });
  const { data: readerId } = useQuery({ ...appStateQuery, select: selectInboxReader });
  const lean = stored === true;
  const fed = useHeld(inboxItemsQuery());
  const window = usePoolRows(POOL_KIND.INBOX_THREAD, reach, lean && asked ? readerId : undefined);
  const kept = useMemo(() => heldOfWindow(window), [window]);

  return lean ? kept : fed;
}

export function useKeptThread(item: InboxItem | undefined): InboxItem | undefined {
  const { data: stored } = useQuery({ ...appStateQuery, select: selectInboxStored });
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
