import { Schema } from "effect";

export const ACTION_RESULT_STATUS = {
  ACCEPTED: "accepted",
  REJECTED: "rejected",
  UNSUPPORTED: "unsupported",
} as const;

export const UNKNOWN_ACTION_STATUS = "unknown";

const ACCEPTED_ACTION_RESULT = Schema.Struct({
  status: Schema.Literal(ACTION_RESULT_STATUS.ACCEPTED),
});

const REJECTED_ACTION_RESULT = Schema.Struct({
  status: Schema.Literal(ACTION_RESULT_STATUS.REJECTED),
  reason: Schema.String,
});

const UNSUPPORTED_ACTION_RESULT = Schema.Struct({
  status: Schema.Literal(ACTION_RESULT_STATUS.UNSUPPORTED),
  reason: Schema.String,
});

const ActionResultSchema = Schema.Union([
  ACCEPTED_ACTION_RESULT,
  REJECTED_ACTION_RESULT,
  UNSUPPORTED_ACTION_RESULT,
]);

export type ActionResult = Schema.Schema.Type<typeof ActionResultSchema>;

export function actionRefused(answer: ActionResult): string | undefined {
  return answer.status === ACTION_RESULT_STATUS.ACCEPTED ? undefined : answer.reason;
}
