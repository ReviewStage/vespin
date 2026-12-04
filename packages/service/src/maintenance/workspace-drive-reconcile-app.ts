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
