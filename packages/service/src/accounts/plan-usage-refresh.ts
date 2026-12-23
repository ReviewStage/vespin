import {
  type KeyRing,
  PROVIDER_KEY_ENCRYPTION_ENVIRONMENT,
  parseKeyRing,
} from "@repo/database/models/provider-key-seal";
import { claimPlanUsageAsk, type ProviderKeyRow } from "@repo/database/models/provider-key-store";
import {
  namedLimitResetsAt,
  PROVIDER_KEY_KIND,
  readsPlanUsage,
} from "@repo/features/provider-key-wire";
import { DateTime, Deferred, Duration, Effect, Exit, Option, Result } from "effect";
import { HostedEnvironment } from "../environment.js";
import { afterResponse } from "../http/after-response.js";
import { logStoreFailure } from "../http/store-failure.js";
import { rereadPlanUsage } from "./chatgpt-usage.js";
import { rereadClaudeUsage } from "./claude-usage.js";

const PLAN_USAGE_FRESH = Duration.minutes(1);

const PLAN_USAGE_WAIT = Duration.seconds(1);

const readPastAnswer = <E, R>(read: Effect.Effect<void, E, R>) =>
  Effect.gen(function* () {
    const ended = yield* Deferred.make<void>();
    yield* afterResponse(
      "a plan's usage read",
      Effect.ensuring(read, Deferred.done(ended, Exit.void)),
    );

    return ended;
  });

export const readWithinWait = <E, R>(read: Effect.Effect<void, E, R>) =>
  Effect.flatMap(readPastAnswer(read), (ended) =>
    Effect.asVoid(Effect.timeoutOption(Deferred.await(ended), PLAN_USAGE_WAIT)),
  );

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

const staleSince = (row: ProviderKeyRow, since: Date): boolean =>
  [row.usageHeardAt, row.usageAskedAt].every((at) => at === null || at <= since);

export const usageDue = (row: ProviderKeyRow, now: number): boolean =>
  readsPlanUsage(row.kind) &&
  namedLimitResetsAt(row, now) === undefined &&
  staleSince(row, new Date(now - Duration.toMillis(PLAN_USAGE_FRESH)));

export const refreshStalePlanUsage = (userId: string, plans: readonly ProviderKeyRow[]) =>
  Effect.gen(function* () {
    const environment = Option.getOrUndefined(yield* Effect.serviceOption(HostedEnvironment));
    const keys = environment?.providerKeyEncryptionKeys;

    if (keys === undefined) return false;
    const parsed = parseKeyRing(keys);

    if (Result.isFailure(parsed)) {
      yield* Effect.logError(
        `${PROVIDER_KEY_ENCRYPTION_ENVIRONMENT.KEYS} cannot be read: ${parsed.failure}`,
      );

      return false;
    }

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
  });
