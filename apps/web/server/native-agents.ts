import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { agentImageFromDirectory } from "@repo/service/agents/coder-host/agent-image";
import { nativeAgentSessionsLayer } from "@repo/service/agents/coder-host/native-agent-sessions";
import { workspaceDriveFillsLayer } from "@repo/service/agents/workspace-drive";
import { Layer } from "effect";
import { runWeb } from "./runtime.js";

export const agentImage = agentImageFromDirectory(dirname(fileURLToPath(import.meta.url)));

// Note that the sessions are handed the drive's fills, not only set beside them, since a launch runs in the context they captured as they were built.
export const nativeAgents = nativeAgentSessionsLayer({ run: runWeb }).pipe(
  Layer.provideMerge(workspaceDriveFillsLayer(runWeb)),
  Layer.provide(agentImage),
);
