import type { AgentContext } from "./agent-wire.js";
import { formatCompact } from "./number-format.js";

export const USAGE_WORDS = {
  USAGE: "Usage",
  MANAGER_COST: "This Manager's cost",
  AGENT_COST: "This agent's cost",
} as const;

export function contextShare(context: AgentContext): number {
  return context.inputTokens / context.windowTokens;
}

export function contextPercent(context: AgentContext): number {
  return Math.round(contextShare(context) * 100);
}

export function contextFullLine(context: AgentContext): string {
  return `Context ${contextPercent(context)}% full`;
}

export function contextTotalLine(context: AgentContext): string {
  return `${formatCompact(context.inputTokens)} / ${formatCompact(context.windowTokens)} tokens`;
}
