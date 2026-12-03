import { sandboxReleasesHandler } from "@repo/service/agents/session-sandboxes";
import { routeFromWebServices } from "../../route-effect.js";

export default routeFromWebServices(sandboxReleasesHandler);
