import { resolveBrowserSessionUserId } from "@repo/service/auth/browser-session";
import { linearInstallApp } from "@repo/service/triggers/linear/linear-install-app";
import { routeFromHttpRouter } from "../../../route-effect.js";

export default routeFromHttpRouter(
  linearInstallApp({ resolveSessionUserId: resolveBrowserSessionUserId }),
);
