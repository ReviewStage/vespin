import { AGENT_USER } from "@repo/agent-runner/pins";
import type { CommandAsk } from "@repo/sandbox";

export const AGENT_USER_SUDO = ["-n", "-H", "-u", AGENT_USER] as const;

export const SUDO_PRESERVE_ENV = "--preserve-env=";

export function agentUserCommand<A extends CommandAsk>(ask: A): A {
  const names = Object.keys(ask.env ?? {});

  return {
    ...ask,
    command: "sudo",
    args: [
      ...AGENT_USER_SUDO,
      ...(names.length === 0 ? [] : [`${SUDO_PRESERVE_ENV}${names.join(",")}`]),
      "--",
      ask.command,
      ...ask.args,
    ],
  };
}
