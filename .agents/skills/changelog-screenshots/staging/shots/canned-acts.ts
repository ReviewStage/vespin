import { ACT_OUTCOME_STATUS, type Act, type ActKind, type ActOutcome } from "@repo/host/acts";
import { currentShot } from "./shot-profiles";
import { NEVER, type ShotAnswer } from "./shot-spec";

const HELD: Promise<ActOutcome> = new Promise<ActOutcome>(() => undefined);

export function cannedOutcome(request: Act): Promise<ActOutcome> | undefined {
  const answers = currentShot()?.answers;
  if (answers === undefined) return undefined;
  // SAFETY: the table is keyed by kind, each answer taking that kind's payload.
  const answer = answers[request.kind] as ShotAnswer<ActKind> | undefined;
  if (answer === undefined) return undefined;
  const payload = "payload" in request ? request.payload : undefined;
  // SAFETY: the payload is the one the request's kind declares.
  const value = answer(payload as never);
  if (value === undefined) return undefined;
  if (value === NEVER) return HELD;
  // SAFETY: the answer is the kind's own result; the door's guard reads it again.
  return Promise.resolve({ status: ACT_OUTCOME_STATUS.DONE, value } as ActOutcome);
}
