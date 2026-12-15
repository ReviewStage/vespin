import type { DatabaseServices } from "@repo/database/core/query";
import { redactCredentials } from "@repo/features/credential-redaction";
import { causeKind } from "@repo/runtime/effect";
import { SandboxRegistry, VercelSnapshots } from "@repo/sandbox";
import { Cause, type Duration, Effect } from "effect";
import type { HostedEnvironment } from "../environment.js";
import type { WebRoutes } from "../route.js";
import { MAINTENANCE_VERCEL_ORPHANS_PATH, VERCEL_ORPHAN_SWEEP } from "./maintenance-bounds.js";
import { orphanedDrivesSwept } from "./orphaned-drive-sweep-app.js";
import { orphanedSnapshotsSwept } from "./orphaned-snapshot-sweep-app.js";
import { ownDeploymentNamespace } from "./own-deployment-namespace.js";
import { scheduledCallApp } from "./scheduled-call-app.js";

const VERCEL_ORPHAN_STEP = {
  SNAPSHOTS: "snapshots",
  DRIVES: "drives",
} as const;

type VercelOrphanStep = (typeof VERCEL_ORPHAN_STEP)[keyof typeof VERCEL_ORPHAN_STEP];

const STEP_FAILED = { failed: true } as const;

const FAILURE_SAID_CHARS = 500;

function failureSaid(cause: Cause.Cause<unknown>): string {
  const squashed = Cause.squash(cause);
  const said = squashed instanceof Error ? redactCredentials(squashed.message).trim() : "";

  return said === ""
    ? causeKind(cause)
    : `${causeKind(cause)}: ${said.slice(0, FAILURE_SAID_CHARS)}`;
}

interface StepSwept {
  readonly reclaimable: number;
  readonly deleted: number;
}

const stepRan = <R>(
  step: VercelOrphanStep,
  budget: Duration.Duration,
  swept: Effect.Effect<StepSwept, unknown, R>,
): Effect.Effect<StepSwept | typeof STEP_FAILED, unknown, R> =>
  swept.pipe(
    Effect.timeout(budget),
    Effect.catchCause((cause) =>
      Cause.hasInterruptsOnly(cause)
        ? Effect.failCause(cause)
        : Effect.as(
            Effect.logError(`a scheduled Vercel orphan sweep failed: ${failureSaid(cause)}`),
            STEP_FAILED,
          ),
    ),
    Effect.annotateLogs({ vercelOrphanSweep: step }),
  );

const vercelOrphansSwept = /* @__PURE__ */ Effect.fn("web/vercelOrphansSwept")(function* () {
  const namespace = yield* ownDeploymentNamespace;

  if (namespace === undefined) {
    yield* Effect.logError(
      "the scheduled Vercel orphan sweep cannot tell its own deployment's sandboxes",
    );

    return { skipped: true };
  }

  const registry = yield* SandboxRegistry;
  const vercelSnapshots = yield* VercelSnapshots;

  const snapshots = yield* stepRan(
    VERCEL_ORPHAN_STEP.SNAPSHOTS,
    VERCEL_ORPHAN_SWEEP.SNAPSHOT_BUDGET,
    Effect.map(
      orphanedSnapshotsSwept(vercelSnapshots, namespace, {
        deleting: true,
        limit: VERCEL_ORPHAN_SWEEP.SNAPSHOTS_PER_RUN,
        projectOrphans: false,
      }),
      (sweep) => ({
        reclaimable: sweep.superseded.length,
        deleted: sweep.deleted,
      }),
    ),
  );

  const drives = yield* stepRan(
    VERCEL_ORPHAN_STEP.DRIVES,
    VERCEL_ORPHAN_SWEEP.DRIVE_BUDGET,
    Effect.map(
      orphanedDrivesSwept(registry, true, VERCEL_ORPHAN_SWEEP.DRIVES_PER_RUN),
      (sweep) => ({ reclaimable: sweep.orphaned.length, deleted: sweep.deleted }),
    ),
  );

  return { snapshots, drives };
});

export function vercelOrphanSweepApp(): WebRoutes<
  DatabaseServices | HostedEnvironment | SandboxRegistry | VercelSnapshots
> {
  return scheduledCallApp(MAINTENANCE_VERCEL_ORPHANS_PATH, () => vercelOrphansSwept());
}
