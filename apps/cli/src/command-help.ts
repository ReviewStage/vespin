import { NodeServices } from "@effect/platform-node";
import { Console, Effect, Layer } from "effect";
import { CliConfig, CliOutput, Command, GlobalFlag, type HelpDoc } from "effect/cli";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import type * as HttpClient from "effect/http/HttpClient";

export const PROGRAM = "vespin";

type HelpServices = NodeServices.NodeServices | HttpClient.HttpClient;

export interface CommandNode {
  readonly name: string;
  readonly unlisted: boolean;
  readonly examples: ReadonlyArray<{ readonly command: string }>;
  readonly subcommands: ReadonlyArray<{ readonly commands: ReadonlyArray<CommandNode> }>;
}

export const helpOf = Effect.fnUntraced(function* <Input, Failure>(
  program: Command.Command<typeof PROGRAM, Input, unknown, Failure, HelpServices>,
  path: readonly string[],
) {
  const shown: HelpDoc.HelpDoc[] = [];

  const formatter = CliOutput.layer({
    ...CliOutput.defaultFormatter({ colors: false }),
    formatHelpDoc: (doc) => {
      shown.push(doc);

      return "";
    },
  });

  yield* Command.runWith(program, { version: "" })([...path, "--help"]).pipe(
    Effect.provide(
      Layer.mergeAll(
        NodeServices.layer,
        FetchHttpClient.layer,
        CliConfig.layer({ builtIns: [GlobalFlag.Help] }),
        formatter,
      ),
    ),
    Effect.provideService(Console.Console, { ...globalThis.console, log: () => undefined }),
  );

  const [doc] = shown;

  if (doc === undefined) {
    return yield* Effect.die(new Error(`${shownPath(path)} --help showed no help`));
  }

  return doc;
});

export function shownPath(path: readonly string[]): string {
  return [PROGRAM, ...path].join(" ");
}

function childrenOf(command: CommandNode): readonly CommandNode[] {
  return command.subcommands.flatMap((group) => group.commands).filter((child) => !child.unlisted);
}

function runsItself(
  command: CommandNode,
  children: readonly CommandNode[],
  path: readonly string[],
): boolean {
  if (children.length === 0) return true;

  const shown = shownPath(path);
  const names = new Set(children.map((child) => child.name));

  return command.examples.some(({ command: line }) => {
    if (line !== shown && !line.startsWith(`${shown} `)) return false;

    const next = line.slice(shown.length).trim().split(" ")[0];

    return next === undefined || !names.has(next);
  });
}

export function documentedPaths(
  command: CommandNode,
  above: readonly string[] = [],
): readonly (readonly string[])[] {
  const path = [...above, command.name];
  const children = childrenOf(command);

  return [
    ...(runsItself(command, children, path) ? [path] : []),
    ...children.flatMap((child) => documentedPaths(child, path)),
  ];
}
