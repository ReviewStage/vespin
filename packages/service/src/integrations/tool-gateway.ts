import {
  EXCESS_KEYS,
  isRecord,
  isWireString,
  type WireRecord,
  type WireValue,
  WireValueSchema,
} from "@repo/wire";
import { describeWire, emitJsonSchema, readEither, verbatimJsonSchema } from "@repo/wire/effect";
import { Effect, Option, Predicate, Result, Schema } from "effect";
import MiniSearch from "minisearch";
import type { AdmittedConversation } from "../agents/sessions/admitted-conversation.js";
import type { UnparsedWireValue } from "../core.js";
import type { HostedEnvironment } from "../environment.js";
import {
  type ConnectionDoorServices,
  type ConnectionRefusal,
  callConnectionTool,
  connectionInstructions,
  listConnectionTools,
  nativeAgentConnections,
} from "./connection-door.js";
import type { McpToolSchema } from "./mcp-tools.js";

export const TOOL_GATEWAY = {
  SERVER: "connections",
  SEARCH: "search_tools",
  CALL: "call_tool",
} as const;

const TOOL_SEARCH_BOUNDS = {
  DEFAULT_LIMIT: 5,
  MAX_LIMIT: 20,
  QUERY_MAX_CHARS: 500,
} as const;

const SEARCH_FIELD = {
  NAME: "name",
  SERVER: "server",
  TITLE: "title",
  DESCRIPTION: "description",
  ARGUMENTS: "arguments",
} as const;

const SEARCH_BOOST = {
  [SEARCH_FIELD.NAME]: 3,
  [SEARCH_FIELD.SERVER]: 2,
  [SEARCH_FIELD.TITLE]: 2,
  [SEARCH_FIELD.DESCRIPTION]: 1,
  [SEARCH_FIELD.ARGUMENTS]: 1,
} as const;

const FUZZY_DISTANCE = 0.2;

const WORD_SEPARATOR = /[\s\p{P}\p{S}]+/u;

const CAMEL_BOUNDARY = /([a-z0-9])([A-Z])/g;

const ANY_OBJECT_SCHEMA: WireRecord = { type: "object" };

export interface GatewayServer {
  readonly name: string;
  readonly tools: readonly McpToolSchema[];
}

export type GatewayMatch = {
  readonly server: string;
  readonly name: string;
  readonly title?: string;
  readonly description?: string;
  readonly inputSchema: WireValue;
};

export interface ToolGatewayDoor<R = never> {
  readonly servers: Effect.Effect<readonly string[], never, R>;
  readonly tools: (server: string) => Effect.Effect<readonly McpToolSchema[], never, R>;
  readonly call: (
    server: string,
    tool: string,
    input: WireRecord,
    toolUseId: string | undefined,
  ) => Effect.Effect<Result.Result<WireRecord, ConnectionRefusal>, never, R>;
}

const SearchInputSchema = Schema.Struct({
  query: describeWire(
    Schema.String.check(
      Schema.isMinLength(1),
      Schema.isMaxLength(TOOL_SEARCH_BOUNDS.QUERY_MAX_CHARS),
    ),
    "What you want to do, keywords, or a tool's exact name.",
  ),
  server: Schema.optionalKey(
    describeWire(Schema.String, "Search only this connection's tools, such as github or vercel."),
  ),
  limit: Schema.optionalKey(
    describeWire(
      Schema.Int.check(
        Schema.isGreaterThanOrEqualTo(1),
        Schema.isLessThanOrEqualTo(TOOL_SEARCH_BOUNDS.MAX_LIMIT),
      ),
      "How many matches to answer, 5 by default.",
    ),
  ),
});

const CallInputSchema = Schema.Struct({
  server: describeWire(
    Schema.String.check(Schema.isMinLength(1)),
    "The connection, as search_tools named it.",
  ),
  tool: describeWire(
    Schema.String.check(Schema.isMinLength(1)),
    "The tool's name, as search_tools named it.",
  ),
  arguments: Schema.optionalKey(
    verbatimJsonSchema(WireValueSchema, {
      type: "object",
      additionalProperties: true,
      description: "The tool's input, matching the input schema search_tools answered.",
    }),
  ),
});

const DROPPING_EXCESS = { excess: EXCESS_KEYS.DROP } as const;

export type SearchToolsInput = typeof SearchInputSchema.Type;

const readSearchToolsInput = readEither(SearchInputSchema, DROPPING_EXCESS);

const readCallToolInput = readEither(CallInputSchema, DROPPING_EXCESS);

function words(text: string): string[] {
  return text
    .replace(CAMEL_BOUNDARY, "$1 $2")
    .split(WORD_SEPARATOR)
    .filter((word) => word.length > 0);
}

function argumentText(inputSchema: WireValue | undefined): string {
  if (!isRecord(inputSchema)) return "";
  const properties = inputSchema.properties;

  if (!isRecord(properties)) return "";

  return Object.entries(properties)
    .flatMap(([name, property]) => {
      const described = isRecord(property) ? property.description : undefined;

      return isWireString(described) ? [name, described] : [name];
    })
    .join(" ");
}

interface Entry {
  readonly server: string;
  readonly tool: McpToolSchema;
}

function entriesOf(servers: readonly GatewayServer[]): readonly Entry[] {
  return servers.flatMap((server) => server.tools.map((tool) => ({ server: server.name, tool })));
}

function indexOf(entries: readonly Entry[]): MiniSearch {
  const index = new MiniSearch({
    fields: Object.values(SEARCH_FIELD),
    tokenize: words,
    searchOptions: {
      boost: SEARCH_BOOST,
      prefix: true,
      fuzzy: FUZZY_DISTANCE,
      combineWith: "OR",
    },
  });

  index.addAll(
    entries.map(({ server, tool }, id) => ({
      id,
      [SEARCH_FIELD.NAME]: tool.name,
      [SEARCH_FIELD.SERVER]: server,
      [SEARCH_FIELD.TITLE]: tool.title ?? "",
      [SEARCH_FIELD.DESCRIPTION]: tool.description ?? "",
      [SEARCH_FIELD.ARGUMENTS]: argumentText(tool.inputSchema),
    })),
  );

  return index;
}

function namedExactly(entry: Entry, query: string): boolean {
  const asked = query.trim().toLowerCase();
  const name = entry.tool.name.toLowerCase();

  return asked === name || asked === `${entry.server.toLowerCase()}/${name}`;
}

function matchOf({ server, tool }: Entry): GatewayMatch {
  return {
    server,
    name: tool.name,
    ...(tool.title !== undefined ? { title: tool.title } : undefined),
    ...(tool.description !== undefined ? { description: tool.description } : undefined),
    inputSchema: isRecord(tool.inputSchema) ? tool.inputSchema : ANY_OBJECT_SCHEMA,
  };
}

export function searchGatewayTools(
  servers: readonly GatewayServer[],
  input: SearchToolsInput,
): readonly GatewayMatch[] {
  const within =
    input.server === undefined ? servers : servers.filter(({ name }) => name === input.server);

  const entries = entriesOf(within);
  const limit = input.limit ?? TOOL_SEARCH_BOUNDS.DEFAULT_LIMIT;
  const exact = entries.filter((entry) => namedExactly(entry, input.query));

  const ranked = indexOf(entries)
    .search(input.query)
    .flatMap((hit) => {
      const entry = Predicate.isNumber(hit.id) ? entries[hit.id] : undefined;

      return entry === undefined || exact.includes(entry) ? [] : [entry];
    });

  return [...exact, ...ranked].slice(0, limit).map(matchOf);
}

const SEARCH_TOOLS_DESCRIPTION = [
  "Find tools of the member's connected apps (the servers this server's instructions name) by what you want to do, and get each match's server, name, and full input schema, ready for call_tool.",
  "query is natural language, keywords, or a tool's exact name; server narrows to one connection; limit caps the matches (5 by default).",
  "Search again with other words when nothing fits.",
].join(" ");

const CALL_TOOL_DESCRIPTION = [
  "Call one tool of a connected app that search_tools found, by its server and name, with arguments matching its input schema.",
  "It runs as the member's own account on that app, with the same checks and confirmations as calling the app directly.",
].join(" ");

export const SEARCH_TOOLS_TOOL = {
  name: TOOL_GATEWAY.SEARCH,
  description: SEARCH_TOOLS_DESCRIPTION,
  inputSchema: SearchInputSchema,
} as const;

export const CALL_TOOL_TOOL = {
  name: TOOL_GATEWAY.CALL,
  description: CALL_TOOL_DESCRIPTION,
  inputSchema: CallInputSchema,
} as const;

export const GATEWAY_TOOL_LIST = [
  {
    name: SEARCH_TOOLS_TOOL.name,
    description: SEARCH_TOOLS_TOOL.description,
    inputSchema: emitJsonSchema(SEARCH_TOOLS_TOOL.inputSchema),
    annotations: { readOnlyHint: true },
  },
  {
    name: CALL_TOOL_TOOL.name,
    description: CALL_TOOL_TOOL.description,
    inputSchema: emitJsonSchema(CALL_TOOL_TOOL.inputSchema),
  },
];

function textResult(value: WireValue, isError = false): WireRecord {
  return {
    content: [{ type: "text", text: JSON.stringify(value) }],
    ...(isError ? { isError: true } : undefined),
  };
}

function refusedResult(error: string): WireRecord {
  return textResult({ status: "rejected", error }, true);
}

function unknownServer(server: string, servers: readonly string[]): WireRecord {
  return refusedResult(
    `No connection named "${server}" is available to this agent. Connections: ${servers.join(", ") || "none"}.`,
  );
}

export function answerSearchTools<R>(
  door: ToolGatewayDoor<R>,
  params: UnparsedWireValue,
): Effect.Effect<WireRecord, never, R> {
  return Effect.gen(function* () {
    const input = readSearchToolsInput(params);

    if (Result.isFailure(input)) {
      return refusedResult(
        `search_tools takes a query of 1 to ${TOOL_SEARCH_BOUNDS.QUERY_MAX_CHARS} characters, and optionally a server and a limit of 1 to ${TOOL_SEARCH_BOUNDS.MAX_LIMIT}.`,
      );
    }

    const names = yield* door.servers;
    const { server } = input.success;

    if (server !== undefined && !names.includes(server)) return unknownServer(server, names);
    const searched = server === undefined ? names : [server];

    const servers = yield* Effect.forEach(
      searched,
      (name) => Effect.map(door.tools(name), (tools): GatewayServer => ({ name, tools })),
      { concurrency: "unbounded" },
    );

    const tools = searchGatewayTools(servers, input.success);

    return textResult(
      tools.length === 0
        ? {
            tools: [],
            servers: [...names],
            hint: "No tool matched; search again with other words.",
          }
        : { tools: [...tools] },
    );
  });
}

export function answerCallTool<R>(
  door: ToolGatewayDoor<R>,
  params: UnparsedWireValue,
  toolUseId: string | undefined,
): Effect.Effect<WireRecord, never, R> {
  return Effect.gen(function* () {
    const input = readCallToolInput(params);

    if (Result.isFailure(input)) {
      return refusedResult("call_tool takes a server, a tool, and the tool's arguments.");
    }

    const { server, tool } = input.success;
    const names = yield* door.servers;

    if (!names.includes(server)) return unknownServer(server, names);
    const given = input.success.arguments ?? {};

    if (!isRecord(given)) {
      return refusedResult("call_tool's arguments are an object matching the tool's input schema.");
    }

    const answered = yield* door.call(server, tool, given, toolUseId);

    return Result.isSuccess(answered)
      ? answered.success
      : textResult({ ...answered.failure }, true);
  });
}

export type ConnectionGatewayServices = ConnectionDoorServices | HostedEnvironment;

export function connectionGatewayDoor(
  admitted: AdmittedConversation,
): ToolGatewayDoor<ConnectionGatewayServices> {
  return {
    servers: nativeAgentConnections(admitted),
    tools: (server) => listConnectionTools(admitted, server),
    call: (server, tool, input, toolUseId) =>
      callConnectionTool(admitted, server, tool, input, toolUseId),
  };
}

const GATEWAY_INSTRUCTIONS_HEAD = [
  "The member's connected apps are behind this server, and their tools are not listed up front.",
  "Before you say an app cannot do something, call search_tools with what you want to do, then call_tool with the server and tool it answers.",
  "Connected apps:",
].join(" ");

export function gatewayInstructions(
  admitted: AdmittedConversation,
): Effect.Effect<Option.Option<string>, never, ConnectionDoorServices> {
  return Effect.gen(function* () {
    const servers = yield* nativeAgentConnections(admitted);

    if (servers.length === 0) return Option.none();

    const lines = yield* Effect.forEach(
      servers,
      (server) =>
        Effect.map(connectionInstructions(admitted, server), (said) =>
          Option.match(said, {
            onNone: () => `- ${server}`,
            onSome: (words) => `- ${server}: ${words}`,
          }),
        ),
      { concurrency: "unbounded" },
    );

    return Option.some([GATEWAY_INSTRUCTIONS_HEAD, ...lines].join("\n"));
  });
}
