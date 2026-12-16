import { literalsReadingUnknown, WireValueSchema } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import { countedNumber, wireUuidSchema } from "./service-wire.js";
import { trimmedText } from "./text-schema.js";

export const AGENT_PERMISSION_MODE = {
  FULL_ACCESS: "full_access",
  ASK: "ask",
  AUTO: "auto",
} as const;

export type AgentPermissionMode =
  (typeof AGENT_PERMISSION_MODE)[keyof typeof AGENT_PERMISSION_MODE];

export const agentPermissionModeSchema = EffectSchema.Literals(
  Object.values(AGENT_PERMISSION_MODE),
);

export const agentPermissionModeReadSchema = literalsReadingUnknown(
  Object.values(AGENT_PERMISSION_MODE),
  AGENT_PERMISSION_MODE.ASK,
);

export const PERMISSION_MODE_APPLIES = {
  NEXT_TURN: "next_turn",
} as const;

export const permissionModeAppliesSchema = EffectSchema.Literals(
  Object.values(PERMISSION_MODE_APPLIES),
);

export const agentPermissionModeRequestSchema = EffectSchema.Struct({
  permissionMode: agentPermissionModeSchema,
});

export type AgentPermissionModeRequest = typeof agentPermissionModeRequestSchema.Type;

export const APPROVAL_STATUS = {
  PENDING: "pending",
  ALLOWED: "allowed",
  ALLOWED_FOR_AGENT: "allowed_for_agent",
  ALLOWED_FOR_TOOL: "allowed_for_tool",
  DENIED: "denied",
  EXPIRED: "expired",
} as const;

export type ApprovalStatus = (typeof APPROVAL_STATUS)[keyof typeof APPROVAL_STATUS];

const approvalStatusSchema = literalsReadingUnknown(
  Object.values(APPROVAL_STATUS),
  APPROVAL_STATUS.EXPIRED,
);

export const APPROVAL_SETTLED_BY = {
  MEMBER: "member",
  MESSAGE: "message",
  STOP: "stop",
  ENDED: "ended",
} as const;

export type ApprovalSettledBy = (typeof APPROVAL_SETTLED_BY)[keyof typeof APPROVAL_SETTLED_BY];

export const APPROVAL_ANSWER = {
  ALLOW: "allow",
  ALLOW_FOR_AGENT: "allow_for_agent",
  ALLOW_FOR_TOOL: "allow_for_tool",
  DENY: "deny",
} as const;

export type ApprovalAnswer = (typeof APPROVAL_ANSWER)[keyof typeof APPROVAL_ANSWER];

const approvalAnswerSchema = EffectSchema.Literals(Object.values(APPROVAL_ANSWER));

export const APPROVAL_STATUS_OF_ANSWER = {
  [APPROVAL_ANSWER.ALLOW]: APPROVAL_STATUS.ALLOWED,
  [APPROVAL_ANSWER.ALLOW_FOR_AGENT]: APPROVAL_STATUS.ALLOWED_FOR_AGENT,
  [APPROVAL_ANSWER.ALLOW_FOR_TOOL]: APPROVAL_STATUS.ALLOWED_FOR_TOOL,
  [APPROVAL_ANSWER.DENY]: APPROVAL_STATUS.DENIED,
} as const satisfies Record<ApprovalAnswer, ApprovalStatus>;

export const CONNECTION_CHOICE = {
  ALLOW_ONCE: "ALLOW_ONCE",
  ALLOW_OWNER_ALWAYS: "ALLOW_OWNER_ALWAYS",
  ALLOW_TOOL_ALWAYS: "ALLOW_TOOL_ALWAYS",
  DENY_ONCE: "DENY_ONCE",
} as const;

export const TOOL_ALWAYS_SERVED = {
  API_VERSION: 30,
} as const;

export const APPROVAL_BOUNDS = {
  MAX_TEXT_CHARS: 2_000,
  MAX_INPUT_BYTES: 64_000,
  MAX_MESSAGE_CHARS: 4_000,
} as const;

export const approvalAnswerRequestSchema = EffectSchema.Struct({
  answer: approvalAnswerSchema,
  message: EffectSchema.optionalKey(trimmedText(APPROVAL_BOUNDS.MAX_MESSAGE_CHARS)),
}).check(
  EffectSchema.makeFilter(
    ({ answer, message }) => message === undefined || answer === APPROVAL_ANSWER.DENY,
  ),
);

export type ApprovalAnswerRequest = typeof approvalAnswerRequestSchema.Type;

export const agentPendingApprovalSchema = EffectSchema.Struct({
  id: wireUuidSchema,
  toolUseId: EffectSchema.String,
  subagentId: EffectSchema.optionalKey(EffectSchema.String),
  toolName: EffectSchema.String,
  title: EffectSchema.String,
  description: EffectSchema.optionalKey(EffectSchema.String),
  input: EffectSchema.Record(EffectSchema.String, WireValueSchema),
  askedAt: countedNumber,
  commandPrefix: EffectSchema.optionalKey(EffectSchema.Array(EffectSchema.String)),
  connection: EffectSchema.optionalKey(EffectSchema.String),
  choices: EffectSchema.optionalKey(EffectSchema.Array(EffectSchema.String)),
});

export type AgentPendingApproval = typeof agentPendingApprovalSchema.Type;

export const approvalAnswerAnswerSchema = EffectSchema.Struct({
  approval: EffectSchema.Struct({ id: wireUuidSchema, status: approvalStatusSchema }),
});

export type ApprovalAnswerAnswer = typeof approvalAnswerAnswerSchema.Type;

export const approvalSettledDataSchema = EffectSchema.Struct({
  approvalStatus: EffectSchema.optionalKey(approvalStatusSchema),
});
