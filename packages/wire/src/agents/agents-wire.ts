import { Schema as EffectSchema } from "effect";
import { TRIGGER_PROVIDER } from "../automations/trigger-events.js";
import { countedNumber } from "../counted-number.js";
import {
  arrayReadingKnown,
  itemKind,
  nullWhereAbsent,
  optionalReadingUnknown,
} from "../lenient-read.js";
import { memberRefSchema } from "../member-ref.js";
import { pinPositionSchema } from "../pin-position.js";
import {
  CHANGES_BOUNDS,
  changedFileSchema,
  REVIEW_STATE,
} from "../pull-requests/pull-request-wire.js";
import { readMarkSchema } from "../tasks/read-mark.js";
import { trimmedText } from "../text-schema.js";
import { wireUuidSchema } from "../wire-uuid.js";
import { permissionModeAppliesSchema } from "./agent-approval.js";
import { AGENT_BOUNDS } from "./agent-bounds.js";
import { agentCredentialSourceSchema } from "./agent-payer.js";
import { disabledServersSchema } from "./agent-servers.js";
import { agentSummarySchema } from "./agent-summary.js";
import { managerBackgroundPresetSchema } from "./manager-background.js";
import { managerFacePickSchema } from "./manager-face.js";
import { managerInstructionsSchema, managerPersonalNameSchema } from "./manager-wire.js";

export const agentRewindRequestSchema = EffectSchema.Struct({
  messageId: trimmedText(AGENT_BOUNDS.MAX_KEY_CHARS),
  restoreFiles: EffectSchema.optionalKey(EffectSchema.Boolean),
});

export const agentRenameRequestSchema = EffectSchema.Struct({
  title: EffectSchema.Trim.check(EffectSchema.isMaxLength(AGENT_BOUNDS.MAX_TITLE_CHARS)),
});

export type AgentRenameRequest = typeof agentRenameRequestSchema.Type;

export const agentInstructionsRequestSchema = EffectSchema.Struct({
  instructions: managerInstructionsSchema,
});

export const agentCredentialSourceRequestSchema = EffectSchema.Struct({
  credentialSource: agentCredentialSourceSchema,
});

export const agentPersonalNameRequestSchema = EffectSchema.Struct({
  personalName: managerPersonalNameSchema,
});

export const agentBackgroundRequestSchema = EffectSchema.Struct({
  background: EffectSchema.NullOr(managerBackgroundPresetSchema),
});

export const managerChangeRequestSchema = EffectSchema.Union([
  agentInstructionsRequestSchema,
  agentCredentialSourceRequestSchema,
  agentPersonalNameRequestSchema,
  agentBackgroundRequestSchema,
]);

export type ManagerChangeRequest = typeof managerChangeRequestSchema.Type;

export const agentFaceRequestSchema = EffectSchema.Struct({ face: managerFacePickSchema });

export type AgentFaceRequest = typeof agentFaceRequestSchema.Type;

export const agentArchiveRequestSchema = EffectSchema.Struct({
  archived: EffectSchema.Boolean,
  reason: EffectSchema.optionalKey(trimmedText(AGENT_BOUNDS.MAX_ARCHIVE_REASON_CHARS)),
}).check(EffectSchema.makeFilter(({ archived, reason }) => archived || reason === undefined));

export type AgentArchiveRequest = typeof agentArchiveRequestSchema.Type;

export const agentPinRequestSchema = EffectSchema.Struct({
  pinned: EffectSchema.Boolean,
  position: EffectSchema.optionalKey(pinPositionSchema),
}).check(
  EffectSchema.makeFilter(
    (request: { pinned: boolean; position?: string }) =>
      request.position === undefined || request.pinned,
  ),
);

export type AgentPinRequest = typeof agentPinRequestSchema.Type;

export const agentReadRequestSchema = EffectSchema.Struct({
  readMark: readMarkSchema,
  unreadFrom: EffectSchema.optionalKey(EffectSchema.NonEmptyString),
  thread: EffectSchema.optionalKey(EffectSchema.NonEmptyString),
});

export type AgentReadRequest = typeof agentReadRequestSchema.Type;

export const agentServersRequestSchema = EffectSchema.Struct({
  disabledServers: disabledServersSchema,
});

export type AgentServersRequest = typeof agentServersRequestSchema.Type;

export const AGENT_LIST_QUERY = {
  ARCHIVED: "archived",
} as const;

export const AGENT_WORKSPACE_QUERY = {
  WORKSPACE_ID: "workspaceId",
  REPOSITORY: "repository",
  WORDS: "words",
  ARCHIVED: AGENT_LIST_QUERY.ARCHIVED,
  KIND: "kind",
  STARTED_BY: "startedBy",
  TASK_STATUS: "taskStatus",
  PULL_REQUEST_REPOSITORY: "pullRequestRepository",
  PULL_REQUEST_NUMBER: "pullRequestNumber",
  OFFSET: "offset",
} as const;

export const AGENT_LIST_KIND = {
  MANAGER: "manager",
  CODER: "coder",
} as const;

export type AgentListKind = (typeof AGENT_LIST_KIND)[keyof typeof AGENT_LIST_KIND];

const agentTxidSchema = EffectSchema.String.check(EffectSchema.isPattern(/^[0-9]+$/u));

export const agentThreadRemindAnswerSchema = EffectSchema.Struct({
  thread: EffectSchema.NonEmptyString,
  remindAt: EffectSchema.NullOr(countedNumber),
  txid: EffectSchema.optionalKey(agentTxidSchema),
});

export type AgentThreadRemindAnswer = typeof agentThreadRemindAnswerSchema.Type;

export const agentThreadDoneRequestSchema = EffectSchema.Struct({ done: EffectSchema.Boolean });

export type AgentThreadDoneRequest = typeof agentThreadDoneRequestSchema.Type;

export const agentThreadDoneAnswerSchema = EffectSchema.Struct({
  thread: EffectSchema.NonEmptyString,
  doneThrough: EffectSchema.NullOr(countedNumber),
  txid: EffectSchema.optionalKey(agentTxidSchema),
});

export type AgentThreadDoneAnswer = typeof agentThreadDoneAnswerSchema.Type;

export const agentAnswerSchema = EffectSchema.Struct({
  agent: agentSummarySchema,
  txid: EffectSchema.optionalKey(agentTxidSchema),
  permissionModeApplies: optionalReadingUnknown(permissionModeAppliesSchema),
});

export const AGENT_CHAT = {
  SHOWN: "shown",
  HIDDEN: "hidden",
} as const;

export type AgentChat = (typeof AGENT_CHAT)[keyof typeof AGENT_CHAT];

const AGENT_CHAT_HOLDER_MAX_CHARS = 64;

export const agentChatHoldSchema = EffectSchema.Struct({
  chat: EffectSchema.Literals(Object.values(AGENT_CHAT)),
  holder: EffectSchema.NonEmptyString.check(EffectSchema.isMaxLength(AGENT_CHAT_HOLDER_MAX_CHARS)),
});

export type AgentChatHold = typeof agentChatHoldSchema.Type;

export const agentWarmAnswerSchema = EffectSchema.Struct({
  warm: EffectSchema.Literal(true),
});

export const agentDeleteAnswerSchema = EffectSchema.Struct({
  deleted: EffectSchema.Literal(true),
  txid: EffectSchema.optionalKey(agentTxidSchema),
});

export const agentOriginSchema = EffectSchema.Struct({
  prompt: EffectSchema.String,
  subject: EffectSchema.optionalKey(
    EffectSchema.Struct({
      number: countedNumber,
      title: EffectSchema.optionalKey(EffectSchema.String),
      url: EffectSchema.optionalKey(EffectSchema.String),
    }),
  ),
  issue: optionalReadingUnknown(
    EffectSchema.Struct({
      provider: itemKind(EffectSchema.Literals(Object.values(TRIGGER_PROVIDER))),
      title: EffectSchema.optionalKey(EffectSchema.String),
      url: EffectSchema.optionalKey(EffectSchema.String),
    }),
  ),
  body: EffectSchema.optionalKey(EffectSchema.String),
  runBy: EffectSchema.optionalKey(memberRefSchema),
});

export type AgentOrigin = typeof agentOriginSchema.Type;

export const agentRepositorySchema = EffectSchema.Struct({
  repository: EffectSchema.String,
  baseBranch: EffectSchema.NullOr(EffectSchema.String),
  headBranch: EffectSchema.NullOr(EffectSchema.String),
});

export type AgentRepository = typeof agentRepositorySchema.Type;

const agentPageSchema = EffectSchema.Struct({
  ...agentSummarySchema.fields,
  automationId: EffectSchema.NullOr(wireUuidSchema),
  origin: EffectSchema.optionalKey(agentOriginSchema),
  workspaceId: EffectSchema.String,
  repository: nullWhereAbsent(EffectSchema.NullOr(EffectSchema.String)),
  repositories: EffectSchema.optionalKey(EffectSchema.Array(EffectSchema.String)),
  repositoryBranches: EffectSchema.optionalKey(EffectSchema.Array(agentRepositorySchema)),
  instructions: EffectSchema.optionalKey(EffectSchema.String),
  branch: EffectSchema.optionalKey(EffectSchema.String),
});

export type AgentPage = typeof agentPageSchema.Type;

export const agentPageAnswerSchema = EffectSchema.Struct({ agent: agentPageSchema });

export const agentListAnswerSchema = EffectSchema.Struct({
  agents: EffectSchema.Array(agentSummarySchema),
});

export const agentListedSchema = EffectSchema.Struct({
  ...agentSummarySchema.fields,
  owns: EffectSchema.optionalKey(EffectSchema.String),
});

export type AgentListed = typeof agentListedSchema.Type;

export const agentWorkspaceListAnswerSchema = EffectSchema.Struct({
  agents: EffectSchema.Array(agentListedSchema),
  nextOffset: EffectSchema.optionalKey(EffectSchema.Int),
});

export const AGENT_MILESTONE = {
  STARTED: "started",
  FAILED: "failed",
  CONTINUED: "continued",
  PULL_REQUEST_OPENED: "pull-request-opened",
  CHECKS_FAILED: "checks-failed",
  CHECKS_RERUN: "checks-rerun",
  CHECKS_PASSED: "checks-passed",
  REVIEWED: "reviewed",
  QUEUED: "queued",
  DEQUEUED: "dequeued",
  MERGED: "merged",
  CLOSED: "closed",
} as const;

export type AgentMilestoneKind = (typeof AGENT_MILESTONE)[keyof typeof AGENT_MILESTONE];

export const agentMilestoneSchema = EffectSchema.Struct({
  kind: itemKind(EffectSchema.Literals(Object.values(AGENT_MILESTONE))),
  at: countedNumber,
  number: EffectSchema.optionalKey(countedNumber),
  failedChecks: EffectSchema.optionalKey(EffectSchema.Array(EffectSchema.String)),
  by: EffectSchema.optionalKey(EffectSchema.String),
  review: optionalReadingUnknown(EffectSchema.Literals(Object.values(REVIEW_STATE))),
});

export type AgentMilestone = typeof agentMilestoneSchema.Type;

export const listedAgentSchema = EffectSchema.Struct({
  ...agentSummarySchema.fields,
  workspaceId: agentPageSchema.fields.workspaceId,
  repository: agentPageSchema.fields.repository,
  repositories: EffectSchema.optionalKey(EffectSchema.Array(agentRepositorySchema)),
  cwd: EffectSchema.optionalKey(EffectSchema.String),
  turnStartedAt: EffectSchema.optionalKey(countedNumber),
  settledAt: EffectSchema.optionalKey(countedNumber),
  milestones: EffectSchema.optionalKey(arrayReadingKnown(agentMilestoneSchema)),
});

export type ListedAgent = typeof listedAgentSchema.Type;

export const agentTurnChangesAnswerSchema = EffectSchema.Struct({
  files: EffectSchema.Array(changedFileSchema).check(
    EffectSchema.isMaxLength(CHANGES_BOUNDS.MAX_FILES),
  ),
  truncated: EffectSchema.Boolean,
});

export type AgentTurnChangesAnswer = typeof agentTurnChangesAnswerSchema.Type;
