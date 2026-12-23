import type { DatabaseServices } from "@repo/database/core/query";
import {
  countSessionEntriesPastRetention,
  sessionEntryRetentionBatches,
} from "@repo/database/models/session-entry-retention";
import { causeKind } from "@repo/runtime/effect";
import { Cause, Clock, Config, Data, Duration, Effect, Option } from "effect";
import type { HostedEnvironment } from "../environment.js";
import { type CronMonitor, sentryCronCheckIns } from "../observability/sentry.js";
import type { WebRoutes } from "../route.js";
import {
  MAINTENANCE_RETENTION_PATH,
  RETENTION,
  SESSION_ENTRY_RETENTION,
} from "./maintenance-bounds.js";
import { deletedInBatches, type RetentionBounds } from "./retention-batches.js";
import { scheduledCallApp } from "./scheduled-call-app.js";

type RowsEffect = Effect.Effect<number, unknown, DatabaseServices>;

interface RetentionSweep extends RetentionBounds {
  readonly name: string;
  readonly liveFlag: string;
  readonly eligible: (now: Date, limit: number) => RowsEffect;
  readonly batches: (
    now: Date,
  ) => Effect.Effect<(limit: number) => RowsEffect, unknown, DatabaseServices>;
}

const SWEEP_FAILED = { failed: true } as const;

type SweepAnswer =
  | { readonly eligible: number }
  | { readonly deleted: number }
  | typeof SWEEP_FAILED;

type RetentionAnswer = Readonly<Record<string, SweepAnswer>>;

const LIVE = "true";

const RETENTION_MONITOR: CronMonitor = {
  slug: "retention-sweep",
  crontab: RETENTION.CRONTAB,
  maxRuntimeMinutes: RETENTION.MAX_RUNTIME_MINUTES,
  checkInMarginMinutes: 5,
  failuresBeforeIssue: 2,
};

class RetentionSweepsFailed extends Data.TaggedError("RetentionSweepsFailed")<{
  readonly answer: RetentionAnswer;
}> {}

const sessionEntriesBefore = (now: Date) =>
  new Date(now.getTime() - Duration.toMillis(SESSION_ENTRY_RETENTION.KEEP_FOR));

const RETENTION_SWEEPS: readonly RetentionSweep[] = [
  {
    name: "sessionEntries",
    liveFlag: SESSION_ENTRY_RETENTION.LIVE_FLAG,
    rowsPerBatch: SESSION_ENTRY_RETENTION.ROWS_PER_BATCH,
    rowsPerRun: SESSION_ENTRY_RETENTION.ROWS_PER_RUN,
    budget: SESSION_ENTRY_RETENTION.BUDGET,
    eligible: (now, limit) => countSessionEntriesPastRetention(sessionEntriesBefore(now), limit),
    batches: (now) => sessionEntryRetentionBatches(sessionEntriesBefore(now)),
  },
];

const sweepRan = (
  sweep: RetentionSweep,
  now: Date,
): Effect.Effect<SweepAnswer, unknown, DatabaseServices> =>
  Effect.gen(function* () {
    const flag = yield* Config.option(Config.String(sweep.liveFlag));

    if (Option.getOrUndefined(flag) !== LIVE) {
      return { eligible: yield* sweep.eligible(now, sweep.rowsPerRun) };
    }

    return { deleted: yield* deletedInBatches(yield* sweep.batches(now), sweep) };
  }).pipe(
    Effect.tap((answer) =>
      Effect.logInfo("a retention sweep ran").pipe(Effect.annotateLogs(answer)),
    ),
    Effect.catchCause((cause) =>
      Cause.hasInterruptsOnly(cause)
        ? Effect.failCause(cause)
        : Effect.as(Effect.logError(`a retention sweep failed: ${causeKind(cause)}`), SWEEP_FAILED),
    ),
    Effect.annotateLogs({ retentionSweep: sweep.name }),
  );

const retentionSwept = /* @__PURE__ */ Effect.fn("web/retentionSwept")(
  function* (): Effect.fn.Return<RetentionAnswer, unknown, DatabaseServices> {
    const now = new Date(yield* Clock.currentTimeMillis);
    const answer: Record<string, SweepAnswer> = {};

    for (const sweep of RETENTION_SWEEPS) answer[sweep.name] = yield* sweepRan(sweep, now);

    if (Object.values(answer).includes(SWEEP_FAILED)) {
      return yield* new RetentionSweepsFailed({ answer });
    }

    return answer;
  },
);

export function retentionApp(): WebRoutes<DatabaseServices | HostedEnvironment> {
  const monitor = sentryCronCheckIns(RETENTION_MONITOR);

  return scheduledCallApp(MAINTENANCE_RETENTION_PATH, () =>
    monitor
      .run(retentionSwept())
      .pipe(
        Effect.catch((failure) =>
          failure instanceof RetentionSweepsFailed
            ? Effect.succeed(failure.answer)
            : Effect.fail(failure),
        ),
      ),
  );
}
