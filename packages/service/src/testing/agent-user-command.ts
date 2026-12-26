import type { CommandAsk } from "@repo/sandbox";
import { agentUserCommand } from "../agents/agent-user-command.js";

export function agentUserAsk(ask: CommandAsk): CommandAsk | undefined {
  const bare = agentUserCommand({ ...ask, command: "", args: [] });
  const opening = [bare.command, ...bare.args.slice(0, -1)];
  const words = [ask.command, ...ask.args];

  if (opening.some((word, index) => words[index] !== word)) return undefined;

  const [command, ...args] = words.slice(opening.length);

  return command === undefined ? undefined : { ...ask, command, args };
}
