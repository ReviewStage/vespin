import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { recordIdleSandboxesUnused } from "@repo/database/models/agent-sandboxes";
import {
  agentReferencedSnapshotIds,
  protectedSnapshotIds,
  protectedSnapshotSources,
  referencedDriveSandboxNames,
  unrecordedActiveAgentSessionIds,
} from "@repo/database/models/agent-session-sandboxes";
import {
  pruneBaseSnapshot,
  type ReadyBaseSnapshotRow,
  readyBaseSnapshotsIn,
} from "@repo/database/models/base-snapshots";
import {
  forgetWorkspaceSeed,
  type WorkspaceSeedRow,
  workspaceSeedsForHome,
} from "@repo/database/models/workspace-seeds";
import { failureKind } from "@repo/runtime/effect";
import {
  type SandboxError,
  type SandboxRegistry,
  type VercelListedDrive,
  type VercelListedSandbox,
  VercelSnapshots,
} from "@repo/sandbox";
import { SANDBOX_PROVIDER } from "@repo/wire";
import { type Config, Duration, Effect } from "effect";
import { nameBeforeRecorded } from "../agents/agent-sandbox-open.js";
import {
  deploymentNamespaceHolds,
  isPreviewNamespaceName,
  stripPreviewNamespace,
} from "../agents/deployment-sandboxes.js";
import { isDriveEraName, ownDriveOf } from "../agents/drive-era.js";
import { workspaceSandboxProvider } from "../agents/sandbox-placement.js";
import { SANDBOX_RELEASE } from "../agents/sandbox-release-bounds.js";
import { WORKSPACE_SEED } from "../agents/workspace-drive.js";
import {
  MAINTENANCE_RECONCILE,
  ORPHANED_SNAPSHOT_SWEEP,
  VERCEL_RETENTION,
} from "./maintenance-bounds.js";
import { snapshotsSorted } from "./orphaned-snapshot-sweep-app.js";
import { ownDeploymentNamespace } from "./own-deployment-namespace.js";

export type VercelRetentionServices = DatabaseServices | SandboxRegistry | VercelSnapshots;

type VercelRetentionFailure = Config.ConfigError | SandboxError | StoreFailure;

function driveLastTouchedMs(drive: VercelListedDrive): number {
  return Math.max(drive.updatedAt, drive.createdAt);
}

function isDriveAttached(drive: VercelListedDrive): boolean {
  return drive.currentSessionId !== undefined || drive.currentSandboxName !== undefined;
}

function isEligibleVercelDrive(
  drive: VercelListedDrive,
  protectedProdDriveNames: ReadonlySet<string>,
  now: number,
): boolean {
  if (isDriveAttached(drive)) return false;

  const preview = isPreviewNamespaceName(drive.name);
  const baseName = preview ? stripPreviewNamespace(drive.name) : drive.name;

  if (!isDriveEraName(baseName)) return false;

  const ageMs = now - driveLastTouchedMs(drive);

  if (preview) {
    return ageMs >= Duration.toMillis(VERCEL_RETENTION.PREVIEW_DRIVE_TTL);
  }

  return (
    !protectedProdDriveNames.has(drive.name) &&
    ageMs >= Duration.toMillis(VERCEL_RETENTION.PROD_DRIVE_TTL)
  );
}

export const reapOrphanedVercelDrives = Effect.fn("web/reapOrphanedVercelDrives")(function* (
  now: number,
): Effect.fn.Return<number, VercelRetentionFailure, VercelRetentionServices> {
  const namespace = yield* ownDeploymentNamespace;

  if (namespace !== "") return 0;

  const vercelSnapshots = yield* VercelSnapshots;
  const listed = yield* vercelSnapshots.listDrives();

  if (listed.length === 0) return 0;

  const home = { provider: SANDBOX_PROVIDER.VERCEL, namespace };

  const [referenced, unrecorded] = yield* Effect.all(
    [referencedDriveSandboxNames(home), unrecordedActiveAgentSessionIds(home)],
    { concurrency: "unbounded" },
  );

  const protectedProdDriveNames = new Set([
    ...referenced.map(ownDriveOf),
    ...unrecorded.map((sessionId) => ownDriveOf(nameBeforeRecorded(sessionId))),
  ]);

  const targets = listed
    .filter((drive) => isEligibleVercelDrive(drive, protectedProdDriveNames, now))
    .toSorted((left, right) => driveLastTouchedMs(left) - driveLastTouchedMs(right))
    .slice(0, VERCEL_RETENTION.DRIVES_PER_RUN);

  if (targets.length === 0) return 0;

  const results = yield* Effect.forEach(
    targets,
    (drive) =>
      vercelSnapshots.deleteDrive(drive.name).pipe(
        Effect.as(true),
        Effect.catch((failure) =>
          Effect.as(
            Effect.logWarning(`a stale Vercel drive was not deleted: ${failure.message}`).pipe(
              Effect.annotateLogs({ driveName: drive.name }),
            ),
            false,
          ),
        ),
      ),
    { concurrency: VERCEL_RETENTION.DELETE_CONCURRENCY },
  );

  return results.filter(Boolean).length;
});

const workspaceSeedEligible = (
  seed: WorkspaceSeedRow,
  agentReferenced: ReadonlySet<string>,
  now: number,
) =>
  Effect.gen(function* () {
    if (agentReferenced.has(seed.snapshotId)) return false;

    const ageMs = now - seed.builtAt.getTime();

    if (ageMs >= Duration.toMillis(WORKSPACE_SEED.OPENED_WITHIN)) return true;

    if (ageMs < Duration.toMillis(VERCEL_RETENTION.WORKSPACE_SEED_SWITCH_GRACE)) return false;

    const activeProvider = yield* workspaceSandboxProvider(seed.organizationId).pipe(
      Effect.catch((failure) =>
        Effect.as(
          Effect.logWarning(
            `a workspace's active provider was unread during seed retention: ${failure.message}`,
          ).pipe(Effect.annotateLogs({ workspaceId: seed.organizationId })),
          SANDBOX_PROVIDER.VERCEL,
        ),
      ),
    );

    return activeProvider !== SANDBOX_PROVIDER.VERCEL;
  });

export const pruneUnusedVercelWorkspaceSeeds = Effect.fn("web/pruneUnusedVercelWorkspaceSeeds")(
  function* (
    now: number,
  ): Effect.fn.Return<number, VercelRetentionFailure, VercelRetentionServices> {
    const namespace = yield* ownDeploymentNamespace;

    if (namespace === undefined) return 0;

    const home = { provider: SANDBOX_PROVIDER.VERCEL, namespace };
    const seeds = yield* workspaceSeedsForHome(home);

    if (seeds.length === 0) return 0;

    const agentReferenced = new Set(yield* agentReferencedSnapshotIds(SANDBOX_PROVIDER.VERCEL));

    const oldestFirst = seeds.toSorted(
      (left, right) => left.builtAt.getTime() - right.builtAt.getTime(),
    );

    const targets: WorkspaceSeedRow[] = [];

    for (const seed of oldestFirst) {
      if (targets.length >= VERCEL_RETENTION.WORKSPACE_SEEDS_PER_RUN) break;

      if (yield* workspaceSeedEligible(seed, agentReferenced, now)) {
        targets.push(seed);
      }
    }

    if (targets.length === 0) return 0;

    const vercelSnapshots = yield* VercelSnapshots;

    const results = yield* Effect.forEach(
      targets,
      (seed) =>
        Effect.gen(function* () {
          yield* vercelSnapshots.deleteSnapshot(seed.snapshotId);

          return yield* forgetWorkspaceSeed(seed.organizationId, seed.snapshotId);
        }).pipe(
          Effect.catch((failure) =>
            Effect.as(
              Effect.logWarning(
                `an unused Vercel workspace seed was not pruned: ${failureKind(failure)}`,
              ).pipe(
                Effect.annotateLogs({
                  workspaceId: seed.organizationId,
                  snapshotId: seed.snapshotId,
                }),
              ),
              false,
            ),
          ),
        ),
      { concurrency: VERCEL_RETENTION.DELETE_CONCURRENCY },
    );

    return results.filter(Boolean).length;
  },
);

function settledAtMs(row: ReadyBaseSnapshotRow): number {
  return (row.readyAt ?? row.updatedAt).getTime();
}

export const pruneSupersededVercelBaseSnapshots = Effect.fn(
  "web/pruneSupersededVercelBaseSnapshots",
)(function* (
  now: number,
): Effect.fn.Return<number, VercelRetentionFailure, VercelRetentionServices> {
  const namespace = yield* ownDeploymentNamespace;

  if (namespace === undefined) return 0;

  const home = { provider: SANDBOX_PROVIDER.VERCEL, namespace };
  const ready = yield* readyBaseSnapshotsIn(home);

  if (ready.length === 0) return 0;

  const [seeds, agentReferenced] = yield* Effect.all(
    [workspaceSeedsForHome(home), agentReferencedSnapshotIds(SANDBOX_PROVIDER.VERCEL)],
    { concurrency: "unbounded" },
  );

  const protectedIds = new Set([...seeds.map((seed) => seed.baseSnapshotId), ...agentReferenced]);

  const byVcpus = new Map<number, ReadyBaseSnapshotRow[]>();

  for (const row of ready) {
    const group = byVcpus.get(row.vcpus);

    if (group === undefined) {
      byVcpus.set(row.vcpus, [row]);
    } else {
      group.push(row);
    }
  }

  const minAgeMs = Duration.toMillis(VERCEL_RETENTION.BASE_SNAPSHOT_MIN_AGE);
  const candidates: ReadyBaseSnapshotRow[] = [];

  for (const group of byVcpus.values()) {
    const superseded = group.slice(VERCEL_RETENTION.BASE_SNAPSHOT_KEEP_PER_VCPU);

    for (const row of superseded) {
      if (now - settledAtMs(row) < minAgeMs) continue;

      if (protectedIds.has(row.snapshotId)) continue;

      candidates.push(row);
    }
  }

  const targets = candidates
    .toSorted((left, right) => settledAtMs(left) - settledAtMs(right))
    .slice(0, VERCEL_RETENTION.BASE_SNAPSHOTS_PER_RUN);

  if (targets.length === 0) return 0;

  const vercelSnapshots = yield* VercelSnapshots;
  const at = new Date(now);

  const results = yield* Effect.forEach(
    targets,
    (row) =>
      Effect.gen(function* () {
        yield* vercelSnapshots.deleteSnapshot(row.snapshotId);

        return yield* pruneBaseSnapshot(
          {
            provider: row.provider,
            namespace: row.namespace,
            provisionHash: row.provisionHash,
            vcpus: row.vcpus,
          },
          row.snapshotId,
          at,
        );
      }).pipe(
        Effect.catch((failure) =>
          Effect.as(
            Effect.logWarning(
              `a superseded Vercel base snapshot was not pruned: ${failureKind(failure)}`,
            ).pipe(Effect.annotateLogs({ snapshotId: row.snapshotId, vcpus: row.vcpus })),
            false,
          ),
        ),
      ),
    { concurrency: VERCEL_RETENTION.DELETE_CONCURRENCY },
  );

  return results.filter(Boolean).length;
});

export const markIdleVercelSandboxesUnused = Effect.fn("web/markIdleVercelSandboxesUnused")(
  function* (
    now: number,
  ): Effect.fn.Return<number, VercelRetentionFailure, VercelRetentionServices> {
    const namespace = yield* ownDeploymentNamespace;

    if (namespace === undefined) return 0;

    return yield* recordIdleSandboxesUnused(
      { provider: SANDBOX_PROVIDER.VERCEL, namespace },
      {
        idleBy: new Date(now - Duration.toMillis(VERCEL_RETENTION.SANDBOX_IDLE_TTL)),
        usedAt: new Date(now - Duration.toMillis(SANDBOX_RELEASE.UNUSED_FOR)),
        limit: VERCEL_RETENTION.IDLE_SANDBOXES_PER_RUN,
      },
    );
  },
);

function sandboxesThisRun(
  sandboxes: readonly VercelListedSandbox[],
  now: number,
): readonly VercelListedSandbox[] {
  const size = VERCEL_RETENTION.SESSION_SNAPSHOT_SANDBOXES_PER_RUN;
  const byName = sandboxes.toSorted((left, right) => left.name.localeCompare(right.name));

  if (byName.length <= size) return byName;

  const run = Math.floor(now / Duration.toMillis(MAINTENANCE_RECONCILE.PERIOD));
  const start = (run * size) % byName.length;

  return [
    ...byName.slice(start, start + size),
    ...byName.slice(0, Math.max(0, start + size - byName.length)),
  ];
}

export const pruneSupersededVercelSessionSnapshots = Effect.fn(
  "web/pruneSupersededVercelSessionSnapshots",
)(function* (
  now: number,
): Effect.fn.Return<number, VercelRetentionFailure, VercelRetentionServices> {
  const namespace = yield* ownDeploymentNamespace;

  if (namespace === undefined) return 0;

  const vercelSnapshots = yield* VercelSnapshots;
  const listed = yield* vercelSnapshots.listSandboxes(namespace === "" ? undefined : namespace);

  const own = sandboxesThisRun(
    listed.filter((sandbox) => deploymentNamespaceHolds(namespace, sandbox.name)),
    now,
  );

  if (own.length === 0) return 0;

  const ownSandboxes = yield* Effect.forEach(
    own,
    (sandbox) =>
      Effect.map(vercelSnapshots.listSnapshots(sandbox.name), (snapshots) => ({
        sandbox,
        snapshots,
      })),
    { concurrency: VERCEL_RETENTION.LIST_CONCURRENCY },
  );

  const [ids, sources] = yield* Effect.all(
    [
      protectedSnapshotIds(SANDBOX_PROVIDER.VERCEL),
      protectedSnapshotSources(SANDBOX_PROVIDER.VERCEL),
    ],
    { concurrency: "unbounded" },
  );

  const { superseded } = snapshotsSorted({
    ownSandboxes,
    foreignSnapshotIds: new Set(),
    projectSnapshots: undefined,
    protectedSnapshotIds: new Set(ids),
    protectedSourceSessionIds: new Set(sources),
    nowMs: now,
    orphanGraceMs: Duration.toMillis(ORPHANED_SNAPSHOT_SWEEP.ORPHAN_GRACE),
  });

  const targets = superseded.slice(0, VERCEL_RETENTION.SESSION_SNAPSHOTS_PER_RUN);

  if (targets.length === 0) return 0;

  const results = yield* Effect.forEach(
    targets,
    (snapshot) =>
      vercelSnapshots.deleteSnapshot(snapshot.id).pipe(
        Effect.as(true),
        Effect.catch((failure) =>
          Effect.as(
            Effect.logWarning(
              `a superseded Vercel session snapshot was not deleted: ${failure.message}`,
            ).pipe(Effect.annotateLogs({ snapshotId: snapshot.id })),
            false,
          ),
        ),
      ),
    { concurrency: VERCEL_RETENTION.DELETE_CONCURRENCY },
  );

  return results.filter(Boolean).length;
});

const subStepCaught = (
  name: string,
  run: Effect.Effect<number, VercelRetentionFailure, VercelRetentionServices>,
) =>
  run.pipe(
    Effect.timeout(VERCEL_RETENTION.SUB_STEP_BUDGET),
    Effect.tap((count) =>
      count > 0 ? Effect.logInfo(`vercel retention ${name}: ${count} cleaned`) : Effect.void,
    ),
    Effect.catch((failure) =>
      Effect.as(Effect.logWarning(`vercel retention ${name} failed: ${failureKind(failure)}`), 0),
    ),
  );

export const reapVercelRetention = Effect.fn("web/reapVercelRetention")(function* (
  now: number,
): Effect.fn.Return<number, never, VercelRetentionServices> {
  const counts = yield* Effect.all(
    [
      subStepCaught("drives", reapOrphanedVercelDrives(now)),
      subStepCaught("workspaceSeeds", pruneUnusedVercelWorkspaceSeeds(now)),
      subStepCaught("baseSnapshots", pruneSupersededVercelBaseSnapshots(now)),
      subStepCaught("sessionSnapshots", pruneSupersededVercelSessionSnapshots(now)),
      subStepCaught("idleSandboxes", markIdleVercelSandboxesUnused(now)),
    ],
    { concurrency: "unbounded" },
  );

  return counts.reduce((total, count) => total + count, 0);
});
