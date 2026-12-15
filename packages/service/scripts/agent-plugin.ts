import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { exit } from "node:process";
import { LINK_ORIGIN, LINK_PAGE } from "@repo/features/link-home";
import { MCP_SERVER_NAME, mcpServerUrl } from "@repo/features/mcp-connect";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { SERVER_INSTRUCTIONS } from "../src/member-mcp/server.js";
import { MEMBER_MCP_TOOLS } from "../src/member-mcp/tools.js";

const ROOT = join(import.meta.dirname, "../../..");
const MARKETPLACE_ROOT = join(ROOT, "apps/cli/plugin");
const EMBEDDED = join(ROOT, "apps/cli/src/generated/agent-plugin-files.ts");
const MODE = { WRITE: "--write", CHECK: "--check" } as const;
const REGENERATE = "pnpm --filter @repo/service agent-plugin";

const PLUGIN_NAME = MCP_SERVER_NAME;
const PLUGIN_FOLDER = PLUGIN_NAME;
const PLUGIN_VERSION = "1.0.0";
const SERVER_URL = mcpServerUrl(LINK_ORIGIN);
const REPOSITORY = "https://github.com/ReviewStage/vespin";
const LICENSE = "Apache-2.0";

const SCHEMA = {
  PLUGIN: "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json",
  MCP: "https://agent-plugins.org/schemas/1.0.0/mcp.schema.json",
} as const;

const DESCRIPTION =
  `${PRODUCT_NAME}'s MCP server, and a skill that teaches its tools: work through ` +
  `${PRODUCT_NAME} tasks with Managers and coding agents from your own coding agent.`;

const SKILL_DESCRIPTION =
  `Work in ${PRODUCT_NAME} through its MCP server: find and read tasks, agents, Managers, ` +
  "pages, and inbox threads, hand a request to the Manager that owns its area, start a " +
  "coding agent and wait on it, and link what you name so it opens in " +
  `${PRODUCT_NAME}. Load it when asked to do anything in ${PRODUCT_NAME}, or before you ` +
  `call a tool of the ${MCP_SERVER_NAME} MCP server.`;

const AUTHOR = { name: PRODUCT_NAME, url: LINK_ORIGIN } as const;

const FIRST_CLAUSE = /(?<=\.)\s+(?=[A-Z])|:\s|;\s/u;

const NOT_A_FILE = "not a regular file";

type PluginFiles = ReadonlyMap<string, string>;

interface Author {
  readonly name: string;
  readonly url: string;
}

interface PluginMetadata {
  readonly version: string;
  readonly description: string;
  readonly author: Author;
  readonly homepage: string;
  readonly repository: string;
  readonly license: string;
}

interface RemoteServer {
  readonly type: "streamable-http" | "http";
  readonly url: string;
}

type McpServers = Readonly<Record<string, RemoteServer>>;

interface AgentPluginManifest extends PluginMetadata {
  readonly $schema: typeof SCHEMA.PLUGIN;
  readonly name: string;
}

interface AgentPluginMcp {
  readonly $schema: typeof SCHEMA.MCP;
  readonly mcpServers: McpServers;
}

interface ClaudePluginManifest extends PluginMetadata {
  readonly name: string;
  readonly privacyPolicyUrl: string;
  readonly mcpServers: McpServers;
}

interface CodexMarketplace {
  readonly name: string;
  readonly plugins: readonly {
    readonly name: string;
    readonly source: { readonly source: "local"; readonly path: string };
    readonly policy: { readonly installation: string; readonly authentication: string };
    readonly category: string;
  }[];
}

interface ClaudeMarketplace {
  readonly name: string;
  readonly owner: Author;
  readonly metadata: { readonly description: string };
  readonly plugins: readonly {
    readonly name: string;
    readonly source: string;
    readonly description: string;
  }[];
}

type PluginDocument =
  | AgentPluginManifest
  | AgentPluginMcp
  | ClaudePluginManifest
  | CodexMarketplace
  | ClaudeMarketplace;

function json(document: PluginDocument): string {
  return `${JSON.stringify(document, null, 2)}\n`;
}

function toolLine(name: string, description: string): string {
  const [summary = description] = description.split(FIRST_CLAUSE);

  return `- \`${name}\`: ${summary.replace(/\.$/u, "")}`;
}

function skill(): string {
  const tools = MEMBER_MCP_TOOLS.filter((tool) => tool.experiment === undefined).map((tool) =>
    toolLine(tool.name, tool.description),
  );

  return [
    "---",
    `name: ${PLUGIN_NAME}`,
    `description: ${JSON.stringify(SKILL_DESCRIPTION)}`,
    "---",
    "",
    `# ${PRODUCT_NAME}`,
    "",
    `This plugin connects you to ${PRODUCT_NAME}'s MCP server, \`${MCP_SERVER_NAME}\`, at ` +
      `${SERVER_URL}. Your client signs the member in to ${PRODUCT_NAME} in a browser the ` +
      `first time it connects. Where a tool cannot reach ${PRODUCT_NAME}, ask the member to ` +
      `sign in to \`${MCP_SERVER_NAME}\` from your client's list of MCP servers.`,
    "",
    "## How to work in it",
    "",
    SERVER_INSTRUCTIONS,
    "",
    "## Tools",
    "",
    "Read a tool's own description before you call it: it says when to call it, and what the " +
      "member must have asked for first.",
    "",
    ...tools,
    "",
  ].join("\n");
}

function readme(): string {
  return [
    `# ${PRODUCT_NAME} Agent Plugin`,
    "",
    `An [Agent Plugin](https://agent-plugins.org/specification) that connects a coding agent to ` +
      `${PRODUCT_NAME}'s MCP server at ${SERVER_URL} and teaches it the server's tools in the ` +
      `\`${PLUGIN_NAME}\` skill. The client signs you in to ${PRODUCT_NAME} in a browser the ` +
      "first time it connects, so the plugin holds no credential.",
    "",
    "- `plugin.json`, `mcp.json`, and `skills/` are the Agent Plugins 1.0 package, which " +
      "Codex and GitHub Copilot read.",
    "- `.claude-plugin/plugin.json` carries the same server for Claude Code, which reads its " +
      "own plugin format.",
    "",
    `Install it with \`npx vespin mcp install claude-code\`, \`codex\`, or \`copilot\`, which ` +
      "writes this folder under `~/.config/vespin/plugin` and adds it to the client as a local " +
      "marketplace.",
    "",
    `This folder is generated from the member MCP server by ` +
      "`packages/service/scripts/agent-plugin.ts`. Change the server's instructions or tools " +
      `and run \`${REGENERATE}\`.`,
    "",
  ].join("\n");
}

function pluginFiles(): PluginFiles {
  const plugin = (path: string) => `${PLUGIN_FOLDER}/${path}`;

  const metadata: PluginMetadata = {
    version: PLUGIN_VERSION,
    description: DESCRIPTION,
    author: AUTHOR,
    homepage: LINK_ORIGIN,
    repository: REPOSITORY,
    license: LICENSE,
  };

  return new Map([
    [
      ".agents/plugins/marketplace.json",
      json({
        name: PLUGIN_NAME,
        plugins: [
          {
            name: PLUGIN_NAME,
            source: { source: "local", path: `./${PLUGIN_FOLDER}` },
            policy: { installation: "AVAILABLE", authentication: "ON_USE" },
            category: "Productivity",
          },
        ],
      }),
    ],
    [
      ".claude-plugin/marketplace.json",
      json({
        name: PLUGIN_NAME,
        owner: AUTHOR,
        metadata: { description: DESCRIPTION },
        plugins: [{ name: PLUGIN_NAME, source: `./${PLUGIN_FOLDER}`, description: DESCRIPTION }],
      }),
    ],
    [plugin("plugin.json"), json({ $schema: SCHEMA.PLUGIN, name: PLUGIN_NAME, ...metadata })],
    [
      plugin("mcp.json"),
      json({
        $schema: SCHEMA.MCP,
        mcpServers: { [MCP_SERVER_NAME]: { type: "streamable-http", url: SERVER_URL } },
      }),
    ],
    [
      plugin(".claude-plugin/plugin.json"),
      json({
        name: PLUGIN_NAME,
        ...metadata,
        privacyPolicyUrl: LINK_PAGE.PRIVACY,
        mcpServers: { [MCP_SERVER_NAME]: { type: "http", url: SERVER_URL } },
      }),
    ],
    [plugin(`skills/${PLUGIN_NAME}/SKILL.md`), skill()],
    [plugin("README.md"), readme()],
  ]);
}

function embedded(files: PluginFiles): string {
  return [
    "export const AGENT_PLUGIN_FILES: ReadonlyArray<readonly [path: string, text: string]> = [",
    ...[...files].map(
      ([path, text]) => `  [\n    ${JSON.stringify(path)},\n    ${JSON.stringify(text)},\n  ],`,
    ),
    "];",
    "",
  ].join("\n");
}

async function filesOnDisk(folder: string): Promise<Map<string, string>> {
  const entries = await readdir(folder, { recursive: true, withFileTypes: true }).catch(() => []);
  const files = new Map<string, string>();

  for (const entry of entries) {
    if (entry.isDirectory()) continue;
    const path = join(entry.parentPath, entry.name);
    files.set(relative(folder, path), entry.isFile() ? await readFile(path, "utf8") : NOT_A_FILE);
  }

  return files;
}

const mode = process.argv[2];

if (mode !== MODE.WRITE && mode !== MODE.CHECK) {
  throw new Error(`usage: agent-plugin.ts ${MODE.WRITE} | ${MODE.CHECK}`);
}

const expected = pluginFiles();

if (mode === MODE.WRITE) {
  await rm(MARKETPLACE_ROOT, { recursive: true, force: true });

  for (const [path, text] of expected) {
    const file = join(MARKETPLACE_ROOT, path);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, text);
  }

  await mkdir(dirname(EMBEDDED), { recursive: true });
  await writeFile(EMBEDDED, embedded(expected));
} else {
  const actual = await filesOnDisk(MARKETPLACE_ROOT);

  const stale = [...new Set([...expected.keys(), ...actual.keys()])].flatMap((path) =>
    expected.get(path) === actual.get(path) ? [] : [join(relative(ROOT, MARKETPLACE_ROOT), path)],
  );

  if ((await readFile(EMBEDDED, "utf8").catch(() => "")) !== embedded(expected)) {
    stale.push(relative(ROOT, EMBEDDED));
  }

  if (stale.length > 0) {
    console.error(
      "stale: the Agent Plugin has drifted from the member MCP server:\n" +
        stale.map((path) => `  ${path}`).join("\n"),
    );
    console.error(`run \`${REGENERATE}\` to regenerate it`);
    exit(1);
  }
}
