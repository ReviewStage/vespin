import { Effect } from "effect";
import { DUE_CHECK_SETTLED, type DueCheckHandler } from "../due-checks/due-check-handler.js";

export const chiefOfStaffRoundDueCheck: DueCheckHandler = {
  handle: () => Effect.succeed(DUE_CHECK_SETTLED),
  overdue: () => Effect.succeed([]),
};
