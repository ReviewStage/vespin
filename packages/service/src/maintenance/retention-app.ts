import type { DatabaseServices } from "@repo/database/core/query";
import {
  countReleasedAgentSandboxes,
  countRunnerLinesOfArchivedAgents,
  countUnusedAutomationRuns,
  deleteReleasedAgentSandboxes,
  deleteRunnerLinesOfArchivedAgents,
  deleteUnusedAutomationRuns,
} from "@repo/database/models/operational-row-retention";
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
  AGENT_SANDBOX_RETENTION,
  AUTOMATION_RUN_RETENTION,
  MAINTENANCE_RETENTION_PATH,
  RETENTION,
  RUNNER_LINE_RETENTION,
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

const keptSince = (now: Date, keepFor: Duration.Duration) =>
  new Date(now.getTime() - Duration.toMillis(keepFor));

const sessionEntriesBefore = (now: Date) => keptSince(now, SESSION_ENTRY_RETENTION.KEEP_FOR);

const rowSweep = (
  name: string,
  bounds: {
    readonly LIVE_FLAG: string;
    readonly KEEP_FOR: Duration.Duration;
    readonly ROWS_PER_BATCH: number;
    readonly ROWS_PER_RUN: number;
    readonly BUDGET: Duration.Duration;
  },
  counts: (before: Date, limit: number) => RowsEffect,
  deletes: (before: Date, limit: number) => RowsEffect,
): RetentionSweep => ({
  name,
  liveFlag: bounds.LIVE_FLAG,
  rowsPerBatch: bounds.ROWS_PER_BATCH,
  rowsPerRun: bounds.ROWS_PER_RUN,
  budget: bounds.BUDGET,
  eligible: (now, limit) => counts(keptSince(now, bounds.KEEP_FOR), limit),
  batches: (now) => Effect.succeed((limit) => deletes(keptSince(now, bounds.KEEP_FOR), limit)),
});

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
  rowSweep(
    "runnerLines",
    RUNNER_LINE_RETENTION,
    countRunnerLinesOfArchivedAgents,
    deleteRunnerLinesOfArchivedAgents,
  ),
  rowSweep(
    "agentSandboxes",
    AGENT_SANDBOX_RETENTION,
    countReleasedAgentSandboxes,
    deleteReleasedAgentSandboxes,
  ),
  rowSweep(
    "automationRuns",
    AUTOMATION_RUN_RETENTION,
    countUnusedAutomationRuns,
    deleteUnusedAutomationRuns,
  ),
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
