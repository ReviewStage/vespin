import { isUuid } from "@repo/wire";
import { LINK_DESTINATION, type LinkDestination, linkOf, readLink } from "./link-grammar.js";
import {
  type LinkedMessageKey,
  MESSAGE_PREVIEW_SOURCE,
  type MessagePreview,
} from "./message-preview-wire.js";

const MESSAGE_SOURCE_WORDS = {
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

export function messageCardLink(
  target: string,
  linked: LinkedMessageKey,
  { itemId }: Pick<MessagePreview, "itemId">,
): string {
  const workspace = readLink(target)?.workspace;

  if (workspace === undefined || itemId === undefined || !isUuid(linked.messageId)) return target;

  return linkOf({ kind: LINK_DESTINATION.INBOX_ITEM, itemId, ...linked }, workspace);
}
