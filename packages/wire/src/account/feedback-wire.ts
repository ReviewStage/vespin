import { Schema as EffectSchema } from "effect";
import { trimmedText } from "../text-schema.js";

export const FEEDBACK_MESSAGE_MAX_CHARS = 8_000;

const REPLY_TO_MAX_CHARS = 254;

const LOCAL_ATOM = "[\\p{L}\\p{N}!#$%&'*+/=?^_`{|}~-]+";

const DOMAIN_LABEL = "[\\p{L}\\p{N}](?:[\\p{L}\\p{N}-]*[\\p{L}\\p{N}])?";

const EMAIL_WITH_DOMAIN = new RegExp(
  `^${LOCAL_ATOM}(?:\\.${LOCAL_ATOM})*@(?:${DOMAIN_LABEL}\\.)+(\\p{L}[\\p{L}\\p{N}-]*[\\p{L}\\p{N}])$`,
  "u",
);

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

export const feedbackReplyToSchema = EffectSchema.Trim.check(
  EffectSchema.isMaxLength(REPLY_TO_MAX_CHARS),
  EffectSchema.makeFilter(isReplyableEmail),
);

export const agentFeedbackRequestSchema = EffectSchema.Struct({
  feedback: trimmedText(FEEDBACK_MESSAGE_MAX_CHARS),
  replyTo: EffectSchema.optionalKey(feedbackReplyToSchema),
});

export const agentFeedbackAnswerSchema = EffectSchema.Struct({
  delivered: EffectSchema.Literal(true),
});
