import { agentsApp } from "@repo/service/agents/agents-app";
import { resolveHostedUserId } from "@repo/service/auth/bearer";
import { routeFromHttpRouter } from "../../route-effect.js";

/** One attachment of an inbox item, an image block's picture, served as its bytes to the item's account (GET). The logic lives in `packages/service/src/agents/agents-app.ts`. */
export default routeFromHttpRouter(agentsApp({ resolveUserId: resolveHostedUserId }));
