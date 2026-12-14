import { MANAGER_CHAT_AUTHOR, type ManagerChatAuthor } from "./manager-chat-live.js";

export const CHIEF_WELCOME = {
  TITLE: "Meet your Chief of Staff",
  BODY: "Your Chief of Staff coordinates coding agents, answers questions about your repos, and keeps your Inbox clear. Tell it what you want done below.",
} as const;

export function chiefChatFresh(
  messages: readonly { readonly message: { readonly authorKind: ManagerChatAuthor } }[],
  pending: number,
  threads: number | undefined,
): boolean {
  return (
    pending === 0 &&
    threads === 0 &&
    messages.every((line) => line.message.authorKind !== MANAGER_CHAT_AUTHOR.PERSON)
  );
}
