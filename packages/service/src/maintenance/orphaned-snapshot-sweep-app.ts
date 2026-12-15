import type { DatabaseServices } from "@repo/database/core/query";
import {
  protectedSnapshotIds,
  protectedSnapshotSources,
} from "@repo/database/models/agent-session-sandboxes";
import {
  type SandboxRegistry,
  VERCEL_SNAPSHOT_CREATION_METHOD,
  VERCEL_SNAPSHOT_STATUS,
  type VercelListedSandbox,
  type VercelListedSnapshot,
  VercelSnapshots,
  type VercelSnapshotsService,
} from "@repo/sandbox";
import { SANDBOX_PROVIDER } from "@repo/wire";
import { Clock, Duration, Effect, Layer, Option } from "effect";
import { HttpRouter } from "effect/http";
import { deploymentNamespaceHolds } from "../agents/deployment-sandboxes.js";
import { HostedEnvironment } from "../environment.js";
import {
  bearerMatchesSecret,
  errorResponse,
  HOSTED_API_ERROR,
  HOSTED_HTTP_STATUS,
  jsonResponse,
} from "../http/http.js";
import { effectPassthrough, hostedNotFoundRoute } from "../http/http-effect.js";
import { ANY_METHOD, type WebRoutes } from "../route.js";
import {
  MAINTENANCE_ORPHANED_SNAPSHOTS_PATH,
  ORPHANED_SNAPSHOT_SWEEP,
} from "./maintenance-bounds.js";
import { ownDeploymentNamespace } from "./own-deployment-namespace.js";

interface SandboxSnapshotsGroup {
  readonly sandbox: VercelListedSandbox;
  readonly snapshots: readonly VercelListedSnapshot[];
}

interface SnapshotSweepInput {
  readonly ownSandboxes: readonly SandboxSnapshotsGroup[];
  readonly foreignSnapshotIds: ReadonlySet<string>;
  readonly projectSnapshots: readonly VercelListedSnapshot[] | undefined;
  readonly protectedSnapshotIds: ReadonlySet<string>;
  readonly protectedSourceSessionIds: ReadonlySet<string>;
  readonly nowMs: number;
  readonly orphanGraceMs: number;
}

interface SnapshotSweepSorted {
  readonly kept: readonly VercelListedSnapshot[];
  readonly superseded: readonly VercelListedSnapshot[];
  readonly orphaned: readonly VercelListedSnapshot[];
  readonly foreign: readonly VercelListedSnapshot[];
}

interface OrphanedSnapshotSweep {
  readonly deleting: boolean;
  readonly sandboxes: number;
  readonly listed: number;
  readonly kept: number;
  readonly foreign: number;
  readonly superseded: readonly string[];
  readonly orphaned: readonly string[];
  readonly reclaimableBytes: number;
  readonly deleted: number;
  readonly deletedBytes: number;
}

function isAutomatic(snapshot: VercelListedSnapshot): boolean {
  return snapshot.creationMethod === VERCEL_SNAPSHOT_CREATION_METHOD.AUTOMATIC;
}

function newestFirst(left: VercelListedSnapshot, right: VercelListedSnapshot): number {
  if (right.createdAt !== left.createdAt) return right.createdAt - left.createdAt;

  return right.id.localeCompare(left.id);
}

function bytesOf(snapshots: readonly VercelListedSnapshot[]): number {
  let total = 0;

  for (const snap of snapshots) total += snap.sizeBytes;

  return total;
}

function snapshotsSorted(input: SnapshotSweepInput): SnapshotSweepSorted {
  const kept: VercelListedSnapshot[] = [];
  const superseded: VercelListedSnapshot[] = [];
  const orphaned: VercelListedSnapshot[] = [];
  const foreign: VercelListedSnapshot[] = [];
  const seen = new Set<string>();
  const ownCurrentSnapshotIds = new Set<string>();

  for (const { sandbox, snapshots } of input.ownSandboxes) {
    if (sandbox.currentSnapshotId !== undefined) {
      ownCurrentSnapshotIds.add(sandbox.currentSnapshotId);
    }

    const created = snapshots.filter((snap) => snap.status === VERCEL_SNAPSHOT_STATUS.CREATED);
    const automatic = created.filter(isAutomatic).toSorted(newestFirst);
    const newestAutoId = automatic[0]?.id;

    for (const snap of created) {
      if (seen.has(snap.id)) continue;
      seen.add(snap.id);

      const mustKeep =
        !isAutomatic(snap) ||
        input.protectedSnapshotIds.has(snap.id) ||
        input.protectedSourceSessionIds.has(snap.sourceSessionId) ||
        (sandbox.currentSnapshotId !== undefined && snap.id === sandbox.currentSnapshotId) ||
        snap.id === newestAutoId;

      if (mustKeep) {
        kept.push(snap);
      } else {
        superseded.push(snap);
      }
    }
  }

  if (input.projectSnapshots !== undefined) {
    for (const snap of input.projectSnapshots) {
      if (snap.status !== VERCEL_SNAPSHOT_STATUS.CREATED || seen.has(snap.id)) continue;
      seen.add(snap.id);

      if (input.foreignSnapshotIds.has(snap.id)) {
        foreign.push(snap);
      } else if (
        !isAutomatic(snap) ||
        ownCurrentSnapshotIds.has(snap.id) ||
        input.protectedSnapshotIds.has(snap.id) ||
        input.protectedSourceSessionIds.has(snap.sourceSessionId) ||
        input.nowMs - snap.createdAt < input.orphanGraceMs
      ) {
        kept.push(snap);
      } else {
        orphaned.push(snap);
      }
    }
  }

  return { kept, superseded, orphaned, foreign };
}

type DeleteLimitParse =
  | { readonly valid: true; readonly limit: number | undefined }
  | { readonly valid: false };

const POSITIVE_INTEGER = /^[1-9]\d*$/u;

function parseDeleteLimit(url: URL): DeleteLimitParse {
  const raw = url.searchParams.get(ORPHANED_SNAPSHOT_SWEEP.LIMIT_PARAMETER);

  if (raw === null) return { valid: true, limit: undefined };

  const trimmed = raw.trim();

  if (!POSITIVE_INTEGER.test(trimmed)) return { valid: false };

  const parsed = Number(trimmed);

  if (!Number.isSafeInteger(parsed)) return { valid: false };

  return { valid: true, limit: parsed };
}

interface SnapshotSweepAsk {
  readonly deleting: boolean;
  readonly limit: number | undefined;
  readonly projectOrphans: boolean;
}

export const orphanedSnapshotsSwept = Effect.fn("web/orphanedSnapshotsSwept")(function* (
  vercelSnapshots: VercelSnapshotsService,
  namespace: string,
  { deleting, limit, projectOrphans }: SnapshotSweepAsk,
) {
  const projectWide = projectOrphans && namespace === "";

  const listedSandboxes = yield* vercelSnapshots.listSandboxes(
    namespace === "" ? undefined : namespace,
  );

  const ownListed = listedSandboxes.filter((sandbox) =>
    deploymentNamespaceHolds(namespace, sandbox.name),
  );

  const foreignListed = projectWide
    ? listedSandboxes.filter((sandbox) => !deploymentNamespaceHolds(namespace, sandbox.name))
    : [];

  const ownSandboxes = yield* Effect.forEach(
    ownListed,
    (sandbox) =>
      Effect.map(vercelSnapshots.listSnapshots(sandbox.name), (snapshots) => ({
        sandbox,
        snapshots,
      })),
    { concurrency: ORPHANED_SNAPSHOT_SWEEP.LIST_CONCURRENCY },
  );

  const foreignSnapshotIds = new Set<string>();

  if (foreignListed.length > 0) {
    const foreignGroups = yield* Effect.forEach(
      foreignListed,
      (sandbox) =>
        Effect.map(vercelSnapshots.listSnapshots(sandbox.name), (snapshots) => ({
          sandbox,
          snapshots,
        })),
      { concurrency: ORPHANED_SNAPSHOT_SWEEP.LIST_CONCURRENCY },
    );

    for (const { sandbox, snapshots } of foreignGroups) {
      if (sandbox.currentSnapshotId !== undefined) {
        foreignSnapshotIds.add(sandbox.currentSnapshotId);
      }

      for (const snap of snapshots) foreignSnapshotIds.add(snap.id);
    }
  }

  const projectSnapshots = projectWide ? yield* vercelSnapshots.listSnapshots() : undefined;
  const protectedIds = new Set(yield* protectedSnapshotIds(SANDBOX_PROVIDER.VERCEL));
  const protectedSources = new Set(yield* protectedSnapshotSources(SANDBOX_PROVIDER.VERCEL));
  const nowMs = yield* Clock.currentTimeMillis;

  const sorted = snapshotsSorted({
    ownSandboxes,
    foreignSnapshotIds,
    projectSnapshots,
    protectedSnapshotIds: protectedIds,
    protectedSourceSessionIds: protectedSources,
    nowMs,
    orphanGraceMs: Duration.toMillis(ORPHANED_SNAPSHOT_SWEEP.ORPHAN_GRACE),
  });

  const reclaimable = [...sorted.superseded, ...sorted.orphaned];
  const targets = limit === undefined ? reclaimable : reclaimable.slice(0, limit);

  const deletedSnapshots = deleting
    ? yield* Effect.forEach(
        targets,
        (snap) =>
          vercelSnapshots.deleteSnapshot(snap.id).pipe(
            Effect.as(Option.some(snap)),
            Effect.catch((failure) =>
              Effect.as(
                Effect.logWarning(`an orphaned snapshot was not deleted: ${failure.message}`),
                Option.none<VercelListedSnapshot>(),
              ),
            ),
          ),
        { concurrency: ORPHANED_SNAPSHOT_SWEEP.DELETE_CONCURRENCY },
      )
    : [];

  const removed = deletedSnapshots.flatMap(Option.toArray);

  const sweep: OrphanedSnapshotSweep = {
    deleting,
    sandboxes: ownSandboxes.length,
    listed: sorted.kept.length + sorted.foreign.length + reclaimable.length,
    kept: sorted.kept.length,
    foreign: sorted.foreign.length,
    superseded: sorted.superseded.map((snap) => snap.id),
    orphaned: sorted.orphaned.map((snap) => snap.id),
    reclaimableBytes: bytesOf(reclaimable),
    deleted: removed.length,
    deletedBytes: bytesOf(removed),
  };

  yield* Effect.logInfo(
    `orphaned snapshots: ${sweep.superseded.length} superseded, ${sweep.orphaned.length} orphaned of ${sweep.listed}, ${sweep.deleted} deleted`,
  );

  return sweep;
});

const orphanedSnapshotSweepEffect = /* @__PURE__ */ Effect.fn("web/orphanedSnapshotSweepEffect")(
  function* (
    request: Request,
  ): Effect.fn.Return<
    Response,
    unknown,
    DatabaseServices | HostedEnvironment | SandboxRegistry | VercelSnapshots
  > {
    if (request.method !== "POST") {
      return errorResponse(
        HOSTED_HTTP_STATUS.METHOD_NOT_ALLOWED,
        HOSTED_API_ERROR.METHOD_NOT_ALLOWED,
      );
    }

    const { cronSecret } = yield* HostedEnvironment;

    if (cronSecret === undefined) {
      return errorResponse(HOSTED_HTTP_STATUS.SERVICE_UNAVAILABLE, HOSTED_API_ERROR.UNAVAILABLE);
    }

    if (!bearerMatchesSecret(request, cronSecret)) {
      return errorResponse(HOSTED_HTTP_STATUS.UNAUTHORIZED, HOSTED_API_ERROR.INVALID_TOKEN);
    }

    const namespace = yield* ownDeploymentNamespace;

    if (namespace === undefined) {
      yield* Effect.logError(
        "the orphaned-snapshot sweep cannot tell its own deployment's snapshots",
      );

      return errorResponse(HOSTED_HTTP_STATUS.SERVICE_UNAVAILABLE, HOSTED_API_ERROR.UNAVAILABLE);
    }

    const url = new URL(request.url);

    const deleting =
      url.searchParams.get(ORPHANED_SNAPSHOT_SWEEP.DELETE_PARAMETER) ===
      ORPHANED_SNAPSHOT_SWEEP.DELETE_VALUE;

    const limitParsed = parseDeleteLimit(url);

    if (!limitParsed.valid) {
      return errorResponse(HOSTED_HTTP_STATUS.BAD_REQUEST, HOSTED_API_ERROR.INVALID_REQUEST);
    }

    const vercelSnapshots = yield* VercelSnapshots;

    return jsonResponse(
      HOSTED_HTTP_STATUS.OK,
      yield* orphanedSnapshotsSwept(vercelSnapshots, namespace, {
        deleting,
        limit: limitParsed.limit,
        projectOrphans: true,
      }),
    );
  },
);

export function orphanedSnapshotSweepApp(): WebRoutes<
  DatabaseServices | HostedEnvironment | SandboxRegistry | VercelSnapshots
> {
  return Layer.mergeAll(
    HttpRouter.add(
      ANY_METHOD,
      MAINTENANCE_ORPHANED_SNAPSHOTS_PATH,
      effectPassthrough(orphanedSnapshotSweepEffect),
    ),
    hostedNotFoundRoute,
  );
}
