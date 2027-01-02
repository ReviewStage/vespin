import { maintenanceReconcileApp } from "@repo/service/maintenance/maintenance-reconcile";
import { agentImage, nativeAgents } from "../../native-agents.js";
import { routeFromHttpRouter } from "../../route-effect.js";

export default routeFromHttpRouter(maintenanceReconcileApp(agentImage), nativeAgents);
