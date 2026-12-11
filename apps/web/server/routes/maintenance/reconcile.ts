import { maintenanceReconcileApp } from "@repo/service/maintenance/maintenance-reconcile";
import { nativeAgents } from "../../native-agents.js";
import { routeFromHttpRouter } from "../../route-effect.js";

export default routeFromHttpRouter(maintenanceReconcileApp(), nativeAgents);
