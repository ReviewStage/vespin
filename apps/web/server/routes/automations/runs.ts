import { automationRunsHandler } from "@repo/service/automations/automation-run-consumer";
import { nativeAgents } from "../../native-agents.js";
import { routeFromWebServices } from "../../route-effect.js";

export default routeFromWebServices(automationRunsHandler, nativeAgents);
