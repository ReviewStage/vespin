import { readFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { exit } from "node:process";
import type { JsonSchemaNode } from "@repo/wire";
import { emitJsonSchema } from "@repo/wire/effect";
import { MEMBER_MCP_TOOLS, type MemberMcpTool } from "../src/member-mcp/tools.js";

const ROOT = join(import.meta.dirname, "../../..");
const PAGE = join(ROOT, "apps/docs/mcp-tools.mdx");
const PAGE_NAME = relative(ROOT, PAGE);
const TOOLS_NAME = "packages/service/src/member-mcp/tools.ts";
const TOOL_HEADING = /^### (\S+)\s*$/u;
const SECTION_END = /^#{1,3} /u;
const INPUT_NAME = /^`([^`]+)`$/u;
const FENCE = /^\s*(```|~~~)/u;
const TABLE_HEADER = ["Input", "Type", "Description"] as const;
const TABLE_DELIMITER = /^:?-{3,}:?$/u;
const LIMIT_NOTE = /^\([^()]*\)$/u;
const STATED_MAXIMUM = /(?:–|up to )(\d+)/u;
const REQUIRED = /, required$/u;
const UNESCAPED_PIPE = /(?<!\\)\|/u;

const MDX_ENTITIES: ReadonlyArray<readonly [RegExp, string]> = [
  [/&lt;/gu, "<"],
  [/&gt;/gu, ">"],
  [/&quot;/gu, '"'],
  [/&#123;/gu, "{"],
  [/&#125;/gu, "}"],
  [/\\\|/gu, "|"],
  [/&amp;/gu, "&"],
];

const MDX_ESCAPES: ReadonlyArray<readonly [RegExp, string]> = [
  [/</gu, "&lt;"],
  [/>/gu, "&gt;"],
  [/\{/gu, "&#123;"],
  [/\}/gu, "&#125;"],
  [/\|/gu, "\\|"],
];

interface DocumentedInput {
  readonly name: string;
  readonly type: string;
  readonly description: string;
  readonly line: number;
}

interface DocumentedTool {
  readonly name: string;
  readonly line: number;
  readonly inputs: readonly DocumentedInput[];
}

interface DocumentedPage {
  readonly tools: readonly DocumentedTool[];
  readonly malformed: readonly string[];
}

type ObjectNode = Extract<JsonSchemaNode, { readonly properties: unknown }>;

function plainText(cell: string): string {
  return MDX_ENTITIES.reduce((text, [entity, character]) => text.replace(entity, character), cell);
}

function mdxText(text: string): string {
  return MDX_ESCAPES.reduce(
    (escaped, [character, entity]) => escaped.replace(character, entity),
    text,
  );
}

function tableCells(line: string): readonly string[] {
  return line
    .trim()
    .split(UNESCAPED_PIPE)
    .slice(1, -1)
    .map((cell) => cell.trim());
}

function isTableHeader(cells: readonly string[]): boolean {
  return (
    cells.length === TABLE_HEADER.length && TABLE_HEADER.every((name, at) => cells[at] === name)
  );
}

function documentedPage(page: string): DocumentedPage {
  const tools: { name: string; line: number; inputs: DocumentedInput[] }[] = [];
  const malformed: string[] = [];
  let current: (typeof tools)[number] | undefined;
  let fenced = false;
  let headerAt: number | undefined;
  let inTable = false;

  page.split("\n").forEach((text, index) => {
    const line = index + 1;
    const at = `${PAGE_NAME}:${line}`;

    if (FENCE.test(text)) {
      fenced = !fenced;

      return;
    }

    if (fenced) return;

    if (!text.startsWith("|")) {
      if (headerAt !== undefined) {
        malformed.push(
          `${PAGE_NAME}:${headerAt}: the table header has no \`| --- | --- | --- |\` row under it`,
        );
      }

      headerAt = undefined;
      inTable = false;
    }

    const heading = TOOL_HEADING.exec(text);

    if (heading?.[1] !== undefined) {
      current = { name: heading[1], line, inputs: [] };
      tools.push(current);

      return;
    }

    if (SECTION_END.test(text)) {
      current = undefined;

      return;
    }

    if (current === undefined || !text.startsWith("|")) return;

    const cells = tableCells(text);

    if (headerAt !== undefined) {
      if (cells.every((cell) => TABLE_DELIMITER.test(cell))) {
        inTable = true;
      } else {
        malformed.push(
          `${PAGE_NAME}:${headerAt}: the table header has no \`| --- | --- | --- |\` row under it`,
        );
      }

      headerAt = undefined;

      return;
    }

    if (!inTable) {
      if (isTableHeader(cells)) {
        headerAt = line;
      } else {
        malformed.push(`${at}: a row outside a \`| Input | Type | Description |\` table`);
      }

      return;
    }

    const [nameCell, type, description] = cells;
    const name = nameCell === undefined ? undefined : INPUT_NAME.exec(nameCell)?.[1];

    if (
      cells.length !== TABLE_HEADER.length ||
      name === undefined ||
      type === undefined ||
      description === undefined
    ) {
      malformed.push(
        `${at}: an input row names its input in backticks, in three cells: | \`input\` | type | description |`,
      );

      return;
    }

    current.inputs.push({ name, type, description: plainText(description), line });
  });

  return { tools, malformed };
}

function objectNode(node: JsonSchemaNode): ObjectNode | undefined {
  return "properties" in node ? node : undefined;
}

function nodeDescription(node: JsonSchemaNode): string {
  return node.description ?? "";
}

function enumValues(node: JsonSchemaNode): readonly string[] {
  if ("anyOf" in node) return node.anyOf.flatMap(enumValues);

  if (node.type !== "string") return [];

  return node.enum ?? [];
}

function boundedNode(node: JsonSchemaNode): JsonSchemaNode {
  if (!("anyOf" in node)) return node;

  const [only, ...others] = node.anyOf.filter(
    (branch) => !("type" in branch && branch.type === "null"),
  );

  return only !== undefined && others.length === 0 ? boundedNode(only) : node;
}

function upperBound(described: JsonSchemaNode): number | undefined {
  const node = boundedNode(described);

  if ("anyOf" in node) return undefined;

  if (node.type === "string") return node.maxLength;

  if (node.type === "array") return node.maxItems;

  if (node.type === "number" || node.type === "integer") return node.maximum;

  return undefined;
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

  if ("anyOf" in node) return "";

  const [low, high, unit] =
    node.type === "string"
      ? [node.minLength, node.maxLength, " characters"]
      : node.type === "array"
        ? [node.minItems, node.maxItems, " items"]
        : node.type === "number" || node.type === "integer"
          ? [node.minimum, node.maximum, ""]
          : [undefined, undefined, ""];

  if (low !== undefined && high !== undefined) return ` (${low}–${high}${unit})`;

  if (high !== undefined) return ` (up to ${high}${unit})`;

  if (low !== undefined) return ` (at least ${low}${unit})`;

  return "";
}

function suggestedRow(name: string, node: JsonSchemaNode, required: boolean): string {
  const type = `${typeLabel(node)}${required ? ", required" : ""}`;
  const description = `${mdxText(nodeDescription(node))}${boundsLabel(node)}`.trim();

  return `| \`${name}\` | ${type} | ${description} |`;
}

function describesAs(documented: string, described: string): boolean {
  if (documented === described) return true;

  if (described === "") return LIMIT_NOTE.test(documented);

  return (
    documented.startsWith(`${described} `) &&
    LIMIT_NOTE.test(documented.slice(described.length + 1))
  );
}

function statedMaximum(note: string): number | undefined {
  const stated = STATED_MAXIMUM.exec(note)?.[1];

  return stated === undefined ? undefined : Number(stated);
}

function holdsWord(text: string, word: string): boolean {
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");

  return new RegExp(`(?<![\\w-])${escaped}(?![\\w-])`, "u").test(text);
}

function inputProblems(tool: MemberMcpTool, documented: DocumentedTool): readonly string[] {
  const schema = objectNode(emitJsonSchema(tool.input));
  const properties = schema?.properties ?? {};
  const required = new Set(schema?.required ?? []);
  const problems: string[] = [];
  const seen = new Set<string>();

  for (const input of documented.inputs) {
    const at = `${PAGE_NAME}:${input.line}: \`${tool.name}\``;
    const node = properties[input.name];

    if (seen.has(input.name)) {
      problems.push(`${at} lists \`${input.name}\` twice; remove one row`);
      continue;
    }

    seen.add(input.name);

    if (node === undefined) {
      problems.push(`${at} lists \`${input.name}\`, which the tool does not take; remove the row`);
      continue;
    }

    const isRequired = required.has(input.name);

    if (REQUIRED.test(input.type) !== isRequired) {
      problems.push(
        `${at}'s \`${input.name}\` is ${isRequired ? "required" : "optional"}; ` +
          `its Type cell should ${isRequired ? "end with" : "drop"} ", required"`,
      );
    }

    const described = nodeDescription(node);
    const describedAlike = describesAs(input.description, described);

    if (!describedAlike) {
      problems.push(
        `${at}'s \`${input.name}\` row has drifted from the tool's description; make it read:\n` +
          `      ${described === "" ? "(no description)" : mdxText(described)}${boundsLabel(node)}`,
      );
    }

    const row = `${input.type} ${input.description}`;
    const unlisted = enumValues(node).filter((value) => !holdsWord(row, value));

    if (unlisted.length > 0) {
      problems.push(
        `${at}'s \`${input.name}\` row leaves out ${unlisted.map((value) => `\`${value}\``).join(", ")}, ` +
          `which the tool takes`,
      );
    }

    const bound = upperBound(node);
    const stated = statedMaximum(input.description.slice(described.length));
    const limitOptional = "anyOf" in node && stated === undefined;

    if (describedAlike && bound !== undefined && stated !== bound && !limitOptional) {
      problems.push(
        `${at}'s \`${input.name}\` row should give its limit, ${bound}, as the tool does:${boundsLabel(node)}`,
      );
    }
  }

  for (const [name, node] of Object.entries(properties)) {
    if (seen.has(name)) continue;
    problems.push(
      `${PAGE_NAME}:${documented.line}: \`${tool.name}\` takes \`${name}\`, which its table leaves out; add:\n` +
        `      ${suggestedRow(name, node, required.has(name))}`,
    );
  }

  return problems;
}

function missingSection(tool: MemberMcpTool): string {
  const schema = objectNode(emitJsonSchema(tool.input));

  const rows = Object.entries(schema?.properties ?? {}).map(
    ([name, node]) => `      ${suggestedRow(name, node, schema?.required.includes(name) ?? false)}`,
  );

  return (
    `${PAGE_NAME}: \`${tool.name}\` has no section; add \`### ${tool.name}\` with a sentence on what it does and ` +
    (rows.length === 0
      ? `"No inputs."`
      : `its inputs:\n      | Input | Type | Description |\n      | --- | --- | --- |\n${rows.join("\n")}`)
  );
}

function pageProblems(page: string): readonly string[] {
  const { tools: documented, malformed } = documentedPage(page);
  const byName = new Map<string, MemberMcpTool>(MEMBER_MCP_TOOLS.map((tool) => [tool.name, tool]));
  const sections = new Map<string, DocumentedTool>();
  const problems: string[] = [...malformed];

  for (const section of documented) {
    const tool = byName.get(section.name);
    const at = `${PAGE_NAME}:${section.line}: \`### ${section.name}\``;

    if (sections.has(section.name)) {
      problems.push(`${at} documents the tool a second time; merge the sections`);
    } else if (tool === undefined) {
      problems.push(`${at} names no member MCP tool in ${TOOLS_NAME}; remove or rename it`);
    } else if (tool.experiment !== undefined) {
      problems.push(
        `${at} is behind the ${tool.experiment} experiment, and nothing behind an experiment goes in the docs; remove it`,
      );
    } else {
      problems.push(...inputProblems(tool, section));
    }

    sections.set(section.name, section);
  }

  for (const tool of MEMBER_MCP_TOOLS) {
    if (tool.experiment === undefined && !sections.has(tool.name)) {
      problems.push(missingSection(tool));
    }
  }

  return problems;
}

const problems = pageProblems(await readFile(PAGE, "utf8"));

if (problems.length > 0) {
  console.error(
    `error: ${PAGE_NAME} has drifted from MEMBER_MCP_TOOLS in ${TOOLS_NAME}; ` +
      `each row says what a connected model is shown, so fix the page:\n` +
      problems.map((problem) => `  ${problem}`).join("\n"),
  );
  exit(1);
}
