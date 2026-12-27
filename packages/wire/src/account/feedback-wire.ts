import { Schema as EffectSchema } from "effect";
import { trimmedText } from "../text-schema.js";

export const FEEDBACK_MESSAGE_MAX_CHARS = 8_000;

export const agentFeedbackRequestSchema = EffectSchema.Struct({
  feedback: trimmedText(FEEDBACK_MESSAGE_MAX_CHARS),
});

export const agentFeedbackAnswerSchema = EffectSchema.Struct({
  delivered: EffectSchema.Literal(true),
});
