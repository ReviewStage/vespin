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
import type { IntegrationOwner } from "./integration-store.js";

const PURGED_ON_DISCONNECT: ReadonlySet<IntegrationProvider> = new Set([
  INTEGRATION_PROVIDER.GMAIL,
  INTEGRATION_PROVIDER.GOOGLE_CALENDAR,
  INTEGRATION_PROVIDER.GOOGLE_DRIVE,
]);

const NOTHING_PURGED: ToolResultsPurged = { parts: 0, pictures: 0, sessions: 0 };

function purgedPartTypes(provider: IntegrationProvider): readonly string[] {
  return [toolPartType(INTEGRATION_REMOTE_TOOL[provider]), toolPartType(CONNECTION_TOOL.EXECUTE)];
}

export const RESULTS_PURGED_ON = {
  DISCONNECT: "disconnect",
  ACCESS_ENDED: "access-ended",
} as const;

type ResultsPurgedOn = (typeof RESULTS_PURGED_ON)[keyof typeof RESULTS_PURGED_ON];

const PURGED_RESULT_WORDS: Readonly<Record<ResultsPurgedOn, (name: string) => string>> = {
  [RESULTS_PURGED_ON.DISCONNECT]: (name) => `Deleted when this ${name} account was disconnected.`,
  [RESULTS_PURGED_ON.ACCESS_ENDED]: (name) => `Deleted when access to this ${name} account ended.`,
};

function purgedResultWords(provider: IntegrationProvider): ReadonlySet<string> {
  return new Set(
    Object.values(PURGED_RESULT_WORDS).map((words) => words(INTEGRATION_NAME[provider])),
  );
}

function connectionOfPart(part: WireRecord, provider: IntegrationProvider): string | undefined {
  const tool = isWireString(part.type) ? toolPartName(part.type) : undefined;
  const named = isRecord(part.input) ? part.input.connection : undefined;
  const connection = isWireString(named) ? named : undefined;

  if (tool === INTEGRATION_REMOTE_TOOL[provider]) return connection ?? provider;

  return tool === CONNECTION_TOOL.EXECUTE ? connection : undefined;
}

function purgedPartOf(provider: IntegrationProvider, connection: string, on: ResultsPurgedOn) {
  const purged = purgedResultWords(provider);
  const words = PURGED_RESULT_WORDS[on](INTEGRATION_NAME[provider]);

  return (part: WireValue): WireValue | undefined => {
    if (!isRecord(part)) return undefined;
    const field = part.state === TOOL_PART_STATE.OUTPUT_ERROR ? "errorText" : "output";
    const answered = part[field];

    const cleared = isWireString(answered) && purged.has(answered);

    if (answered === undefined || (cleared && part.canonical === undefined)) return undefined;

    if (connectionOfPart(part, provider) !== connection) return undefined;
    const { resultProviderMetadata: _pictures, canonical: _canonical, ...kept } = part;

    return { ...kept, [field]: cleared ? answered : words };
  };
}

export function purgeConnectionResults(
  owner: IntegrationOwner,
  connection: string,
  on: ResultsPurgedOn,
): Effect.Effect<ToolResultsPurged, StoreFailure, DatabaseServices> {
  const account = integrationConnectionOf(connection);

  if (account === undefined || !PURGED_ON_DISCONNECT.has(account.provider)) {
    return Effect.succeed(NOTHING_PURGED);
  }

  const { provider } = account;

  return purgeToolResults(owner.userId, {
    partTypes: purgedPartTypes(provider),
    purgedPart: purgedPartOf(provider, connection, on),
    sessionMarks: [mcpToolPrefix(connection)],
    workspaceId: owner.organizationId,
  });
}
