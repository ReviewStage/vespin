import { type CallToolResult, McpServer } from "@modelcontextprotocol/server";
import type { DatabaseServices } from "@repo/database/core/query";
import type { WorkspaceSeams } from "@repo/database/models/workspace-seams";
import { LINK_ORIGIN } from "@repo/features/link-home";
import { MEMBER_MCP_TOOL } from "@repo/features/member-mcp-tool";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { failureKind } from "@repo/runtime/effect";
import type { SandboxRegistry } from "@repo/sandbox";
import type { WorkspaceExperiment } from "@repo/settings";
import { Cause, Context, Effect, Exit, type Layer, Schema } from "effect";
import type { HttpClient } from "effect/http";
import { WorkspacePlugin } from "../accounts/workspace-create.js";
import type { AgentBrowser } from "../agents/browser/agent-browser.js";
import { FIND_FIRST_WORDS } from "../agents/coder-host/manager-match.js";
import { linkRuleWords } from "../agents/link-rule.js";
import type { AgentSandbox } from "../agents/terminal/agent-sandbox.js";
import { ACTION_RESULT_STATUS } from "../core.js";
import { PageLinks } from "../pages/page-links.js";
import { AdmittedMember, type AdmittedMemberValues } from "./admission.js";
import { PicturedAnswer } from "./shown-results.js";
import { MEMBER_MCP_TOOLS, type MemberMcpServices, type MemberMcpToolResult } from "./tools.js";

const SERVER_INFO = { name: `${PRODUCT_NAME}`, version: "1.0.0" } as const;

const SERVER_INSTRUCTIONS =
  `Name a thing of ${PRODUCT_NAME}'s as a Markdown link whose words are \`@\` and its name, ` +
  `which ${PRODUCT_NAME} draws as its chip and which opens it anywhere else: ` +
  linkRuleWords(`${LINK_ORIGIN}/<workspace>`) +
  ` The workspace is the slug ${MEMBER_MCP_TOOL.LIST_WORKSPACES} names it by. ` +
  FIND_FIRST_WORDS +
  ` Hand work to a Manager that already owns the project with ${MEMBER_MCP_TOOL.MESSAGE_AGENT} ` +
  `rather than making another with ${MEMBER_MCP_TOOL.CREATE_MANAGER}.`;

const TOOL_FAILED = "This tool could not run just now; try it again in a moment.";

export type MemberMcpRequestServices = Exclude<
  MemberMcpServices,
  AdmittedMember | AgentSandbox | AgentBrowser | WorkspacePlugin
>;

export type MemberMcpAgentSandbox = Layer.Layer<
  AgentSandbox | AgentBrowser,
  never,
  HttpClient.HttpClient | DatabaseServices | SandboxRegistry
>;

const isRefusal = Schema.is(
  Schema.Struct({ status: Schema.Literal(ACTION_RESULT_STATUS.REJECTED) }),
);

function toolResult(result: MemberMcpToolResult): CallToolResult {
  const { answer, pictures } =
    result instanceof PicturedAnswer ? result : { answer: result, pictures: [] };

  const content: CallToolResult["content"] = [
    { type: "text", text: JSON.stringify(answer) },
    ...pictures.map((picture) => ({ type: "image" as const, ...picture })),
  ];

  return isRefusal(answer) ? { content, isError: true } : { content };
}

const TOOL_FAILED_RESULT: CallToolResult = {
  content: [{ type: "text", text: TOOL_FAILED }],
  isError: true,
};

async function throughDoor(
  services: Context.Context<MemberMcpRequestServices>,
  agentSandbox: MemberMcpAgentSandbox,
  workspaces: WorkspaceSeams,
  member: AdmittedMemberValues,
  name: string,
  work: Effect.Effect<MemberMcpToolResult, unknown, MemberMcpServices>,
): Promise<CallToolResult> {
  const answered = work.pipe(
    Effect.map(toolResult),
    Effect.catchCause((cause) =>
      Effect.as(
        Effect.logWarning(`${PRODUCT_NAME} MCP tool ${name} failed: ${failureKind(cause)}`),
        TOOL_FAILED_RESULT,
      ),
    ),
    Effect.provide(agentSandbox),
    Effect.provideService(WorkspacePlugin, workspaces),
    Effect.provideService(AdmittedMember, member),
  );

  const exit = await Effect.runPromiseExitWith(services)(answered);

  if (Exit.isFailure(exit)) throw Cause.squash(exit.cause);

  return exit.value;
}

export function memberMcpServer(
  services: Context.Context<MemberMcpRequestServices>,
  agentSandbox: MemberMcpAgentSandbox,
  workspaces: WorkspaceSeams,
  member: AdmittedMemberValues,
  experimentsOn: ReadonlySet<WorkspaceExperiment>,
): McpServer {
  const server = new McpServer(SERVER_INFO, {
    instructions: SERVER_INSTRUCTIONS,
    capabilities: { tools: { listChanged: false } },
  });

  const previewLinks = Context.get(services, PageLinks).sandbox !== undefined;

  for (const tool of MEMBER_MCP_TOOLS) {
    if (tool.experiment !== undefined && !experimentsOn.has(tool.experiment)) continue;

    if (tool.needsPreviewLinks === true && !previewLinks) continue;
    server.registerTool(
      tool.name,
      {
        description: tool.description,
        inputSchema: tool.inputSchema,
        annotations: tool.annotations,
      },
      (input) =>
        throughDoor(services, agentSandbox, workspaces, member, tool.name, tool.run(input)),
    );
  }

  return server;
}
