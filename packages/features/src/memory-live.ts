import { Schema } from "effect";
import { refuses } from "./contract/base.js";
import {
  LIVE_MODE,
  LIVE_PARAM,
  type LiveReadAnswer,
  type LiveRowOf,
  liveRead,
  liveRows,
  ORDER,
  orderedLiveRows,
} from "./live-read.js";
import { LIVE_READ, LIVE_USER_QUERY } from "./live-wire.js";
import { MEMORY_QUERY, type MemorySummary, memoryIdSchema } from "./memory-wire.js";
import { HOSTED_SERVICE_PATH } from "./service-paths.js";
import { countedNumber, HOSTED_API_ERROR } from "./service-wire.js";

export const WORKSPACE_MEMORIES_READ = liveRead({
  name: LIVE_READ.MEMORIES,
  path: HOSTED_SERVICE_PATH.LIVE_WORKSPACE_MEMORIES,
  params: {
    [LIVE_USER_QUERY]: LIVE_PARAM.USER,
    workspaceId: LIVE_PARAM.TEXT,
    [MEMORY_QUERY.MANAGER_ID]: LIVE_PARAM.OPTIONAL_ID,
    recalledSince: LIVE_PARAM.SERVED,
  },
  mode: LIVE_MODE.SNAPSHOT,
  parts: {
    memories: liveRows({
      row: Schema.Struct({
        id: memoryIdSchema,
        text: Schema.String,
        keeperId: Schema.NullOr(Schema.String),
        keeperName: Schema.NullOr(Schema.String),
        forgettable: Schema.Boolean,
        createdAt: countedNumber,
        updatedAt: countedNumber,
        sourceAgentId: Schema.NullOr(Schema.String),
        sourceMessageId: Schema.NullOr(Schema.String),
        sourceTaskId: Schema.NullOr(Schema.String),
        sourceTaskName: Schema.NullOr(Schema.String),
        sourceManagerName: Schema.optionalKey(Schema.NullOr(Schema.String)),
        recalls30d: countedNumber,
        lastRecalledAt: Schema.NullOr(countedNumber),
        pinned: Schema.optionalKey(Schema.Boolean),
      }),
      key: "id",
      order: [
        ["updatedAt", ORDER.DESC],
        ["createdAt", ORDER.DESC],
        ["id", ORDER.ASC],
      ],
    }),
  },
  refuses: refuses(HOSTED_API_ERROR.NOT_FOUND),
});

export type WorkspaceMemoriesLiveAnswer = LiveReadAnswer<typeof WORKSPACE_MEMORIES_READ>;

export type MemoryLiveRow = LiveRowOf<typeof WORKSPACE_MEMORIES_READ.parts.memories>;

function keeperOf(row: MemoryLiveRow): MemorySummary["keptBy"] {
  return row.keeperId === null || row.keeperName === null
    ? null
    : { userId: row.keeperId, name: row.keeperName };
}

function sourcesOf(row: MemoryLiveRow): Pick<MemorySummary, "source" | "managerSource"> {
  const { sourceAgentId: agentId, sourceMessageId: messageId } = row;

  if (agentId === null) return { source: null };

  if (row.sourceTaskId !== null && row.sourceTaskName !== null) {
    return {
      source: { agentId, messageId, taskId: row.sourceTaskId, taskName: row.sourceTaskName },
    };
  }

  const name = row.sourceManagerName ?? null;

  return name === null
    ? { source: null }
    : { source: null, managerSource: { agentId, messageId, name } };
}

export function memoriesOfLiveRows(rows: readonly MemoryLiveRow[]): readonly MemorySummary[] {
  return orderedLiveRows(WORKSPACE_MEMORIES_READ.parts.memories, rows).map((row) => ({
    id: row.id,
    text: row.text,
    keptBy: keeperOf(row),
    forgettable: row.forgettable,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    ...sourcesOf(row),
    recalls30d: row.recalls30d,
    lastRecalledAt: row.lastRecalledAt,
    pinned: row.pinned === true,
  }));
}
