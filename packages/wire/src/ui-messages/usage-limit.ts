import { Schema } from "effect";

export const USAGE_LIMIT_PART = "data-usage-limit";

export const USAGE_LIMIT_AGENT = {
  CLAUDE: "Claude",
  CODEX: "Codex",
  CURSOR: "Cursor",
  GEMINI: "Gemini",
  GROK_BUILD: "Grok Build",
} as const;

export type UsageLimitAgent = (typeof USAGE_LIMIT_AGENT)[keyof typeof USAGE_LIMIT_AGENT];

export const UsageLimitNoticeSchema = Schema.Struct({
  agent: Schema.Literals(Object.values(USAGE_LIMIT_AGENT)),
  resetsAt: Schema.NullOr(Schema.Number),
  moved: Schema.optionalKey(Schema.Struct({ from: Schema.String, to: Schema.String })),
});

export type UsageLimitNotice = typeof UsageLimitNoticeSchema.Type;

export type UsageLimitMove = NonNullable<UsageLimitNotice["moved"]>;

export const UsageLimitAnswerSchema = Schema.Struct({ usageLimit: UsageLimitNoticeSchema });

export type UsageLimitAnswer = typeof UsageLimitAnswerSchema.Type;
