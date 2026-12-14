import { editHistoryRead } from "@repo/features/manager-chat-view";
import { ACT_KIND } from "@repo/host/acts";
import type { EditHistory } from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { askAct } from "../act.js";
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

  const answered =
    versions.data !== undefined && "versions" in versions.data ? versions.data.versions : undefined;

  const refused = versions.data !== undefined && answered === undefined;

  const read = editHistoryRead({
    isFetching: versions.isFetching,
    isError: versions.isError,
    versions: answered,
    refused,
  });

  const onOpen = () => {
    setOpened(true);

    if (versions.isError || refused) void versions.refetch();
  };

  return {
    by: authorName,
    author,
    renderBody: renderEditHistoryMarkdown,
    current: { text, writtenAt: editedAt },
    read,
    onOpen,
  };
}
