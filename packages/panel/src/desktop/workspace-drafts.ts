import { useMemo } from "react";
import {
  DRAFT_PLACE,
  holdsPicks,
  type KeptDraft,
  type ListedDraftPlace,
  useListedDrafts,
} from "../composer-drafts.js";
import { useInboxOn } from "../inbox-on.js";
import { useUnarchivedAgents } from "../tasks/use-workspace-agents.js";

function hasDraftContent(draft: KeptDraft<ListedDraftPlace>): boolean {
  return draft.text.trim() !== "" || draft.attachments.length > 0 || holdsPicks(draft);
}

export function useWorkspaceDrafts(
  workspaceId: string | undefined,
): readonly KeptDraft<ListedDraftPlace>[] {
  const drafts = useListedDrafts();
  const agents = useUnarchivedAgents(workspaceId);
  const inboxOn = useInboxOn();

  return useMemo(() => {
    const here = new Set((agents ?? []).map((agent) => agent.id));

    return drafts.filter(
      (draft) =>
        hasDraftContent(draft) &&
        here.has(draft.place.agentId) &&
        (inboxOn || draft.place.kind !== DRAFT_PLACE.INBOX),
    );
  }, [drafts, agents, inboxOn]);
}
