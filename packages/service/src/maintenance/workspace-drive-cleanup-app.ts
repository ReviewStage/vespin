import type { DatabaseServices } from "@repo/database/core/query";
import type { WorkspaceDriveBuildServices } from "../agents/workspace-drive-builds.js";
import { publishWorkspaceDriveCleanups } from "../agents/workspace-drive-cleanup.js";
import type { HostedEnvironment } from "../environment.js";
import type { WebRoutes } from "../route.js";
import { WORKSPACE_DRIVE_CLEANUP_PATH } from "./maintenance-bounds.js";
import { scheduledCallApp } from "./scheduled-call-app.js";

export function workspaceDriveCleanupApp(): WebRoutes<
  DatabaseServices | WorkspaceDriveBuildServices | HostedEnvironment
> {
  return scheduledCallApp(WORKSPACE_DRIVE_CLEANUP_PATH, () => publishWorkspaceDriveCleanups());
}
