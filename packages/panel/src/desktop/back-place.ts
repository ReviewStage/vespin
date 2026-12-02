import type { NavigationHistory } from "../places/window-history.js";
import type { AwayStep } from "../places/window-steps.js";

const UNNAMED_PLACE = "the previous page";

export function backPlaceOf(history: NavigationHistory, fallback: string): string {
  if (!history.canGoBack) return fallback;

  return history.steps.back[0]?.title?.label ?? UNNAMED_PLACE;
}

export function awayPlaceOf(away: AwayStep | undefined, fallback: string): string {
  if (away === undefined) return fallback;

  return away.title?.label ?? UNNAMED_PLACE;
}
