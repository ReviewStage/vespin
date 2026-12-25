import { readFile, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { exit } from "node:process";
import type { JsonSchemaNode } from "@repo/wire";
import { emitJsonSchema } from "@repo/wire/effect";
import type { MemberMcpTool } from "../src/member-mcp/tool.js";
import { MEMBER_MCP_TOOLS } from "../src/member-mcp/tools.js";

const ROOT = join(import.meta.dirname, "../../..");
const PAGE = join(ROOT, "apps/docs/mcp-tools.mdx");
const PAGE_NAME = relative(ROOT, PAGE);
const TOOLS_NAME = "packages/service/src/member-mcp/tools.ts";
const MODE = { WRITE: "--write", CHECK: "--check" } as const;
const REGENERATE = "pnpm --filter @repo/service docs:mcp";
const SECTION_START = /^(?=#{2,3} )/mu;
const TOOL_HEADING = /^### (\S+)\s*$/mu;
const TABLE_HEAD = "| Input | Type | Description |\n| --- | --- | --- |";
const NO_INPUTS = "No inputs.";
const GENERATED_INPUTS = /^(?:\| Input \| Type \| Description \|(?:\n\|.*)*|No inputs\.)$/mu;
const INLINE_CODE = /(`[^`]*`)/u;

const MDX_ESCAPES: ReadonlyArray<readonly [RegExp, string]> = [
  [/</gu, "&lt;"],
  [/>/gu, "&gt;"],
  [/\{/gu, "&#123;"],
  [/\}/gu, "&#125;"],
];

function mdxCell(text: string): string {
  return text
    .split(INLINE_CODE)
    .map((part, index) =>
      index % 2 === 1
        ? part
        : MDX_ESCAPES.reduce(
            (escaped, [character, entity]) => escaped.replace(character, entity),
            part,
          ),
    )
    .join("")
    .replace(/\|/gu, "\\|");
}

function boundedNode(node: JsonSchemaNode): JsonSchemaNode {
  if (!("anyOf" in node)) return node;

  const [only, ...others] = node.anyOf.filter(
    (branch) => !("type" in branch && branch.type === "null"),
  );

  return only !== undefined && others.length === 0 ? boundedNode(only) : node;
}

function typeLabel(node: JsonSchemaNode): string {
  if ("anyOf" in node) return [...new Set(node.anyOf.map(typeLabel))].join(" or ");

  if (node.type === "string" && node.enum !== undefined) {
    return node.enum.map((value) => `\`${value}\``).join(" \\| ");
  }

  if (node.type === "array") return `array of ${typeLabel(node.items)}`;

  return node.type;
}

function boundsLabel(described: JsonSchemaNode): string {
  const node = boundedNode(described);

  if ("anyOf" in node) return [...new Set(node.anyOf.map(boundsLabel))].join("");

  const [low, high, unit] =
    node.type === "string"
      ? [node.minLength, node.maxLength, " characters"]
      : node.type === "array"
        ? [node.minItems, node.maxItems, " items"]
        : node.type === "number" || node.type === "integer"
          ? [node.minimum, node.maximum, ""]
          : [undefined, undefined, ""];

  if (low !== undefined && high !== undefined) return ` (${low} to ${high}${unit})`;

  if (high !== undefined) return ` (up to ${high}${unit})`;

  if (low !== undefined && !(low === 1 && node.type === "string")) {
    return ` (at least ${low}${low === 1 ? unit.replace(/s$/u, "") : unit})`;
  }

  return "";
}

function inputsOf(tool: MemberMcpTool): string {
  const schema = emitJsonSchema(tool.input);
  const properties = "properties" in schema ? schema.properties : {};
  const required = new Set("properties" in schema ? schema.required : []);

  const rows = Object.entries(properties).map(([name, node]) => {
    const type = `${typeLabel(node)}${required.has(name) ? ", required" : ""}`;
    const description = `${mdxCell(node.description ?? "")}${boundsLabel(node)}`.trim();

    return `| \`${name}\` | ${type} | ${description} |`;
  });

  return rows.length === 0 ? NO_INPUTS : [TABLE_HEAD, ...rows].join("\n");
}

function proseOf(section: string): string {
  return section.replace(TOOL_HEADING, "").replace(GENERATED_INPUTS, "").trim();
}

function pageSource(page: string) {
  const tools = new Map<string, MemberMcpTool>(
    MEMBER_MCP_TOOLS.filter((tool) => tool.experiment === undefined).map((tool) => [
      tool.name,
      tool,
    ]),
  );

  const seen = new Set<string>();
  const problems: string[] = [];

  const sections = page.split(SECTION_START).map((section) => {
    const name = TOOL_HEADING.exec(section)?.[1];

    if (name === undefined) return section;

    const tool = tools.get(name);
    const prose = proseOf(section);

    if (tool === undefined) {
      problems.push(`\`### ${name}\` names no released tool in ${TOOLS_NAME}; remove or rename it`);

      return section;
    }

    if (seen.has(name)) problems.push(`\`### ${name}\` stands twice; merge the sections`);

    if (prose === "") problems.push(`\`### ${name}\` needs a sentence on what the tool does`);

    seen.add(name);

    const inputs = inputsOf(tool);

    return GENERATED_INPUTS.test(section)
      ? section.replace(GENERATED_INPUTS, () => inputs)
      : `${section.trimEnd()}\n\n${inputs}\n\n`;
  });

  for (const name of tools.keys()) {
    if (!seen.has(name)) {
      problems.push(
        `\`${name}\` has no section; add \`### ${name}\` and a sentence on what it does`,
      );
    }
  }

  return { source: `${sections.join("").trimEnd()}\n`, problems };
}

const mode = process.argv[2];

if (mode !== MODE.WRITE && mode !== MODE.CHECK) {
  throw new Error(`usage: member-mcp-docs.ts ${MODE.WRITE} | ${MODE.CHECK}`);
}

const current = await readFile(PAGE, "utf8");
const { source, problems } = pageSource(current);

if (problems.length > 0) {
  console.error(`error: ${PAGE_NAME}:\n${problems.map((problem) => `  ${problem}`).join("\n")}`);
  console.error(`then run \`${REGENERATE}\`, which writes each tool's inputs`);
  exit(1);
}

if (mode === MODE.WRITE) {
  await writeFile(PAGE, source);
} else if (current !== source) {
  console.error(`stale: ${PAGE_NAME}`);
  console.error(`run \`${REGENERATE}\` to regenerate its input tables`);
  exit(1);
}
