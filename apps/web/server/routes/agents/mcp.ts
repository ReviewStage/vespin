import { agentBrowserServices } from "@repo/service/agents/browser/agent-browser";
import { sandboxDesktopServices } from "@repo/service/agents/desktop/sandbox-desktop";
import { agentSandboxLayer } from "@repo/service/agents/terminal/agent-sandbox";
import { workspaceMcpApp } from "@repo/service/agents/workspace-mcp/app";
import { Layer } from "effect";
import { agentImage, nativeAgents } from "../../native-agents.js";
import { routeFromHttpRouter } from "../../route-effect.js";
import { webAgentSandboxDoor } from "../../runtime.js";

export default routeFromHttpRouter(
  workspaceMcpApp({
    sandbox: webAgentSandboxDoor,
    browser: agentBrowserServices.pipe(Layer.provide(agentImage)),
    agentSandbox: agentSandboxLayer.pipe(Layer.provide(agentImage)),
    desktop: sandboxDesktopServices.pipe(Layer.provide(agentImage)),
  }),
  nativeAgents,
);
