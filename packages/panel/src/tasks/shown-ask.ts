import type { PlainLinkNames } from "@repo/features/place-chip-model";
import { cardTitle } from "@repo/features/plain-words";
import type { AppInboxTask, AppInboxWaitingItem } from "@repo/host/app-state";
import { useMinute } from "@repo/ui";
import { useMemo } from "react";
import { useInboxWaitingTasks } from "./use-inbox-slices.js";
import { usePlainLinkNames } from "./use-link-standing.js";

export interface ShownAsk {
  readonly itemId: string;
  readonly agentId: string;
  readonly words: string;
  readonly asking: boolean;
}

function due(item: AppInboxWaitingItem, now: number): boolean {
  return item.remindAt === undefined || item.remindAt <= now;
}

function shownBefore(one: ShownAsk & { readonly postedAt: number }, other: typeof one): boolean {
  return one.asking === other.asking ? one.postedAt > other.postedAt : one.asking;
}

function taskItems(waiting: readonly AppInboxTask[], taskId: string | undefined) {
  return waiting.find((each) => each.taskId === taskId)?.items ?? [];
}

function agentItems(waiting: readonly AppInboxTask[], agentId: string) {
  return waiting.flatMap((each) => each.items).filter((item) => item.agentId === agentId);
}

export function shownAskOf(
  items: readonly AppInboxWaitingItem[],
  now: number,
  links?: PlainLinkNames,
): ShownAsk | undefined {
  let shown: (ShownAsk & { readonly postedAt: number }) | undefined;

  for (const item of items) {
    if (!due(item, now)) continue;
    const words = cardTitle(item.title, links);

    if (words === "") continue;

    const drawn = {
      itemId: item.id,
      agentId: item.agentId,
      words,
      asking: item.asking === true,
      postedAt: item.postedAt,
    };

    if (shown === undefined || shownBefore(drawn, shown)) shown = drawn;
  }

  if (shown === undefined) return undefined;
  const { postedAt: _postedAt, ...ask } = shown;

  return ask;
}

export function useTaskAsk(taskId: string | undefined): ShownAsk | undefined {
  const waiting = useInboxWaitingTasks();
  const links = usePlainLinkNames();
  const now = useMinute();

  return useMemo(
    () => (taskId === undefined ? undefined : shownAskOf(taskItems(waiting, taskId), now, links)),
    [waiting, taskId, now, links],
  );
}

export function useAgentAsk(agentId: string | undefined): ShownAsk | undefined {
  const waiting = useInboxWaitingTasks();
  const links = usePlainLinkNames();
  const now = useMinute();

  return useMemo(
    () =>
      agentId === undefined ? undefined : shownAskOf(agentItems(waiting, agentId), now, links),
    [waiting, agentId, now, links],
  );
}
