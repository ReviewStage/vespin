import { literalsReadingUnknown } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import { countedNumber, memberRefSchema, wireUuidSchema } from "./service-wire.js";
import { workspaceIdSchema } from "./task-wire.js";
import { trimmedText } from "./text-schema.js";

export const WORKSPACE_RULE_BOUNDS = {
  MAX_CHARS: 400,
  MAX_PINNED: 25,
} as const;

export const WORKSPACE_RULE_STATE = {
  PINNED: "pinned",
  PROPOSED: "proposed",
} as const;

export type WorkspaceRuleState = (typeof WORKSPACE_RULE_STATE)[keyof typeof WORKSPACE_RULE_STATE];

export const WORKSPACE_RULE_WRITTEN = {
  PINNED: "pinned",
  EDITED: "edited",
  REMOVED: "removed",
  ALREADY_PINNED: "already_pinned",
  ALREADY_PROPOSED: "already_proposed",
} as const;

export type WorkspaceRuleWritten =
  (typeof WORKSPACE_RULE_WRITTEN)[keyof typeof WORKSPACE_RULE_WRITTEN];

export const WORKSPACE_RULE_QUERY = {
  WORKSPACE_ID: "workspaceId",
  ID: "id",
} as const;

const workspaceRuleIdSchema = wireUuidSchema;

const workspaceRuleTextSchema = trimmedText(WORKSPACE_RULE_BOUNDS.MAX_CHARS);

const workspaceRuleSourceSchema = EffectSchema.Struct({
  agentId: EffectSchema.String,
  agentName: EffectSchema.String,
  taskId: EffectSchema.NullOr(EffectSchema.String),
  taskName: EffectSchema.NullOr(EffectSchema.String),
});

const workspaceRuleSchema = EffectSchema.Struct({
  id: workspaceRuleIdSchema,
  text: EffectSchema.String,
  state: literalsReadingUnknown(Object.values(WORKSPACE_RULE_STATE), WORKSPACE_RULE_STATE.PROPOSED),
  addedBy: EffectSchema.NullOr(memberRefSchema),
  pinnedAt: EffectSchema.NullOr(countedNumber),
  editedBy: EffectSchema.NullOr(memberRefSchema),
  editedAt: EffectSchema.NullOr(countedNumber),
  source: EffectSchema.NullOr(workspaceRuleSourceSchema),
  createdAt: countedNumber,
  updatedAt: countedNumber,
});

export type WorkspaceRule = typeof workspaceRuleSchema.Type;

export const workspaceRulesAnswerSchema = EffectSchema.Struct({
  pinned: EffectSchema.Array(workspaceRuleSchema),
  proposed: EffectSchema.Array(workspaceRuleSchema),
});

export type WorkspaceRulesAnswer = typeof workspaceRulesAnswerSchema.Type;

export const workspaceRuleWriteAnswerSchema = EffectSchema.Struct({
  outcome: literalsReadingUnknown(
    Object.values(WORKSPACE_RULE_WRITTEN),
    WORKSPACE_RULE_WRITTEN.EDITED,
  ),
  rule: workspaceRuleSchema,
  txid: EffectSchema.optionalKey(EffectSchema.String),
});

export type WorkspaceRuleWriteAnswer = typeof workspaceRuleWriteAnswerSchema.Type;

export const workspaceRuleAddRequestSchema = EffectSchema.Struct({
  workspaceId: workspaceIdSchema,
  text: workspaceRuleTextSchema,
});

export const workspaceRuleEditRequestSchema = EffectSchema.Struct({
  workspaceId: workspaceIdSchema,
  id: workspaceRuleIdSchema,
  text: workspaceRuleTextSchema,
});

export const workspaceRuleApproveRequestSchema = EffectSchema.Struct({
  workspaceId: workspaceIdSchema,
  id: workspaceRuleIdSchema,
  text: EffectSchema.optionalKey(workspaceRuleTextSchema),
});

export const workspaceRuleKeySchema = EffectSchema.Struct({
  [WORKSPACE_RULE_QUERY.WORKSPACE_ID]: workspaceIdSchema,
  [WORKSPACE_RULE_QUERY.ID]: workspaceRuleIdSchema,
});
