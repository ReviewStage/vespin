/**
 * maintenance-reconcile.ts -- the slow safety net: every ten minutes, catch what events and timers let slip.
 *
 * The every-minute sweep's jobs move onto events and `due-checks` timers;
 * this is what stays behind them. Each step catches up one kind of slipped
 * work, and every item it catches is counted and logged once a run, so a
 * timer's catch, which only a lost message makes, reads as a bug's signal.
 */

import { pruneMachineAsks } from "@repo/database/models/machine-command-ask-store";
import { pruneSyncLog } from "@repo/database/models/sync-log";
import { causeKind } from "@repo/runtime/effect";
import type { Sandbox } from "@repo/sandbox";
import { Cause, Clock, Data, Duration, Effect } from "effect";
import { republishQueuedTurns } from "../agents/coder-host/turn-delivery.js";
import { releaseUnusedSandboxes } from "../agents/session-sandboxes.js";
import type { DueCheckServices } from "../due-checks/due-check-handler.js";
import { republishOverdueDueChecks } from "../due-checks/due-checks.js";
import type { HostedEnvironment } from "../environment.js";
import { type CronMonitor, sentryCronCheckIns } from "../observability/sentry.js";
import type { WebRoutes } from "../route.js";
import { purgeAttachmentBlobs } from "../storage/attachment-blob-purge.js";
import { MAINTENANCE_RECONCILE, MAINTENANCE_RECONCILE_PATH } from "./maintenance-bounds.js";
import { scheduledCallApp } from "./scheduled-call-app.js";

type ReconcileServices = DueCheckServices | Sandbox;

interface ReconcileStep {
  readonly name: string;
  readonly caught: (now: number) => Effect.Effect<number, unknown, ReconcileServices>;
}

const STEP_FAILED = { failed: true } as const;

type StepAnswer = number | typeof STEP_FAILED;

type ReconcileAnswer = Readonly<Record<string, StepAnswer>>;

const RECONCILE_MONITOR: CronMonitor = {
  slug: "maintenance-reconcile",
  crontab: MAINTENANCE_RECONCILE.CRONTAB,
  maxRuntimeMinutes: MAINTENANCE_RECONCILE.MAX_DURATION_SECONDS / 60,
  checkInMarginMinutes: 2,
  failuresBeforeIssue: 2,
};

class ReconcileStepsFailed extends Data.TaggedError("ReconcileStepsFailed")<{
  readonly answer: ReconcileAnswer;
}> {}

// Note that the log is pruned in batches until a batch finds nothing or the budget is spent, so a write burst never leaves it behind.
const syncLogPruned = (now: number) =>
  Effect.gen(function* () {
    const until =
      (yield* Clock.currentTimeMillis) + Duration.toMillis(MAINTENANCE_RECONCILE.SYNC_LOG_BUDGET);

    let pruned = 0;

    while (true) {
      const batch = yield* pruneSyncLog(new Date(now));
      pruned += batch;

      if (batch === 0 || (yield* Clock.currentTimeMillis) >= until) return pruned;
    }
  });

// Note that the steps run in this order, each isolated from the rest, and a catch-up added later is one more line here.
const RECONCILE_STEPS: readonly ReconcileStep[] = [
  {
    name: "dueChecks",
    caught: (now) =>
      republishOverdueDueChecks(
        now,
        Duration.toMillis(MAINTENANCE_RECONCILE.TIMER_GRACE),
        MAINTENANCE_RECONCILE.OVERDUE_PER_KIND,
      ),
  },
  { name: "pruneSyncLog", caught: syncLogPruned },
  {
    name: "republishTurns",
    caught: (now) => republishQueuedTurns(now, undefined, MAINTENANCE_RECONCILE.TURN_QUEUED_FOR),
  },
  {
    name: "releaseSandboxes",
    caught: (now) => Effect.map(releaseUnusedSandboxes(now), (swept) => swept.published),
  },
  { name: "pruneMachineAsks", caught: pruneMachineAsks },
  { name: "purgeAttachmentBlobs", caught: () => purgeAttachmentBlobs() },
];

// Note that the function's time less a margin is split evenly among the steps, so however slow a queue is, every step gets its turn and the closing check-in is sent; a step cut off at its share is counted failed.
const STEP_BUDGET = Duration.seconds(
  (MAINTENANCE_RECONCILE.MAX_DURATION_SECONDS -
    Duration.toSeconds(MAINTENANCE_RECONCILE.RUN_MARGIN)) /
    RECONCILE_STEPS.length,
);

const stepRan = (
  step: ReconcileStep,
  now: number,
): Effect.Effect<StepAnswer, unknown, ReconcileServices> =>
  step.caught(now).pipe(
    Effect.timeout(STEP_BUDGET),
    Effect.tap((caught) =>
      Effect.logInfo("a maintenance reconcile step ran").pipe(Effect.annotateLogs({ caught })),
    ),
    Effect.catchCause((cause) =>
      Cause.hasInterruptsOnly(cause)
        ? Effect.failCause(cause)
        : Effect.as(
            Effect.logError(`a maintenance reconcile step failed: ${causeKind(cause)}`),
            STEP_FAILED,
          ),
    ),
    Effect.annotateLogs({ reconcileStep: step.name }),
  );

const reconciled = /* @__PURE__ */ Effect.fn("web/maintenanceReconcile")(
  function* (): Effect.fn.Return<ReconcileAnswer, unknown, ReconcileServices> {
    const now = yield* Clock.currentTimeMillis;
    const answer: Record<string, StepAnswer> = {};

    for (const step of RECONCILE_STEPS) answer[step.name] = yield* stepRan(step, now);

    if (Object.values(answer).includes(STEP_FAILED)) {
      return yield* new ReconcileStepsFailed({ answer });
    }

    return answer;
  },
);

// Note that a run with a failed step still answers what every step caught, while its check-in tells the monitor it failed.
export function maintenanceReconcileApp(): WebRoutes<ReconcileServices | HostedEnvironment> {
  const monitor = sentryCronCheckIns(RECONCILE_MONITOR);

  return scheduledCallApp(MAINTENANCE_RECONCILE_PATH, () =>
    monitor
      .run(reconciled())
      .pipe(
        Effect.catch((failure) =>
          failure instanceof ReconcileStepsFailed
            ? Effect.succeed(failure.answer)
            : Effect.fail(failure),
        ),
      ),
  );
}
