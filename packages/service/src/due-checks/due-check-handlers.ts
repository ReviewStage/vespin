import { DUE_CHECK_KIND } from "@repo/database/models/due-checks";
import { agentBootChecks, turnDeadlineChecks } from "../agents/coder-host/reconcile.js";
import type { DueCheckHandlers } from "./due-check-handler.js";

export const DUE_CHECK_HANDLERS: DueCheckHandlers = {
  [DUE_CHECK_KIND.TURN_DEADLINE]: turnDeadlineChecks,
  [DUE_CHECK_KIND.AGENT_BOOT]: agentBootChecks,
};
