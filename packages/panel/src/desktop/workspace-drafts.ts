import { INBOX_SCOPE_KIND } from "@repo/features/agent-view";
import type { InboxItem } from "@repo/features/inbox-wire";
import type { AppInboxItems } from "@repo/host/app-state";
import { heldValue } from "@repo/host/held-read";
import { useMemo } from "react";
import {
  DRAFT_PLACE,
  draftOfItem,
  holdsPicks,
  type InboxPlace,
  type KeptDraft,
  type ListedDraftPlace,
  useListedDrafts,
} from "../composer-drafts.js";
import { useInboxOn } from "../inbox-on.js";
import { INBOX_ITEMS_REACH, useInboxItems } from "../tasks/use-inbox-items.js";
import { useUnarchivedAgents } from "../tasks/use-workspace-agents.js";

export function findInboxItem(
  items: AppInboxItems | undefined,
  place: InboxPlace,
): InboxItem | undefined {
  if (items === undefined) return undefined;

  const list =
    place.taskId === null
      ? items.agents?.[place.agentId]
      : items[INBOX_SCOPE_KIND.TASK][place.taskId];

  const direct = list?.find((item) => item.id === place.itemId);

  if (direct !== undefined) return direct;

  for (const group of Object.values(items[INBOX_SCOPE_KIND.TASK])) {
    const found = group.find((item) => item.id === place.itemId);

    if (found !== undefined) return found;
  }

  for (const group of Object.values(items.agents ?? {})) {
    const found = group.find((item) => item.id === place.itemId);

    if (found !== undefined) return found;
  }

  return undefined;
}

function hasDraftContent(
  draft: KeptDraft<ListedDraftPlace>,
  items: AppInboxItems | undefined,
): boolean {
  const item =
    draft.place.kind === DRAFT_PLACE.INBOX ? findInboxItem(items, draft.place) : undefined;

  const kept = item === undefined ? draft : draftOfItem(draft, item);

  return kept.text.trim() !== "" || kept.attachments.length > 0 || holdsPicks(kept);
}

export function useWorkspaceDrafts(
  workspaceId: string | undefined,
): readonly KeptDraft<ListedDraftPlace>[] {
  const drafts = useListedDrafts();
  const agents = useUnarchivedAgents(workspaceId);
  const inboxOn = useInboxOn();
  const inboxItems = heldValue(useInboxItems(INBOX_ITEMS_REACH.WHOLE));

  return useMemo(() => {
    const here = new Set((agents ?? []).map((agent) => agent.id));

    return drafts.filter(
      (draft) =>
        hasDraftContent(draft, inboxItems) &&
        here.has(draft.place.agentId) &&
        (inboxOn || draft.place.kind !== DRAFT_PLACE.INBOX),
    );
  }, [drafts, agents, inboxOn, inboxItems]);
}
