import { githubDeliveryReadsHandler } from "@repo/service/github/github-webhook-app";
import { nativeAgents } from "../../native-agents.js";
import { routeFromWebServices } from "../../route-effect.js";

export default routeFromWebServices(githubDeliveryReadsHandler, nativeAgents);
