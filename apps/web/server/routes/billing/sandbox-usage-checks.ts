import { sandboxUsageChecksHandler } from "@repo/service/billing/usage-queues";
import { routeFromWebServices } from "../../route-effect.js";

export default routeFromWebServices(sandboxUsageChecksHandler);
