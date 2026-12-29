import { MCP_SERVER } from "@repo/agent-runner/protocol";
import type { DatabaseServices } from "@repo/database/core/query";
import {
  ALIASED_TOOL,
  RENAMED_TOOL,
  TOOL_GATEWAY,
  WORKSPACE_MCP_WATCHED_META,
} from "@repo/features/agent-tools";
import { isCustomMcpName } from "@repo/features/custom-mcp-wire";
import { integrationConnectionOf } from "@repo/features/integration-wire";
import { MACHINE_COMMAND_BOUNDS } from "@repo/features/machine-command-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { causeKind } from "@repo/runtime/effect";
import type { SandboxRegistry } from "@repo/sandbox";
import {
  EXCESS_KEYS,
  HTTP_METHOD,
  isRecord,
  isWireString,
  type UnparsedWireValue,
  type WireRecord,
} from "@repo/wire";
import { readEither } from "@repo/wire/effect";
import { Effect, Layer, Option, Result, Schema } from "effect";
import { type HttpClient, HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";
import type { HostedEnvironment } from "../../environment.js";
import { HOSTED_HTTP_STATUS } from "../../http/http.js";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedNotFoundRoute,
  hostedRefusing,
  hostedStoreOrUnavailable,
  parseJsonBytes,
  readBodyBytesEffect,
} from "../../http/http-effect.js";
import {
  type ConnectionRefusal,
  callConnectionTool,
  connectionInstructions,
  listConnectionTools,
} from "../../integrations/connection-door.js";
import type { McpToolSchema } from "../../integrations/mcp-tools.js";
import {
  answerCallTool,
  answerSearchTools,
  connectionGatewayDoor,
  GATEWAY_TOOL_LIST,
  gatewayInstructions,
} from "../../integrations/tool-gateway.js";
import { ANY_METHOD, type WebRoutes } from "../../route.js";
import type { AgentBrowser } from "../browser/agent-browser.js";
import type { InboxSandboxDoor } from "../coder-host/inbox-image.js";
import type { SandboxDesktop } from "../desktop/sandbox-desktop.js";
import type { AdmittedConversation } from "../sessions/admitted-conversation.js";
import type { AgentSandbox } from "../terminal/agent-sandbox.js";
import {
  callTool,
  isServedTool,
  listedTool,
  loadsFirst,
  type McpContent,
  offeredTools,
  type WorkspaceMcpServices,
} from "../tool-catalog/catalog.js";
import { LISTED_GATES, standingOf } from "../tool-catalog/gates.js";
import { admitRunnerBearer, presentedBearer } from "./bearer.js";
import { workspaceMcpCallKey } from "./call-key.js";
import { workspaceMcpDoorSeams } from "./door-seams.js";

export const WORKSPACE_MCP_PATH = "/api/agents/mcp";

export const WORKSPACE_INTEGRATION_MCP_PATH = `${WORKSPACE_MCP_PATH}/integrations`;

export const WORKSPACE_GATEWAY_MCP_PATH = `${WORKSPACE_MCP_PATH}/${TOOL_GATEWAY.SERVER}` as const;

const GATEWAY_CONNECTIONS_PARAM = "connections";

export function workspaceGatewayMcpUrl(origin: string, connections: readonly string[]): string {
  const url = new URL(WORKSPACE_GATEWAY_MCP_PATH, origin);
  url.searchParams.set(GATEWAY_CONNECTIONS_PARAM, [...connections].sort().join(","));

  return url.href;
}

export const WORKSPACE_MCP_FUNCTION = {
  MAX_DURATION_SECONDS: MACHINE_COMMAND_BOUNDS.ASK_AND_RUN_SECONDS + 80,
} as const;

const WORKSPACE_MCP_PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26"] as const;

const SERVER_VERSION = "1.0.0";

const MAX_BODY_BYTES = 4 * 1024 * 1024;

const PROTOCOL_VERSION_HEADER = "mcp-protocol-version";

const JSON_RPC_VERSION = "2.0";

const JSON_RPC_ERROR = {
  PARSE_ERROR: -32700,
  INVALID_REQUEST: -32600,
  METHOD_NOT_FOUND: -32601,
  INVALID_PARAMS: -32602,
  INTERNAL_ERROR: -32603,
} as const;

const MCP_METHOD = {
  INITIALIZE: "initialize",
  PING: "ping",
  TOOLS_LIST: "tools/list",
  TOOLS_CALL: "tools/call",
} as const;

const DOOR_FAILED =
  "This tool could not run just now; try it again in a moment with the same input, which runs it once.";

const IdSchema = Schema.Union([Schema.String, Schema.Number]);
const ParamsSchema = Schema.Record(Schema.String, Schema.Unknown);

const MessageSchema = Schema.Struct({
  jsonrpc: Schema.Literal(JSON_RPC_VERSION),
  id: Schema.optionalKey(IdSchema),
  method: Schema.optionalKey(Schema.String),
  params: Schema.optionalKey(ParamsSchema),
});

type Message = typeof MessageSchema.Type;

type RequestId = typeof IdSchema.Type;

const InitializeParamsSchema = Schema.Struct({ protocolVersion: Schema.String });

const CallParamsSchema = Schema.Struct({
  name: Schema.String,
  arguments: Schema.optionalKey(ParamsSchema),
});

const DROPPING_EXCESS = { excess: EXCESS_KEYS.DROP } as const;

interface RpcError {
  readonly code: number;
  readonly message: string;
}

type RpcAnswer = Result.Result<object, RpcError>;

const CALLER_TOOL_USE_KEY = "claudecode/toolUseId";

function fieldOf(value: UnparsedWireValue, field: string): UnparsedWireValue {
  return isRecord(value) ? value[field] : undefined;
}

function rpcResponse(
  id: RequestId | null,
  answer: RpcAnswer,
): HttpServerResponse.HttpServerResponse {
  const body = Result.isSuccess(answer)
    ? { jsonrpc: JSON_RPC_VERSION, id, result: answer.success }
    : { jsonrpc: JSON_RPC_VERSION, id, error: answer.failure };

  return HttpServerResponse.jsonUnsafe(body, {
    status:
      Result.isSuccess(answer) || id !== null
        ? HOSTED_HTTP_STATUS.OK
        : HOSTED_HTTP_STATUS.BAD_REQUEST,
    headers: { "cache-control": "no-store" },
  });
}

function rpcFailure(code: number, message: string): RpcAnswer {
  return Result.fail({ code, message });
}

function negotiatedVersion(asked: string): string {
  return (
    WORKSPACE_MCP_PROTOCOL_VERSIONS.find((version) => version === asked) ??
    WORKSPACE_MCP_PROTOCOL_VERSIONS[0]
  );
}

function unspokenVersion(request: Request): boolean {
  const named = request.headers.get(PROTOCOL_VERSION_HEADER);

  return named !== null && !WORKSPACE_MCP_PROTOCOL_VERSIONS.some((version) => version === named);
}

interface McpToolCallResult {
  readonly content: readonly McpContent[];
  readonly isError: boolean;
  readonly _meta?: { readonly [WORKSPACE_MCP_WATCHED_META]: UnparsedWireValue };
}

function renamedToolResult(name: string, renamed: string): McpToolCallResult {
  return {
    content: [
      {
        type: "text",
        text: `\`${name}\` was renamed \`${renamed}\`, and nothing was done: call \`${renamed}\` with the same input.`,
      },
    ],
    isError: true,
  };
}

const TOOL_META = { "anthropic/maxResultSizeChars": 500_000 } as const;

const ALWAYS_LOADED_META = { ...TOOL_META, "anthropic/alwaysLoad": true } as const;

const DOOR_FAILED_RESULT: McpToolCallResult = {
  content: [{ type: "text", text: DOOR_FAILED }],
  isError: true,
};

type WorkspaceMcpSandboxDoor = (admitted: AdmittedConversation) => InboxSandboxDoor;

export type WorkspaceMcpBrowser = Layer.Layer<
  AgentBrowser,
  never,
  DatabaseServices | HttpClient.HttpClient | SandboxRegistry
>;

export type WorkspaceMcpAgentSandbox = Layer.Layer<
  AgentSandbox,
  never,
  HttpClient.HttpClient | DatabaseServices | HostedEnvironment | SandboxRegistry
>;

export type WorkspaceMcpDesktop = Layer.Layer<
  SandboxDesktop,
  never,
  DatabaseServices | SandboxRegistry
>;

export interface WorkspaceMcpDoors {
  readonly sandbox: WorkspaceMcpSandboxDoor;
  readonly browser: WorkspaceMcpBrowser;
  readonly agentSandbox: WorkspaceMcpAgentSandbox;
  readonly desktop: WorkspaceMcpDesktop;
}

interface McpServer {
  readonly name: string;
  readonly instructions: (
    admitted: AdmittedConversation,
  ) => Effect.Effect<Option.Option<string>, never, WorkspaceMcpServices>;
  readonly listTools: (
    admitted: AdmittedConversation,
  ) => Effect.Effect<RpcAnswer, never, WorkspaceMcpServices>;
  readonly callTool: (
    admitted: AdmittedConversation,
    params: UnparsedWireValue,
  ) => Effect.Effect<RpcAnswer, never, WorkspaceMcpServices>;
}

function callWorkspaceTool(
  doors: WorkspaceMcpDoors,
  admitted: AdmittedConversation,
  params: UnparsedWireValue,
): Effect.Effect<RpcAnswer, never, WorkspaceMcpServices> {
  const call = readEither(CallParamsSchema, DROPPING_EXCESS)(params);

  if (Result.isFailure(call)) {
    return Effect.succeed(rpcFailure(JSON_RPC_ERROR.INVALID_PARAMS, "Invalid tools/call params"));
  }

  const called = call.success.name;
  const renamed = RENAMED_TOOL.get(called);

  if (renamed !== undefined)
    return Effect.succeed(Result.succeed(renamedToolResult(called, renamed)));
  const name = ALIASED_TOOL.get(called) ?? called;

  if (!isServedTool(name)) {
    return Effect.succeed(rpcFailure(JSON_RPC_ERROR.INVALID_PARAMS, `Unknown tool: ${name}`));
  }

  const input = fieldOf(params, "arguments") ?? {};

  return Effect.flatMap(workspaceMcpDoorSeams, (seams) => {
    const context = {
      sandbox: doors.sandbox(admitted),
      callKey: workspaceMcpCallKey(admitted, called, input),
      seams,
    };

    return callTool(admitted, name, input, context);
  }).pipe(
    Effect.provide(Layer.mergeAll(doors.browser, doors.agentSandbox, doors.desktop)),
    Effect.map(({ content, isError, watched }) =>
      Result.succeed({
        content,
        isError,
        ...(watched === undefined
          ? undefined
          : { _meta: { [WORKSPACE_MCP_WATCHED_META]: watched } }),
      }),
    ),
    Effect.withErrorReporting({ defectsOnly: true }),
    Effect.catchCause((cause) =>
      Effect.as(
        Effect.logWarning(`${PRODUCT_NAME} MCP tool ${name} failed: ${causeKind(cause)}`),
        Result.succeed(DOOR_FAILED_RESULT),
      ),
    ),
  );
}

function listWorkspaceTools(
  admitted: AdmittedConversation,
): Effect.Effect<RpcAnswer, never, WorkspaceMcpServices> {
  return standingOf(admitted, LISTED_GATES).pipe(
    Effect.map((standing) => {
      const tools = offeredTools(standing).map((tool) => ({
        name: tool.name,
        ...listedTool(tool, standing),
        _meta: loadsFirst(tool, standing) ? ALWAYS_LOADED_META : TOOL_META,
      }));

      return Result.succeed({ tools });
    }),
    Effect.withErrorReporting({ defectsOnly: true }),
    Effect.catchCause((cause) =>
      Effect.as(
        Effect.logWarning(`${PRODUCT_NAME} MCP tools/list failed: ${causeKind(cause)}`),
        rpcFailure(JSON_RPC_ERROR.INTERNAL_ERROR, "The tools could not be listed just now"),
      ),
    ),
  );
}

function workspaceServer(doors: WorkspaceMcpDoors): McpServer {
  return {
    name: MCP_SERVER,
    instructions: () => Effect.succeedNone,
    listTools: listWorkspaceTools,
    callTool: (admitted, params) => callWorkspaceTool(doors, admitted, params),
  };
}

const ANY_OBJECT_SCHEMA = { type: "object" } as const;

function listedIntegrationTool(tool: McpToolSchema) {
  return {
    name: tool.name,
    ...(tool.title !== undefined ? { title: tool.title } : undefined),
    ...(tool.description !== undefined ? { description: tool.description } : undefined),
    inputSchema: isRecord(tool.inputSchema) ? tool.inputSchema : ANY_OBJECT_SCHEMA,
    ...(isRecord(tool.outputSchema) ? { outputSchema: tool.outputSchema } : undefined),
    ...(tool.annotations !== undefined ? { annotations: tool.annotations } : undefined),
  };
}

function refusedCall(refusal: ConnectionRefusal): WireRecord {
  return { content: [{ type: "text", text: JSON.stringify(refusal) }], isError: true };
}

function integrationServer(connection: string): McpServer {
  return {
    name: connection,
    instructions: (admitted) => connectionInstructions(admitted, connection),
    listTools: (admitted) =>
      Effect.map(listConnectionTools(admitted, connection), (tools) =>
        Result.succeed({ tools: tools.map(listedIntegrationTool) }),
      ),
    callTool: (admitted, params) => {
      const call = readEither(CallParamsSchema, DROPPING_EXCESS)(params);

      if (Result.isFailure(call)) {
        return Effect.succeed(
          rpcFailure(JSON_RPC_ERROR.INVALID_PARAMS, "Invalid tools/call params"),
        );
      }

      const input = fieldOf(params, "arguments");
      const toolUseId = fieldOf(fieldOf(params, "_meta"), CALLER_TOOL_USE_KEY);

      return Effect.map(
        callConnectionTool(
          admitted,
          connection,
          call.success.name,
          isRecord(input) ? input : {},
          isWireString(toolUseId) ? toolUseId : undefined,
        ),
        (answered) =>
          Result.succeed(
            Result.isSuccess(answered) ? answered.success : refusedCall(answered.failure),
          ),
      );
    },
  };
}

function gatewayServer(): McpServer {
  return {
    name: TOOL_GATEWAY.SERVER,
    instructions: gatewayInstructions,
    listTools: () =>
      Effect.succeed(
        Result.succeed({
          tools: GATEWAY_TOOL_LIST.map((tool) => ({ ...tool, _meta: ALWAYS_LOADED_META })),
        }),
      ),
    callTool: (admitted, params) => {
      const call = readEither(CallParamsSchema, DROPPING_EXCESS)(params);

      if (Result.isFailure(call)) {
        return Effect.succeed(
          rpcFailure(JSON_RPC_ERROR.INVALID_PARAMS, "Invalid tools/call params"),
        );
      }

      const door = connectionGatewayDoor(admitted);
      const input = fieldOf(params, "arguments") ?? {};
      const toolUseId = fieldOf(fieldOf(params, "_meta"), CALLER_TOOL_USE_KEY);

      switch (call.success.name) {
        case TOOL_GATEWAY.SEARCH:
          return Effect.map(answerSearchTools(door, input), Result.succeed);
        case TOOL_GATEWAY.CALL:
          return Effect.map(
            answerCallTool(door, input, isWireString(toolUseId) ? toolUseId : undefined),
            Result.succeed,
          );
        default:
          return Effect.succeed(
            rpcFailure(JSON_RPC_ERROR.INVALID_PARAMS, `Unknown tool: ${call.success.name}`),
          );
      }
    },
  };
}

function answerRequest(
  server: McpServer,
  admitted: AdmittedConversation,
  method: string,
  params: UnparsedWireValue,
): Effect.Effect<RpcAnswer, never, WorkspaceMcpServices> {
  switch (method) {
    case MCP_METHOD.INITIALIZE: {
      const asked = readEither(InitializeParamsSchema, DROPPING_EXCESS)(params);

      if (Result.isFailure(asked)) {
        return Effect.succeed(
          rpcFailure(JSON_RPC_ERROR.INVALID_PARAMS, "Invalid initialize params"),
        );
      }

      return Effect.map(server.instructions(admitted), (instructions) =>
        Result.succeed({
          protocolVersion: negotiatedVersion(asked.success.protocolVersion),
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: server.name, version: SERVER_VERSION },
          ...(Option.isSome(instructions) ? { instructions: instructions.value } : undefined),
        }),
      );
    }

    case MCP_METHOD.PING:
      return Effect.succeed(Result.succeed({}));
    case MCP_METHOD.TOOLS_LIST:
      return server.listTools(admitted);
    case MCP_METHOD.TOOLS_CALL:
      return server.callTool(admitted, params);
    default:
      return Effect.succeed(
        rpcFailure(JSON_RPC_ERROR.METHOD_NOT_FOUND, `Method not found: ${method}`),
      );
  }
}

function answerMessage(
  server: McpServer,
  admitted: AdmittedConversation,
  message: Message,
  raw: UnparsedWireValue,
): Effect.Effect<HttpServerResponse.HttpServerResponse, never, WorkspaceMcpServices> {
  const { id, method } = message;

  if (id === undefined || method === undefined) {
    return Effect.succeed(HttpServerResponse.empty({ status: HOSTED_HTTP_STATUS.ACCEPTED }));
  }

  return Effect.map(
    answerRequest(server, admitted, method, fieldOf(raw, "params") ?? {}),
    (answer) => rpcResponse(id, answer),
  );
}

function bearerRefused(): HttpServerResponse.HttpServerResponse {
  return HttpServerResponse.jsonUnsafe(HOSTED_REFUSAL.INVALID_TOKEN, {
    status: HOSTED_HTTP_STATUS.UNAUTHORIZED,
    headers: { "www-authenticate": `Bearer realm="${PRODUCT_NAME}"` },
  });
}

function integrationServerOf(request: Request): Option.Option<McpServer> {
  const prefix = `${WORKSPACE_INTEGRATION_MCP_PATH}/`;
  const { pathname } = new URL(request.url);

  if (!pathname.startsWith(prefix)) return Option.none();
  const connection = pathname.slice(prefix.length);

  return integrationConnectionOf(connection) === undefined && !isCustomMcpName(connection)
    ? Option.none()
    : Option.some(integrationServer(connection));
}

const mcpEndpoint = /* @__PURE__ */ Effect.fn("web/workspaceMcpEndpoint")(function* (
  serverOf: (request: Request) => Option.Option<McpServer>,
): Effect.fn.Return<
  HttpServerResponse.HttpServerResponse,
  HostedRefusal,
  HttpServerRequest.HttpServerRequest | WorkspaceMcpServices
> {
  const incoming = yield* HttpServerRequest.HttpServerRequest;

  if (incoming.method !== HTTP_METHOD.POST) {
    return HttpServerResponse.empty({
      status: HOSTED_HTTP_STATUS.METHOD_NOT_ALLOWED,
      headers: { allow: HTTP_METHOD.POST },
    });
  }

  const request = yield* Effect.orDie(HttpServerRequest.toWeb(incoming));
  const bearer = presentedBearer(request);

  if (bearer === undefined) return bearerRefused();
  const admitted = yield* hostedStoreOrUnavailable(admitRunnerBearer(bearer));

  if (Option.isNone(admitted)) return bearerRefused();
  const server = serverOf(request);

  if (Option.isNone(server)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

  if (unspokenVersion(request)) {
    return rpcResponse(
      null,
      rpcFailure(JSON_RPC_ERROR.INVALID_REQUEST, "Unsupported MCP-Protocol-Version"),
    );
  }

  const parsed = yield* Effect.result(
    Effect.flatMap(readBodyBytesEffect(MAX_BODY_BYTES), parseJsonBytes),
  );

  if (Result.isFailure(parsed)) {
    if (parsed.failure.error !== HOSTED_REFUSAL.INVALID_REQUEST.error) {
      return yield* Effect.fail(parsed.failure);
    }

    return rpcResponse(null, rpcFailure(JSON_RPC_ERROR.PARSE_ERROR, "Parse error"));
  }

  const message = readEither(MessageSchema, DROPPING_EXCESS)(parsed.success);

  if (Result.isFailure(message)) {
    return rpcResponse(null, rpcFailure(JSON_RPC_ERROR.INVALID_REQUEST, "Invalid Request"));
  }

  return yield* answerMessage(server.value, admitted.value, message.success, parsed.success);
});

export function workspaceMcpApp(doors: WorkspaceMcpDoors): WebRoutes<WorkspaceMcpServices> {
  const server = Option.some(workspaceServer(doors));
  const gateway = Option.some(gatewayServer());

  return Layer.mergeAll(
    HttpRouter.add(ANY_METHOD, WORKSPACE_MCP_PATH, hostedRefusing(mcpEndpoint(() => server))),
    HttpRouter.add(
      ANY_METHOD,
      WORKSPACE_GATEWAY_MCP_PATH,
      hostedRefusing(mcpEndpoint(() => gateway)),
    ),
    HttpRouter.add(
      ANY_METHOD,
      `${WORKSPACE_INTEGRATION_MCP_PATH}/:connection`,
      hostedRefusing(mcpEndpoint(integrationServerOf)),
    ),
    hostedNotFoundRoute,
  );
}
