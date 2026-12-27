import { contextPercent } from "@repo/features/agent-usage-model";
import { AGENT_BRIEF, type AgentBrief, type AgentContext } from "@repo/features/agent-wire";
import { formatCompact } from "@repo/features/number-format";
import { agoText } from "@repo/features/time-format";

export const CONTEXT_LEVEL = {
  ROOM: "room",
  NEAR: "near",
  OVER: "over",
} as const;

export type ContextLevel = (typeof CONTEXT_LEVEL)[keyof typeof CONTEXT_LEVEL];

const NEAR_SHARE = 0.1;

const BRIEF_LABEL = {
  [AGENT_BRIEF.DESCRIPTION]: "Description",
  [AGENT_BRIEF.PROMPT]: "Prompt",
  [AGENT_BRIEF.BLANK]: "First message",
} as const satisfies Record<AgentBrief, string>;

export interface ContextFigure {
  readonly label: string;
  readonly value: string;
}

export function contextLevel(context: AgentContext): ContextLevel {
  const { inputTokens, compactionThresholdTokens, windowTokens } = context;

  if (inputTokens >= compactionThresholdTokens) return CONTEXT_LEVEL.OVER;

  if (inputTokens >= compactionThresholdTokens - NEAR_SHARE * windowTokens) {
    return CONTEXT_LEVEL.NEAR;
  }

  return CONTEXT_LEVEL.ROOM;
}

export function contextHint(context: AgentContext): string {
  const used = `${contextPercent(context)}% of context used`;

  return contextLevel(context) === CONTEXT_LEVEL.ROOM ? used : `${used}, near the limit`;
}

export function contextRows(context: AgentContext, brief: AgentBrief | undefined): ContextFigure[] {
  const { systemPromptTokens, toolDefinitionTokens, briefTokens } = context.estimated;

  const rows = [
    { label: "System prompt", tokens: systemPromptTokens },
    { label: "Tool definitions", tokens: toolDefinitionTokens },
  ].filter((row) => row.tokens > 0);

  if (briefTokens !== undefined) {
    rows.push({ label: BRIEF_LABEL[brief ?? AGENT_BRIEF.DESCRIPTION], tokens: briefTokens });
  }

  const named = rows.reduce((sum, row) => sum + row.tokens, 0);
  const scale = named > context.inputTokens ? context.inputTokens / named : 1;
  const fitted = rows.map((row) => ({ ...row, tokens: Math.round(row.tokens * scale) }));
  const left = context.inputTokens - fitted.reduce((sum, row) => sum + row.tokens, 0);
  fitted.push({ label: "Conversation", tokens: Math.max(0, left) });

  return fitted.map((row) => ({ label: row.label, value: formatCompact(row.tokens) }));
}

export function contextStats(context: AgentContext, now: number): ContextFigure[] {
  const stats: ContextFigure[] = [];

  if (context.cachedInputTokens !== undefined) {
    stats.push({ label: "Read from cache", value: formatCompact(context.cachedInputTokens) });
  }

  if (context.cacheWriteTokens !== undefined && context.cacheWriteTokens > 0) {
    stats.push({ label: "Written to cache", value: formatCompact(context.cacheWriteTokens) });
  }

  stats.push({ label: "Last step's output", value: formatCompact(context.outputTokens) });

  const thresholdPercent = Math.round(
    (context.compactionThresholdTokens / context.windowTokens) * 100,
  );

  stats.push({
    label: "Compacts at",
    value: `${formatCompact(context.compactionThresholdTokens)} (${thresholdPercent}%)`,
  });

  if (context.compactedAt !== undefined) {
    stats.push({ label: "Last compacted", value: agoText(context.compactedAt, now) });
  }

  return stats;
}
