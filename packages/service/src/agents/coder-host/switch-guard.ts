import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { standsBeforeSwitch } from "@repo/database/models/message-reads";
import { EXPERIMENT } from "@repo/settings";
import { Effect } from "effect";
import { experimentOnIn } from "../workspace-experiment-on.js";

export const crossesSwitch = (
  organizationId: string,
  target: { readonly userId: string; readonly conversationId: string },
  messageId: string,
): Effect.Effect<boolean, StoreFailure, DatabaseServices> =>
  Effect.gen(function* () {
    if (!(yield* experimentOnIn(organizationId, EXPERIMENT.HARNESS_SWITCH))) return false;

    return yield* standsBeforeSwitch(target, messageId);
  });
