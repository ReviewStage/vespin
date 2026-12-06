import { ANSWER_TONE, type AnswerTone } from "@repo/features/inbox-list-model";
import { STATUS_TONE, type StatusTone } from "@repo/ui";

export const ANSWER_STATUS_TONE = {
  [ANSWER_TONE.AHEAD]: STATUS_TONE.COMPLETE,
  [ANSWER_TONE.BACK]: STATUS_TONE.NEUTRAL,
} as const satisfies Record<AnswerTone, StatusTone>;
