import { EDIT_HISTORY_READ, type EditHistoryRead } from "@repo/features/manager-chat-view";
import { ACT_KIND } from "@repo/host/acts";
import type { EditHistory } from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { askAct } from "../act.js";
import { copyThroughShell } from "../copy-feedback.js";
import { QUERY_ROOT } from "../query-keys.js";
import { renderEditHistoryMarkdown } from "./edit-history-body.js";

export interface EditedChatMessage {
  readonly id: string;
  readonly authorName: string;
  readonly text: string;
  readonly editedAt: number | null;
}

export function useChatEditHistory(
  agentId: string,
  message: EditedChatMessage,
  author?: ReactNode,
): EditHistory | undefined {
  const [opened, setOpened] = useState(false);
  const { id, authorName, text, editedAt } = message;

  const versions = useQuery({
    queryKey: [QUERY_ROOT.CHAT_VERSIONS, agentId, id, editedAt],
    queryFn: () => askAct(ACT_KIND.AGENTS_CHAT_VERSIONS, { agentId, messageId: id }),
    enabled: opened && editedAt !== null,
    retry: false,
  });

  if (editedAt === null) return undefined;

  const failed =
    versions.isError || (versions.data !== undefined && !("versions" in versions.data));

  const read: EditHistoryRead =
    versions.isFetching || (!failed && versions.data === undefined)
      ? { state: EDIT_HISTORY_READ.READING }
      : versions.data !== undefined && "versions" in versions.data
        ? { state: EDIT_HISTORY_READ.READ, versions: versions.data.versions }
        : { state: EDIT_HISTORY_READ.FAILED };

  const onOpen = () => {
    setOpened(true);

    if (failed) void versions.refetch();
  };

  return {
    by: authorName,
    author,
    renderBody: renderEditHistoryMarkdown,
    current: { text, writtenAt: editedAt },
    read,
    onOpen,
    onCopy: copyThroughShell,
  };
}
