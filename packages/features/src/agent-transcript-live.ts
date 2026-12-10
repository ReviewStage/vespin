import { Schema as EffectSchema, Struct } from "effect";
import { agentMessagesAnswerSchema } from "./agent-wire.js";
import { refuses } from "./contract/base.js";
import {
  LIVE_MODE,
  LIVE_PARAM,
  type LiveReadAnswer,
  liveRead,
  liveRows,
  ORDER,
} from "./live-read.js";
import { LIVE_USER_QUERY } from "./live-wire.js";
import { HOSTED_SERVICE_PATH } from "./service-paths.js";
import { countedNumber, HOSTED_API_ERROR } from "./service-wire.js";
import { transcriptWindowPartRowSchema, transcriptWindowRowSchema } from "./transcript-window.js";

export const TRANSCRIPT_HEAD = { QUERY: "head", ASKED: "asked" } as const;

export const SLACK_SENDER_ROWS = { API_VERSION: 21, SHOWN: "1" } as const;

export const transcriptHeadSchema = agentMessagesAnswerSchema
  .mapFields(Struct.omit(["messages", "cursor", "earlier"]))
  .mapFields(Struct.assign({ wakeIn: EffectSchema.optionalKey(countedNumber) }));

export type TranscriptHead = typeof transcriptHeadSchema.Type;

export const AGENT_TRANSCRIPT_READ = liveRead({
  name: "agentTranscript",
  path: HOSTED_SERVICE_PATH.LIVE_AGENT_TRANSCRIPT,
  params: {
    id: LIVE_PARAM.TEXT,
    call: LIVE_PARAM.OPTIONAL_TEXT,
    [TRANSCRIPT_HEAD.QUERY]: LIVE_PARAM.OPTIONAL_TEXT,
    [LIVE_USER_QUERY]: LIVE_PARAM.USER,
    ownerId: LIVE_PARAM.SERVED,
    conversationId: LIVE_PARAM.SERVED,
    parentConversationId: LIVE_PARAM.SERVED,
    agentId: LIVE_PARAM.SERVED,
    slackSender: LIVE_PARAM.SERVED,
  },
  query: {
    [TRANSCRIPT_HEAD.QUERY]: EffectSchema.optionalKey(EffectSchema.Literal(TRANSCRIPT_HEAD.ASKED)),
  },
  mode: LIVE_MODE.CURSOR,
  parts: {
    messages: liveRows({
      row: EffectSchema.Struct({ rows: countedNumber, seq: countedNumber }),
      key: "seq",
      order: [["seq", ORDER.ASC]],
      optional: true,
    }),
    turns: liveRows({
      row: EffectSchema.Struct({
        status: EffectSchema.String,
        rows: countedNumber,
        stopped: countedNumber,
        changedAt: countedNumber,
      }),
      key: "status",
      order: [["status", ORDER.ASC]],
    }),
    conversation: liveRows({
      row: EffectSchema.Struct({
        id: EffectSchema.String,
        title: EffectSchema.NullOr(EffectSchema.String),
        revision: countedNumber,
      }),
      key: "id",
      order: [["id", ORDER.ASC]],
    }),
    agent: liveRows({
      row: EffectSchema.Struct({
        id: EffectSchema.String,
        title: EffectSchema.NullOr(EffectSchema.String),
      }),
      key: "id",
      order: [["id", ORDER.ASC]],
    }),
    workers: liveRows({
      row: EffectSchema.Struct({
        id: EffectSchema.String,
        title: EffectSchema.NullOr(EffectSchema.String),
        callId: EffectSchema.NullOr(EffectSchema.String),
      }),
      key: "id",
      order: [["id", ORDER.ASC]],
    }),
    window: liveRows({
      row: transcriptWindowRowSchema,
      key: "id",
      order: [["seq", ORDER.DESC]],
    }),
    windowParts: liveRows({
      row: transcriptWindowPartRowSchema,
      key: "messageId",
      order: [
        ["messageId", ORDER.ASC],
        ["index", ORDER.ASC],
      ],
    }),
    queueRevision: liveRows({
      row: EffectSchema.Struct({ revision: countedNumber }),
      key: "revision",
      order: [["revision", ORDER.ASC]],
      optional: true,
    }),
    launch: liveRows({
      row: EffectSchema.Struct({
        id: EffectSchema.String,
        step: EffectSchema.NullOr(EffectSchema.String),
        claimed: EffectSchema.Boolean,
        settled: EffectSchema.Boolean,
      }),
      key: "id",
      order: [["id", ORDER.ASC]],
      optional: true,
    }),
    boot: liveRows({
      row: EffectSchema.Struct({
        attempt: countedNumber,
        phase: EffectSchema.String,
        failure: EffectSchema.NullOr(EffectSchema.String),
        step: EffectSchema.optionalKey(EffectSchema.NullOr(EffectSchema.String)),
      }),
      key: "attempt",
      order: [["attempt", ORDER.ASC]],
      optional: true,
    }),
    calls: liveRows({
      row: EffectSchema.Struct({ id: EffectSchema.String }),
      key: "id",
      order: [["id", ORDER.ASC]],
      optional: true,
    }),
    reactions: liveRows({
      row: EffectSchema.Struct({
        lineId: EffectSchema.String,
        reactorAgentId: EffectSchema.String,
        kind: EffectSchema.String,
      }),
      key: "lineId",
      order: [
        ["lineId", ORDER.ASC],
        ["reactorAgentId", ORDER.ASC],
        ["kind", ORDER.ASC],
      ],
      optional: true,
    }),
  },
  olderParts: [
    "turns",
    "conversation",
    "agent",
    "workers",
    "queueRevision",
    "launch",
    "boot",
    "calls",
    "reactions",
  ],
  beside: { head: EffectSchema.optionalKey(transcriptHeadSchema) },
  refuses: refuses(HOSTED_API_ERROR.NOT_FOUND),
});

export type AgentTranscriptLiveAnswer = LiveReadAnswer<typeof AGENT_TRANSCRIPT_READ>;

export type AgentTranscriptLiveRows = typeof AGENT_TRANSCRIPT_READ.rows.Type;
