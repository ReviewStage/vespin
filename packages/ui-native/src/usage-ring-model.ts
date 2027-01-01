import { harnessNameOf } from "@repo/features/agent-runtime-models";
import { percentWords } from "@repo/features/plan-usage-model";
import type { PlanRing } from "@repo/features/provider-room-model";
import { STATUS_TONE, type StatusTone } from "./tokens/status-tone.js";

const NEAR_PERCENT = 80;

const FULL_PERCENT = 100;

export function usageRingTone({ usedPercent, full }: Omit<PlanRing, "provider">): StatusTone {
  if (full || usedPercent >= FULL_PERCENT) return STATUS_TONE.DANGER;

  return usedPercent >= NEAR_PERCENT ? STATUS_TONE.ATTENTION : STATUS_TONE.NEUTRAL;
}

export function usageRingShare(usedPercent: number): number {
  return Math.min(usedPercent / FULL_PERCENT, 1);
}

export function usageRingsHeard(rings: readonly PlanRing[]): string {
  return rings
    .map(({ provider, usedPercent }) => `${harnessNameOf(provider)} ${percentWords(usedPercent)}`)
    .join(", ");
}
