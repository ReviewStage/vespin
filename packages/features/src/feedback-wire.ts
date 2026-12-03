import { Schema as EffectSchema } from "effect";
import { FEEDBACK_LIMITS } from "./feedback/submission.js";
import { trimmedText } from "./text-schema.js";

export const agentFeedbackRequestSchema = EffectSchema.Struct({
  feedback: trimmedText(FEEDBACK_LIMITS.MESSAGE_MAX_LENGTH),
});

export const agentFeedbackAnswerSchema = EffectSchema.Struct({
  delivered: EffectSchema.Literal(true),
});
