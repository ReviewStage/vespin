import { dueChecksHandler } from "@repo/service/due-checks/due-checks";
import { routeFromWebServices } from "../../route-effect.js";

export default routeFromWebServices(dueChecksHandler);
