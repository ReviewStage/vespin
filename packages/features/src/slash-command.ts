export const SLASH_COMMAND = {
  MODEL: "model",
  COMPACT: "compact",
  CLEAR: "clear",
  NEW: "new",
  GOAL: "goal",
} as const;

export type SlashCommand = (typeof SLASH_COMMAND)[keyof typeof SLASH_COMMAND];

export const GOAL_LINE = {
  CLEAR: "/goal clear",
  PAUSE: "/goal pause",
  RESUME: "/goal resume",
} as const;

export interface LeadingCommand {
  readonly name: string;
  readonly words: string;
}

const LEADING_COMMAND = /^\/([A-Za-z][\w.:-]*)(?:\s+([\s\S]*))?$/;

export function leadingCommand(text: string): LeadingCommand | undefined {
  const match = LEADING_COMMAND.exec(text.trim());
  const name = match?.[1];

  if (match === null || name === undefined) return undefined;

  return { name, words: (match[2] ?? "").trim() };
}

export function isSlashCommand(name: string): name is SlashCommand {
  return Object.values(SLASH_COMMAND).some((command) => command === name);
}
