import { mcpToolPrefix } from "@repo/agent-runner/protocol";
import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { INTEGRATION_ROW_STATUS } from "@repo/database/integration-vocabulary";
import { transactionArmingDueChecks } from "@repo/database/models/due-checks";
import {
  listToolPartHolders,
  purgeToolResults,
  type ToolPartHolder,
  type ToolResultsPurged,
} from "@repo/database/models/tool-result-purge";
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
import { Data, Effect } from "effect";
import {
  type IntegrationOwner,
  readEveryWorkspaceIntegrationConnection,
} from "./integration-store.js";

const PURGED_ON_DISCONNECT: ReadonlySet<IntegrationProvider> = new Set([
  INTEGRATION_PROVIDER.GMAIL,
  INTEGRATION_PROVIDER.GOOGLE_CALENDAR,
  INTEGRATION_PROVIDER.GOOGLE_DRIVE,
]);

const NOTHING_PURGED: ToolResultsPurged = { parts: 0, pictures: 0, sessions: 0 };

export const LAPSED_RESULTS_BACKFILL = {
  COUNT: "count",
  DELETE: "delete",
} as const;

export type LapsedResultsBackfill =
  (typeof LAPSED_RESULTS_BACKFILL)[keyof typeof LAPSED_RESULTS_BACKFILL];

interface LapsedResultsCounts {
  readonly accounts: number;
  readonly connections: number;
  readonly parts: number;
  readonly pictures: number;
  readonly sessions: number;
}

class CountedOnly extends Data.TaggedError("CountedOnly")<{
  readonly counts: LapsedResultsCounts;
}> {}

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

    if (answered === undefined || (isWireString(answered) && purged.has(answered))) {
      return undefined;
    }

    if (connectionOfPart(part, provider) !== connection) return undefined;
    const { resultProviderMetadata: _pictures, ...kept } = part;

    return { ...kept, [field]: words };
  };
}

function heldConnection(holder: ToolPartHolder): string | undefined {
  const tool = toolPartName(holder.type);
  const provider = [...PURGED_ON_DISCONNECT].find((each) => INTEGRATION_REMOTE_TOOL[each] === tool);
  const connection = holder.connection ?? provider;

  if (connection === undefined) return undefined;
  const account = integrationConnectionOf(connection);

  return account !== undefined && PURGED_ON_DISCONNECT.has(account.provider)
    ? connection
    : undefined;
}

function heldConnectionsByAccount(
  holders: readonly ToolPartHolder[],
): ReadonlyMap<string, ReadonlySet<string>> {
  const held = new Map<string, Set<string>>();

  for (const holder of holders) {
    const connection = heldConnection(holder);

    if (connection === undefined) continue;
    const connections = held.get(holder.userId) ?? new Set<string>();
    connections.add(connection);
    held.set(holder.userId, connections);
  }

  return held;
}

function countedOnly(
  purge: Effect.Effect<LapsedResultsCounts, StoreFailure, DatabaseServices>,
): Effect.Effect<LapsedResultsCounts, StoreFailure, DatabaseServices> {
  return transactionArmingDueChecks(
    Effect.flatMap(purge, (counts) => Effect.fail(new CountedOnly({ counts }))),
  ).pipe(Effect.catchTag("CountedOnly", (rolledBack) => Effect.succeed(rolledBack.counts)));
}

function purgedResults(
  userId: string,
  workspaceId: string | undefined,
  connection: string,
  on: ResultsPurgedOn,
): Effect.Effect<ToolResultsPurged, StoreFailure, DatabaseServices> {
  const account = integrationConnectionOf(connection);

  if (account === undefined || !PURGED_ON_DISCONNECT.has(account.provider)) {
    return Effect.succeed(NOTHING_PURGED);
  }

  const { provider } = account;

  return purgeToolResults(userId, {
    partTypes: purgedPartTypes(provider),
    purgedPart: purgedPartOf(provider, connection, on),
    sessionMarks: [mcpToolPrefix(connection)],
    workspaceId,
  });
}

export function purgeConnectionResults(
  owner: IntegrationOwner,
  connection: string,
  on: ResultsPurgedOn,
): Effect.Effect<ToolResultsPurged, StoreFailure, DatabaseServices> {
  return purgedResults(owner.userId, owner.organizationId, connection, on);
}

const NOTHING_BACKFILLED: LapsedResultsCounts = {
  accounts: 0,
  connections: 0,
  parts: 0,
  pictures: 0,
  sessions: 0,
};

const lapsedResultsOf = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  names: ReadonlySet<string>,
) {
  let connections = 0;
  let parts = 0;
  let pictures = 0;
  let sessions = 0;
  const standing = yield* readEveryWorkspaceIntegrationConnection(userId);

  for (const connection of names) {
    const connected = standing.some(
      (row) => row.connectionName === connection && row.status === INTEGRATION_ROW_STATUS.CONNECTED,
    );

    if (connected) continue;

    const counts = yield* purgedResults(
      userId,
      undefined,
      connection,
      RESULTS_PURGED_ON.ACCESS_ENDED,
    );

    if (counts.parts + counts.pictures + counts.sessions === 0) continue;
    connections += 1;
    parts += counts.parts;
    pictures += counts.pictures;
    sessions += counts.sessions;
  }

  return { accounts: connections === 0 ? 0 : 1, connections, parts, pictures, sessions };
});

export const backfillLapsedResults = /* @__PURE__ */ Effect.fnUntraced(function* (
  mode: LapsedResultsBackfill,
) {
  const partTypes = [...new Set([...PURGED_ON_DISCONNECT].flatMap(purgedPartTypes))];
  const held = heldConnectionsByAccount(yield* listToolPartHolders(partTypes));
  let total = NOTHING_BACKFILLED;

  for (const [userId, names] of held) {
    const purge = lapsedResultsOf(userId, names);

    const counts =
      mode === LAPSED_RESULTS_BACKFILL.COUNT ? yield* countedOnly(purge) : yield* purge;

    total = {
      accounts: total.accounts + counts.accounts,
      connections: total.connections + counts.connections,
      parts: total.parts + counts.parts,
      pictures: total.pictures + counts.pictures,
      sessions: total.sessions + counts.sessions,
    };
  }

  return total;
});
