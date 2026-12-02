import { agentsApp } from "@repo/service/agents/agents-app";
import { resolveHostedUserId } from "@repo/service/auth/bearer";
import { routeFromHttpRouter } from "../../route-effect.js";

/** One coding agent's pull request's images (GET): one image its overview names, re-signed on the App's token where it is an upload. The logic lives in `packages/service/src/agents/agents-app.ts`. */
export default routeFromHttpRouter(agentsApp({ resolveUserId: resolveHostedUserId }));
