import type { FailureAbout, FailureSurface } from "@repo/features/shown-failure";
import { STATUS_TONE } from "@repo/ui";
import { ACTION_RESULT_STATUS, type ActionResult } from "@repo/wire";
import { useCallback } from "react";
import { useToast } from "../toast.js";

export const DRAWN_AT_ONCE: ActionResult = { status: ACTION_RESULT_STATUS.ACCEPTED };

export function rejectedWith(reason: string): ActionResult {
  return { status: ACTION_RESULT_STATUS.REJECTED, reason };
}

export function useRefusalToast(
  surface: FailureSurface,
  about?: FailureAbout,
): (result: ActionResult) => void {
  const toast = useToast();

  return useCallback(
    (result) => {
      if (result.status === ACTION_RESULT_STATUS.ACCEPTED) return;
      toast({
        words: result.reason,
        tone: STATUS_TONE.DANGER,
        failure: { surface, cause: result, about },
      });
    },
    [toast, surface, about],
  );
}
