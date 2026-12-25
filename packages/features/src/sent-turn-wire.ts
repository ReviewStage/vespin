import { arrayReadingKnown, literalsReadingUnknown } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import { countedNumber } from "./service-wire.js";

export const SENT_TURN_SOURCE = {
  TRANSCRIPT: "transcript",
  REBUILT: "rebuilt",
} as const;

export type SentTurnSource = (typeof SENT_TURN_SOURCE)[keyof typeof SENT_TURN_SOURCE];

export const SENT_TURN_HARNESS = {
  CLAUDE_CODE: "claude_code",
  CODEX: "codex",
  CURSOR: "cursor",
  GEMINI: "gemini",
  GROK_BUILD: "grok_build",
  UNKNOWN: "unknown",
} as const;

export type SentTurnHarness = (typeof SENT_TURN_HARNESS)[keyof typeof SENT_TURN_HARNESS];

export const SENT_BLOCK = {
  TEXT: "text",
  IMAGE: "image",
} as const;

const sentTextBlockSchema = EffectSchema.Struct({
  type: EffectSchema.Literal(SENT_BLOCK.TEXT),
  text: EffectSchema.String,
});

const sentImageBlockSchema = EffectSchema.Struct({
  type: EffectSchema.Literal(SENT_BLOCK.IMAGE),
  mediaType: EffectSchema.String,
  byteCount: countedNumber,
  width: EffectSchema.optionalKey(countedNumber),
  height: EffectSchema.optionalKey(countedNumber),
  pictureId: EffectSchema.optionalKey(EffectSchema.String),
});

const sentBlockSchema = EffectSchema.Union([sentTextBlockSchema, sentImageBlockSchema]);

export type SentBlock = typeof sentBlockSchema.Type;

export type SentImageBlock = typeof sentImageBlockSchema.Type;

const sentTurnSchema = EffectSchema.Struct({
  source: literalsReadingUnknown(Object.values(SENT_TURN_SOURCE), SENT_TURN_SOURCE.REBUILT),
  harness: literalsReadingUnknown(Object.values(SENT_TURN_HARNESS), SENT_TURN_HARNESS.UNKNOWN),
  blocks: arrayReadingKnown(sentBlockSchema),
  instructions: EffectSchema.String,
});

export type SentTurn = typeof sentTurnSchema.Type;

export const sentTurnAnswerSchema = EffectSchema.Union([
  EffectSchema.Struct({ turn: sentTurnSchema }),
  EffectSchema.Struct({ unsent: EffectSchema.Literal(true) }),
]);

export type SentTurnAnswer = typeof sentTurnAnswerSchema.Type;
