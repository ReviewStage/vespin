import { Schema as EffectSchema } from "effect";
import { countedNumber } from "../counted-number.js";
import { inboxReadAskSchema } from "../inbox/inbox-wire.js";
import { optionalReadingUnknown } from "../lenient-read.js";

export const managerChatReadingQuerySchema = EffectSchema.Struct({
  threadRoot: EffectSchema.optionalKey(EffectSchema.String),
  cursor: EffectSchema.optionalKey(EffectSchema.String),
  limit: EffectSchema.optionalKey(EffectSchema.String),
});

const managerChatReadingAskSchema = EffectSchema.Struct({
  threadId: EffectSchema.String,
  open: EffectSchema.Boolean,
  askId: EffectSchema.optionalKey(EffectSchema.String),
  waitsOnYou: EffectSchema.optionalKey(EffectSchema.Boolean),
  waitsOn: EffectSchema.optionalKey(EffectSchema.String),
  ask: optionalReadingUnknown(inboxReadAskSchema),
  answer: EffectSchema.optionalKey(EffectSchema.String),
  answeredBy: EffectSchema.optionalKey(EffectSchema.String),
});

const managerChatReadingMessageSchema = EffectSchema.Struct({
  id: EffectSchema.String,
  fromManager: EffectSchema.Boolean,
  from: EffectSchema.String,
  fromUserId: EffectSchema.optionalKey(EffectSchema.String),
  text: EffectSchema.String,
  at: EffectSchema.String,
  editedAt: EffectSchema.optionalKey(EffectSchema.String),
  threadRoot: EffectSchema.optionalKey(EffectSchema.String),
  replyCount: EffectSchema.optionalKey(countedNumber),
  latestReplyAt: EffectSchema.optionalKey(EffectSchema.String),
  files: EffectSchema.optionalKey(countedNumber),
  answer: EffectSchema.optionalKey(EffectSchema.String),
  ask: EffectSchema.optionalKey(managerChatReadingAskSchema),
});

export type ManagerChatReadingMessage = typeof managerChatReadingMessageSchema.Type;

export const managerChatReadingAnswerSchema = EffectSchema.Struct({
  agentId: EffectSchema.String,
  root: EffectSchema.optionalKey(managerChatReadingMessageSchema),
  messages: EffectSchema.Array(managerChatReadingMessageSchema),
  nextCursor: EffectSchema.optionalKey(EffectSchema.String),
});

export type ManagerChatReadingAnswer = typeof managerChatReadingAnswerSchema.Type;
