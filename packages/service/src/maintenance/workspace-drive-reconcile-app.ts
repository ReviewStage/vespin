/**
 * workspace-drive-reconcile-app.ts -- the daily call that asks for a build of every workspace's drive that connects a repository, so a drive whose build was lost or whose repositories failed to copy is brought whole again.
 *
 * A drive's build is asked for as its workspace's repositories change and at
 * a launch that finds it missing one (`../agents/workspace-drive.ts`); this
 * call is the backstop for a build whose start was lost and for a repository
 * a build failed to copy, which no launch asks for again. A build finds what
 * the drive misses itself and ends at once where it misses nothing, and at
 * most one runs for a workspace at a time.
 */

import type { DatabaseServices } from "@repo/database/core/query";
import { workspacesWithRepositories } from "@repo/database/models/workspace-drive-repositories";
import { Effect } from "effect";
import { WorkspaceDriveBuilds } from "../agents/workspace-drive.js";
import type { HostedEnvironment } from "../environment.js";
import type { WebRoutes } from "../route.js";
import { WORKSPACE_DRIVE_RECONCILE_PATH } from "./maintenance-bounds.js";
import { scheduledCallApp } from "./scheduled-call-app.js";

const reconciledWorkspaceDrives = Effect.fn("web/reconciledWorkspaceDrives")(function* () {
  const workspaces = yield* workspacesWithRepositories();
  const builds = yield* WorkspaceDriveBuilds;
  yield* Effect.forEach(workspaces, builds.started, { discard: true });
  yield* Effect.logInfo(`workspace drive builds asked for: ${workspaces.length}`);

  return { asked: workspaces.length };
});

export function workspaceDriveReconcileApp(): WebRoutes<DatabaseServices | HostedEnvironment> {
  return scheduledCallApp(WORKSPACE_DRIVE_RECONCILE_PATH, () => reconciledWorkspaceDrives());
}
