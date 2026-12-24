import { mcpToolName } from "@repo/agent-runner/protocol";
import { CONNECTION_TOOL, TOOL_GATEWAY } from "@repo/features/agent-tools";
import {
  INTEGRATION_NAME,
  INTEGRATION_PROVIDER_LIST,
  INTEGRATION_REMOTE_TOOL,
  type IntegrationProvider,
  integrationConnectionOf,
  integrationRemoteCallSchema,
} from "@repo/features/integration-wire";
import { isRecord, isWireString, WireValueSchema } from "@repo/wire";
import { verbatimJsonSchema } from "@repo/wire/effect";
import type { Tool } from "ai";
import { Predicate, Schema } from "effect";
import { type UnparsedWireValue, wireValidatedTool } from "../core.js";

const isRemoteToolWord = Schema.is(integrationRemoteCallSchema.fields.remoteTool);

const OBJECT_INPUT = verbatimJsonSchema(WireValueSchema, {
  type: "object",
  additionalProperties: true,
});

export function connectionToolEntries(): ReadonlyArray<readonly [string, Tool]> {
  return [
    [CONNECTION_TOOL.SEARCH, wireValidatedTool("the stored connection_search tool", OBJECT_INPUT)],
    [
      CONNECTION_TOOL.EXECUTE,
      wireValidatedTool("the stored connection_execute tool", OBJECT_INPUT),
    ],
    ...INTEGRATION_PROVIDER_LIST.map(
      (provider) =>
        [
          INTEGRATION_REMOTE_TOOL[provider],
          wireValidatedTool(
            `One of ${INTEGRATION_NAME[provider]}'s own tools, run by connection_execute`,
            integrationRemoteCallSchema,
          ),
        ] as const,
    ),
  ];
}

interface RemoteTool {
  readonly provider: IntegrationProvider;
  readonly connection: string;
  readonly place: number;
  readonly remoteTool: string;
}

function remoteToolIn(connection: string, remoteTool: string): RemoteTool | undefined {
  const account = integrationConnectionOf(connection);

  if (account === undefined || !isRemoteToolWord(remoteTool)) return undefined;

  return { ...account, connection, remoteTool };
}

type StoredAsResult = { readonly name: string; readonly input: UnparsedWireValue };

function storedAs(
  remote: RemoteTool,
  input: UnparsedWireValue,
  parentCallId: string,
): StoredAsResult {
  return {
    name: INTEGRATION_REMOTE_TOOL[remote.provider],
    input: {
      remoteTool: remote.remoteTool,
      parentCallId,
      input: input ?? {},
      ...(remote.place > 1 ? { connection: remote.connection } : undefined),
    },
  };
}

function fieldOf(value: UnparsedWireValue, field: string): UnparsedWireValue {
  return isRecord(value) ? value[field] : undefined;
}

function storedGatewayCall(
  tool: string,
  input: UnparsedWireValue,
  callId: string,
): StoredAsResult | undefined {
  if (tool === TOOL_GATEWAY.SEARCH) {
    const server = fieldOf(input, "server");
    const query = fieldOf(input, "query");
    const limit = fieldOf(input, "limit");

    return {
      name: CONNECTION_TOOL.SEARCH,
      input: {
        ...(isWireString(query) ? { query } : undefined),
        ...(isWireString(server) ? { connection: server } : undefined),
        ...(Predicate.isNumber(limit) ? { limit } : undefined),
      },
    };
  }

  if (tool !== TOOL_GATEWAY.CALL) return undefined;
  const server = fieldOf(input, "server");
  const called = fieldOf(input, "tool");

  if (!isWireString(server) || !isWireString(called)) return undefined;
  const given = fieldOf(input, "arguments") ?? {};
  const remote = remoteToolIn(server, called);

  return remote === undefined
    ? { name: mcpToolName(server, called), input: given }
    : storedAs(remote, given, callId);
}

export function storedServerCall(
  connection: string,
  remoteTool: string,
  input: UnparsedWireValue,
  callId: string,
): StoredAsResult | undefined {
  if (connection === TOOL_GATEWAY.SERVER) return storedGatewayCall(remoteTool, input, callId);
  const remote = remoteToolIn(connection, remoteTool);

  return remote === undefined ? undefined : storedAs(remote, input, callId);
}
