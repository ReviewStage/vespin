import { MANAGER_ROLE, type ManagerRole } from "./agent-wire.js";
import { managerDisplayName } from "./model-label.js";

export function managerGreeting(
  manager: Parameters<typeof managerDisplayName>[0] & {
    readonly managerRole?: ManagerRole | null | undefined;
  },
): string {
  if (manager.managerRole === MANAGER_ROLE.CHIEF_OF_STAFF) {
    return "Hi, I'm your Chief of Staff, here for you alone: no one else in the workspace sees this chat. Tell me what you want handled and I'll take it on, or hand it to the right Manager. Want me to read your repository and suggest a few Managers to run your team's work?";
  }

  return `Hi, I'm ${managerDisplayName(manager)}, a Manager. Tell me what you want handled and I'll turn it into tasks, start agents on them, keep track of their pull requests, and come back to you only when something needs your call. What should I take on first?`;
}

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
