import { Schema as EffectSchema } from "effect";
import { trimmedText } from "../text-schema.js";
import { invitedEmailSchema } from "../workspace-invitations/workspace-invitations-wire.js";

export const FEEDBACK_MESSAGE_MAX_CHARS = 8_000;

const EMAIL_WITH_DOMAIN = /^[^\s@]+@[^\s@]+\.([^\s@.]+)$/u;

const UNROUTED_TOP_LEVEL_DOMAINS: ReadonlySet<string> = new Set([
  "arpa",
  "example",
  "home",
  "internal",
  "invalid",
  "lan",
  "local",
  "localdomain",
  "localhost",
  "test",
]);

export function isReplyableEmail(email: string): boolean {
  const topLevelDomain = EMAIL_WITH_DOMAIN.exec(email)?.[1];

  return (
    topLevelDomain !== undefined && !UNROUTED_TOP_LEVEL_DOMAINS.has(topLevelDomain.toLowerCase())
  );
}

export const feedbackReplyToSchema = invitedEmailSchema.check(
  EffectSchema.makeFilter(isReplyableEmail),
);

export const agentFeedbackRequestSchema = EffectSchema.Struct({
  feedback: trimmedText(FEEDBACK_MESSAGE_MAX_CHARS),
  replyTo: EffectSchema.optionalKey(feedbackReplyToSchema),
});

export const agentFeedbackAnswerSchema = EffectSchema.Struct({
  delivered: EffectSchema.Literal(true),
});
