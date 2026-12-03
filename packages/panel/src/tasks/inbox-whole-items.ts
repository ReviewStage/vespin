import type { InboxItemReads } from "@repo/features/inbox-digest";
import type { InboxItem } from "@repo/features/inbox-wire";

export function wholeInboxItems(
  onTasks: InboxItemReads,
  onAgents: Readonly<Record<string, readonly InboxItem[]>> | undefined,
): ReadonlyMap<string, InboxItem> {
  const byId = new Map<string, InboxItem>();

  for (const items of onTasks.values()) for (const item of items) byId.set(item.id, item);

  for (const items of Object.values(onAgents ?? {}))
    for (const item of items) byId.set(item.id, item);

  return byId;
}
