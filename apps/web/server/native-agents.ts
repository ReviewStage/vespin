import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { agentImageFromDirectory } from "@repo/service/agents/base-snapshots";
import { nativeAgentSessionsLayer } from "@repo/service/agents/coder-host/native-agent-sessions";
import { Layer } from "effect";
import { runWeb } from "./runtime.js";

export const agentImage = agentImageFromDirectory(dirname(fileURLToPath(import.meta.url)));

export const nativeAgents = nativeAgentSessionsLayer({ run: runWeb }).pipe(
  Layer.provide(agentImage),
);
