import type { ManagerChatReactionPress } from "@repo/features/manager-chat-live";
import { CHAT_REACTION_REFUSED_WORDS } from "@repo/features/manager-chat-view";
import { ACT_KIND } from "@repo/host/acts";
import { BUZZ } from "@repo/ui-native";
import { useCallback } from "react";
import { useHostActs } from "../host/host-provider.js";
import { useWrite } from "../use-write.js";

export function useShareReact(): (to: string, press: ManagerChatReactionPress) => Promise<boolean> {
  const acts = useHostActs();
  const write = useWrite();

  return useCallback(
    (agentId, { emoji, ...reaction }) =>
      write(
        () =>
          acts[ACT_KIND.AGENTS_CHAT_REACT](
            emoji === undefined ? { agentId, ...reaction } : { agentId, ...reaction, emoji },
          ),
        {
          refused: (answer) => ("failure" in answer ? CHAT_REACTION_REFUSED_WORDS : undefined),
          unanswered: CHAT_REACTION_REFUSED_WORDS,
          went: BUZZ.SELECTION,
        },
      ),
    [acts, write],
  );
}
