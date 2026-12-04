import { maintenanceReconcileApp } from "@repo/service/maintenance/maintenance-reconcile";
import { routeFromHttpRouter } from "../../route-effect.js";

export default routeFromHttpRouter(maintenanceReconcileApp());
