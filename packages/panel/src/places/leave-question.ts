import type { FailureSurface } from "@repo/features/shown-failure";
import { IRREVERSIBLE_WORDS } from "@repo/features/words";
import { CONFIRM_LOSS, type DialogConfirm, type DialogQuestion, useConfirmDialog } from "@repo/ui";
import { confirmAsked, neverBusyAct } from "@repo/ui/confirm-state";
import { useEffect, useRef } from "react";
import { confirmFailure } from "../failure-report.js";
import type { LeaveAsk, PlaceLeave } from "./place-leave.js";

export function leaveQuestion(lost: string): DialogQuestion {
  return {
    title: "Leave with unsaved changes?",
    body: `${lost} ${IRREVERSIBLE_WORDS}`,
    verb: "Leave",
    running: "Leaving",
    loss: CONFIRM_LOSS.IRREVERSIBLE,
  };
}

export function useLeaveQuestion(
  unsaved: boolean,
  placeLeave: PlaceLeave | undefined,
  surface: FailureSurface,
): DialogConfirm {
  const leavingBy = useRef<{ readonly leave: () => void; readonly stay: () => void } | undefined>(
    undefined,
  );

  const leaving = useConfirmDialog(
    neverBusyAct(() => leavingBy.current?.leave()),
    confirmFailure(surface),
  );

  const askLeave = useRef<LeaveAsk>(() => undefined);
  askLeave.current = (leave, stay) => {
    leavingBy.current = { leave, stay };
    leaving.ask();
  };

  useEffect(
    () => (unsaved ? placeLeave?.stand((leave, stay) => askLeave.current(leave, stay)) : undefined),
    [unsaved, placeLeave],
  );
  const asked = confirmAsked(leaving.stage);
  useEffect(() => {
    if (asked) return;
    const by = leavingBy.current;
    leavingBy.current = undefined;
    by?.stay();
  }, [asked]);

  return leaving;
}
