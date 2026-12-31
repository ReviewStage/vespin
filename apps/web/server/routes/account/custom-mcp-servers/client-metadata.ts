import { authDeployment } from "@repo/service/auth/auth-deployment";
import { customMcpClientMetadataApp } from "@repo/service/custom-mcp/custom-mcp-app";
import { routeFromHttpRouter } from "../../../route-effect.js";

export default routeFromHttpRouter(
  customMcpClientMetadataApp(new Set(authDeployment(process.env).ownOrigins)),
);
