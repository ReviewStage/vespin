import { slackInboundHandler } from "@repo/service/slack/slack-events-app";
import { nativeAgents } from "../../native-agents.js";
import { routeFromWebServices } from "../../route-effect.js";

export default routeFromWebServices(slackInboundHandler, nativeAgents);
