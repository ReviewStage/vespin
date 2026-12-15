import { optionalReadingUnknown } from "@repo/wire";
import { Schema as EffectSchema, Option } from "effect";
import { inboxReadAskSchema } from "./inbox-wire.js";
import { countedNumber } from "./service-wire.js";

export const MANAGER_CHAT_READING_BOUNDS = {
  DEFAULT_LIMIT: 20,
  MAX_LIMIT: 100,
  MAX_ID_CHARS: 64,
} as const;

const SEQ_CURSOR = /^\d{1,15}$/u;

export const managerChatReadingCursorSchema = EffectSchema.String.check(
  EffectSchema.isPattern(SEQ_CURSOR),
);

export const managerChatReadingLimitSchema = EffectSchema.Int.check(
  EffectSchema.isBetween({ minimum: 1, maximum: MANAGER_CHAT_READING_BOUNDS.MAX_LIMIT }),
);

export const managerChatReadingIdSchema = EffectSchema.String.check(
  EffectSchema.isNonEmpty(),
  EffectSchema.isMaxLength(MANAGER_CHAT_READING_BOUNDS.MAX_ID_CHARS),
);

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

export interface ManagerChatReadingAsked {
  readonly threadRoot?: string;
  readonly cursor?: string;
  readonly limit?: number;
}

export function managerChatReadingQueryOf(
  asked: ManagerChatReadingAsked,
): typeof managerChatReadingQuerySchema.Type {
  return {
    ...(asked.threadRoot === undefined ? undefined : { threadRoot: asked.threadRoot }),
    ...(asked.cursor === undefined ? undefined : { cursor: asked.cursor }),
    ...(asked.limit === undefined ? undefined : { limit: String(asked.limit) }),
  };
}

const decodeLimit = EffectSchema.decodeUnknownOption(
  EffectSchema.NumberFromString.pipe(EffectSchema.decodeTo(managerChatReadingLimitSchema)),
);

const isCursor = EffectSchema.is(managerChatReadingCursorSchema);

const isId = EffectSchema.is(managerChatReadingIdSchema);

export function managerChatReadingAskedOf(
  query: typeof managerChatReadingQuerySchema.Type,
): ManagerChatReadingAsked | undefined {
  const limit = query.limit === undefined ? undefined : decodeLimit(query.limit);

  if (limit !== undefined && Option.isNone(limit)) return undefined;

  if (query.cursor !== undefined && !isCursor(query.cursor)) return undefined;

  if (query.threadRoot !== undefined && !isId(query.threadRoot)) return undefined;

  return {
    ...(query.threadRoot === undefined ? undefined : { threadRoot: query.threadRoot }),
    ...(query.cursor === undefined ? undefined : { cursor: query.cursor }),
    ...(limit === undefined ? undefined : { limit: limit.value }),
  };
}
