import { AGY_EAGER_TOOL, type Harness } from "@repo/agent-runner/protocol";
import { HARNESS_SPEC, UPFRONT_TOOLS, type UpfrontTools } from "@repo/features/harness-spec";
import { GATEWAY_TOOL_LIST } from "../../integrations/tool-gateway.js";
import { type CatalogTool, listedTool, loadsFirst, offeredTools } from "../tool-catalog/catalog.js";
import type { AgentStanding } from "../tool-catalog/gates.js";
import type { PrefixTokens } from "./turn-context.js";

const BYTES_PER_TOKEN = 4;

export function estimatedTokens(bytes: number): number {
  return Math.ceil(bytes / BYTES_PER_TOKEN);
}

const AGY_EAGER: ReadonlySet<string> = new Set(Object.values(AGY_EAGER_TOOL));

const LOADS_UPFRONT = {
  [UPFRONT_TOOLS.LOADED_FIRST]: loadsFirst,
  [UPFRONT_TOOLS.NONE]: () => false,
  [UPFRONT_TOOLS.EVERY]: () => true,
  [UPFRONT_TOOLS.AGY_EAGER]: (tool) => AGY_EAGER.has(tool.name),
} as const satisfies Record<UpfrontTools, (tool: CatalogTool, standing: AgentStanding) => boolean>;

export function prefixTokensOf(
  text: string,
  harness: Harness,
  standing: AgentStanding,
  connected: boolean,
): PrefixTokens {
  const { ours, gateway } = HARNESS_SPEC[harness].upfrontTools;
  const loadsUpfront: (tool: CatalogTool, standing: AgentStanding) => boolean = LOADS_UPFRONT[ours];

  const definitions = [
    ...offeredTools(standing)
      .filter((tool) => loadsUpfront(tool, standing))
      .map((tool) => ({ name: tool.name, ...listedTool(tool, standing) })),
    ...(connected && gateway ? GATEWAY_TOOL_LIST : []),
  ].map(({ name, description, inputSchema }) => JSON.stringify({ name, description, inputSchema }));

  return {
    systemPrompt: estimatedTokens(Buffer.byteLength(text)),
    toolDefinitions: estimatedTokens(Buffer.byteLength(definitions.join(""))),
  };
}
