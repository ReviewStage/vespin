import { CONNECTION_TOOL } from "@repo/features/agent-tools";
import {
  INTEGRATION_NAME,
  INTEGRATION_PROVIDER_LIST,
  INTEGRATION_REMOTE_TOOL,
  type IntegrationProvider,
  integrationConnectionOf,
  integrationRemoteCallSchema,
} from "@repo/features/integration-wire";
import { WireValueSchema } from "@repo/wire";
import { verbatimJsonSchema } from "@repo/wire/effect";
import type { Tool } from "ai";
import { Schema } from "effect";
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

export function storedServerCall(
  connection: string,
  remoteTool: string,
  input: UnparsedWireValue,
  callId: string,
): { readonly name: string; readonly input: UnparsedWireValue } | undefined {
  const remote = remoteToolIn(connection, remoteTool);

  return remote === undefined ? undefined : storedAs(remote, input, callId);
}
