import { DUE_CHECK_KIND } from "@repo/database/models/due-checks";
import { heldPushDueCheck } from "../push/inbox-pushes.js";
import type { DueCheckHandlers } from "./due-check-handler.js";

export const DUE_CHECK_HANDLERS: DueCheckHandlers = {
  [DUE_CHECK_KIND.HELD_PUSH]: heldPushDueCheck,
};
