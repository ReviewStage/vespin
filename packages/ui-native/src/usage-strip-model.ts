import type { CredentialProvider } from "@repo/features/agent-credentials-model";
import { harnessNameOf } from "@repo/features/agent-runtime-models";
import { usedPercentAt } from "@repo/features/plan-usage-model";
import { meterPercent, meterWords, type UsageDisplay } from "@repo/features/usage-display";
import { usageRingShare } from "./usage-ring-model.js";

const MOST_COLUMNS = 3;

export interface UsageStripMeter {
  readonly id: string;
  readonly provider: CredentialProvider;
  readonly label: string;
  readonly words: string;
  readonly share: number;
}

export function usageStripMeters(
  { inSidebar, mode, windows }: UsageDisplay,
  now: number,
): readonly UsageStripMeter[] {
  if (!inSidebar) return [];

  return windows
    .filter(({ pinned }) => pinned)
    .map(({ id, provider, shortLabel, row }) => {
      const used = usedPercentAt(row, now);

      return {
        id,
        provider,
        label: shortLabel,
        words: meterWords(used, mode),
        share: usageRingShare(meterPercent(used, mode)),
      };
    });
}

export function usageStripColumns(count: number, large: boolean): number {
  if (large) return 1;

  return count === MOST_COLUMNS + 1 ? 2 : Math.min(count, MOST_COLUMNS);
}

export function usageStripHeard(meters: readonly UsageStripMeter[]): string {
  return meters
    .map(({ provider, label, words }) => `${harnessNameOf(provider)} ${label} ${words}`)
    .join(", ");
}
