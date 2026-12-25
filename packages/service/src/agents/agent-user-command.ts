import { AGENT_USER } from "@repo/agent-runner/pins";
import { type CommandAsk, sudoCommand } from "@repo/sandbox";

export const AGENT_USER_SUDO = ["-n", "-H", "-u", AGENT_USER] as const;

export function agentUserCommand<A extends CommandAsk>(ask: A): A {
  const [command, ...args] = sudoCommand(AGENT_USER_SUDO, Object.keys(ask.env ?? {}), [
    ask.command,
    ...ask.args,
  ]);

  return { ...ask, command, args };
}
