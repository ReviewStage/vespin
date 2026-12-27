import { Schema as EffectSchema } from "effect";
import { AGENT_BOUNDS } from "../agents/agent-bounds.js";
import { countedNumber } from "../counted-number.js";
import { inboxAnswersSchema } from "../inbox/inbox-wire.js";
import { trimmedText } from "../text-schema.js";

export const MANAGER_CHAT_AUTHOR = {
  PERSON: "person",
  AGENT: "agent",
} as const;

export type ManagerChatAuthor = (typeof MANAGER_CHAT_AUTHOR)[keyof typeof MANAGER_CHAT_AUTHOR];

const MAX_REACTION_KIND_LENGTH = 100;

export const managerChatReactionKindSchema = EffectSchema.NonEmptyString.check(
  EffectSchema.isMaxLength(MAX_REACTION_KIND_LENGTH),
);

export const managerChatReactRequestSchema = EffectSchema.Struct({
  kind: managerChatReactionKindSchema,
  reacted: EffectSchema.Boolean,
});

export type ManagerChatReactRequest = typeof managerChatReactRequestSchema.Type;

export const managerChatReactAnswerSchema = EffectSchema.Struct({
  changed: EffectSchema.Boolean,
});

export const managerChatPinRequestSchema = EffectSchema.Struct({
  pinned: EffectSchema.Boolean,
});

export type ManagerChatPinRequest = typeof managerChatPinRequestSchema.Type;

export const managerChatPinAnswerSchema = EffectSchema.Struct({
  changed: EffectSchema.Boolean,
  txid: EffectSchema.optionalKey(EffectSchema.String),
});

export const managerChatSuggestRequestSchema = EffectSchema.Struct({});

export const managerChatSuggestAnswerSchema = EffectSchema.Struct({
  started: EffectSchema.Boolean,
});

export const managerChatEditRequestSchema = EffectSchema.Struct({
  text: EffectSchema.Trim.check(EffectSchema.isMaxLength(AGENT_BOUNDS.MAX_MESSAGE_CHARS)),
  clientKey: trimmedText(AGENT_BOUNDS.MAX_KEY_CHARS),
  answers: EffectSchema.optionalKey(inboxAnswersSchema),
}).check(EffectSchema.makeFilter(({ text, answers }) => text !== "" || answers !== undefined));

export type ManagerChatEditRequest = typeof managerChatEditRequestSchema.Type;

export const managerChatEditAnswerSchema = EffectSchema.Struct({
  changed: EffectSchema.Boolean,
});

const managerChatVersionSchema = EffectSchema.Struct({
  text: EffectSchema.String,
  writtenAt: countedNumber,
});

export const managerChatVersionsAnswerSchema = EffectSchema.Struct({
  versions: EffectSchema.Array(managerChatVersionSchema),
});

export const managerChatThreadDeleteRequestSchema = EffectSchema.Struct({
  clientKey: trimmedText(AGENT_BOUNDS.MAX_KEY_CHARS),
});

export type ManagerChatThreadDeleteRequest = typeof managerChatThreadDeleteRequestSchema.Type;

export const managerChatThreadDeleteAnswerSchema = EffectSchema.Struct({
  deleted: EffectSchema.Boolean,
});
