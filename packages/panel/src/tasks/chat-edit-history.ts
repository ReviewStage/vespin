import { EDIT_HISTORY_READ, type EditHistoryRead } from "@repo/features/manager-chat-view";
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
  };
}
