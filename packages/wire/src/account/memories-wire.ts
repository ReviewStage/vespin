import { Schema as EffectSchema } from "effect";
import { countedNumber } from "../counted-number.js";
import { literalsReadingUnknown } from "../lenient-read.js";
import { memberRefSchema } from "../member-ref.js";
import { workspaceIdSchema } from "../tasks/task-wire.js";
import { trimmedText } from "../text-schema.js";
import { chosenIdSchema, wireUuidSchema } from "../wire-uuid.js";

export const MEMORY_BOUNDS = {
  MAX_CHARS: 400,
  MAX_MEMORIES: 1_000,
  MAX_PINNED: 25,
  MAX_QUERY_CHARS: 300,
} as const;

export const MEMORY_QUERY = {
  WORKSPACE_ID: "workspaceId",
  ID: "id",
  MANAGER_ID: "managerId",
  QUERY: "query",
} as const;

export const memoryIdSchema = wireUuidSchema;

export const memoryManagerIdSchema = EffectSchema.optionalKey(wireUuidSchema);

const memorySourceSchema = EffectSchema.Struct({
  agentId: EffectSchema.String,
  messageId: EffectSchema.NullOr(EffectSchema.String),
  taskId: EffectSchema.String,
  taskName: EffectSchema.String,
});

const memoryManagerSourceSchema = EffectSchema.Struct({
  agentId: EffectSchema.String,
  messageId: EffectSchema.NullOr(EffectSchema.String),
  name: EffectSchema.String,
});

export const memorySummarySchema = EffectSchema.Struct({
  id: memoryIdSchema,
  text: EffectSchema.String,
  keptBy: EffectSchema.NullOr(memberRefSchema),
  forgettable: EffectSchema.Boolean,
  createdAt: countedNumber,
  updatedAt: countedNumber,
  source: EffectSchema.NullOr(memorySourceSchema),
  managerSource: EffectSchema.optionalKey(memoryManagerSourceSchema),
  recalls30d: countedNumber,
  lastRecalledAt: EffectSchema.NullOr(countedNumber),
  pinned: EffectSchema.optionalKey(EffectSchema.Boolean),
});

export type MemorySummary = typeof memorySummarySchema.Type;

export const memoriesAnswerSchema = EffectSchema.Struct({
  memories: EffectSchema.Array(memorySummarySchema),
  txid: EffectSchema.optionalKey(EffectSchema.String),
});

export type MemoriesAnswer = typeof memoriesAnswerSchema.Type;

export const MEMORY_SAVED = {
  KEPT: "kept",
  ALREADY_KEPT: "already_kept",
  CORRECTED: "corrected",
} as const;

export const memorySaveRequestSchema = EffectSchema.Struct({
  id: EffectSchema.optionalKey(chosenIdSchema),
  workspaceId: workspaceIdSchema,
  text: trimmedText(MEMORY_BOUNDS.MAX_CHARS),
  replaces: EffectSchema.optionalKey(memoryIdSchema),
  [MEMORY_QUERY.MANAGER_ID]: memoryManagerIdSchema,
  pinned: EffectSchema.optionalKey(EffectSchema.Boolean),
}).check(EffectSchema.makeFilter(({ id, replaces }) => id === undefined || replaces === undefined));

export const memorySaveAnswerSchema = EffectSchema.Struct({
  outcome: literalsReadingUnknown(Object.values(MEMORY_SAVED), MEMORY_SAVED.KEPT),
  memory: memorySummarySchema,
});

export type MemorySaveAnswer = typeof memorySaveAnswerSchema.Type;

export const memorySearchQuerySchema = EffectSchema.optionalKey(
  EffectSchema.Trim.check(EffectSchema.isMaxLength(MEMORY_BOUNDS.MAX_QUERY_CHARS)),
);

export const memorySearchAnswerSchema = EffectSchema.Struct({
  memories: EffectSchema.Array(memorySummarySchema),
  total: countedNumber,
});
