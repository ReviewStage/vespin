import { INBOX_SCOPE_KIND } from "@repo/features/agent-view";
import { INBOX_STATUS, type InboxItem } from "@repo/features/inbox-wire";
import type { AppInboxItems } from "@repo/host/app-state";
import { heldValue } from "@repo/host/held-read";
import { useEffect, useMemo } from "react";
import {
  DRAFT_PLACE,
  type Draft,
  draftOfItem,
  foldAskDrafts,
  holdsPicks,
  type InboxPlace,
  type KeptDraft,
  type ListedDraftPlace,
  useListedDrafts,
  withoutPicks,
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

function threadAskOf(
  items: AppInboxItems | undefined,
  agentId: string,
  thread: string,
): InboxItem | undefined {
  if (items === undefined) return undefined;

  for (const group of [
    ...Object.values(items[INBOX_SCOPE_KIND.TASK]),
    ...Object.values(items.agents ?? {}),
  ]) {
    const found = group.find(
      (item) =>
        item.agentId === agentId && item.chatThread === thread && item.status === INBOX_STATUS.OPEN,
    );

    if (found !== undefined) return found;
  }

  return undefined;
}

export function draftItemOf(
  items: AppInboxItems | undefined,
  place: ListedDraftPlace,
): InboxItem | undefined {
  if (place.kind === DRAFT_PLACE.INBOX) return findInboxItem(items, place);

  return place.thread === undefined ? undefined : threadAskOf(items, place.agentId, place.thread);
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
  return holdsWords(draft) || holdsPicks(standingPicks(draft, draftItemOf(items, draft.place)));
}

function allItems(items: AppInboxItems | undefined): readonly InboxItem[] {
  if (items === undefined) return [];

  return [
    ...Object.values(items[INBOX_SCOPE_KIND.TASK]).flat(),
    ...Object.values(items.agents ?? {}).flat(),
  ];
}

export function useWorkspaceDrafts(
  workspaceId: string | undefined,
): readonly KeptDraft<ListedDraftPlace>[] {
  const drafts = useListedDrafts();
  const agents = useUnarchivedAgents(workspaceId);
  const inboxOn = useInboxOn();

  const eligible = useMemo(() => {
    const here = new Set((agents ?? []).map((agent) => agent.id));

    return drafts.filter(
      (draft) =>
        here.has(draft.place.agentId) && (inboxOn || draft.place.kind !== DRAFT_PLACE.INBOX),
    );
  }, [drafts, agents, inboxOn]);

  const readsItems = eligible.some(
    (draft) => draft.place.kind === DRAFT_PLACE.INBOX || holdsPicks(draft),
  );

  const inboxItems = heldValue(useInboxItems(INBOX_ITEMS_REACH.WHOLE, readsItems));

  useEffect(() => {
    if (inboxItems !== undefined) foldAskDrafts(allItems(inboxItems));
  }, [inboxItems]);

  return useMemo(
    () => eligible.filter((draft) => hasDraftContent(draft, inboxItems)),
    [eligible, inboxItems],
  );
}
