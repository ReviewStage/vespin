import { Schema as EffectSchema } from "effect";
import { countedNumber } from "../counted-number.js";
import { LEGACY_APP_WORD, literalsReadingLegacy } from "../legacy-app-word.js";
import { itemKind, literalsReadingUnknown, optionalReadingUnknown } from "../lenient-read.js";
import { memberRefSchema } from "../member-ref.js";
import { RUNNER_HARNESS } from "../runner-harness.js";
import { TURN_STATUS } from "../turn.js";
import { wireUuidSchema } from "../wire-uuid.js";
import { agentPendingApprovalSchema, agentPermissionModeReadSchema } from "./agent-approval.js";
import { agentFailureSchema } from "./agent-failure.js";
import { AGENT_MACHINE } from "./agent-machine.js";
import { agentCredentialSourceSchema } from "./agent-payer.js";
import { agentSandboxSchema } from "./agent-sandbox.js";
import { disabledServersSchema } from "./agent-servers.js";
import { agentStatusSchema } from "./agent-status.js";
import { managerBackgroundSchema } from "./manager-background.js";
import { managerFaceSchema } from "./manager-face.js";
import { contextWindowSchema } from "./model-choice.js";

export const AGENT_RUNTIME = {
  RETIRED: "eve",
  ...RUNNER_HARNESS,
} as const;

export type AgentRuntime = (typeof AGENT_RUNTIME)[keyof typeof AGENT_RUNTIME];

export const NATIVE_AGENT_RUNTIMES = Object.values(RUNNER_HARNESS);

export type NativeAgentRuntime = (typeof NATIVE_AGENT_RUNTIMES)[number];

export const AGENT_KIND = {
  CODER: "coder",
  MANAGER: "manager",
  PILOT: "pilot",
} as const;

export type AgentKind = (typeof AGENT_KIND)[keyof typeof AGENT_KIND];

export const MANAGER_ROLE = {
  CHIEF_OF_STAFF: "chief_of_staff",
} as const;

export type ManagerRole = (typeof MANAGER_ROLE)[keyof typeof MANAGER_ROLE];

export const AGENT_SOURCE = {
  SLACK: "slack",
} as const;

const AGENT_SOURCE_URL_CHARS = 2_048;

export const agentSourceSchema = EffectSchema.Struct({
  kind: itemKind(EffectSchema.Literals(Object.values(AGENT_SOURCE))),
  url: EffectSchema.optionalKey(
    EffectSchema.String.check(EffectSchema.isMaxLength(AGENT_SOURCE_URL_CHARS)),
  ),
});

export type AgentSource = typeof agentSourceSchema.Type;

export const FROM_MESSAGE_HOW = {
  NAMED: "named",
  ONLY: "only",
  INFERRED: "inferred",
} as const;

export const fromMessageSlackAuthorSchema = EffectSchema.Struct({
  name: EffectSchema.String,
  picture: optionalReadingUnknown(EffectSchema.String),
});

export type FromMessageSlackAuthor = typeof fromMessageSlackAuthorSchema.Type;

export const fromMessageSchema = EffectSchema.Struct({
  agentId: EffectSchema.String,
  chatId: EffectSchema.String,
  how: literalsReadingUnknown(Object.values(FROM_MESSAGE_HOW), FROM_MESSAGE_HOW.INFERRED),
  threadRoot: EffectSchema.optionalKey(EffectSchema.String),
  requesterUserId: optionalReadingUnknown(EffectSchema.String),
  slackAuthor: optionalReadingUnknown(fromMessageSlackAuthorSchema),
});

export type FromMessage = typeof fromMessageSchema.Type;

export const originRunSchema = EffectSchema.Struct({
  runId: EffectSchema.String,
  automationId: EffectSchema.String,
  name: EffectSchema.String,
  firedAt: countedNumber,
});

export type OriginRun = typeof originRunSchema.Type;

export const AGENT_BRIEF = {
  DESCRIPTION: "plan",
  PROMPT: "task",
  BLANK: "blank",
} as const;

export type AgentBrief = (typeof AGENT_BRIEF)[keyof typeof AGENT_BRIEF];

const agentTurnSchema = EffectSchema.Struct({
  id: wireUuidSchema,
  queuedAt: countedNumber,
  status: literalsReadingUnknown(Object.values(TURN_STATUS), TURN_STATUS.RUNNING),
  stopAsked: EffectSchema.optionalKey(EffectSchema.Literal(true)),
  failure: EffectSchema.optionalKey(agentFailureSchema),
  waitsUntil: EffectSchema.optionalKey(countedNumber),
  waitsOnCap: EffectSchema.optionalKey(EffectSchema.Literal(true)),
  waitsOnDevice: EffectSchema.optionalKey(EffectSchema.Literal(true)),
});

export type AgentTurn = typeof agentTurnSchema.Type;

export const AGENT_ARCHIVER = {
  MEMBER: "member",
  APP: "app",
  AGENT: "agent",
} as const;

export type AgentArchiver = (typeof AGENT_ARCHIVER)[keyof typeof AGENT_ARCHIVER];

export const agentArchiverSchema = literalsReadingLegacy(
  Object.values(AGENT_ARCHIVER),
  LEGACY_APP_WORD,
  AGENT_ARCHIVER.APP,
);

const agentArchivedBySchema = EffectSchema.Struct({
  by: itemKind(agentArchiverSchema),
  member: EffectSchema.optionalKey(memberRefSchema),
  agent: EffectSchema.optionalKey(
    EffectSchema.Struct({ id: wireUuidSchema, name: EffectSchema.String }),
  ),
  reason: EffectSchema.optionalKey(EffectSchema.String),
  withTask: EffectSchema.optionalKey(EffectSchema.Boolean),
});

export type AgentArchivedBy = typeof agentArchivedBySchema.Type;

export const AGENT_OWNER = {
  TASK: "task",
  RUN: "run",
} as const;

const agentOwnerSchema = EffectSchema.Union([
  EffectSchema.Struct({ kind: EffectSchema.Literal(AGENT_OWNER.TASK), taskId: wireUuidSchema }),
  EffectSchema.Struct({
    kind: EffectSchema.Literal(AGENT_OWNER.RUN),
    automationId: wireUuidSchema,
    runId: wireUuidSchema,
  }),
]);

export type AgentOwner = typeof agentOwnerSchema.Type;

export const managerNoticeSchema = EffectSchema.Struct({
  messageId: EffectSchema.String,
  to: EffectSchema.String,
  text: EffectSchema.String,
  at: countedNumber,
  needsYou: EffectSchema.Boolean,
});

export type ManagerNotice = typeof managerNoticeSchema.Type;

export const MODEL_FALLBACK_REASON = {
  MODEL_NOT_IN_PLAN: "model_not_in_plan",
} as const;

export type ModelFallbackReason =
  (typeof MODEL_FALLBACK_REASON)[keyof typeof MODEL_FALLBACK_REASON];

const modelFallbackSchema = EffectSchema.Struct({
  activeModel: EffectSchema.String,
  reason: itemKind(EffectSchema.Literals(Object.values(MODEL_FALLBACK_REASON))),
});

export type ModelFallback = typeof modelFallbackSchema.Type;

export const agentSummarySchema = EffectSchema.Struct({
  id: wireUuidSchema,
  taskId: EffectSchema.NullOr(wireUuidSchema),
  model: EffectSchema.String,
  effort: EffectSchema.String,
  modelFallback: optionalReadingUnknown(modelFallbackSchema),
  contextWindow: optionalReadingUnknown(contextWindowSchema),
  runtime: optionalReadingUnknown(EffectSchema.Literals(NATIVE_AGENT_RUNTIMES)),
  title: EffectSchema.NullOr(EffectSchema.String),
  kind: optionalReadingUnknown(EffectSchema.Literal(AGENT_KIND.MANAGER)),
  personalName: EffectSchema.optionalKey(EffectSchema.NullOr(EffectSchema.String)),
  face: EffectSchema.optionalKey(managerFaceSchema),
  background: optionalReadingUnknown(EffectSchema.NullOr(managerBackgroundSchema)),
  managerRole: optionalReadingUnknown(EffectSchema.Literals(Object.values(MANAGER_ROLE))),
  isPrivate: EffectSchema.optionalKey(EffectSchema.Boolean),
  readThrough: EffectSchema.optionalKey(countedNumber),
  markedUnread: EffectSchema.optionalKey(EffectSchema.Literal(true)),
  saidAt: EffectSchema.optionalKey(countedNumber),
  notice: optionalReadingUnknown(managerNoticeSchema),
  machine: optionalReadingUnknown(EffectSchema.Literal(AGENT_MACHINE.DEVICE)),
  sandboxVcpus: EffectSchema.optionalKey(countedNumber),
  mac: EffectSchema.optionalKey(
    EffectSchema.Struct({
      name: EffectSchema.String,
      seenAt: EffectSchema.optionalKey(countedNumber),
      deviceId: EffectSchema.optionalKey(wireUuidSchema),
    }),
  ),
  portsUnavailable: EffectSchema.optionalKey(EffectSchema.Literal(true)),
  interactiveUnavailable: EffectSchema.optionalKey(EffectSchema.Literal(true)),
  takeoverUnavailable: EffectSchema.optionalKey(EffectSchema.Literal(true)),
  createdAt: countedNumber,
  status: agentStatusSchema,
  turnId: EffectSchema.NullOr(wireUuidSchema),
  turn: EffectSchema.optionalKey(agentTurnSchema),
  runStartedAt: EffectSchema.optionalKey(countedNumber),
  stoppable: EffectSchema.optionalKey(EffectSchema.Literal(false)),
  sandboxOpen: EffectSchema.optionalKey(EffectSchema.Boolean),
  sandbox: EffectSchema.optionalKey(agentSandboxSchema),
  brief: EffectSchema.optionalKey(
    literalsReadingUnknown(Object.values(AGENT_BRIEF), AGENT_BRIEF.BLANK),
  ),
  archivedAt: EffectSchema.optionalKey(countedNumber),
  archivedBy: optionalReadingUnknown(agentArchivedBySchema),
  disabledServers: EffectSchema.optionalKey(disabledServersSchema),
  permissionMode: EffectSchema.optionalKey(agentPermissionModeReadSchema),
  pendingApprovals: EffectSchema.optionalKey(EffectSchema.Array(agentPendingApprovalSchema)),
  startedBy: EffectSchema.optionalKey(memberRefSchema),
  worksFor: EffectSchema.optionalKey(EffectSchema.Array(EffectSchema.String)),
  startedByAgentId: EffectSchema.optionalKey(wireUuidSchema),
  automationId: EffectSchema.optionalKey(wireUuidSchema),
  automationName: EffectSchema.optionalKey(EffectSchema.String),
  source: optionalReadingUnknown(agentSourceSchema),
  credentialSource: optionalReadingUnknown(agentCredentialSourceSchema),
  fromMessage: optionalReadingUnknown(fromMessageSchema),
  originRun: optionalReadingUnknown(originRunSchema),
  owner: optionalReadingUnknown(agentOwnerSchema),
  from: EffectSchema.optionalKey(
    EffectSchema.Struct({
      agentId: wireUuidSchema,
      messageId: EffectSchema.optionalKey(wireUuidSchema),
      steps: countedNumber,
      totalSteps: countedNumber,
      branch: EffectSchema.optionalKey(EffectSchema.String),
    }),
  ),
  continuedBy: EffectSchema.optionalKey(
    EffectSchema.Array(
      EffectSchema.Struct({
        agentId: wireUuidSchema,
        title: EffectSchema.NullOr(EffectSchema.String),
        forked: EffectSchema.Boolean,
        messageId: EffectSchema.optionalKey(wireUuidSchema),
      }),
    ),
  ),
  pending: EffectSchema.optionalKey(EffectSchema.Literal(true)),
});

export type AgentSummary = typeof agentSummarySchema.Type;
