import { workspaceDriveBuildsHandler } from "@repo/service/agents/workspace-drive-builds";
import { nativeAgents } from "../../native-agents.js";
import { routeFromWebServices } from "../../route-effect.js";

export default routeFromWebServices(workspaceDriveBuildsHandler, nativeAgents);
