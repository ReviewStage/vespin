import { LINK_DESTINATION, type LinkDestination } from "./link-grammar.js";
import {
  type LinkedMessageKey,
  MESSAGE_PREVIEW_SOURCE,
  type MessagePreview,
} from "./message-preview-wire.js";

export const MESSAGE_SOURCE_WORDS = {
  CHAT: (manager: string) => `Chat with ${manager}`,
  THREAD: (thread: string) => `Thread: ${thread}`,
  CHAT_WITH: "Chat with",
} as const;

export interface MessageCardSource {
  readonly words: string;
  readonly chip: { readonly place: LinkDestination; readonly label: string } | undefined;
}

export function messageCardSource(
  { agentId }: LinkedMessageKey,
  preview: Pick<MessagePreview, "sourceKind" | "sourceName" | "agentName" | "itemId">,
): MessageCardSource {
  const { sourceKind, sourceName, agentName, itemId } = preview;

  if (sourceKind !== MESSAGE_PREVIEW_SOURCE.THREAD) {
    return agentName === undefined
      ? { words: MESSAGE_SOURCE_WORDS.CHAT(sourceName), chip: undefined }
      : {
          words: MESSAGE_SOURCE_WORDS.CHAT_WITH,
          chip: { place: { kind: LINK_DESTINATION.AGENT, agentId }, label: agentName },
        };
  }

  return agentName === undefined || itemId === undefined
    ? { words: MESSAGE_SOURCE_WORDS.THREAD(sourceName), chip: undefined }
    : {
        words: "",
        chip: {
          place: { kind: LINK_DESTINATION.INBOX_ITEM, agentId, itemId },
          label: sourceName,
        },
      };
}

const QUOTE_REREAD = {
  EVERY_MS: 2_000,
  TIMES: 3,
} as const;

type PreviewRead = { readonly preview: MessagePreview } | { readonly failure: string };

export function quoteRereadMs(answer: PreviewRead | undefined, answers: number): number | false {
  return answer !== undefined && !("preview" in answer) && answers <= QUOTE_REREAD.TIMES
    ? QUOTE_REREAD.EVERY_MS
    : false;
}
