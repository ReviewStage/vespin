import type { LocalAgentCommand } from "@repo/host/seams";

export function parentOf(file: string): string {
  return file.slice(0, Math.max(file.lastIndexOf("/"), 1));
}

export function agentOnBox(
  command: {
    readonly command: string;
    readonly args: readonly string[];
    readonly env: Readonly<Record<string, string>>;
  },
  gh: string,
): LocalAgentCommand {
  const path = [command.env.PATH, parentOf(gh)]
    .filter((each) => each !== undefined && each.length > 0)
    .join(":");

  return { command: command.command, args: command.args, env: { ...command.env, PATH: path } };
}
