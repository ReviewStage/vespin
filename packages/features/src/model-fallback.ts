import { MODEL_FALLBACK_REASON, type ModelFallbackReason } from "./agent-wire.js";

export const MODEL_RUNNING_WORD = "Running";

const FALLBACK_WORDS: Record<ModelFallbackReason, (chosen: string, active: string) => string> = {
  [MODEL_FALLBACK_REASON.MODEL_NOT_IN_PLAN]: (chosen, active) =>
    `${chosen} isn't in the plan. Running on ${active}.`,
};

export function modelFallbackWords(
  reason: ModelFallbackReason,
  { chosen, active }: { readonly chosen: string; readonly active: string },
): string {
  return FALLBACK_WORDS[reason](chosen, active);
}

const CHOSEN_ROW_WORDS: Record<ModelFallbackReason, (active: string) => string> = {
  [MODEL_FALLBACK_REASON.MODEL_NOT_IN_PLAN]: (active) =>
    `Not in your plan. Running on ${active} for now.`,
};

export function modelFallbackNote(reason: ModelFallbackReason, active: string): string {
  return CHOSEN_ROW_WORDS[reason](active);
}
