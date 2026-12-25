import { Schema } from "effect";

export const CONNECTION_LOST_PART = "data-connection-lost";

export const CONNECTION_LOST_PROVIDER = {
  ANTHROPIC: "Anthropic",
  OPENAI: "OpenAI",
  CURSOR: "Cursor",
  GOOGLE: "Google",
  XAI: "xAI",
} as const;

export type ConnectionLostProvider =
  (typeof CONNECTION_LOST_PROVIDER)[keyof typeof CONNECTION_LOST_PROVIDER];

export const ConnectionLostNoticeSchema = Schema.Struct({
  provider: Schema.Literals(Object.values(CONNECTION_LOST_PROVIDER)),
  restoredAt: Schema.NullOr(Schema.Number),
});

export type ConnectionLostNotice = typeof ConnectionLostNoticeSchema.Type;
