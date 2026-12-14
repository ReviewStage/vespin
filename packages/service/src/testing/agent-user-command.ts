import type { CommandAsk } from "@repo/sandbox";
import { AGENT_USER_SUDO, SUDO_PRESERVE_ENV } from "../agents/agent-user-command.js";

export function agentUserAsk(ask: CommandAsk): CommandAsk | undefined {
  if (ask.command !== "sudo") return undefined;

  if (AGENT_USER_SUDO.some((word, index) => ask.args[index] !== word)) return undefined;

  const rest = ask.args.slice(AGENT_USER_SUDO.length);
  const kept = rest[0]?.startsWith(SUDO_PRESERVE_ENV) ? rest.slice(1) : rest;
  const [separator, command, ...args] = kept;

  if (separator !== "--" || command === undefined) return undefined;

  return { ...ask, command, args };
}
