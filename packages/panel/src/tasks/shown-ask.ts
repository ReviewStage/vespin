import { cardTitle } from "@repo/features/plain-words";
import type { AppInboxTask, AppInboxWaitingItem } from "@repo/host/app-state";
import { useMinute } from "@repo/ui";
import { useMemo } from "react";
import { useInboxWaitingTasks } from "./use-inbox-slices.js";

export interface ShownAsk {
  readonly itemId: string;
  readonly agentId: string;
  readonly words: string;
}

function due(item: AppInboxWaitingItem, now: number): boolean {
  return item.remindAt === undefined || item.remindAt <= now;
}

function shownBefore(one: AppInboxWaitingItem, other: AppInboxWaitingItem): boolean {
  const asks = one.asking === true;

  return asks === (other.asking === true) ? one.postedAt > other.postedAt : asks;
}

export function shownAskOf(
  items: readonly AppInboxWaitingItem[],
  now: number,
): ShownAsk | undefined {
  let shown: AppInboxWaitingItem | undefined;

  for (const item of items) {
    if (due(item, now) && (shown === undefined || shownBefore(item, shown))) shown = item;
  }

  if (shown === undefined) return undefined;
  const words = cardTitle(shown.title);

  return words === "" ? undefined : { itemId: shown.id, agentId: shown.agentId, words };
}

function taskItems(waiting: readonly AppInboxTask[], taskId: string | undefined) {
  return waiting.find((each) => each.taskId === taskId)?.items ?? [];
}

function agentItems(waiting: readonly AppInboxTask[], agentId: string) {
  return waiting.flatMap((each) => each.items).filter((item) => item.agentId === agentId);
}

export function useTaskAsk(taskId: string | undefined): ShownAsk | undefined {
  const waiting = useInboxWaitingTasks();
  const now = useMinute();

  return useMemo(() => shownAskOf(taskItems(waiting, taskId), now), [waiting, taskId, now]);
}

export function useAgentAsk(agentId: string): ShownAsk | undefined {
  const waiting = useInboxWaitingTasks();
  const now = useMinute();

  return useMemo(() => shownAskOf(agentItems(waiting, agentId), now), [waiting, agentId, now]);
}
