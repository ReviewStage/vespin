import { gitProxyApp } from "@repo/service/agents/sandbox-git-proxy-app";
import { routeFromHttpRouter } from "../../route-effect.js";

export default routeFromHttpRouter(gitProxyApp());
