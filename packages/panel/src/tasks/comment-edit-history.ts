import { EDIT_HISTORY_READ, type EditHistoryRead } from "@repo/features/manager-chat-view";
import { ACT_KIND } from "@repo/host/acts";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { askAct } from "../act.js";
import { QUERY_ROOT } from "../query-keys.js";
import type { EditHistory } from "./edit-history.js";
import { renderEditHistoryMarkdown } from "./edit-history-body.js";

export interface EditedComment {
  readonly threadId: string;
  readonly entryId: string;
  readonly authorName: string;
  readonly words: string;
  readonly editedAt: number;
  readonly shownOf: (words: string) => string;
}

export function useCommentEditHistory(comment: EditedComment, author: ReactNode): EditHistory {
  const [opened, setOpened] = useState(false);
  const { threadId, entryId, authorName, words, editedAt, shownOf } = comment;

  const versions = useQuery({
    queryKey: [QUERY_ROOT.COMMENT_VERSIONS, threadId, entryId, editedAt],
    queryFn: () => askAct(ACT_KIND.TASKS_COMMENT_VERSIONS, { threadId, entryId }),
    retry: false,
    enabled: opened,
  });

  const failed =
    versions.isError || (versions.data !== undefined && !("versions" in versions.data));

  const read: EditHistoryRead =
    versions.isFetching || (!failed && versions.data === undefined)
      ? { state: EDIT_HISTORY_READ.READING }
      : versions.data !== undefined && "versions" in versions.data
        ? {
            state: EDIT_HISTORY_READ.READ,
            versions: versions.data.versions.map((version) => ({
              text: shownOf(version.text),
              writtenAt: version.writtenAt,
            })),
          }
        : { state: EDIT_HISTORY_READ.FAILED };

  const wordsSince =
    versions.data !== undefined && "versions" in versions.data
      ? versions.data.versions[0]?.replacedAt
      : undefined;

  return {
    by: authorName,
    author,
    renderBody: renderEditHistoryMarkdown,
    current: { text: words, writtenAt: wordsSince ?? editedAt },
    read,
    onOpen: () => {
      setOpened(true);

      if (failed) void versions.refetch();
    },
  };
}
