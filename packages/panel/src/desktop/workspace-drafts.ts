import { useMemo } from "react";
import {
  DRAFT_PLACE,
  type KeptDraft,
  type ListedDraftPlace,
  useListedDrafts,
} from "../composer-drafts.js";
import { useInboxOn } from "../inbox-on.js";
import { useUnarchivedAgents } from "../tasks/use-workspace-agents.js";

export function useWorkspaceDrafts(
  workspaceId: string | undefined,
): readonly KeptDraft<ListedDraftPlace>[] {
  const drafts = useListedDrafts();
  const agents = useUnarchivedAgents(workspaceId);
  const inboxOn = useInboxOn();

  return useMemo(() => {
    const here = new Set((agents ?? []).map((agent) => agent.id));

    return drafts.filter(
      ({ place }) => here.has(place.agentId) && (inboxOn || place.kind !== DRAFT_PLACE.INBOX),
    );
  }, [drafts, agents, inboxOn]);
}
