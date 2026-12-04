import { DUE_CHECK_KIND } from "@repo/database/models/due-checks";
import { COMMANDS_AWAY_CHECK, HOST_AWAY_CHECK } from "./device-away-checks.js";
import type { DueCheckHandlers } from "./due-check-handler.js";

export const DUE_CHECK_HANDLERS: DueCheckHandlers = {
  [DUE_CHECK_KIND.HOST_AWAY]: HOST_AWAY_CHECK,
  [DUE_CHECK_KIND.COMMANDS_AWAY]: COMMANDS_AWAY_CHECK,
};
