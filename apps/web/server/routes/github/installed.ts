import { resolveBrowserSessionUserId } from "@repo/service/auth/browser-session";
import { githubInstallApp } from "@repo/service/github/github-install-app";
import { routeFromHttpRouter } from "../../route-effect.js";

/**
 * The App's Setup URL, which GitHub returns the browser to after an install.
 * The logic lives in `packages/service/src/github/github-install-app.ts`.
 */
export default routeFromHttpRouter(
  githubInstallApp({ resolveSessionUserId: resolveBrowserSessionUserId }),
);
