import { MANAGER_ROLE, type ManagerRole } from "./agent-wire.js";
import { MANAGER_CHAT_AUTHOR, type ManagerChatPageView } from "./manager-chat-live.js";

export function managerGreeting(name: string | null, role?: ManagerRole | null): string {
  if (role === MANAGER_ROLE.CHIEF_OF_STAFF) {
    return "Hi, I'm your Chief of Staff, here for you alone: no one else in the workspace sees this chat. Tell me what you want handled and I'll take it on, or hand it to the right Manager. Want me to read your repository and suggest a few Managers to run your team's work?";
  }

  const who = name === null ? "your Manager" : `${name}, a Manager`;

  return `Hi, I'm ${who}. Tell me what you want handled and I'll turn it into tasks, start agents on them, keep track of their pull requests, and come back to you only when something needs your call. What should I take on first?`;
}

export const CHIEF_FIRST_ASK = "Ask your Chief of Staff to build, fix, or investigate anything";

export function managerFirstAsk(
  chat:
    | (Pick<ManagerChatPageView, "messages" | "before"> & {
        readonly sending?: readonly unknown[] | undefined;
      })
    | undefined,
  name: string,
  role?: ManagerRole | null,
): string | undefined {
  if (chat === undefined || chat.before !== undefined || (chat.sending?.length ?? 0) > 0) {
    return undefined;
  }

  const talked = chat.messages.some(
    (message) => message.authorKind === MANAGER_CHAT_AUTHOR.PERSON || message.thread !== undefined,
  );

  if (talked) return undefined;

  return role === MANAGER_ROLE.CHIEF_OF_STAFF
    ? CHIEF_FIRST_ASK
    : `Ask ${name} to work on something`;
}

export const MANAGER_CHAT_INTRO = {
  EDIT: "Edit instructions",
} as const;

export function managerChatIntro(name: string): string {
  return `Message ${name} to kick off tasks, check progress, or plan what's next.`;
}
