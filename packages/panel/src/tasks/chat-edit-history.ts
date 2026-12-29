import { editHistoryRead } from "@repo/features/manager-chat-view";
import { ACT_KIND } from "@repo/host/acts";
import { queryOptions, useQuery } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { askAct } from "../act.js";
import { QUERY_ROOT } from "../query-keys.js";
import type { EditHistory } from "./edit-history.js";
import { renderEditHistoryMarkdown } from "./edit-history-body.js";

export interface EditedChatMessage {
  readonly id: string;
  readonly authorName: string;
  readonly text: string;
  readonly editedAt: number | null;
}

export interface EditedMessage {
  readonly agentId: string;
  readonly message: Pick<EditedChatMessage, "id" | "editedAt">;
}

export function chatVersionsQuery({ agentId, message }: EditedMessage) {
  return queryOptions({
    queryKey: [QUERY_ROOT.CHAT_VERSIONS, agentId, message.id, message.editedAt],
    queryFn: () => askAct(ACT_KIND.AGENTS_CHAT_VERSIONS, { agentId, messageId: message.id }),
    retry: false,
  });
}

export function useChatEditHistory(
  agentId: string,
  message: EditedChatMessage,
  author?: ReactNode,
): EditHistory | undefined {
  const [opened, setOpened] = useState(false);
  const { authorName, text, editedAt } = message;

  const versions = useQuery({
    ...chatVersionsQuery({ agentId, message }),
    enabled: opened && editedAt !== null,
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
