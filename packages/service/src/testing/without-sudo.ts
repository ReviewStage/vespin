import type { CommandAsk } from "@repo/sandbox";

const ROOT_SUDO = ["sudo", "-n", "--"] as const;

export function withoutSudo(ask: CommandAsk): readonly [string, ...string[]] {
  const words = [ask.command, ...ask.args];
  const rooted = ROOT_SUDO.every((word, index) => words[index] === word);
  const [command = ask.command, ...args] = rooted ? words.slice(ROOT_SUDO.length) : words;

  return [command, ...args];
}
