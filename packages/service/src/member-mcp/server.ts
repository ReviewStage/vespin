import { type CallToolResult, McpServer } from "@modelcontextprotocol/server";
import type { DatabaseServices } from "@repo/database/core/query";
import type { WorkspaceSeams } from "@repo/database/models/workspace-seams";
import { LINK_ORIGIN } from "@repo/features/link-home";
import { MEMBER_MCP_TOOL } from "@repo/features/member-mcp-tool";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { failureKind } from "@repo/runtime/effect";
import type { SandboxRegistry } from "@repo/sandbox";
import type { WorkspaceExperiment } from "@repo/settings";
import { Cause, Context, Effect, Exit, type Layer, Option, Schema } from "effect";
import type { HttpClient } from "effect/http";
import { WorkspacePlugin } from "../accounts/workspace-create.js";
import type { AgentBrowser } from "../agents/browser/agent-browser.js";
import { FIND_FIRST_WORDS } from "../agents/coder-host/manager-match.js";
import { linkRuleWords } from "../agents/link-rule.js";
import type { AgentSandbox } from "../agents/terminal/agent-sandbox.js";
import { CallerConnection } from "../auth/caller-connection.js";
import { ACTION_RESULT_STATUS } from "../core.js";
import { PageLinks } from "../pages/page-links.js";
import { AdmittedMember, type AdmittedMemberValues } from "./admission.js";
import { PicturedAnswer } from "./shown-results.js";
import { MEMBER_MCP_TOOLS, type MemberMcpServices, type MemberMcpToolResult } from "./tools.js";

const SERVER_INFO = { name: `${PRODUCT_NAME}`, version: "1.0.0" } as const;

const SERVER_INSTRUCTIONS =
  `In ${PRODUCT_NAME}, a member works through tasks (their issues or tickets) with agents. ` +
  `Start with ${MEMBER_MCP_TOOL.LIST_WORKSPACES}: a tool that takes a workspace takes ` +
  "the slug it answers, even where the member belongs to one alone, and a key such as " +
  `ABC-123 is a ${PRODUCT_NAME} task, which ${MEMBER_MCP_TOOL.READ_TASK} ` +
  "reads. In each workspace, Managers " +
  "own areas of work, each named by the first line of its instructions, and the member's " +
  "Chief of Staff is their point person; work flows through them as tasks, which coding " +
  `agents carry out. ${FIND_FIRST_WORDS} A Manager plans the work it is handed and starts ` +
  `its agents, so hand a request to one with ${MEMBER_MCP_TOOL.MESSAGE_AGENT} rather than ` +
  "starting a coding agent yourself; where no Manager owns its area, the member's Chief of " +
  "Staff can take it and make a Manager or a task for it. Start a coding agent with " +
  `${MEMBER_MCP_TOOL.START_AGENT} only where the member asked for one or the work is one ` +
  "change on a task you found. Each call that makes, starts, sends, or runs something does " +
  "so once, so call it once for each. Nothing reports back to you: follow a start, a " +
  "message, a run, or a queue change that hands a message on with " +
  `${MEMBER_MCP_TOOL.WAIT_FOR_AGENT}, passing the waitCursor the call answered where it ` +
  "answered one, so the wait never answers a turn that ended before it (without one, an " +
  "`ended` at once may be the turn before: read its transcript, and wait again with the " +
  "cursor that wait answered while the turn you asked for has not come), then read a " +
  `Manager's answer with ${MEMBER_MCP_TOOL.READ_MANAGER_CHAT} and a coding agent's work with ` +
  `${MEMBER_MCP_TOOL.READ_AGENT_TRANSCRIPT}. A message or an inbox thread write is the ` +
  "member's own and reaches its agent at once, which takes it up in its next turn. A tool " +
  "never reopens a task or brings an agent back, so one to an agent that is archived, or " +
  `whose task is done or canceled, is refused until ${MEMBER_MCP_TOOL.UNARCHIVE_AGENT} or ` +
  `${MEMBER_MCP_TOOL.UPDATE_TASK} moves it. Settling the last thing an automation run with ` +
  "Mark finished runs Done waits on archives its agents and moves its task to Done. " +
  `Name a thing of ${PRODUCT_NAME}'s as a Markdown link whose words are \`@\` and its name, ` +
  `which ${PRODUCT_NAME} draws as its chip and which opens it anywhere else: ` +
  linkRuleWords(`${LINK_ORIGIN}/<workspace>`) +
  " The workspace is its slug.";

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
    Effect.provideService(CallerConnection, {
      connection: Option.some({ userId: member.userId, clientId: member.clientId }),
    }),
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
