import { fileMarker } from "@repo/features/file-marker";
import {
  answeredAsk,
  answerWords,
  type InboxItem,
  type InboxReadAsk,
} from "@repo/features/inbox-wire";
import type { ManagerChatLiveMessage } from "@repo/features/manager-chat-live";
import type { MessageFileChip } from "@repo/features/message-files";
import { chatFileChips } from "./chat-file-chips.js";

function askOf(asks: readonly InboxItem[] | undefined, askId: string): InboxReadAsk | undefined {
  for (const item of asks ?? []) {
    const found = item.thread?.find((entry) => entry.id === askId)?.ask;

    if (found !== undefined) return found;
  }

  return undefined;
}

export function chatMessageAnswerSummary(
  message: ManagerChatLiveMessage,
  asks?: readonly InboxItem[] | undefined,
): string | undefined {
  const { answers } = message;

  if (answers === undefined || answers === null) return undefined;

  return answerWords(answeredAsk(askOf(asks, answers.ask), answers));
}

export function chatMessageAttachmentMarkers(files: readonly MessageFileChip[]): string {
  return files.map((file) => fileMarker(file.name)).join(" ");
}

export function chatMessageAttachmentNames(files: readonly MessageFileChip[]): string {
  return files.map((file) => file.name).join(", ");
}

export function chatMessageBodyText(
  message: ManagerChatLiveMessage,
  asks?: readonly InboxItem[] | undefined,
): string {
  if (message.text.trim() !== "") return message.text;
  const answer = chatMessageAnswerSummary(message, asks);

  if (answer !== undefined) return answer;
  const files = chatFileChips(message);

  return files.length > 0 ? chatMessageAttachmentMarkers(files) : "";
}
