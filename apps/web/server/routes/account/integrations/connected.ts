import { resolveBrowserSessionUserId } from "@repo/service/auth/browser-session";
import { integrationsAppSeams } from "@repo/service/integrations/integration-seams";
import { integrationsApp } from "@repo/service/integrations/integrations-app";
import { nativeAgents } from "../../../native-agents.js";
import { routeFromHttpRouter } from "../../../route-effect.js";

export default routeFromHttpRouter(
  integrationsApp({ ...integrationsAppSeams(), resolveSessionUserId: resolveBrowserSessionUserId }),
  nativeAgents,
);
