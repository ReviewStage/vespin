import { usageSendsHandler } from "@repo/service/billing/usage-queues";
import { routeFromWebServices } from "../../route-effect.js";

/**
 * The usage-sends queue's consumer, a function of its own that the queue
 * alone invokes: its trigger is written into its `.vc-config.json`
 * (`server/build-output.ts`), and it has no rewrite and no public path. The
 * logic lives in `packages/service/src/billing/usage-queues.ts`.
 */
export default routeFromWebServices(usageSendsHandler);
