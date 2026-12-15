import type { InboxFields } from "@repo/features/inbox-digest";
import { holderWorkspaceId, type InboxAnyHolder } from "@repo/features/inbox-list-model";
import { SEARCH_FOUND_KIND } from "@repo/features/search-found-model";
import { useNoteOpened } from "../search/recent-opened.js";
import { useReadOnOpen } from "./use-inbox.js";

export function useInboxItemSeen(
  listed: { readonly item: InboxFields; readonly holder: InboxAnyHolder } | undefined,
): void {
  useReadOnOpen(listed);
  useNoteOpened(
    listed === undefined
      ? undefined
      : {
          kind: SEARCH_FOUND_KIND.INBOX,
          id: listed.item.id,
          workspaceId: holderWorkspaceId(listed.holder),
        },
  );
}
