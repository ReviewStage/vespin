import { resolveBrowserSessionUserId } from "@repo/service/auth/browser-session";
import { slackManagerInstallApp } from "@repo/service/slack/slack-manager-app-install";
import { routeFromHttpRouter } from "../../../route-effect.js";

export default routeFromHttpRouter(
  slackManagerInstallApp({ resolveSessionUserId: resolveBrowserSessionUserId }),
);
