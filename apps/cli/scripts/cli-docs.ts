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
const FENCE = /^\s*(```|~~~)/u;
const WORDS = /\s+/u;

interface CommandNode {
  readonly name: string;
  readonly unlisted: boolean;
  readonly subcommands: ReadonlyArray<{ readonly commands: ReadonlyArray<CommandNode> }>;
}

interface Entry {
  readonly children: Map<string, Entry>;
  command: boolean;
  leaf: boolean;
  documentedAt: string | undefined;
  readonly parityTools: string[];
}

interface Heading {
  readonly words: readonly string[];
  readonly at: string;
}

function entry(): Entry {
  return {
    children: new Map(),
    command: false,
    leaf: false,
    documentedAt: undefined,
    parityTools: [],
  };
}

function entryAt(root: Entry, words: readonly string[]): Entry {
  return words.reduce((parent, word) => {
    const found = parent.children.get(word);

    if (found !== undefined) return found;

    const made = entry();

    parent.children.set(word, made);

    return made;
  }, root);
}

function addCommands(parent: Entry, commands: ReadonlyArray<CommandNode>): void {
  for (const command of commands) {
    if (command.unlisted) continue;

    const children = command.subcommands.flatMap((group) => group.commands);
    const node = entryAt(parent, [command.name]);

    node.command = true;
    node.leaf = children.length === 0;
    addCommands(node, children);
  }
}

function walk(
  node: Entry,
  words: readonly string[],
): ReadonlyArray<{ readonly words: readonly string[]; readonly node: Entry }> {
  return [...node.children].flatMap(([word, child]) => {
    const path = [...words, word];

    return [{ words: path, node: child }, ...walk(child, path)];
  });
}

async function documentedHeadings(): Promise<readonly Heading[]> {
  const pages = (await readdir(PAGES)).filter((name) => name.endsWith(".mdx")).sort();

  const headings = await Promise.all(
    pages.map(async (name) => {
      const file = join(PAGES, name);
      const lines = (await readFile(file, "utf8")).split("\n");
      let fenced = false;

      return lines.flatMap((text, index): Heading[] => {
        if (FENCE.test(text)) fenced = !fenced;

        const path = fenced ? undefined : COMMAND_HEADING.exec(text)?.[1];

        return path === undefined
          ? []
          : [{ words: path.split(WORDS), at: `${relative(ROOT, file)}:${index + 1}` }];
      });
    }),
  );

  return headings.flat();
}

const root = entry();
const problems: string[] = [];

addCommands(root, COMMANDS);

for (const [tool, row] of Object.entries(MEMBER_MCP_CLI_PARITY)) {
  if ("command" in row) entryAt(root, row.command).parityTools.push(tool);
}

for (const heading of await documentedHeadings()) {
  const node = entryAt(root, heading.words);
  const shown = `vespin ${heading.words.join(" ")}`;

  if (node.documentedAt !== undefined) {
    problems.push(`${heading.at}: \`${shown}\` is documented again; ${node.documentedAt} has it`);
  } else if (!node.command) {
    problems.push(
      `${heading.at}: \`## ${shown}\` names no command in ${COMMANDS_NAME}; remove or rename it`,
    );
  }

  node.documentedAt ??= heading.at;
}

for (const { words, node } of walk(root, [])) {
  if (node.documentedAt !== undefined || (!node.leaf && node.parityTools.length === 0)) continue;

  const shown = `vespin ${words.join(" ")}`;

  const answers =
    node.parityTools.length === 0
      ? ""
      : ` (${PARITY_NAME} answers ${node.parityTools.map((tool) => `\`${tool}\``).join(", ")} with it)`;

  problems.push(
    `apps/docs/cli: \`${shown}\` has no section${answers}; add \`## ${shown}\` from \`${shown} --help\``,
  );
}

if (problems.length > 0) {
  console.error(
    `error: the CLI reference in apps/docs/cli has drifted from the vespin CLI:\n` +
      problems.map((problem) => `  ${problem}`).join("\n"),
  );
  exit(1);
}
