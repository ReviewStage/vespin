/**
 * plan-usage-refresh.ts -- a plan's usage read afresh from its provider before a launch chooses who pays, where its last reading is stale.
 *
 * Payer choice reads a plan's room from its usage as last read
 * (`planStanding`), so a launch first asks the provider again for each of
 * the plans it may choose whose reading is older than `PLAN_USAGE_FRESH`:
 * a Claude plan through a one-token request on its setup-token
 * (`rereadClaudeUsage`), a ChatGPT plan through its usage endpoint
 * (`rereadPlanUsage`). One launch asks per span (`claimPlanUsageAsk`), and
 * the others read what is stored. A launch waits at most `PLAN_USAGE_WAIT`
 * for the answers, so a slow provider costs it no more than that, and one
 * that answers later is read by the next. Google names no usage of a plan's
 * or a key's, so a Gemini launch asks nothing.
 */

import { type KeyRing, parseKeyRing } from "@repo/database/models/provider-key-seal";
import { claimPlanUsageAsk, type ProviderKeyRow } from "@repo/database/models/provider-key-store";
import { PROVIDER_KEY_KIND } from "@repo/features/provider-key-wire";
import { DateTime, Duration, Effect, Option, Result } from "effect";
import { HostedEnvironment } from "../environment.js";
import { rereadPlanUsage } from "./chatgpt-usage.js";
import { rereadClaudeUsage } from "./claude-usage.js";

/** How long a plan's usage reading is read as it stands, before a launch asks its provider again. */
const PLAN_USAGE_FRESH = Duration.minutes(1);

/** The longest a launch waits for its plans' providers to answer. */
const PLAN_USAGE_WAIT = Duration.seconds(1);

/** The ask of the plan's provider for its usage, by the plan's kind; none for a kind whose provider names none. */
function rereadOf(row: ProviderKeyRow, userId: string, ring: KeyRing) {
  switch (row.kind) {
    case PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN:
      return rereadClaudeUsage(userId, ring, row);
    case PROVIDER_KEY_KIND.CHATGPT_OAUTH:
      return rereadPlanUsage(userId, ring, row);
    default:
      return undefined;
  }
}

/**
 * Asks the providers of the account's plans given for their usage, where
 * the last reading of it is stale and no other launch asked within the
 * span, waiting at most `PLAN_USAGE_WAIT`; never fails, since a launch
 * that cannot read afresh chooses on what is stored.
 */
export const refreshStalePlanUsage = (userId: string, plans: readonly ProviderKeyRow[]) =>
  Effect.gen(function* () {
    const environment = Option.getOrUndefined(yield* Effect.serviceOption(HostedEnvironment));
    const keys = environment?.providerKeyEncryptionKeys;
    const parsed = keys === undefined ? undefined : parseKeyRing(keys);

    if (parsed === undefined || Result.isFailure(parsed)) return;
    const ring = parsed.success;
    const now = yield* DateTime.nowAsDate;
    const since = new Date(now.getTime() - Duration.toMillis(PLAN_USAGE_FRESH));

    yield* Effect.forEach(
      plans,
      (row) => {
        const reread = rereadOf(row, userId, ring);

        if (reread === undefined) return Effect.void;

        return Effect.flatMap(claimPlanUsageAsk(userId, row.id, now, since), (claimed) =>
          claimed ? reread : Effect.void,
        );
      },
      { concurrency: "unbounded", discard: true },
    ).pipe(Effect.timeoutOption(PLAN_USAGE_WAIT), Effect.ignore);
  });
