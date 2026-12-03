import { agentWakeupsHandler } from "@repo/service/agents/coder-host/agent-wakeups";
import { nativeAgents } from "../../native-agents.js";
import { routeFromWebServices } from "../../route-effect.js";

export default routeFromWebServices(agentWakeupsHandler, nativeAgents);
