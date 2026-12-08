import { sandboxPathApp } from "@repo/service/e2e/sandbox-path-app";
import { agentImage, nativeAgents } from "../../native-agents.js";
import { routeFromHttpRouter } from "../../route-effect.js";

export default routeFromHttpRouter(sandboxPathApp(agentImage, process.env), nativeAgents);
