import { iosUpdatesApp } from "@repo/service/ios-updates/ios-updates-app";
import { githubActionsKeys } from "@repo/service/ios-updates/publisher-token";
import { routeFromHttpRouter } from "../../route-effect.js";

export default routeFromHttpRouter(iosUpdatesApp({ publisherKeys: githubActionsKeys() }));
