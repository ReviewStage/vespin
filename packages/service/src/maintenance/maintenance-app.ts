import type { DatabaseServices } from "@repo/database/core/query";
import { markSessionsForResume } from "@repo/database/models/claude-session-entries";
import { markAwayDevices, markCommandsAwayDevices } from "@repo/database/models/device-store";
import { pruneMachineAsks } from "@repo/database/models/machine-command-ask-store";
import { pruneSyncLog } from "@repo/database/models/sync-log";
import { MAC_PRESENCE } from "@repo/features/agent-wire";
import type { Sandbox } from "@repo/sandbox";
import { Duration, Effect, Layer } from "effect";
import { HttpClient, HttpRouter } from "effect/http";
import { chiefsOfStaffBackfilled } from "../agents/chief-of-staff.js";
import { keepRunningSandboxesUp, reconcileAgents } from "../agents/coder-host/reconcile.js";
import { resumeWaitedTurns } from "../agents/coder-host/steer.js";
import { republishQueuedTurns } from "../agents/coder-host/turn-delivery.js";
import { MACHINE_LISTENER_FRESH } from "../agents/machine-command.js";
import { releaseUnusedSandboxes } from "../agents/session-sandboxes.js";
import { HostedEnvironment } from "../environment.js";
import type { GitHubApp } from "../github/github-app.js";
import { effectPassthrough, hostedNotFoundRoute } from "../http/http-effect.js";
import { type CronMonitor, sentryCronCheckIns } from "../observability/sentry.js";
import { releaseHeldPushes } from "../push/inbox-pushes.js";
import { refreshLiveActivities } from "../push/live-activities.js";
import { ANY_METHOD, type WebRoutes } from "../route.js";
import { moveAttachmentsToBlob } from "../storage/attachment-blob-backfill.js";
import { purgeAttachmentBlobs } from "../storage/attachment-blob-purge.js";
import { BlobStore } from "../storage/blob-store.js";
import { moveJournalImages } from "../storage/journal-image-move.js";
import {
  MAINTENANCE_SWEEP,
  MAINTENANCE_SWEEP_PATH,
  TRANSCRIPT_MARK_BACKFILL,
} from "./maintenance-bounds.js";
import { handleMaintenanceSweep } from "./maintenance-sweep.js";

/** The sweep as Sentry's Crons watches it: three minutes in a row missed, late, or failed open an issue. */
const SWEEP_MONITOR: CronMonitor = {
  slug: "maintenance-sweep",
  crontab: MAINTENANCE_SWEEP.CRONTAB,
  // Note that the check-in times the sweep's own work alone, never what it hands on past its answer, so a sweep still running when the next is called is late.
  maxRuntimeMinutes: 1,
  checkInMarginMinutes: 1,
  failuresBeforeIssue: 3,
};

/** The scheduled sweep handed the deployment's real seams. */
const maintenanceSweepEffect = /* @__PURE__ */ Effect.fn("web/maintenanceSweepEffect")(function* (
  request: Request,
): Effect.fn.Return<
  Response,
  unknown,
  DatabaseServices | HostedEnvironment | HttpClient.HttpClient | GitHubApp | Sandbox
> {
  const environment = yield* HostedEnvironment;
  // The reap asks the agents' machines where their runners stand, over the deployment's own client.
  const http = yield* HttpClient.HttpClient;
  const blobs = yield* BlobStore;

  return yield* handleMaintenanceSweep({
    request,
    cronSecret: environment.cronSecret,
    monitor: sentryCronCheckIns(SWEEP_MONITOR),
    pruneSyncLog: (now) => pruneSyncLog(new Date(now)),
    reconcileAgents: (now) =>
      Effect.provideService(reconcileAgents(now), HttpClient.HttpClient, http),
    republishTurns: republishQueuedTurns,
    keepSandboxesUp: keepRunningSandboxesUp,
    resumeWaitedTurns,
    releaseHeldPushes,
    refreshLiveActivities: () => refreshLiveActivities(),
    markAwayHosts: (now) => markAwayDevices(now, MAC_PRESENCE.FRESH_MS),
    markCommandsAway: (now) =>
      markCommandsAwayDevices(now, Duration.toMillis(MACHINE_LISTENER_FRESH)),
    pruneMachineAsks,
    releaseSandboxes: releaseUnusedSandboxes,
    purgeAttachmentBlobs: () => Effect.provideService(purgeAttachmentBlobs(), BlobStore, blobs),
    moveAttachmentsToBlob: () => Effect.provideService(moveAttachmentsToBlob(), BlobStore, blobs),
    moveJournalImages: () => Effect.provideService(moveJournalImages(), BlobStore, blobs),
    markTranscriptsForResume: () =>
      markSessionsForResume({
        sessionsPerSweep: TRANSCRIPT_MARK_BACKFILL.SESSIONS_PER_SWEEP,
        rowsPerSweep: TRANSCRIPT_MARK_BACKFILL.ROWS_PER_SWEEP,
        rowsPerBatch: TRANSCRIPT_MARK_BACKFILL.ROWS_PER_BATCH,
      }),
    makeChiefsOfStaff: () => chiefsOfStaffBackfilled(),
  });
});

/**
 * The group: the sweep carried to an `HttpApp`, and the hosted vocabulary's
 * own refusal for a path it does not declare — unreachable in production,
 * since `vercel.json` sends the function only its own path.
 */
export function maintenanceApp(): WebRoutes<
  DatabaseServices | HostedEnvironment | HttpClient.HttpClient | GitHubApp | Sandbox
> {
  return Layer.mergeAll(
    // `ANY_METHOD`, not `GET`: the handler decides its own method refusal, so a
    // request to the right path on the wrong method still answers 405 rather
    // than falling through to the group's own 404.
    HttpRouter.add(ANY_METHOD, MAINTENANCE_SWEEP_PATH, effectPassthrough(maintenanceSweepEffect)),
    hostedNotFoundRoute,
  );
}
