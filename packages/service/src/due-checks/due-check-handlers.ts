import { DUE_CHECK_KIND } from "@repo/database/models/due-checks";
import { liveActivityDueCheck } from "../push/live-activities.js";
import type { DueCheckHandlers } from "./due-check-handler.js";

export const DUE_CHECK_HANDLERS: DueCheckHandlers = {
  [DUE_CHECK_KIND.LIVE_ACTIVITY]: liveActivityDueCheck,
};
