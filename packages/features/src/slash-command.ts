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

interface CommandEntry {
  readonly detail: string;
  readonly alias?: SlashCommand;
}

export const COMMAND_WORDS = {
  [SLASH_COMMAND.MODEL]: { detail: "Change the model" },
  [SLASH_COMMAND.COMPACT]: { detail: "Summarize to free up context" },
  [SLASH_COMMAND.CLEAR]: { detail: "Start a fresh session", alias: SLASH_COMMAND.NEW },
  [SLASH_COMMAND.NEW]: { detail: "Start a fresh session" },
  [SLASH_COMMAND.GOAL]: { detail: "Keep working until a condition holds" },
} as const satisfies Record<SlashCommand, CommandEntry>;

const LISTED_COMMANDS = [
  SLASH_COMMAND.MODEL,
  SLASH_COMMAND.COMPACT,
  SLASH_COMMAND.CLEAR,
  SLASH_COMMAND.GOAL,
] as const satisfies readonly SlashCommand[];

export interface CommandReach {
  readonly model: boolean;
  readonly session: boolean;
  readonly goal: boolean;
}

export function runsCommand(name: SlashCommand, reach: CommandReach): boolean {
  if (name === SLASH_COMMAND.MODEL) return reach.model;

  return name === SLASH_COMMAND.GOAL ? reach.goal : reach.session;
}

export function skillsBesideCommands<Skill extends { readonly name: string }>(
  skills: readonly Skill[],
  reach: CommandReach | undefined,
): readonly Skill[] {
  if (reach === undefined) return skills;

  return skills.filter((skill) => !(isSlashCommand(skill.name) && runsCommand(skill.name, reach)));
}

export function matchingCommands(query: string, reach: CommandReach): readonly SlashCommand[] {
  const typed = query.toLowerCase();

  return LISTED_COMMANDS.filter((name) => {
    const entry: CommandEntry = COMMAND_WORDS[name];
    const found = name.startsWith(typed) || (entry.alias?.startsWith(typed) ?? false);

    return found && runsCommand(name, reach);
  });
}

export function typedCommand(text: string, reach: CommandReach): SlashCommand | undefined {
  const typed = leadingCommand(text);

  if (typed === undefined || !isSlashCommand(typed.name)) return undefined;

  if (typed.name === SLASH_COMMAND.MODEL) return reach.model ? typed.name : undefined;

  if (typed.name === SLASH_COMMAND.CLEAR || typed.name === SLASH_COMMAND.NEW) {
    return reach.session && typed.words === "" ? typed.name : undefined;
  }

  return undefined;
}

export function commandLine(name: SlashCommand, text: string): string {
  return `/${name} ${leadingCommand(text)?.words ?? ""}`;
}
