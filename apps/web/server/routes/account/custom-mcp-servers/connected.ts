import { resolveBrowserSessionUserId } from "@repo/service/auth/browser-session";
import { customMcpApp } from "@repo/service/custom-mcp/custom-mcp-app";
import { routeFromHttpRouter } from "../../../route-effect.js";

export default routeFromHttpRouter(
  customMcpApp({ resolveSessionUserId: resolveBrowserSessionUserId }),
);
