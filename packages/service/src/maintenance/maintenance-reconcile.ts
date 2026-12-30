import type { DatabaseServices } from "@repo/database/core/query";
import { pruneMachineAsks } from "@repo/database/models/machine-command-ask-store";
import { pruneMemoryRecalls } from "@repo/database/models/memory-recall-store";
import { pruneSyncLog } from "@repo/database/models/sync-log";
import { causeKind } from "@repo/runtime/effect";
import type { SandboxRegistry, VercelSnapshots } from "@repo/sandbox";
import { Cause, Clock, Data, Duration, Effect, type Layer } from "effect";
import type { AgentImage } from "../agents/coder-host/agent-image.js";
import { republishQueuedTurns } from "../agents/coder-host/turn-delivery.js";
import { pruneSandboxNamespaceRecords } from "../agents/sandbox-namespace-prune.js";
import { reconcileSandboxPool } from "../agents/sandbox-pool.js";
import { releaseDeletedSandboxes, releaseUnusedSandboxes } from "../agents/session-sandboxes.js";
import type { DueCheckServices } from "../due-checks/due-check-handler.js";
import { republishOverdueDueChecks } from "../due-checks/due-checks.js";
import type { HostedEnvironment } from "../environment.js";
import { type CronMonitor, sentryCronCheckIns } from "../observability/sentry.js";
import type { WebRoutes } from "../route.js";
import {
  CRON_JOB,
  MAINTENANCE_RECONCILE,
  MAINTENANCE_RECONCILE_PATH,
} from "./maintenance-bounds.js";
import { scheduledCallApp } from "./scheduled-call-app.js";
import { reapVercelRetention } from "./vercel-retention.js";

type ReconcileServices = DueCheckServices | SandboxRegistry | VercelSnapshots;

type AgentImageLayer = Layer.Layer<AgentImage, never, DatabaseServices | SandboxRegistry>;

interface ReconcileStep {
  readonly name: string;
  readonly budget?: Duration.Duration;
  readonly caught: (now: number) => Effect.Effect<number, unknown, ReconcileServices | AgentImage>;
}

const STEP_FAILED = { failed: true } as const;

type StepAnswer = number | typeof STEP_FAILED;

type ReconcileAnswer = Readonly<Record<string, StepAnswer>>;

const RECONCILE_MONITOR: CronMonitor = {
  slug: CRON_JOB.RECONCILE,
  crontab: MAINTENANCE_RECONCILE.CRONTAB,
  maxRuntimeMinutes: MAINTENANCE_RECONCILE.MAX_DURATION_SECONDS / 60,
  checkInMarginMinutes: 2,
  failuresBeforeIssue: 2,
};

class ReconcileStepsFailed extends Data.TaggedError("ReconcileStepsFailed")<{
  readonly answer: ReconcileAnswer;
}> {}

const prunedInBatches =
  <E, R>(prune: (now: Date) => Effect.Effect<number, E, R>, budget: Duration.Duration) =>
  (now: number): Effect.Effect<number, E, R> =>
    Effect.gen(function* () {
      const until = (yield* Clock.currentTimeMillis) + Duration.toMillis(budget);
      let pruned = 0;

      while (true) {
        const batch = yield* prune(new Date(now));
        pruned += batch;

        if (batch === 0 || (yield* Clock.currentTimeMillis) >= until) return pruned;
      }
    });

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
  {
    name: "pruneSyncLog",
    caught: prunedInBatches(pruneSyncLog, MAINTENANCE_RECONCILE.SYNC_LOG_BUDGET),
  },
  {
    name: "republishTurns",
    caught: (now) => republishQueuedTurns(now, MAINTENANCE_RECONCILE.TURN_QUEUED_FOR),
  },
  {
    name: "releaseSandboxes",
    caught: (now) => Effect.map(releaseUnusedSandboxes(now), (swept) => swept.published),
  },
  { name: "releaseDeletedSandboxes", caught: releaseDeletedSandboxes },
  {
    name: "pruneMemoryRecalls",
    caught: prunedInBatches(pruneMemoryRecalls, MAINTENANCE_RECONCILE.MEMORY_RECALL_BUDGET),
  },
  { name: "pruneMachineAsks", caught: pruneMachineAsks },
  { name: "pruneSandboxRecords", caught: pruneSandboxNamespaceRecords },
  { name: "sandboxPool", caught: reconcileSandboxPool },
  { name: "vercelRetention", budget: Duration.seconds(30), caught: reapVercelRetention },
];

const RESERVED_BUDGET_SECONDS = RECONCILE_STEPS.reduce(
  (total, step) => total + (step.budget === undefined ? 0 : Duration.toSeconds(step.budget)),
  0,
);

const UNRESERVED_STEPS = RECONCILE_STEPS.filter((step) => step.budget === undefined).length;

const STEP_BUDGET = Duration.seconds(
  (MAINTENANCE_RECONCILE.MAX_DURATION_SECONDS -
    Duration.toSeconds(MAINTENANCE_RECONCILE.RUN_MARGIN) -
    RESERVED_BUDGET_SECONDS) /
    UNRESERVED_STEPS,
);

const stepRan = (
  step: ReconcileStep,
  now: number,
): Effect.Effect<StepAnswer, unknown, ReconcileServices | AgentImage> =>
  step.caught(now).pipe(
    Effect.timeout(step.budget ?? STEP_BUDGET),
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
  function* (): Effect.fn.Return<ReconcileAnswer, unknown, ReconcileServices | AgentImage> {
    const now = yield* Clock.currentTimeMillis;
    const answer: Record<string, StepAnswer> = {};

    for (const step of RECONCILE_STEPS) answer[step.name] = yield* stepRan(step, now);

    if (Object.values(answer).includes(STEP_FAILED)) {
      return yield* new ReconcileStepsFailed({ answer });
    }

    return answer;
  },
);

export function maintenanceReconcileApp(
  image: AgentImageLayer,
): WebRoutes<ReconcileServices | HostedEnvironment> {
  const monitor = sentryCronCheckIns(RECONCILE_MONITOR);

  return scheduledCallApp(MAINTENANCE_RECONCILE_PATH, CRON_JOB.RECONCILE, () =>
    monitor
      .run(Effect.provide(reconciled(), image))
      .pipe(
        Effect.catch((failure) =>
          failure instanceof ReconcileStepsFailed
            ? Effect.succeed(failure.answer)
            : Effect.fail(failure),
        ),
      ),
  );
}
