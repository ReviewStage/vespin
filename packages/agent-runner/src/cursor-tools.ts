import type {
  SDKCustomTool,
  SDKCustomToolContent,
  SDKCustomToolResult,
  SDKJsonValue,
} from "@cursor/sdk";
import {
  Duration,
  Effect,
  Fiber,
  Option,
  Predicate,
  Queue,
  type Redacted,
  Schema,
  Stream,
} from "effect";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import { MCP_STARTUP, type McpServer } from "./mcp-servers.js";
import { MCP_SERVER, mcpToolName } from "./protocol.js";

const PROTOCOL_VERSION = "2025-06-18";

const INTEGRATION_DESCRIPTION_CHARS = 1_024;

const CLIPPED = "…";

const LIST_TIMEOUT_SECONDS = 20;

const LIST_PAGES = 20;

const METHOD = {
  INITIALIZE: "initialize",
  TOOLS_LIST: "tools/list",
  TOOLS_CALL: "tools/call",
} as const;

const JsonRecordSchema = Schema.Record(Schema.String, Schema.Json);

function sdkJson(record: typeof JsonRecordSchema.Type): Record<string, SDKJsonValue> {
  // SAFETY: the record was decoded from a JSON body, so it holds JSON values alone; the SDK's type differs only in being mutable.
  return record as Record<string, SDKJsonValue>;
}

const InitializeAnswerSchema = Schema.Struct({
  result: Schema.Struct({ instructions: Schema.optionalKey(Schema.String) }),
});

const ToolSchema = Schema.Struct({
  name: Schema.String,
  description: Schema.optionalKey(Schema.String),
  inputSchema: Schema.optionalKey(JsonRecordSchema),
  annotations: Schema.optionalKey(
    Schema.Struct({
      title: Schema.optionalKey(Schema.String),
      readOnlyHint: Schema.optionalKey(Schema.Boolean),
      destructiveHint: Schema.optionalKey(Schema.Boolean),
      idempotentHint: Schema.optionalKey(Schema.Boolean),
      openWorldHint: Schema.optionalKey(Schema.Boolean),
    }),
  ),
});

type Tool = typeof ToolSchema.Type;

const ToolsAnswerSchema = Schema.Struct({
  result: Schema.Struct({
    tools: Schema.Array(ToolSchema),
    nextCursor: Schema.optionalKey(Schema.NullOr(Schema.String)),
  }),
});

const CallAnswerSchema = Schema.Struct({
  result: Schema.Struct({
    content: Schema.Array(JsonRecordSchema),
    isError: Schema.optionalKey(Schema.Boolean),
    structuredContent: Schema.optionalKey(JsonRecordSchema),
  }),
});

const decodeInitialize = Schema.decodeUnknownOption(InitializeAnswerSchema);
const decodeTools = Schema.decodeUnknownOption(ToolsAnswerSchema);
const decodeCall = Schema.decodeUnknownOption(CallAnswerSchema);

const post = Effect.fn("agent-runner/cursor/mcpPost")(function* (
  server: McpServer,
  bearer: Redacted.Redacted,
  method: string,
  params: Readonly<Record<string, SDKJsonValue>>,
) {
  const client = yield* HttpClient.HttpClient;

  const request = HttpClientRequest.post(server.url).pipe(
    HttpClientRequest.bearerToken(bearer),
    HttpClientRequest.setHeader("accept", "application/json, text/event-stream"),
    HttpClientRequest.setHeader("mcp-protocol-version", PROTOCOL_VERSION),
    HttpClientRequest.bodyText(
      JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      "application/json",
    ),
  );

  const response = yield* client.execute(request);

  if (response.status < 200 || response.status >= 300) {
    return yield* Effect.fail(`The service answered ${response.status}`);
  }

  return yield* response.json;
});

function resultOf(answer: typeof CallAnswerSchema.Type): SDKCustomToolResult {
  const content = answer.result.content.map((block): SDKCustomToolContent => {
    if (block.type === "text" && Predicate.isString(block.text)) {
      return { type: "text", text: block.text };
    }

    if (block.type === "image" && Predicate.isString(block.data)) {
      return {
        type: "image",
        data: block.data,
        ...(Predicate.isString(block.mimeType) ? { mimeType: block.mimeType } : undefined),
      };
    }

    return { type: "text", text: JSON.stringify(block) };
  });

  return {
    content,
    isError: answer.result.isError ?? false,
    ...(answer.result.structuredContent === undefined
      ? undefined
      : { structuredContent: sdkJson(answer.result.structuredContent) }),
  };
}

function failedResult(detail: string): SDKCustomToolResult {
  return { content: [{ type: "text", text: detail }], isError: true };
}

const callTool = Effect.fn("agent-runner/cursor/callTool")(function* (
  server: McpServer,
  bearer: Redacted.Redacted,
  name: string,
  args: Readonly<Record<string, SDKJsonValue>>,
) {
  return yield* post(server, bearer, METHOD.TOOLS_CALL, { name, arguments: args }).pipe(
    Effect.timeout(Duration.seconds(server.toolTimeoutSeconds)),
    Effect.map((body) => {
      const answer = decodeCall(body);

      return Option.isSome(answer)
        ? resultOf(answer.value)
        : failedResult(`${name} answered no result the runner could read`);
    }),
    Effect.catch(() => Effect.succeed(failedResult(`${name} could not be reached`))),
  );
});

function clippedDescription(description: string): string {
  return description.length <= INTEGRATION_DESCRIPTION_CHARS
    ? description
    : `${description.slice(0, INTEGRATION_DESCRIPTION_CHARS)}${CLIPPED}`;
}

interface PendingCall {
  readonly server: McpServer;
  readonly name: string;
  readonly args: Readonly<Record<string, SDKJsonValue>>;
  readonly answer: (result: SDKCustomToolResult) => void;
}

const listServer = Effect.fn("agent-runner/cursor/listServer")(function* (
  server: McpServer,
  bearer: Redacted.Redacted,
) {
  const initialized = yield* post(server, bearer, METHOD.INITIALIZE, {
    protocolVersion: PROTOCOL_VERSION,
    capabilities: {},
    clientInfo: { name: "vespin-agent-runner", version: "1.0.0" },
  });

  const instructions = Option.getOrUndefined(decodeInitialize(initialized))?.result.instructions;
  const tools: Tool[] = [];
  let cursor: string | undefined;

  for (let pages = 0; pages < LIST_PAGES; pages += 1) {
    const listed = decodeTools(
      yield* post(server, bearer, METHOD.TOOLS_LIST, cursor === undefined ? {} : { cursor }),
    );

    if (Option.isNone(listed)) return yield* Effect.fail("tools/list answered no tools");
    tools.push(...listed.value.result.tools);
    cursor = listed.value.result.nextCursor ?? undefined;

    if (cursor === undefined) break;
  }

  return { tools, instructions };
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
  const inbox = yield* Queue.unbounded<PendingCall>();

  yield* Stream.fromQueue(inbox).pipe(
    Stream.mapEffect(
      (call) =>
        callTool(call.server, bearer, call.name, call.args).pipe(
          Effect.tap((result) => Effect.sync(() => call.answer(result))),
        ),
      { concurrency: "unbounded" },
    ),
    Stream.runDrain,
    Effect.forkScoped,
  );

  const toolOf = (server: McpServer, instructions: string | undefined, tool: Tool) => {
    const own =
      server.name === MCP_SERVER || tool.description === undefined
        ? tool.description
        : clippedDescription(tool.description);

    const description = [instructions, own].filter(Predicate.isString).join("\n\n");

    const custom: SDKCustomTool = {
      ...(description === "" ? undefined : { description }),
      ...(tool.inputSchema === undefined ? undefined : { inputSchema: sdkJson(tool.inputSchema) }),
      ...(tool.annotations === undefined ? undefined : { annotations: { ...tool.annotations } }),
      execute: (args) =>
        new Promise((answer) => {
          Queue.offerUnsafe(inbox, { server, name: tool.name, args, answer });
        }),
    };

    return custom;
  };

  const listing = servers.map((server) =>
    listServer(server, bearer).pipe(
      Effect.timeout(Duration.seconds(server.startupTimeoutSeconds ?? LIST_TIMEOUT_SECONDS)),
      Effect.tap(({ tools, instructions }) =>
        Effect.sync(() => {
          for (const tool of tools) {
            listed[mcpToolName(server.name, tool.name)] = toolOf(server, instructions, tool);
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
