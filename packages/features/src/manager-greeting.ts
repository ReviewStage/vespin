export function managerAsk(name: string): string {
  return `Ask ${name} to build a new feature, fix a bug, or something else`;
}

export const MANAGER_CHAT_INTRO = {
  EDIT: "Edit instructions",
} as const;

export const CHIEF_OF_STAFF_CHAT_INTRO =
  "Tell me what you want handled. I'll take it on or hand it to the right manager. Only you see this chat.";

export function managerChatIntro(name: string): string {
  return `This is the start of your chat with ${name}.`;
}
