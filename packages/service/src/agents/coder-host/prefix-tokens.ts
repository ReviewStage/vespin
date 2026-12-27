import { AGY_EAGER_TOOL, type Harness, RUNNER_HARNESS } from "@repo/agent-runner/protocol";
import { GATEWAY_TOOL_LIST } from "../../integrations/tool-gateway.js";
import { type CatalogTool, listedTool, loadsFirst, offeredTools } from "../tool-catalog/catalog.js";
import type { AgentStanding } from "../tool-catalog/gates.js";
import type { PrefixTokens } from "./turn-context.js";

const BYTES_PER_TOKEN = 4;

export function estimatedTokens(bytes: number): number {
  return Math.ceil(bytes / BYTES_PER_TOKEN);
}

const AGY_EAGER: ReadonlySet<string> = new Set(Object.values(AGY_EAGER_TOOL));

interface UpfrontTools {
  readonly ours: (tool: CatalogTool, standing: AgentStanding) => boolean;
  readonly gateway: boolean;
}

const UPFRONT_TOOLS = {
  [RUNNER_HARNESS.CLAUDE_CODE]: { ours: loadsFirst, gateway: true },
  [RUNNER_HARNESS.CODEX]: { ours: () => false, gateway: false },
  [RUNNER_HARNESS.CURSOR]: { ours: () => true, gateway: true },
  [RUNNER_HARNESS.GEMINI]: { ours: (tool) => AGY_EAGER.has(tool.name), gateway: false },
} as const satisfies Record<Harness, UpfrontTools>;

export function prefixTokensOf(
  text: string,
  harness: Harness,
  standing: AgentStanding,
  connected: boolean,
): PrefixTokens {
  const upfront: UpfrontTools = UPFRONT_TOOLS[harness];

  const definitions = [
    ...offeredTools(standing)
      .filter((tool) => upfront.ours(tool, standing))
      .map((tool) => ({ name: tool.name, ...listedTool(tool, standing) })),
    ...(connected && upfront.gateway ? GATEWAY_TOOL_LIST : []),
  ].map(({ name, description, inputSchema }) => JSON.stringify({ name, description, inputSchema }));

  return {
    systemPrompt: estimatedTokens(Buffer.byteLength(text)),
    toolDefinitions: estimatedTokens(Buffer.byteLength(definitions.join(""))),
  };
}
