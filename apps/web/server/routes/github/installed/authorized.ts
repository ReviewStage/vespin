import { resolveBrowserSessionUserId } from "@repo/service/auth/browser-session";
import { githubInstallApp } from "@repo/service/github/github-install-app";
import { nativeAgents } from "../../../native-agents.js";
import { routeFromHttpRouter } from "../../../route-effect.js";

export default routeFromHttpRouter(
  githubInstallApp({ resolveSessionUserId: resolveBrowserSessionUserId }),
  nativeAgents,
);
