import { redPullRequestSweepApp } from "@repo/service/maintenance/red-pull-request-sweep-app";
import { nativeAgents } from "../../native-agents.js";
import { routeFromHttpRouter } from "../../route-effect.js";

export default routeFromHttpRouter(redPullRequestSweepApp(), nativeAgents);
