import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { standsBeforeSwitch } from "@repo/database/models/message-reads";
import { EXPERIMENT } from "@repo/settings";
import { Effect } from "effect";
import { experimentOnIn } from "../workspace-experiment-on.js";

/**
 * switch-guard.ts -- whether a rewind or a fork would reach a line before the agent's latest switch to another harness (`switch.ts`), asked only where its workspace has the switch on.
 *
 * Note that with `EXPERIMENT.HARNESS_SWITCH` off, as in every workspace
 * until it is turned on, no switch mark is read, and a read of the
 * experiment that fails counts as off, so a rewind and a fork go exactly as
 * they did before the switch existed. A workspace that turns it off after a
 * switch loses the guard with it, which is the switch's revert path.
 */

/** Whether the message named stands before the conversation's latest switch, where the workspace has the switch on; false wherever it is off. */
export const crossesSwitch = (
  organizationId: string,
  target: { readonly userId: string; readonly conversationId: string },
  messageId: string,
): Effect.Effect<boolean, StoreFailure, DatabaseServices> =>
  Effect.gen(function* () {
    if (!(yield* experimentOnIn(organizationId, EXPERIMENT.HARNESS_SWITCH))) return false;

    return yield* standsBeforeSwitch(target, messageId);
  });
