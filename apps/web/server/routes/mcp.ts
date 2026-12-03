import { oauthProviderResourceClient } from "@better-auth/oauth-provider/resource-client";
import { workspaceSeams } from "@repo/database/models/workspace-seams";
import { agentBrowserServices } from "@repo/service/agents/browser/agent-browser";
import { agentSandboxLayer } from "@repo/service/agents/terminal/agent-sandbox";
import { auth } from "@repo/service/auth/auth";
import { authDeployment } from "@repo/service/auth/auth-deployment";
import { memberMcpApp, memberMcpAuth } from "@repo/service/member-mcp/app";
import { Layer } from "effect";
import { agentImage, nativeAgents } from "../native-agents.js";
import { routeFromHttpRouter } from "../route-effect.js";

export default routeFromHttpRouter(
  memberMcpApp(
    memberMcpAuth(
      oauthProviderResourceClient(auth).getActions(),
      authDeployment(process.env).baseURL,
    ),
    Layer.mergeAll(agentSandboxLayer, agentBrowserServices).pipe(Layer.provide(agentImage)),
    workspaceSeams(auth.api),
  ),
  nativeAgents,
);
