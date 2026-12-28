import { Schema as EffectSchema } from "effect";
import { AGENT_BOUNDS } from "../agents/agent-bounds.js";
import { agentFailureSchema } from "../agents/agent-failure.js";
import { agentPayerSchema } from "../agents/agent-payer.js";
import { agentStatusSchema } from "../agents/agent-status.js";
import { DEVICE_LAUNCH_STEP, DEVICE_LAUNCH_UNSTARTED } from "../agents/device.js";
import { managerFaceSchema } from "../agents/manager-face.js";
import { countedNumber } from "../counted-number.js";
import { verbatimJsonSchema } from "../effect/json-schema.js";
import { WireValueSchema } from "../json.js";
import { arrayReadingKnown, itemKind, optionalReadingUnknown } from "../lenient-read.js";
import { trimmedText } from "../text-schema.js";
import { TURN_ORIGIN } from "../turn.js";
import { MESSAGE_ROLE } from "../ui-message-metadata.js";
import { wireUuidSchema } from "../wire-uuid.js";
import { writeViaSchema } from "../write-via.js";
import { agentBootSchema } from "./agent-boot.js";
import { agentQueueSchema } from "./queue-wire.js";
import { TurnFilesSummarySchema } from "./turn-files-wire.js";

export const agentCallIdSchema = trimmedText(AGENT_BOUNDS.MAX_CALL_ID_CHARS);

export const storedObjectSchema = verbatimJsonSchema(WireValueSchema, {
  type: "object",
  additionalProperties: true,
});

export const TURN_ENDING = {
  STOPPED: "stopped",
  FAILED: "failed",
  ABANDONED: "abandoned",
} as const;

export type TurnEnding = (typeof TURN_ENDING)[keyof typeof TURN_ENDING];

const turnTokensSchema = EffectSchema.Struct({
  inputTokens: countedNumber,
  outputTokens: countedNumber,
  cachedInputTokens: countedNumber,
  cacheWriteTokens: EffectSchema.optionalKey(countedNumber),
});

export type TurnTokens = typeof turnTokensSchema.Type;

const recordedChoice = EffectSchema.String.check(
  EffectSchema.isMaxLength(AGENT_BOUNDS.MAX_CHOICE_CHARS),
);

export const turnRecordFields = {
  model: EffectSchema.optionalKey(recordedChoice),
  effort: EffectSchema.optionalKey(recordedChoice),
  tokens: EffectSchema.optionalKey(turnTokensSchema),
  ending: optionalReadingUnknown(EffectSchema.Literals(Object.values(TURN_ENDING))),
  fastRefused: EffectSchema.optionalKey(EffectSchema.Boolean),
  changedFiles: EffectSchema.optionalKey(TurnFilesSummarySchema),
};

export const AGENT_SENDER = {
  MEMBER: "member",
  FORMER: "former",
  APP: "app",
  AUTOMATION: "automation",
  GITHUB: "github",
  SLACK: "slack",
} as const;

const agentSenderSchema = EffectSchema.Struct({
  name: EffectSchema.String,
  userId: EffectSchema.optionalKey(EffectSchema.String),
  kind: optionalReadingUnknown(EffectSchema.Literals(Object.values(AGENT_SENDER))),
  agent: EffectSchema.optionalKey(EffectSchema.Literal(true)),
  model: EffectSchema.optionalKey(recordedChoice),
  agentId: EffectSchema.optionalKey(wireUuidSchema),
  automationId: EffectSchema.optionalKey(wireUuidSchema),
  via: EffectSchema.optionalKey(writeViaSchema),
});

export type AgentSender = typeof agentSenderSchema.Type;

export const PART_CUT_FIELD = {
  OUTPUT: "output",
  TEXT: "text",
} as const;

export type PartCutField = (typeof PART_CUT_FIELD)[keyof typeof PART_CUT_FIELD];

const partCutSchema = EffectSchema.Struct({
  index: countedNumber,
  field: itemKind(EffectSchema.Literals(Object.values(PART_CUT_FIELD))),
  bytes: countedNumber,
  head: EffectSchema.String,
  tail: EffectSchema.String,
});

export type PartCut = typeof partCutSchema.Type;

export const agentPartAnswerSchema = EffectSchema.Struct({
  part: storedObjectSchema,
});

export type AgentPartAnswer = typeof agentPartAnswerSchema.Type;

export const agentTranscriptMessageSchema = EffectSchema.Struct({
  id: EffectSchema.String,
  seq: EffectSchema.optionalKey(countedNumber),
  origin: optionalReadingUnknown(EffectSchema.Literals(Object.values(TURN_ORIGIN))),
  earlierOmitted: EffectSchema.optionalKey(EffectSchema.Boolean),
  role: itemKind(EffectSchema.Literals(Object.values(MESSAGE_ROLE))),
  parts: EffectSchema.Array(storedObjectSchema),
  cutParts: EffectSchema.optionalKey(arrayReadingKnown(partCutSchema)),
  metadata: EffectSchema.optionalKey(storedObjectSchema),
  sentBy: EffectSchema.optionalKey(agentSenderSchema),
  clientId: EffectSchema.optionalKey(
    EffectSchema.String.check(EffectSchema.isMaxLength(AGENT_BOUNDS.MAX_LINE_ID_CHARS)),
  ),
  sentAt: EffectSchema.optionalKey(countedNumber),
  arrivedIn: EffectSchema.optionalKey(
    EffectSchema.Struct({ journalId: EffectSchema.String, afterStep: countedNumber }),
  ),
  filesRestorable: EffectSchema.optionalKey(EffectSchema.Literal(true)),
  startedAt: EffectSchema.optionalKey(countedNumber),
  finishedAt: EffectSchema.optionalKey(countedNumber),
  ...turnRecordFields,
});

export type AgentTranscriptMessage = typeof agentTranscriptMessageSchema.Type;

const CURSOR_PATTERN = /^\d+:\d+$/u;

export const agentCursorSchema = EffectSchema.String.check(EffectSchema.isPattern(CURSOR_PATTERN));

const agentUsageShareSchema = EffectSchema.Struct({
  ...turnTokensSchema.fields,
  model: EffectSchema.optionalKey(EffectSchema.String),
  payer: optionalReadingUnknown(agentPayerSchema),
  costUsd: EffectSchema.optionalKey(countedNumber),
});

const agentUsageSchema = EffectSchema.Struct({
  inputTokens: countedNumber,
  outputTokens: countedNumber,
  cachedInputTokens: EffectSchema.optionalKey(countedNumber),
  costUsd: EffectSchema.optionalKey(countedNumber),
  costPartial: EffectSchema.optionalKey(EffectSchema.Boolean),
  payer: optionalReadingUnknown(agentPayerSchema),
  shares: EffectSchema.optionalKey(arrayReadingKnown(agentUsageShareSchema)),
});

export type AgentUsage = typeof agentUsageSchema.Type;

const agentSwitchReachSchema = EffectSchema.Struct({
  paidProviders: arrayReadingKnown(EffectSchema.String),
  macProviders: EffectSchema.optionalKey(arrayReadingKnown(EffectSchema.String)),
});

export type AgentSwitchReach = typeof agentSwitchReachSchema.Type;

const agentContextSchema = EffectSchema.Struct({
  windowTokens: countedNumber,
  compactionThresholdTokens: countedNumber,
  inputTokens: countedNumber,
  outputTokens: countedNumber,
  cachedInputTokens: EffectSchema.optionalKey(countedNumber),
  cacheWriteTokens: EffectSchema.optionalKey(countedNumber),
  estimated: EffectSchema.Struct({
    systemPromptTokens: countedNumber,
    toolDefinitionTokens: countedNumber,
    briefTokens: EffectSchema.optionalKey(countedNumber),
  }),
  measuredAt: countedNumber,
  compactedAt: EffectSchema.optionalKey(countedNumber),
});

export type AgentContext = typeof agentContextSchema.Type;

const agentDelegationStartSchema = EffectSchema.Struct({
  callId: agentCallIdSchema,
  startedAt: countedNumber,
});

export type AgentDelegationStart = typeof agentDelegationStartSchema.Type;

const agentSubagentStandingSchema = EffectSchema.Struct({
  callId: agentCallIdSchema,
  status: agentStatusSchema,
  model: EffectSchema.String,
  effort: EffectSchema.String,
  startedAt: countedNumber,
});

export type AgentSubagentStanding = typeof agentSubagentStandingSchema.Type;

const agentSubagentTitleSchema = EffectSchema.Struct({
  callId: agentCallIdSchema,
  title: EffectSchema.String,
});

export type AgentSubagentTitle = typeof agentSubagentTitleSchema.Type;

const agentMessageReactionSchema = EffectSchema.Struct({
  messageId: EffectSchema.String,
  kind: EffectSchema.String,
  emoji: EffectSchema.String,
  agentId: EffectSchema.String,
  name: EffectSchema.String,
  model: EffectSchema.optionalKey(EffectSchema.String),
  face: EffectSchema.optionalKey(managerFaceSchema),
});

export type AgentMessageReaction = typeof agentMessageReactionSchema.Type;

const agentStandingCallSchema = EffectSchema.Struct({
  callId: EffectSchema.String,
  callerId: EffectSchema.String,
  startedAt: countedNumber,
});

export type AgentStandingCall = typeof agentStandingCallSchema.Type;

export const AGENT_LAUNCH = {
  WAITING: "waiting",
  ...DEVICE_LAUNCH_STEP,
} as const;

export type AgentLaunch = (typeof AGENT_LAUNCH)[keyof typeof AGENT_LAUNCH];

const hostAsleepSchema = EffectSchema.Struct({
  host: EffectSchema.optionalKey(EffectSchema.String),
});

export type HostAsleep = typeof hostAsleepSchema.Type;

export const agentMessagesAnswerSchema = EffectSchema.Struct({
  messages: arrayReadingKnown(agentTranscriptMessageSchema),
  cursor: agentCursorSchema,
  queue: EffectSchema.optionalKey(agentQueueSchema),
  boot: EffectSchema.optionalKey(agentBootSchema),
  earlier: EffectSchema.optionalKey(EffectSchema.String),
  status: agentStatusSchema,
  runStartedAt: EffectSchema.optionalKey(countedNumber),
  launch: optionalReadingUnknown(EffectSchema.Literals(Object.values(AGENT_LAUNCH))),
  launchUnstarted: optionalReadingUnknown(
    EffectSchema.Literals(Object.values(DEVICE_LAUNCH_UNSTARTED)),
  ),
  delegations: EffectSchema.optionalKey(EffectSchema.Array(agentDelegationStartSchema)),
  subagentTitles: EffectSchema.optionalKey(EffectSchema.Array(agentSubagentTitleSchema)),
  subagents: EffectSchema.optionalKey(EffectSchema.Array(agentSubagentStandingSchema)),
  calls: EffectSchema.optionalKey(EffectSchema.Array(agentStandingCallSchema)),
  reactions: EffectSchema.optionalKey(EffectSchema.Array(agentMessageReactionSchema)),
  title: EffectSchema.NullOr(EffectSchema.String),
  failureReason: EffectSchema.optionalKey(agentFailureSchema),
  hostLost: EffectSchema.optionalKey(EffectSchema.Struct({ host: EffectSchema.String })),
  hostAsleep: EffectSchema.optionalKey(hostAsleepSchema),
  usage: EffectSchema.optionalKey(agentUsageSchema),
  payer: optionalReadingUnknown(agentPayerSchema),
  payerSubscriptionId: EffectSchema.optionalKey(EffectSchema.String),
  context: EffectSchema.optionalKey(agentContextSchema),
  rewound: EffectSchema.optionalKey(countedNumber),
  switchReach: EffectSchema.optionalKey(agentSwitchReachSchema),
});

export type AgentMessagesAnswer = typeof agentMessagesAnswerSchema.Type;

export const agentBeforeSchema = EffectSchema.String.check(EffectSchema.isPattern(/^\d+$/u));

export const agentNewestAnswerSchema = EffectSchema.Struct({
  ...agentMessagesAnswerSchema.fields,
  before: EffectSchema.optionalKey(agentBeforeSchema),
});

export type AgentNewestAnswer = typeof agentNewestAnswerSchema.Type;

export const agentOlderAnswerSchema = EffectSchema.Struct({
  messages: arrayReadingKnown(agentTranscriptMessageSchema),
  before: EffectSchema.optionalKey(agentBeforeSchema),
});

export type AgentOlderAnswer = typeof agentOlderAnswerSchema.Type;

export const transcriptNowAnswerSchema = EffectSchema.Struct({
  ...agentMessagesAnswerSchema.fields,
  holds: EffectSchema.Boolean,
  wakeIn: EffectSchema.optionalKey(countedNumber),
});

export type TranscriptNowAnswer = typeof transcriptNowAnswerSchema.Type;
