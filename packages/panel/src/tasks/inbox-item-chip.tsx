import { INBOX_SCOPE_KIND } from "@repo/features/agent-view";
import type { InboxFields } from "@repo/features/inbox-digest";
import { inboxRowOf } from "@repo/features/inbox-digest";
import { type InboxListed, NEEDS_YOU, taskHolder } from "@repo/features/inbox-list-model";
import type { AppInboxItems, AppInboxSlice, AppInboxWaitingItem } from "@repo/host/app-state";
import { heldValue } from "@repo/host/held-read";
import { HoverCard, HoverCardHead, HoverCardNote, Time, useMinute } from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useMemo } from "react";
import { useTaskListCollections, useTaskListRow } from "../task-list-collections.js";
import { appStateQuery, selectInbox } from "../use-app-state.js";
import { InboxItemCard } from "./inbox-item-parts.js";
import { useMentionedPlace } from "./mentioned-place.js";
import { INBOX_ITEMS_REACH, useInboxItems } from "./use-inbox-items.js";

type InboxItemPlace =
  | { readonly taskId: string; readonly itemId: string }
  | { readonly agentId: string; readonly itemId: string }
  | { readonly itemId: string };

function waitingTaskOf(inbox: AppInboxSlice | undefined, itemId: string): string | undefined {
  return inbox?.waiting.find((task) => task.items.some((each) => each.id === itemId))?.taskId;
}

interface FedItem {
  readonly item: InboxFields;
  readonly taskId: string;
}

function fedItemOf(fed: AppInboxItems | undefined, place: InboxItemPlace): FedItem | undefined {
  if (fed === undefined) return undefined;
  const plans = fed[INBOX_SCOPE_KIND.TASK];

  const named = (item: InboxFields) =>
    item.id === place.itemId && (!("agentId" in place) || item.agentId === place.agentId);

  if ("taskId" in place) {
    const item = plans[place.taskId]?.find(named);

    return item === undefined ? undefined : { item, taskId: place.taskId };
  }

  for (const [taskId, items] of Object.entries(plans)) {
    const item = items.find(named);

    if (item !== undefined) return { item, taskId };
  }

  return undefined;
}

function useLinkedItem(place: InboxItemPlace): InboxListed | undefined {
  const namedTask = "taskId" in place ? place.taskId : undefined;
  const namedAgent = "agentId" in place ? place.agentId : undefined;
  const { itemId } = place;
  const fed = heldValue(useInboxItems(INBOX_ITEMS_REACH.WHOLE));
  const inbox = useQuery({ ...appStateQuery, select: selectInbox }).data;

  const found = useMemo(() => {
    if (namedTask !== undefined) return fedItemOf(fed, { taskId: namedTask, itemId });

    return fedItemOf(fed, namedAgent === undefined ? { itemId } : { agentId: namedAgent, itemId });
  }, [fed, namedTask, namedAgent, itemId]);

  const item = found?.item;
  const taskId = namedTask ?? found?.taskId ?? waitingTaskOf(inbox, itemId);
  const task = useTaskListRow(useTaskListCollections().tasks, taskId);

  return useMemo(() => {
    if (item === undefined || task === undefined) return undefined;

    return { holder: taskHolder(task), item: inboxRowOf(item) };
  }, [item, task]);
}

function useWaitingBrief(itemId: string): AppInboxWaitingItem | undefined {
  const inbox = useQuery({ ...appStateQuery, select: selectInbox }).data;

  return (inbox?.waiting ?? []).flatMap((task) => task.items).find((each) => each.id === itemId);
}

function WaitingItemCard({
  item,
  now,
}: {
  item: AppInboxWaitingItem;
  now: number;
}): React.JSX.Element {
  return (
    <HoverCard data-inbox-item-card="">
      <HoverCardHead
        name={item.title}
        corner={<Time at={item.postedAt} now={now} hint={false} />}
      />
      <HoverCardNote>{NEEDS_YOU.LABEL}</HoverCardNote>
    </HoverCard>
  );
}

export function useInboxItemTitle(place: InboxItemPlace): string | undefined {
  const listed = useLinkedItem(place);
  const waiting = useWaitingBrief(place.itemId);

  return listed?.item.title ?? waiting?.title;
}

export function InboxItemChipCard({
  place,
  fallback,
}: {
  place: InboxItemPlace;
  fallback: ReactNode;
}): ReactNode {
  const listed = useLinkedItem(place);
  const { models, me } = useMentionedPlace();
  const now = useMinute();
  const waiting = useWaitingBrief(place.itemId);

  if (listed === undefined) {
    return waiting === undefined ? fallback : <WaitingItemCard item={waiting} now={now} />;
  }

  return <InboxItemCard listed={listed} now={now} models={models} readerId={me} />;
}
