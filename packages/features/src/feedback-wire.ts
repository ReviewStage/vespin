/**
 * feedback-wire.ts -- a note an agent acting for a member sends the founders through the hosted API, the member MCP server's `send_feedback` and `vespin feedback`.
 *
 * The note goes where the desktop's Send feedback goes (`feedback/delivery.ts`),
 * carried by the service and signed as the member's, marked as sent by an
 * agent. It is words alone: no screenshots, no kind, no experiment.
 */

import { Schema as EffectSchema } from "effect";
import { FEEDBACK_LIMITS } from "./feedback/submission.js";
import { trimmedText } from "./text-schema.js";

/** What an agent sends: its words, bounded as the composer bounds a note. */
export const agentFeedbackRequestSchema = EffectSchema.Struct({
  feedback: trimmedText(FEEDBACK_LIMITS.MESSAGE_MAX_LENGTH),
});

/** A note the founders' inbox took. */
export const agentFeedbackAnswerSchema = EffectSchema.Struct({
  delivered: EffectSchema.Literal(true),
});
