import { INBOX_SCOPE_KIND } from "@repo/features/agent-view";
import type { InboxItem } from "@repo/features/inbox-wire";
import { chatMessageIn, messageNamesPage, pageAskOf, threadAskOf } from "@repo/features/page-ask";
import type { AppInboxItems } from "@repo/host/app-state";

export { chatMessageIn, messageNamesPage, pageAskOf, threadAskOf };

export interface PlacedPageAsk {
  readonly item: InboxItem;
  readonly taskId: string | undefined;
}

export function placedPageAskOf({
  held,
  pageId,
  readerId,
  chosen,
}: {
  held: AppInboxItems;
  pageId: string;
  readerId: string | undefined;
  chosen?: string | undefined;
}): PlacedPageAsk | undefined {
  const tasks = new Map<string, string>();

  for (const [taskId, items] of Object.entries(held[INBOX_SCOPE_KIND.TASK])) {
    for (const each of items) tasks.set(each.id, taskId);
  }

  const item = pageAskOf({ items: heldItems(held), pageId, readerId, chosen });

  return item === undefined ? undefined : { item, taskId: tasks.get(item.id) };
}

export function heldItems(held: AppInboxItems): readonly InboxItem[] {
  return [
    ...Object.values(held[INBOX_SCOPE_KIND.TASK]).flat(),
    ...Object.values(held.agents ?? {}).flat(),
  ];
}
