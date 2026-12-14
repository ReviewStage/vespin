import { MANAGER_CHAT_AUTHOR, type ManagerChatAuthor } from "./manager-chat-live.js";

export const CHIEF_WELCOME = {
  TITLE: "Meet your Chief of Staff",
  BODY: "Your Chief of Staff coordinates coding agents, answers questions about your repos, and keeps your Inbox clear. Pick a starter to fill in your message, or write your own.",
  STARTERS: "Starter prompts",
} as const;

export interface ChiefStarter {
  readonly label: string;
  readonly words: string;
}

export const CHIEF_STARTERS: readonly ChiefStarter[] = [
  {
    label: "Fix a bug",
    words: "Fix this bug in my repo and open a pull request: ",
  },
  {
    label: "Explain a repo",
    words:
      "Explain how my repo is structured: the main parts, where they live, and how they fit together.",
  },
  {
    label: "Review my pull requests",
    words: "Review my open pull requests and tell me which need my attention first.",
  },
];

export function chiefChatFresh(
  messages: readonly { readonly message: { readonly authorKind: ManagerChatAuthor } }[],
  sending: number,
): boolean {
  return (
    sending === 0 &&
    messages.every((line) => line.message.authorKind !== MANAGER_CHAT_AUTHOR.PERSON)
  );
}

export function starterDraft(written: string, starter: ChiefStarter): string {
  const kept = written.trim();

  if (kept === "" || CHIEF_STARTERS.some((each) => each.words.trim() === kept)) {
    return starter.words;
  }

  return `${kept}\n\n${starter.words}`;
}
