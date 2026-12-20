import { MANAGER_CHAT_AUTHOR, type ManagerChatLiveMessage } from "@repo/features/manager-chat-live";
import { ACT_KIND } from "@repo/host/acts";
import { EXPERIMENT } from "@repo/settings";
import { useMutation } from "@tanstack/react-query";
import { useEffect } from "react";
import { actMutation } from "../act-mutations.js";
import { selectExperiment, useAppStateSlice } from "../use-app-state.js";

const SELECT_SUGGESTED_REPLIES = selectExperiment(EXPERIMENT.SUGGESTED_REPLIES);

export function newestManagerReply(
  root: string,
  replies: readonly ManagerChatLiveMessage[] | undefined,
  chat: readonly ManagerChatLiveMessage[] | undefined,
): string | undefined {
  const rootMessage = chat?.find((message) => message.id === root);
  const lines = [...(replies ?? []), ...(rootMessage === undefined ? [] : [rootMessage])];

  const newest = lines.reduce<ManagerChatLiveMessage | undefined>(
    (held, message) => (held === undefined || message.seq > held.seq ? message : held),
    undefined,
  );

  return newest?.authorKind === MANAGER_CHAT_AUTHOR.AGENT ? newest.id : undefined;
}

export function useThreadSuggestAsk(
  agentId: string,
  root: string | undefined,
  newest: string | undefined,
  shown: boolean,
): void {
  const suggestsReplies = useAppStateSlice(SELECT_SUGGESTED_REPLIES) === true;
  const { mutate: askSuggestion } = useMutation(actMutation(ACT_KIND.AGENTS_CHAT_SUGGEST));

  useEffect(() => {
    if (!suggestsReplies || !shown || root === undefined || newest === undefined) return;
    askSuggestion({ agentId, messageId: root });
  }, [suggestsReplies, shown, agentId, root, newest, askSuggestion]);
}
