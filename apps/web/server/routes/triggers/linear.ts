import { triggerIngressApp } from "@repo/service/triggers/trigger-ingress-app";
import { nativeAgents } from "../../native-agents.js";
import { routeFromHttpRouter } from "../../route-effect.js";

export default routeFromHttpRouter(triggerIngressApp(), nativeAgents);
