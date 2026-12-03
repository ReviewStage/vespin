import {
  type ManagerChatLiveMessage,
  type ManagerChatReactionPress,
  withReactionPress,
} from "@repo/features/manager-chat-live";
import { CHAT_REACTION_REFUSED_WORDS } from "@repo/features/manager-chat-view";
import { ACT_KIND } from "@repo/host/acts";
import { BUZZ } from "@repo/ui-native";
import { useCallback, useMemo, useState } from "react";
import { useHostActs } from "../host/host-provider.js";
import { useWrite } from "../use-write.js";

const NO_PRESSES: readonly ManagerChatReactionPress[] = [];

export interface ChatReacting {
  readonly react: (press: ManagerChatReactionPress) => void;
  readonly drawn: <Message extends ManagerChatLiveMessage>(
    messages: readonly Message[],
  ) => readonly Message[];
}

export function useChatReact(agentId: string): ChatReacting {
  const acts = useHostActs();
  const write = useWrite();
  const [presses, setPresses] = useState<readonly ManagerChatReactionPress[]>(NO_PRESSES);

  const react = useCallback(
    (press: ManagerChatReactionPress) => {
      setPresses((was) => [...was, press]);

      const { emoji, ...reaction } = press;

      const params =
        emoji === undefined ? { agentId, ...reaction } : { agentId, ...reaction, emoji };

      void write(() => acts[ACT_KIND.AGENTS_CHAT_REACT](params), {
        refused: (answer) => ("failure" in answer ? CHAT_REACTION_REFUSED_WORDS : undefined),
        unanswered: CHAT_REACTION_REFUSED_WORDS,
        went: BUZZ.SELECTION,
      }).finally(() => setPresses((was) => was.filter((each) => each !== press)));
    },
    [acts, write, agentId],
  );

  const drawn = useCallback(
    <Message extends ManagerChatLiveMessage>(messages: readonly Message[]) =>
      presses.reduce(withReactionPress, messages),
    [presses],
  );

  return useMemo(() => ({ react, drawn }), [react, drawn]);
}
