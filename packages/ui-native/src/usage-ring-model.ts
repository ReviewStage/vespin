import { harnessNameOf } from "@repo/features/agent-runtime-models";
import { percentWords } from "@repo/features/plan-usage-model";
import type { PlanRing } from "@repo/features/provider-room-model";

const FULL_PERCENT = 100;

export function usageRingShare(usedPercent: number): number {
  return Math.min(usedPercent / FULL_PERCENT, 1);
}

export function usageRingsHeard(rings: readonly PlanRing[]): string {
  return rings
    .map(({ provider, usedPercent }) => `${harnessNameOf(provider)} ${percentWords(usedPercent)}`)
    .join(", ");
}
