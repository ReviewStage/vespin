import { MANAGER_CHAT_AUTHOR, type ManagerChatLiveMessage } from "@repo/features/manager-chat-live";
import { CHAT_THREAD_DELETE_WORDS } from "@repo/features/manager-chat-view";
import { ACT_KIND } from "@repo/host/acts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { pressMutation } from "../act-mutations.js";
import { QUERY_ROOT } from "../query-keys.js";
import type { ThreadDeleteOffer } from "./chat-message-actions.js";

export type ChatThreadDelete = (root: string) => void;

export function threadDeleteOffer(
  message: Pick<
    ManagerChatLiveMessage,
    "id" | "authorKind" | "authorUserId" | "threadRoot" | "inboxMessageId"
  >,
  readerId: string | undefined,
  replies: number,
  remove: ChatThreadDelete,
): ThreadDeleteOffer | undefined {
  const own =
    readerId !== undefined &&
    message.authorKind === MANAGER_CHAT_AUTHOR.PERSON &&
    message.authorUserId === readerId;

  return own && message.threadRoot === null && (message.inboxMessageId ?? null) === null
    ? { replies, onDelete: () => remove(message.id) }
    : undefined;
}

export function useChatThreadDelete(agentId: string): ChatThreadDelete {
  const client = useQueryClient();

  const { mutateAsync: remove } = useMutation(
    pressMutation(ACT_KIND.AGENTS_CHAT_THREAD_DELETE, {
      words: () => CHAT_THREAD_DELETE_WORDS.REFUSED,
    }),
  );

  return useCallback(
    (root: string) => {
      void remove({ agentId, messageId: root, clientKey: crypto.randomUUID() }).then(
        (answer) => {
          if ("failure" in answer) return;
          void client.invalidateQueries({ queryKey: [QUERY_ROOT.MESSAGE_PREVIEW, agentId] });
        },
        () => undefined,
      );
    },
    [agentId, client, remove],
  );
}
