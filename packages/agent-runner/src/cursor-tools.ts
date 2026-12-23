import type {
  SDKCustomTool,
  SDKCustomToolContent,
  SDKCustomToolResult,
  SDKJsonValue,
} from "@cursor/sdk";
import {
  type CallToolResult,
  type Client,
  ProtocolError,
  SdkError,
  SdkErrorCode,
  type Tool,
} from "@modelcontextprotocol/client";
import { Duration, Effect, Fiber, Predicate, type Redacted } from "effect";
import { openMcpClient } from "./mcp-client.js";
import { MCP_STARTUP, type McpServer } from "./mcp-servers.js";
import { MCP_SERVER, mcpToolName } from "./protocol.js";

const INTEGRATION_DESCRIPTION_CHARS = 1_024;

const CLIPPED = "…";

const LIST_TIMEOUT_SECONDS = 20;

const UNREADABLE_CODES: ReadonlySet<SdkErrorCode> = new Set([
  SdkErrorCode.InvalidResult,
  SdkErrorCode.UnsupportedResultType,
]);

type JsonRecord = Tool["inputSchema"] | NonNullable<CallToolResult["structuredContent"]>;

function sdkJson(record: JsonRecord): Record<string, SDKJsonValue> {
  // SAFETY: the record was read from a JSON body, so it holds JSON values alone.
  return record as Record<string, SDKJsonValue>;
}

function sdkAnnotations(
  annotations: NonNullable<Tool["annotations"]>,
): NonNullable<SDKCustomTool["annotations"]> {
  // SAFETY: a hint read from a JSON body is present or absent, never undefined.
  return annotations as NonNullable<SDKCustomTool["annotations"]>;
}

function resultOf(result: CallToolResult): SDKCustomToolResult {
  const content = result.content.map((block): SDKCustomToolContent => {
    if (block.type === "text") return { type: "text", text: block.text };

    if (block.type === "image") {
      return { type: "image", data: block.data, mimeType: block.mimeType };
    }

    return { type: "text", text: JSON.stringify(block) };
  });

  return {
    content,
    isError: result.isError ?? false,
    ...(Predicate.isObject(result.structuredContent)
      ? { structuredContent: sdkJson(result.structuredContent) }
      : undefined),
  };
}

function failedResult(detail: string): SDKCustomToolResult {
  return { content: [{ type: "text", text: detail }], isError: true };
}

function unreadable(cause: unknown): boolean {
  return (
    ProtocolError.isInstance(cause) ||
    (SdkError.isInstance(cause) && UNREADABLE_CODES.has(cause.code))
  );
}

async function callTool(
  client: Client,
  server: McpServer,
  name: string,
  args: Record<string, SDKJsonValue>,
): Promise<SDKCustomToolResult> {
  try {
    return resultOf(
      await client.request(
        { method: "tools/call", params: { name, arguments: args } },
        { timeout: Duration.toMillis(Duration.seconds(server.toolTimeoutSeconds)) },
      ),
    );
  } catch (cause) {
    return failedResult(
      unreadable(cause)
        ? `${name} answered no result the runner could read`
        : `${name} could not be reached`,
    );
  }
}

function clippedDescription(description: string): string {
  return description.length <= INTEGRATION_DESCRIPTION_CHARS
    ? description
    : `${description.slice(0, INTEGRATION_DESCRIPTION_CHARS)}${CLIPPED}`;
}

const listServer = Effect.fn("agent-runner/cursor/listServer")(function* (
  server: McpServer,
  bearer: Redacted.Redacted,
) {
  const client = yield* openMcpClient(server.url, bearer);
  const { tools } = yield* Effect.tryPromise((signal) => client.listTools(undefined, { signal }));

  return { client, tools, instructions: client.getInstructions() };
});

export interface CursorTools {
  readonly current: () => Record<string, SDKCustomTool>;
  readonly ready: Effect.Effect<void>;
}

export const openCursorTools = Effect.fn("agent-runner/cursor/openCursorTools")(function* (
  servers: readonly McpServer[],
  bearer: Redacted.Redacted,
) {
  const listed: Record<string, SDKCustomTool> = {};

  const toolOf = (
    server: McpServer,
    client: Client,
    instructions: string | undefined,
    tool: Tool,
  ) => {
    const own =
      server.name === MCP_SERVER || tool.description === undefined
        ? tool.description
        : clippedDescription(tool.description);

    const description = [instructions, own].filter(Predicate.isString).join("\n\n");

    const custom: SDKCustomTool = {
      ...(description === "" ? undefined : { description }),
      inputSchema: sdkJson(tool.inputSchema),
      ...(tool.annotations === undefined
        ? undefined
        : { annotations: sdkAnnotations(tool.annotations) }),
      execute: (args) => callTool(client, server, tool.name, args),
    };

    return custom;
  };

  const listing = servers.map((server) =>
    listServer(server, bearer).pipe(
      Effect.timeout(Duration.seconds(server.startupTimeoutSeconds ?? LIST_TIMEOUT_SECONDS)),
      Effect.tap(({ client, tools, instructions }) =>
        Effect.sync(() => {
          for (const tool of tools) {
            listed[mcpToolName(server.name, tool.name)] = toolOf(
              server,
              client,
              instructions,
              tool,
            );
          }
        }),
      ),
      Effect.catch(() =>
        Effect.logWarning(`agent-runner: the tools of ${server.name} could not be listed`),
      ),
      Effect.asVoid,
    ),
  );

  const fibers = yield* Effect.forEach(listing, (list) => Effect.forkScoped(list));
  const required = fibers.filter((_, at) => servers[at]?.startup === MCP_STARTUP.REQUIRED);

  return {
    current: () => ({ ...listed }),
    ready: Effect.asVoid(Fiber.awaitAll(required)),
  } satisfies CursorTools;
});
