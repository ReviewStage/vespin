import { slackInstallApp } from "@repo/service/slack/slack-install-app";
import { routeFromHttpRouter } from "../../../route-effect.js";

export default routeFromHttpRouter(slackInstallApp());
