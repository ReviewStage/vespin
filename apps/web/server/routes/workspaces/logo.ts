import { workspaceLogoApp } from "@repo/service/accounts/workspace-logo";
import { routeFromHttpRouter } from "../../route-effect.js";

export default routeFromHttpRouter(workspaceLogoApp());
