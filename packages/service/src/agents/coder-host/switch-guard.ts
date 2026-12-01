import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { standsBeforeSwitch } from "@repo/database/models/message-reads";
import { workspaceExperimentOn } from "@repo/database/models/workspace-experiment-store";
import { EXPERIMENT } from "@repo/settings";
import { Effect } from "effect";
import { logStoreFailure } from "../../http/store-failure.js";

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
    const on = yield* workspaceExperimentOn(organizationId, EXPERIMENT.HARNESS_SWITCH).pipe(
      Effect.tapError(logStoreFailure),
      Effect.orElseSucceed(() => false),
    );

    if (!on) return false;

    return yield* standsBeforeSwitch(target, messageId);
  });
