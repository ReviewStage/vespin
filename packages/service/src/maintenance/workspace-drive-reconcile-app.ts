import type { DatabaseServices } from "@repo/database/core/query";
import { activeWorkspacesWithRepositories } from "@repo/database/models/workspace-drive-repositories";
import type { SandboxRegistry } from "@repo/sandbox";
import { Clock, Duration, Effect } from "effect";
import { workspaceSandboxProvider } from "../agents/sandbox-placement.js";
import { WorkspaceDriveBuilds } from "../agents/workspace-drive.js";
import type { HostedEnvironment } from "../environment.js";
import { type CronMonitor, sentryCronCheckIns } from "../observability/sentry.js";
import type { WebRoutes } from "../route.js";
import {
  CRON_JOB,
  WORKSPACE_DRIVE_RECONCILE,
  WORKSPACE_DRIVE_RECONCILE_PATH,
} from "./maintenance-bounds.js";
import { scheduledCallApp } from "./scheduled-call-app.js";

const WORKSPACE_DRIVES_MONITOR: CronMonitor = {
  slug: CRON_JOB.WORKSPACE_DRIVES,
  crontab: WORKSPACE_DRIVE_RECONCILE.CRONTAB,
  maxRuntimeMinutes: 5,
  checkInMarginMinutes: 5,
  failuresBeforeIssue: 1,
};

const reconciledWorkspaceDrives = Effect.fn("web/reconciledWorkspaceDrives")(function* () {
  const since = new Date(
    (yield* Clock.currentTimeMillis) - Duration.toMillis(WORKSPACE_DRIVE_RECONCILE.ACTIVE_WITHIN),
  );

  const workspaces = yield* activeWorkspacesWithRepositories(since);
  const builds = yield* WorkspaceDriveBuilds;
  yield* Effect.forEach(
    workspaces,
    (workspaceId, index) =>
      Effect.flatMap(workspaceSandboxProvider(workspaceId), (provider) =>
        builds.started(
          workspaceId,
          provider,
          Duration.times(WORKSPACE_DRIVE_RECONCILE.BUILD_EVERY, index),
        ),
      ).pipe(
        Effect.catch((failure) =>
          Effect.logWarning(`a workspace's seed build was not asked for: ${failure.message}`),
        ),
      ),
    { discard: true },
  );
  yield* Effect.logInfo(`workspace drive builds asked for: ${workspaces.length}`);

  return { asked: workspaces.length };
});

export function workspaceDriveReconcileApp(): WebRoutes<
  DatabaseServices | HostedEnvironment | SandboxRegistry
> {
  const monitor = sentryCronCheckIns(WORKSPACE_DRIVES_MONITOR);

  return scheduledCallApp(WORKSPACE_DRIVE_RECONCILE_PATH, CRON_JOB.WORKSPACE_DRIVES, () =>
    monitor.run(reconciledWorkspaceDrives()),
  );
}
