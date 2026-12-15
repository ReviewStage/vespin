import { CLI_EXIT } from "@repo/features/cli-exit";
import type { WorkspaceMember } from "@repo/features/workspace-wire";
import { Effect } from "effect";
import { CommandFailed } from "./output.js";

export function memberNamed(members: readonly WorkspaceMember[], named: string) {
  return Effect.gen(function* () {
    const lowered = named.toLowerCase();

    const matches = members.filter(
      (member) =>
        member.userId === named ||
        member.email.toLowerCase() === lowered ||
        member.name.toLowerCase() === lowered,
    );

    const [only, ...others] = matches;

    if (only !== undefined && others.length === 0) return only.userId;
    const listed = members.map((member) => `  ${member.email}  ${member.name}`);

    return yield* new CommandFailed({
      exit: CLI_EXIT.USAGE,
      message: [
        only === undefined
          ? `${named} is not a member of the workspace.`
          : `${named} names several members; name one by email.`,
        "Its members:",
        ...listed,
      ].join("\n"),
    });
  });
}
