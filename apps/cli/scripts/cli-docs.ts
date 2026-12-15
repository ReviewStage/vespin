import { readdir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { exit } from "node:process";
import { COMMANDS } from "../src/commands/index.js";
import { MEMBER_MCP_CLI_PARITY } from "../src/mcp-parity.js";

const ROOT = join(import.meta.dirname, "../../..");
const PAGES = join(ROOT, "apps/docs/cli");
const COMMANDS_NAME = "apps/cli/src/commands/index.ts";
const PARITY_NAME = "apps/cli/src/mcp-parity.ts";
const COMMAND_HEADING = /^## vespin (.+?)\s*$/u;

interface CommandNode {
  readonly name: string;
  readonly unlisted: boolean;
  readonly subcommands: ReadonlyArray<{ readonly commands: ReadonlyArray<CommandNode> }>;
}

interface Heading {
  readonly path: string;
  readonly at: string;
}

function commandPaths(
  commands: ReadonlyArray<CommandNode>,
  parent: readonly string[],
): ReadonlyArray<{ readonly path: string; readonly leaf: boolean }> {
  return commands
    .filter((command) => !command.unlisted)
    .flatMap((command) => {
      const path = [...parent, command.name];
      const children = command.subcommands.flatMap((group) => group.commands);

      return [
        { path: path.join(" "), leaf: children.length === 0 },
        ...commandPaths(children, path),
      ];
    });
}

async function documentedHeadings(): Promise<readonly Heading[]> {
  const pages = (await readdir(PAGES)).filter((name) => name.endsWith(".mdx")).sort();

  const headings = await Promise.all(
    pages.map(async (name) => {
      const file = join(PAGES, name);
      const lines = (await readFile(file, "utf8")).split("\n");

      return lines.flatMap((text, index): Heading[] => {
        const path = COMMAND_HEADING.exec(text)?.[1];

        return path === undefined ? [] : [{ path, at: `${relative(ROOT, file)}:${index + 1}` }];
      });
    }),
  );

  return headings.flat();
}

const headings = await documentedHeadings();
const commands = commandPaths(COMMANDS, []);
const known = new Set(commands.map((command) => command.path));
const documented = new Map<string, string>();
const problems: string[] = [];

for (const heading of headings) {
  const first = documented.get(heading.path);

  if (first !== undefined) {
    problems.push(`${heading.at}: \`vespin ${heading.path}\` is documented again; ${first} has it`);
  } else if (!known.has(heading.path)) {
    problems.push(
      `${heading.at}: \`## vespin ${heading.path}\` names no command in ${COMMANDS_NAME}; remove or rename it`,
    );
  }

  documented.set(heading.path, first ?? heading.at);
}

const parityTools = new Map<string, string[]>();

for (const [tool, row] of Object.entries(MEMBER_MCP_CLI_PARITY)) {
  if (!("command" in row)) continue;
  const path = row.command.join(" ");

  parityTools.set(path, [...(parityTools.get(path) ?? []), tool]);
}

const undocumented = [
  ...new Set([
    ...commands.filter((command) => command.leaf).map((command) => command.path),
    ...parityTools.keys(),
  ]),
].filter((path) => !documented.has(path));

for (const path of undocumented) {
  const tools = parityTools.get(path);

  const answers =
    tools === undefined
      ? ""
      : ` (${PARITY_NAME} answers ${tools.map((tool) => `\`${tool}\``).join(", ")} with it)`;

  problems.push(
    `apps/docs/cli: \`vespin ${path}\` has no section${answers}; ` +
      `add \`## vespin ${path}\` from \`vespin ${path} --help\``,
  );
}

if (problems.length > 0) {
  console.error(
    `error: the CLI reference in apps/docs/cli has drifted from the vespin CLI:\n` +
      problems.map((problem) => `  ${problem}`).join("\n"),
  );
  exit(1);
}
