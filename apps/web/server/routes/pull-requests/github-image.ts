import { resolveHostedUserId } from "@repo/service/auth/bearer";
import { pullRequestsApp } from "@repo/service/github/pull-requests-app";
import { routeFromHttpRouter } from "../../route-effect.js";

export default routeFromHttpRouter(pullRequestsApp({ resolveUserId: resolveHostedUserId }));
