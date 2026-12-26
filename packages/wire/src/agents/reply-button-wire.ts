import { Schema as EffectSchema } from "effect";
import { readingUnknownAs } from "../lenient-read.js";
import { hasWordsOrFiles } from "./agent-attachments.js";
import { agentStartRequestFields } from "./agent-start.js";

const REPLY_BUTTON_ACTION = {
  START: "start",
  SEND: "send",
} as const;

const startActionSchema = EffectSchema.Struct({
  kind: EffectSchema.Literal(REPLY_BUTTON_ACTION.START),
  prompt: EffectSchema.String,
  title: EffectSchema.optionalKey(EffectSchema.String),
  branch: EffectSchema.optionalKey(EffectSchema.String),
  model: EffectSchema.optionalKey(EffectSchema.String),
  effort: EffectSchema.optionalKey(EffectSchema.String),
});

const sendActionSchema = EffectSchema.Struct({
  kind: EffectSchema.Literal(REPLY_BUTTON_ACTION.SEND),
  agentId: EffectSchema.String,
  text: EffectSchema.String,
});

const replyButtonActionSchema = EffectSchema.Union([startActionSchema, sendActionSchema]);

export type ReplyButtonAction = typeof replyButtonActionSchema.Type;

export const replyButtonSentSchema = EffectSchema.Struct({
  words: agentStartRequestFields.note.schema,
  attachments: agentStartRequestFields.attachments,
  title: agentStartRequestFields.title,
  branch: agentStartRequestFields.branch,
  model: agentStartRequestFields.model,
  effort: agentStartRequestFields.effort,
  disabledServers: agentStartRequestFields.disabledServers,
  runsOn: agentStartRequestFields.runsOn,
  permissionMode: agentStartRequestFields.permissionMode,
}).check(EffectSchema.makeFilter(({ words, attachments }) => hasWordsOrFiles(words, attachments)));

const namedAgentSchema = EffectSchema.Struct({
  id: EffectSchema.String,
  taskId: EffectSchema.NullOr(EffectSchema.String),
  title: EffectSchema.String,
});

const replyButtonPressSchema = EffectSchema.Struct({
  at: EffectSchema.Number,
  by: EffectSchema.NullOr(EffectSchema.String),
  byReader: EffectSchema.Boolean,
  agent: EffectSchema.NullOr(namedAgentSchema),
});

export const replyButtonViewSchema = EffectSchema.Struct({
  id: EffectSchema.String,
  agentId: EffectSchema.String,
  label: EffectSchema.String,
  action: readingUnknownAs(EffectSchema.NullOr(replyButtonActionSchema), null),
  repository: EffectSchema.NullOr(EffectSchema.String),
  sendTo: EffectSchema.NullOr(namedAgentSchema),
  pressed: EffectSchema.NullOr(replyButtonPressSchema),
});
