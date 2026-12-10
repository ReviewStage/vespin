import { mcpToolPrefix } from "@repo/agent-runner/protocol";
import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { purgeToolResults, type ToolResultsPurged } from "@repo/database/models/tool-result-purge";
import { CONNECTION_TOOL } from "@repo/features/agent-tools";
import {
  INTEGRATION_NAME,
  INTEGRATION_PROVIDER,
  INTEGRATION_REMOTE_TOOL,
  type IntegrationProvider,
  integrationConnectionOf,
} from "@repo/features/integration-wire";
import { isRecord, isWireString, type WireRecord, type WireValue } from "@repo/wire";
import { TOOL_PART_STATE, toolPartName, toolPartType } from "@repo/wire/ui-messages";
import { Effect } from "effect";

const PURGED_ON_DISCONNECT: ReadonlySet<IntegrationProvider> = new Set([
  INTEGRATION_PROVIDER.GMAIL,
  INTEGRATION_PROVIDER.GOOGLE_CALENDAR,
  INTEGRATION_PROVIDER.GOOGLE_DRIVE,
]);

const NOTHING_PURGED: ToolResultsPurged = { parts: 0, pictures: 0, sessions: 0 };

function purgedResultWords(provider: IntegrationProvider): string {
  return `Deleted when this ${INTEGRATION_NAME[provider]} account was disconnected.`;
}

function connectionOfPart(part: WireRecord, provider: IntegrationProvider): string | undefined {
  const tool = isWireString(part.type) ? toolPartName(part.type) : undefined;
  const named = isRecord(part.input) ? part.input.connection : undefined;
  const connection = isWireString(named) ? named : undefined;

  if (tool === INTEGRATION_REMOTE_TOOL[provider]) return connection ?? provider;

  return tool === CONNECTION_TOOL.EXECUTE ? connection : undefined;
}

function purgedPartOf(provider: IntegrationProvider, connection: string) {
  const words = purgedResultWords(provider);

  return (part: WireValue): WireValue | undefined => {
    if (!isRecord(part)) return undefined;
    const field = part.state === TOOL_PART_STATE.OUTPUT_ERROR ? "errorText" : "output";

    if (part[field] === undefined || part[field] === words) return undefined;

    if (connectionOfPart(part, provider) !== connection) return undefined;
    const { resultProviderMetadata: _pictures, ...kept } = part;

    return { ...kept, [field]: words };
  };
}

export function purgeConnectionResults(
  userId: string,
  connection: string,
): Effect.Effect<ToolResultsPurged, StoreFailure, DatabaseServices> {
  const account = integrationConnectionOf(connection);

  if (account === undefined || !PURGED_ON_DISCONNECT.has(account.provider)) {
    return Effect.succeed(NOTHING_PURGED);
  }

  const { provider } = account;

  return purgeToolResults(userId, {
    partTypes: [
      toolPartType(INTEGRATION_REMOTE_TOOL[provider]),
      toolPartType(CONNECTION_TOOL.EXECUTE),
    ],
    purgedPart: purgedPartOf(provider, connection),
    sessionMarks: [mcpToolPrefix(connection)],
  });
}
