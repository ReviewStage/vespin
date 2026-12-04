import { dueChecksHandler } from "@repo/service/due-checks/due-checks";
import { nativeAgents } from "../../native-agents.js";
import { routeFromWebServices } from "../../route-effect.js";

// Note that a waited turn's timer relaunches its harness, so the native sessions stand beside the route as the sweep's.
export default routeFromWebServices(dueChecksHandler, nativeAgents);
