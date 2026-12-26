import { draftHoldsPicks } from "@repo/features/inbox-draft";
import type { InboxItem } from "@repo/features/inbox-wire";
import type { AppInboxItems } from "@repo/host/app-state";
import { inboxItemAt, inboxItemsIn, openThreadAskIn } from "@repo/host/app-state-reads";
import { heldValue } from "@repo/host/held-read";
import { useEffect, useMemo } from "react";
import {
  DRAFT_PLACE,
  type Draft,
  draftOfItem,
  foldAskDrafts,
  type KeptDraft,
  type ListedDraftPlace,
  useListedDrafts,
  withoutPicks,
} from "../composer-drafts.js";
import { INBOX_ITEMS_REACH, useInboxItems } from "../tasks/use-inbox-items.js";
import { useUnarchivedAgents } from "../tasks/use-workspace-agents.js";

export function draftItemOf(
  items: AppInboxItems | undefined,
  place: ListedDraftPlace,
): InboxItem | undefined {
  if (place.kind === DRAFT_PLACE.INBOX) return inboxItemAt(items, place);

  return place.thread === undefined
    ? undefined
    : openThreadAskIn(items, place.agentId, place.thread);
}

export function standingPicks<D extends Draft>(draft: D, item: InboxItem | undefined): D {
  return item === undefined ? withoutPicks(draft) : draftOfItem(draft, item);
}

function holdsWords(draft: KeptDraft<ListedDraftPlace>): boolean {
  return draft.text.trim() !== "" || draft.attachments.length > 0;
}

function hasDraftContent(
  draft: KeptDraft<ListedDraftPlace>,
  items: AppInboxItems | undefined,
): boolean {
  return (
    holdsWords(draft) || draftHoldsPicks(standingPicks(draft, draftItemOf(items, draft.place)))
  );
}

export function useWorkspaceDrafts(
  workspaceId: string | undefined,
): readonly KeptDraft<ListedDraftPlace>[] {
  const drafts = useListedDrafts();
  const agents = useUnarchivedAgents(workspaceId);

  const eligible = useMemo(() => {
    const here = new Set((agents ?? []).map((agent) => agent.id));

    return drafts.filter((draft) => here.has(draft.place.agentId));
  }, [drafts, agents]);

  const readsItems = eligible.some(
    (draft) => draft.place.kind === DRAFT_PLACE.INBOX || draftHoldsPicks(draft),
  );

  const inboxItems = heldValue(useInboxItems(INBOX_ITEMS_REACH.WHOLE, readsItems));

  useEffect(() => {
    if (inboxItems !== undefined) foldAskDrafts(inboxItemsIn(inboxItems));
  }, [inboxItems]);

  return useMemo(
    () => eligible.filter((draft) => hasDraftContent(draft, inboxItems)),
    [eligible, inboxItems],
  );
}
