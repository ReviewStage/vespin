import { workspaceDriveReconcileApp } from "@repo/service/maintenance/workspace-drive-reconcile-app";
import { routeFromHttpRouter } from "../../route-effect.js";

export default routeFromHttpRouter(workspaceDriveReconcileApp());
