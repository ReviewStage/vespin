import { resolveBrowserSessionUserId } from "@repo/service/auth/browser-session";
import { githubInstallApp } from "@repo/service/github/github-install-app";
import { routeFromHttpRouter } from "../../route-effect.js";

/**
 * Sends the browser to GitHub to install our GitHub App. The logic lives
 * in `packages/service/src/github/github-install-app.ts`, over the `GitHubApp` the web runtime
 * builds.
 */
export default routeFromHttpRouter(
  githubInstallApp({ resolveSessionUserId: resolveBrowserSessionUserId }),
);
