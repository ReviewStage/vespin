import type { ManagerChatLiveMessage } from "@repo/features/manager-chat-live";
import { chatMessageOfRow } from "@repo/features/messages-live";
import { SYNC_FAMILY } from "@repo/features/sync-families";
import { useMemo } from "react";
import { selectSyncApplied } from "../app-state-reads.js";
import { heldValue } from "../held-read.js";
import { POOL_INDEX, POOL_KIND, type PoolKindRows, UNSEQUENCED } from "../pool-rows.js";
import { useLiveReads } from "./live-reads.js";
import { poolRowsQuery } from "./pool-rows.js";
import { useAppState } from "./use-app-state.js";

type MessageRow = PoolKindRows[typeof POOL_KIND.MESSAGE];

export type ItemMarked = ReadonlyMap<string, ManagerChatLiveMessage>;

const NO_ITEMS: readonly string[] = [];

const selectMessagesApplied = selectSyncApplied(SYNC_FAMILY.MESSAGES.switch);

export function useItemMarked(itemIds: readonly string[]): ItemMarked {
  const applied = useAppState(selectMessagesApplied) === true;

  const reads = useLiveReads(
    (applied ? itemIds : NO_ITEMS).map((itemId) =>
      poolRowsQuery(POOL_KIND.MESSAGE, POOL_INDEX.ITEM, itemId),
    ),
  );

  return useMemo(() => {
    // SAFETY: the host lays a message key's rows from that kind alone, which the query names.
    const rows = reads.flatMap(({ held }) => (heldValue(held) ?? []) as readonly MessageRow[]);

    return new Map(
      rows.flatMap((row) =>
        row.seq === UNSEQUENCED ? [] : [[row.id, chatMessageOfRow(row)] as const],
      ),
    );
  }, [reads]);
}
