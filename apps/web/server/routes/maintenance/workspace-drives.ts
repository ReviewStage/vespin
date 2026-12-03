import { workspaceDriveCleanupApp } from "@repo/service/maintenance/workspace-drive-cleanup-app";
import { routeFromHttpRouter } from "../../route-effect.js";

export default routeFromHttpRouter(workspaceDriveCleanupApp());
