/**
 * plan-usage-refresh.ts -- a plan's usage read afresh from its provider before a launch chooses who pays, where its last reading is stale.
 *
 * Payer choice reads a plan's room from its usage as last read
 * (`planStanding`), so a launch first asks the provider again for each of
 * the plans it may choose whose reading is older than `PLAN_USAGE_FRESH`:
 * a Claude plan through a one-token request on its setup-token
 * (`rereadClaudeUsage`), a ChatGPT plan through its usage endpoint
 * (`rereadPlanUsage`), never a plan its provider refused, which payer
 * choice passes over whatever its usage. One launch asks per span
 * (`claimPlanUsageAsk`), and the others read what is stored. A launch waits
 * at most `PLAN_USAGE_WAIT` for the answers, so a slow provider costs it no
 * more than that, and one that answers later is read by the next. Google names no usage of a plan's
 * or a key's, so a Gemini launch asks nothing.
 */

import { type KeyRing, parseKeyRing } from "@repo/database/models/provider-key-seal";
import { claimPlanUsageAsk, type ProviderKeyRow } from "@repo/database/models/provider-key-store";
import { PROVIDER_KEY_KIND } from "@repo/features/provider-key-wire";
import { DateTime, Deferred, Duration, Effect, Exit, Option, Result } from "effect";
import { HostedEnvironment } from "../environment.js";
import { afterResponse } from "../http/after-response.js";
import { logStoreFailure } from "../http/store-failure.js";
import { rereadPlanUsage } from "./chatgpt-usage.js";
import { rereadClaudeUsage } from "./claude-usage.js";

/** How long a plan's usage reading is read as it stands, before a launch asks its provider again. */
const PLAN_USAGE_FRESH = Duration.minutes(1);

/** The longest a launch waits for its plans' providers to answer. */
const PLAN_USAGE_WAIT = Duration.seconds(1);

/**
 * Starts a read of a plan's usage past the answer (`afterResponse`), so the
 * function stays alive until it ends, answering a signal that it ended.
 */
const readPastAnswer = <E, R>(read: Effect.Effect<void, E, R>) =>
  Effect.gen(function* () {
    const ended = yield* Deferred.make<void>();
    yield* afterResponse(
      "a plan's usage read",
      Effect.ensuring(read, Deferred.done(ended, Exit.void)),
    );

    return ended;
  });

/**
 * Runs a read of a plan's usage past the answer and waits for it at most
 * `PLAN_USAGE_WAIT`, so a slow provider holds its caller no longer and a
 * reading that comes later is still written.
 */
export const readWithinWait = <E, R>(read: Effect.Effect<void, E, R>) =>
  Effect.flatMap(readPastAnswer(read), (ended) =>
    Effect.asVoid(Effect.timeoutOption(Deferred.await(ended), PLAN_USAGE_WAIT)),
  );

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

/** The plan kinds whose provider names their usage. */
const READ_KINDS: ReadonlySet<string> = new Set([
  PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
  PROVIDER_KEY_KIND.CHATGPT_OAUTH,
]);

/** Whether the plan's usage was neither heard nor asked for since `since`, as `claimPlanUsageAsk` claims it. */
const staleSince = (row: ProviderKeyRow, since: Date): boolean =>
  [row.usageHeardAt, row.usageAskedAt].every((at) => at === null || at <= since);

/** Whether a launch at `now` would ask the credential's provider for its usage afresh: a plan whose provider names it, its last reading stale. */
export const usageStale = (row: ProviderKeyRow, now: number): boolean =>
  READ_KINDS.has(row.kind) && staleSince(row, new Date(now - Duration.toMillis(PLAN_USAGE_FRESH)));

/**
 * Asks the providers of the account's plans given for their usage, where
 * the last reading of it is stale and no other launch asked within the
 * span, answering whether it asked any. Each ask runs past the answer
 * (`afterResponse`), so the function stays alive until it ends, and the
 * launch waits for it at most `PLAN_USAGE_WAIT`, so one that answers later
 * still writes its reading for the next launch. Never fails,
 * since a launch that cannot read afresh chooses on what is stored.
 */
export const refreshStalePlanUsage = (userId: string, plans: readonly ProviderKeyRow[]) =>
  Effect.gen(function* () {
    const environment = Option.getOrUndefined(yield* Effect.serviceOption(HostedEnvironment));
    const keys = environment?.providerKeyEncryptionKeys;
    const parsed = keys === undefined ? undefined : parseKeyRing(keys);

    if (parsed === undefined || Result.isFailure(parsed)) return false;
    const ring = parsed.success;
    const now = yield* DateTime.nowAsDate;
    const since = new Date(now.getTime() - Duration.toMillis(PLAN_USAGE_FRESH));

    const asked = yield* Effect.forEach(
      plans.filter((row) => staleSince(row, since)),
      (row) =>
        Effect.gen(function* () {
          const reread = rereadOf(row, userId, ring);

          if (reread === undefined) return [];

          const claimed = yield* claimPlanUsageAsk(userId, row.id, now, since).pipe(
            Effect.tapError(logStoreFailure),
            Effect.orElseSucceed(() => false),
          );

          if (!claimed) return [];

          return [yield* readPastAnswer(reread)];
        }),
      { concurrency: "unbounded" },
    );

    const reads = asked.flat();

    if (reads.length === 0) return false;
    yield* Effect.timeoutOption(
      Effect.forEach(reads, Deferred.await, { discard: true }),
      PLAN_USAGE_WAIT,
    );

    return true;
  }).pipe(
    Effect.tapError(logStoreFailure),
    Effect.catch(() => Effect.succeed(false)),
  );
