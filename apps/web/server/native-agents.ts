import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { agentImageFromDirectory } from "@repo/service/agents/coder-host/agent-image";
import { nativeAgentSessionsLayer } from "@repo/service/agents/coder-host/native-agent-sessions";
import { workspaceDriveFillsLayer } from "@repo/service/agents/workspace-drive";
import { localRuntimeOverride } from "@repo/service/local/local-runtime-override";
import { Layer } from "effect";
import { runWeb } from "./runtime.js";

export const agentImage = agentImageFromDirectory(dirname(fileURLToPath(import.meta.url)));

export const nativeAgents = Layer.merge(
  localRuntimeOverride(process.env).nativeAgentSessions ??
    nativeAgentSessionsLayer({ run: runWeb }),
  workspaceDriveFillsLayer(runWeb),
).pipe(Layer.provide(agentImage));
