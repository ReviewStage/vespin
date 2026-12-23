import { maintenanceApp } from "@repo/service/maintenance/maintenance-app";
import { agentImage, nativeAgents } from "../../native-agents.js";
import { routeFromHttpRouter } from "../../route-effect.js";

export default routeFromHttpRouter(maintenanceApp(agentImage), nativeAgents);
