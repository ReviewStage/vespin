import { workspacesApp } from "@repo/service/accounts/workspaces-app";
import { resolveHostedUserId } from "@repo/service/auth/bearer";
import { routeFromHttpRouter } from "../../route-effect.js";

/** One workspace's photo, served as its bytes to a member of it (GET). The logic lives in `packages/service/src/accounts/workspaces-app.ts`. */
export default routeFromHttpRouter(workspacesApp({ resolveUserId: resolveHostedUserId }));
