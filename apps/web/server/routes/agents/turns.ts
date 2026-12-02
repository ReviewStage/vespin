import { agentTurnsHandler } from "@repo/service/agents/coder-host/turn-delivery";
import { nativeAgents } from "../../native-agents.js";
import { routeFromWebServices } from "../../route-effect.js";

export default routeFromWebServices(agentTurnsHandler, nativeAgents);
