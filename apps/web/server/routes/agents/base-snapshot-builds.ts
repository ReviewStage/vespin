import { baseSnapshotBuildsHandler } from "@repo/service/agents/base-snapshots";
import { agentImage } from "../../native-agents.js";
import { routeFromWebServices } from "../../route-effect.js";

export default routeFromWebServices((services) => baseSnapshotBuildsHandler(services, agentImage));
