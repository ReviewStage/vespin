import { type ContentBlock, type Harness, RUNNER_HARNESS } from "@repo/agent-runner/protocol";
import { leadingCommand, SLASH_COMMAND } from "@repo/features/slash-command";
import { GOAL_ASK, type GoalAsk, goalAskOf } from "@repo/wire/ui-messages";

export const COMMAND_ROUTE = {
  WORDS: "words",
  BARE: "bare",
  ESCAPED: "escaped",
  COMPACT: "compact",
  GOAL: "goal",
} as const;

export type CommandRoute = (typeof COMMAND_ROUTE)[keyof typeof COMMAND_ROUTE];

const CLAUDE_CODE_HELD: ReadonlySet<string> = new Set([
  SLASH_COMMAND.MODEL,
  SLASH_COMMAND.CLEAR,
  SLASH_COMMAND.NEW,
  "effort",
  "fast",
  "rename",
  "resume",
  "rewind",
  "config",
  "permissions",
  "login",
  "logout",
  "exit",
  "quit",
  "add-dir",
  "mcp",
  "agents",
  "hooks",
  "plugin",
  "reload-plugins",
  "reload-skills",
  "autocompact",
  "auto-mode-setup",
  "output-style",
  "color",
  "focus",
  "theme",
  "vim",
  "statusline",
  "terminal-setup",
  "ide",
  "keybindings",
  "heapdump",
  "doctor",
]);

const UNDOCUMENTED_GOAL_ASKS: ReadonlySet<GoalAsk["kind"]> = new Set([
  GOAL_ASK.PAUSE,
  GOAL_ASK.RESUME,
]);

function claudeCodeCommandRoute(name: string): CommandRoute {
  return CLAUDE_CODE_HELD.has(name) ? COMMAND_ROUTE.ESCAPED : COMMAND_ROUTE.BARE;
}

function claudeCodeHeldAsWords(text: string): boolean {
  const ask = goalAskOf(text);

  return ask !== undefined && UNDOCUMENTED_GOAL_ASKS.has(ask.kind);
}

function codexCommandRoute(name: string): CommandRoute {
  if (name === SLASH_COMMAND.COMPACT) return COMMAND_ROUTE.COMPACT;

  return name === SLASH_COMMAND.GOAL ? COMMAND_ROUTE.GOAL : COMMAND_ROUTE.WORDS;
}

function cursorCommandRoute(name: string): CommandRoute {
  return name === SLASH_COMMAND.COMPACT ? COMMAND_ROUTE.COMPACT : COMMAND_ROUTE.WORDS;
}

function geminiCommandRoute(name: string): CommandRoute {
  return name === SLASH_COMMAND.COMPACT ? COMMAND_ROUTE.COMPACT : COMMAND_ROUTE.WORDS;
}

function routeBesideReplay(route: CommandRoute): CommandRoute {
  if (route === COMMAND_ROUTE.BARE) return COMMAND_ROUTE.ESCAPED;

  if (route === COMMAND_ROUTE.COMPACT || route === COMMAND_ROUTE.GOAL) return COMMAND_ROUTE.WORDS;

  return route;
}

export interface HarnessCommands {
  readonly commandRoute: (name: string) => CommandRoute;
  readonly heldAsWords?: (text: string) => boolean;
}

export const HARNESS_COMMANDS = {
  [RUNNER_HARNESS.CLAUDE_CODE]: {
    commandRoute: claudeCodeCommandRoute,
    heldAsWords: claudeCodeHeldAsWords,
  },
  [RUNNER_HARNESS.CODEX]: { commandRoute: codexCommandRoute },
  [RUNNER_HARNESS.CURSOR]: { commandRoute: cursorCommandRoute },
  [RUNNER_HARNESS.GEMINI]: { commandRoute: geminiCommandRoute },
  [RUNNER_HARNESS.GROK_BUILD]: { commandRoute: () => COMMAND_ROUTE.WORDS },
} as const satisfies Record<Harness, HarnessCommands>;

export function commandRouteOf(
  commands: HarnessCommands,
  content: readonly ContentBlock[],
  replaying: boolean,
): CommandRoute {
  const texts = content.flatMap((block) => (block.type === "text" ? [block.text] : []));
  const first = texts[0];
  const command = first === undefined ? undefined : leadingCommand(first);
  const route = command === undefined ? COMMAND_ROUTE.WORDS : commands.commandRoute(command.name);
  const last = texts.at(-1);
  const held = last !== undefined && commands.heldAsWords?.(last) === true;

  const routed =
    held && (route === COMMAND_ROUTE.WORDS || route === COMMAND_ROUTE.BARE)
      ? COMMAND_ROUTE.ESCAPED
      : route;

  return replaying ? routeBesideReplay(routed) : routed;
}
