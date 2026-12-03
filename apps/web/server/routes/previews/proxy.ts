import { agentSandboxLayer } from "@repo/service/agents/terminal/agent-sandbox";
import { previewProxyApp } from "@repo/service/previews/preview-app";
import { Layer } from "effect";
import { agentImage } from "../../native-agents.js";
import { routeFromHttpRouter } from "../../route-effect.js";

export default routeFromHttpRouter(
  previewProxyApp({ sandbox: agentSandboxLayer.pipe(Layer.provide(agentImage)) }),
);
