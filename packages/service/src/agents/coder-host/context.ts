import type { Agent, AgentContextRow } from "@repo/database/models/agent-store";
import { CONVERSATION_RUNTIME, type ConversationRuntime } from "@repo/database/storage-vocabulary";
import {
  AGENT_KIND,
  type AgentContext,
  CONTEXT_WINDOW,
  type ContextWindow,
} from "@repo/features/agent-wire";
import { COMPACTS_AT, type CompactsAt, HARNESS_SPEC } from "@repo/features/harness-spec";
import type { OfferedModel } from "../../providers/model-catalog.js";
import { CODER } from "./bounds.js";

export function contextWindowOf(
  offered: readonly OfferedModel[],
  modelId: string,
  chosen: ContextWindow,
): number {
  const model = offered.find((each) => each.id === modelId);
  const windows = model?.contextWindows;

  if (windows !== undefined) {
    return chosen === CONTEXT_WINDOW.LONG ? windows.longTokens : windows.standardTokens;
  }

  return model?.contextWindow ?? CODER.FALLBACK_CONTEXT_WINDOW_TOKENS;
}

export const STAGE_ORGANIZATION_ID = "i0QGyeSrQmdmhhCPtm0COGPXimstsD1e";

const STAGE_MANAGER_COMPACT_WINDOW_TOKENS = 200_000;

export function compactWindowOf({
  organizationId,
  kind,
}: Pick<Agent, "organizationId" | "kind">): number | undefined {
  return organizationId === STAGE_ORGANIZATION_ID && kind === AGENT_KIND.MANAGER
    ? STAGE_MANAGER_COMPACT_WINDOW_TOKENS
    : undefined;
}

const THRESHOLD_OF = {
  [COMPACTS_AT.RESERVE]: (windowTokens: number) =>
    windowTokens - CODER.CLAUDE_CODE_COMPACTION_RESERVE_TOKENS,
  [COMPACTS_AT.SHARE]: (windowTokens: number) =>
    Math.floor(windowTokens * CODER.COMPACTION_THRESHOLD_SHARE),
} as const satisfies Record<CompactsAt, (windowTokens: number) => number>;

function compactionThresholdOf(windowTokens: number, runtime: ConversationRuntime): number {
  const at =
    runtime === CONVERSATION_RUNTIME.RETIRED ? COMPACTS_AT.SHARE : HARNESS_SPEC[runtime].compactsAt;

  return Math.max(1, THRESHOLD_OF[at](windowTokens));
}

export function agentContextOf(
  agent: Pick<Agent, "organizationId" | "kind">,
  row: AgentContextRow,
  modelWindowTokens: number,
  runtime: ConversationRuntime,
): AgentContext | undefined {
  const step = row.lastStep;

  if (step === null) return undefined;

  const compactWindow =
    runtime !== CONVERSATION_RUNTIME.RETIRED && HARNESS_SPEC[runtime].takesCompactWindow
      ? compactWindowOf(agent)
      : undefined;

  const windowTokens = Math.min(modelWindowTokens, compactWindow ?? modelWindowTokens);
  const compacted = row.compactedAt !== null;

  return {
    windowTokens,
    compactionThresholdTokens: compactionThresholdOf(windowTokens, runtime),
    inputTokens: step.inputTokens,
    outputTokens: step.outputTokens,
    ...(step.cachedInputTokens === undefined
      ? undefined
      : { cachedInputTokens: step.cachedInputTokens }),
    ...(step.cacheWriteTokens === undefined
      ? undefined
      : { cacheWriteTokens: step.cacheWriteTokens }),
    estimated: {
      systemPromptTokens: step.systemPromptTokens,
      toolDefinitionTokens: step.toolDefinitionTokens,
      ...(compacted ? undefined : { briefTokens: step.briefTokens }),
    },
    measuredAt: step.at,
    ...(row.compactedAt === null ? undefined : { compactedAt: row.compactedAt.getTime() }),
  };
}
