import { dueChecksHandler } from "@repo/service/due-checks/due-checks";
import { nativeAgents } from "../../native-agents.js";
import { routeFromWebServices } from "../../route-effect.js";

export default routeFromWebServices(dueChecksHandler, nativeAgents);
