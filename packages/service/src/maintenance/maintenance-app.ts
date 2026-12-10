import type { DatabaseServices } from "@repo/database/core/query";
import { markAwayDevices, markCommandsAwayDevices } from "@repo/database/models/device-store";
import { pruneMachineAsks } from "@repo/database/models/machine-command-ask-store";
import { pruneSyncLog } from "@repo/database/models/sync-log";
import { MAC_PRESENCE } from "@repo/features/agent-wire";
import type { SandboxRegistry } from "@repo/sandbox";
import { Clock, Duration, Effect, Layer } from "effect";
import { HttpClient, HttpRouter } from "effect/http";
import { reconcileAgents } from "../agents/coder-host/reconcile.js";
import { putAwayIdleSandboxesOfEachProvider } from "../agents/coder-host/sandbox-put-away.js";
import { resumeWaitedTurns } from "../agents/coder-host/steer.js";
import { republishQueuedTurns } from "../agents/coder-host/turn-delivery.js";
import { MACHINE_LISTENER_FRESH } from "../agents/machine-command.js";
import { pruneSandboxNamespaceRecords } from "../agents/sandbox-namespace-prune.js";
import { releaseDeletedSandboxes, releaseUnusedSandboxes } from "../agents/session-sandboxes.js";
import { HostedEnvironment } from "../environment.js";
import type { GitHubApp } from "../github/github-app.js";
import { effectPassthrough, hostedNotFoundRoute } from "../http/http-effect.js";
import { type CronMonitor, sentryCronCheckIns } from "../observability/sentry.js";
import { releaseHeldPushes } from "../push/inbox-pushes.js";
import { refreshLiveActivities } from "../push/live-activities.js";
import { ANY_METHOD, type WebRoutes } from "../route.js";
import { purgeAttachmentBlobs } from "../storage/attachment-blob-purge.js";
import { BlobStore } from "../storage/blob-store.js";
import { type LateCatches, lateAmong } from "./late-catch.js";
import { MAINTENANCE_SWEEP, MAINTENANCE_SWEEP_PATH } from "./maintenance-bounds.js";
import { handleMaintenanceSweep } from "./maintenance-sweep.js";

const SWEEP_MONITOR: CronMonitor = {
  slug: "maintenance-sweep",
  crontab: MAINTENANCE_SWEEP.CRONTAB,
  maxRuntimeMinutes: 1,
  checkInMarginMinutes: 1,
  failuresBeforeIssue: 3,
};

const lateAway = (seen: readonly Date[], freshMs: number, late: LateCatches) =>
  Effect.map(Clock.currentTimeMillis, (read) => {
    late.add(
      lateAmong(
        seen.map((at) => at.getTime() + freshMs),
        read,
      ),
    );

    return seen.length;
  });

const maintenanceSweepEffect = /* @__PURE__ */ Effect.fn("web/maintenanceSweepEffect")(function* (
  request: Request,
): Effect.fn.Return<
  Response,
  unknown,
  DatabaseServices | HostedEnvironment | HttpClient.HttpClient | GitHubApp | SandboxRegistry
> {
  const environment = yield* HostedEnvironment;
  const http = yield* HttpClient.HttpClient;
  const blobs = yield* BlobStore;

  return yield* handleMaintenanceSweep({
    request,
    cronSecret: environment.cronSecret,
    monitor: sentryCronCheckIns(SWEEP_MONITOR),
    pruneSyncLog: (now) => pruneSyncLog(new Date(now)),
    reconcileAgents: (now, late) =>
      Effect.provideService(reconcileAgents(now, late), HttpClient.HttpClient, http),
    republishTurns: republishQueuedTurns,
    putAwaySandboxes: (now) =>
      Effect.provideService(putAwayIdleSandboxesOfEachProvider(now), HttpClient.HttpClient, http),
    resumeWaitedTurns,
    releaseHeldPushes,
    refreshLiveActivities: (_now, late) => refreshLiveActivities(late),
    markAwayHosts: (now, late) =>
      markAwayDevices(now, MAC_PRESENCE.FRESH_MS).pipe(
        Effect.flatMap((seen) => lateAway(seen, MAC_PRESENCE.FRESH_MS, late)),
      ),
    markCommandsAway: (now, late) =>
      markCommandsAwayDevices(now, Duration.toMillis(MACHINE_LISTENER_FRESH)).pipe(
        Effect.flatMap((seen) => lateAway(seen, Duration.toMillis(MACHINE_LISTENER_FRESH), late)),
      ),
    pruneMachineAsks,
    releaseSandboxes: releaseUnusedSandboxes,
    releaseDeletedSandboxes,
    pruneSandboxRecords: pruneSandboxNamespaceRecords,
    purgeAttachmentBlobs: (_now, late) =>
      Effect.provideService(purgeAttachmentBlobs(late), BlobStore, blobs),
  });
});

export function maintenanceApp(): WebRoutes<
  DatabaseServices | HostedEnvironment | HttpClient.HttpClient | GitHubApp | SandboxRegistry
> {
  return Layer.mergeAll(
    HttpRouter.add(ANY_METHOD, MAINTENANCE_SWEEP_PATH, effectPassthrough(maintenanceSweepEffect)),
    hostedNotFoundRoute,
  );
}
