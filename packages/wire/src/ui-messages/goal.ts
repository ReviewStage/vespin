import { Schema } from "effect";

export const GOAL_PART = "data-goal";

export const GOAL_EVENT = {
  SET: "set",
  NOT_MET: "not_met",
  MET: "met",
  IMPOSSIBLE: "impossible",
  PAUSED: "paused",
  RESUMED: "resumed",
  BUDGET_LIMITED: "budget_limited",
  CLEARED: "cleared",
} as const;

export type GoalEvent = (typeof GOAL_EVENT)[keyof typeof GOAL_EVENT];

export const GoalNoticeSchema = Schema.Struct({
  event: Schema.Literals(Object.values(GOAL_EVENT)),
  condition: Schema.String,
  reason: Schema.NullOr(Schema.String),
  turns: Schema.NullOr(Schema.Number),
  tokens: Schema.NullOr(Schema.Number),
  tokenBudget: Schema.NullOr(Schema.Number),
});

export type GoalNotice = typeof GoalNoticeSchema.Type;

export const GOAL_ASK = {
  SET: "set",
  PAUSE: "pause",
  RESUME: "resume",
  CLEAR: "clear",
  NONE: "none",
} as const;

export type GoalAsk =
  | { readonly kind: typeof GOAL_ASK.SET; readonly objective: string }
  | {
      readonly kind:
        | typeof GOAL_ASK.PAUSE
        | typeof GOAL_ASK.RESUME
        | typeof GOAL_ASK.CLEAR
        | typeof GOAL_ASK.NONE;
    };

const CLEAR_WORDS: ReadonlySet<string> = new Set([
  "clear",
  "stop",
  "off",
  "reset",
  "none",
  "cancel",
]);

const GOAL_LINE = /^\s*\/goal(?:\s+([\s\S]*))?$/;

export function goalAskOf(text: string): GoalAsk | undefined {
  const match = GOAL_LINE.exec(text);

  if (match === null) return undefined;
  const words = (match[1] ?? "").trim();
  const lowered = words.toLowerCase();

  if (words === "") return { kind: GOAL_ASK.NONE };

  if (lowered === GOAL_ASK.PAUSE) return { kind: GOAL_ASK.PAUSE };

  if (lowered === GOAL_ASK.RESUME) return { kind: GOAL_ASK.RESUME };

  if (CLEAR_WORDS.has(lowered)) return { kind: GOAL_ASK.CLEAR };

  return { kind: GOAL_ASK.SET, objective: words };
}
