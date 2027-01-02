import type { CredentialProvider } from "@repo/features/agent-credentials-model";
import { harnessNameOf } from "@repo/features/agent-runtime-models";
import { percentWords } from "@repo/features/plan-usage-model";
import {
  meterPercent,
  meterWords,
  type UsageDisplay,
  usageSidebarLines,
} from "@repo/features/usage-display";
import { usageRingShare } from "./usage-ring-model.js";

const LEAST_ROOM_FOR_BARS = [176, 176, 264] as const;

const UNIT_CHARS_BESIDE_BAR = 5;

export interface UsageStripMeter {
  readonly id: string;
  readonly provider: CredentialProvider;
  readonly words: string;
  readonly unit: string;
  readonly heard: string;
  readonly share: number;
  readonly full: boolean;
}

export type UsageStripLines = readonly (readonly UsageStripMeter[])[];

export function usageStripLines(display: UsageDisplay): UsageStripLines {
  const { mode } = display;

  return usageSidebarLines(display).map((pins) =>
    pins.map(({ id, provider, unit, row }) => {
      const percent = meterPercent(row.usedPercent, mode);

      return {
        id,
        provider,
        words: percentWords(percent),
        unit,
        heard: `${harnessNameOf(provider)} ${row.label} ${meterWords(row.usedPercent, mode)}`,
        share: usageRingShare(percent),
        full: row.full === true,
      };
    }),
  );
}

export function usageStripMarkLeads(lines: UsageStripLines): boolean {
  return lines.every((line) => line.every(({ provider }) => provider === line[0]?.provider));
}

export function usageStripHasBars(
  lines: UsageStripLines,
  width: number,
  textScale: number,
): boolean {
  const least = LEAST_ROOM_FOR_BARS[Math.max(...lines.map((line) => line.length)) - 1];

  return (
    least !== undefined &&
    width / textScale >= least &&
    lines.every((line) => line.every(({ unit }) => unit.length <= UNIT_CHARS_BESIDE_BAR))
  );
}

export function usageStripHeard(lines: UsageStripLines): string {
  return lines
    .flat()
    .map(({ heard }) => heard)
    .join(", ");
}
