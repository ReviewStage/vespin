import { FEATURE_FLAG } from "@repo/features/feature-flags";
import type { ManagerChatLiveMessage } from "@repo/features/manager-chat-live";
import { ACT_KIND } from "@repo/host/acts";
import { useMutation } from "@tanstack/react-query";
import { useEffect } from "react";
import { actMutation } from "../act-mutations.js";
import { useFeatureFlag } from "../feature-flags.js";

export function newestThreadMessage(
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

  return newest?.id;
}

export function useThreadSuggestAsk(
  agentId: string,
  root: string | undefined,
  newest: string | undefined,
  shown: boolean,
): void {
  const suggestsReplies = useFeatureFlag(FEATURE_FLAG.SUGGESTED_REPLIES) === true;
  const { mutate: askSuggestion } = useMutation(actMutation(ACT_KIND.AGENTS_CHAT_SUGGEST));

  useEffect(() => {
    if (!suggestsReplies || !shown || root === undefined || newest === undefined) return;
    askSuggestion({ agentId, messageId: root });
  }, [suggestsReplies, shown, agentId, root, newest, askSuggestion]);
}
