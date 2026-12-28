import type { InboxItem } from "@repo/features/inbox-wire";
import type { ManagerChatLiveMessage } from "@repo/features/manager-chat-live";
import { RawTextSheet } from "@repo/ui-native";
import { type ReactNode, useCallback, useState } from "react";
import { useDeveloperMode } from "../developer-mode.js";
import {
  chatRawMessage,
  inboxRawMessage,
  type RawAsked,
  type RawMessage,
  rawTextLook,
} from "./raw-text-model.js";
import type { ChatAskDrawing } from "./use-chat-ask-drawing.js";
import { useChatVersions } from "./use-chat-edit-history.js";
import type { RawTextOf } from "./use-message-acts.js";

interface ChatRawText {
  readonly rawOf: RawTextOf | undefined;
  readonly sheet: ReactNode;
}

interface InboxRawText {
  readonly rawOf: ((messageId: string) => () => void) | undefined;
  readonly sheet: ReactNode;
}

function useRawTextSheet(
  agentId: string,
  message: RawMessage | undefined,
  onDismiss: () => void,
): ReactNode {
  const read = useChatVersions(agentId, message?.versioned);

  return (
    <RawTextSheet
      look={message === undefined ? undefined : rawTextLook(message, read)}
      onDismiss={onDismiss}
    />
  );
}

export function useChatRawText({
  agentId,
  messages,
  asks,
}: {
  readonly agentId: string;
  readonly messages: readonly ManagerChatLiveMessage[] | undefined;
  readonly asks: ChatAskDrawing["asks"];
}): ChatRawText {
  const developer = useDeveloperMode();
  const [asked, setAsked] = useState<RawAsked | undefined>(undefined);

  const message =
    developer && asked !== undefined ? chatRawMessage(asked, messages ?? [], asks) : undefined;

  const sheet = useRawTextSheet(agentId, message, () => setAsked(undefined));

  const rawOf = useCallback<RawTextOf>(
    (item) => () => setAsked({ messageId: item.place.row, inbox: item.inbox }),
    [],
  );

  return { rawOf: developer ? rawOf : undefined, sheet };
}

export function useInboxRawText(item: Pick<InboxItem, "agentId" | "thread">): InboxRawText {
  const developer = useDeveloperMode();
  const [asked, setAsked] = useState<string | undefined>(undefined);

  const message =
    developer && asked !== undefined ? inboxRawMessage(item.thread ?? [], asked) : undefined;

  const sheet = useRawTextSheet(item.agentId, message, () => setAsked(undefined));

  return {
    rawOf: developer ? (messageId) => () => setAsked(messageId) : undefined,
    sheet,
  };
}
