import type { PlanUsage, SubscriptionKeySummary } from "@repo/features/provider-key-wire";
import { agoText } from "@repo/features/time-format";
import { PROGRESS_TONE } from "@repo/ui";
import type { UsageMeterRow } from "./usage-meters.js";

const MINUTES = { HOUR: 60, DAY: 24 * 60, WEEK: 7 * 24 * 60 } as const;

const STALE_MS = 15 * 60 * 1000;

const JUST_NOW_MS = 60 * 1000;

const FULL_PERCENT = 100;

function lengthLabel(windowMins: number | undefined): string {
  if (windowMins === undefined) return "Limit";

  if (windowMins === MINUTES.WEEK) return "Weekly";

  if (windowMins === MINUTES.DAY) return "Daily";

  if (windowMins % MINUTES.DAY === 0) return `${String(windowMins / MINUTES.DAY)}-day`;

  if (windowMins % MINUTES.HOUR === 0) return `${String(windowMins / MINUTES.HOUR)}-hour`;

  return `${String(windowMins)}-minute`;
}

function windowLabel(window: PlanUsage): string {
  const length = lengthLabel(window.windowMins);

  return window.model === undefined ? length : `${length} (${window.model})`;
}

function resetOf(window: PlanUsage): number | undefined {
  const { resetsAt } = window;

  return resetsAt === undefined || Number.isNaN(new Date(resetsAt).getTime())
    ? undefined
    : resetsAt;
}

function windowRow(window: PlanUsage, stopAtPercent: number | undefined): UsageMeterRow {
  const stopsAt = window.model === undefined ? stopAtPercent : undefined;
  const full = Math.min(stopsAt ?? FULL_PERCENT, FULL_PERCENT);

  return {
    label: windowLabel(window),
    usedPercent: window.usedPercent,
    resetsAt: resetOf(window),
    tone: window.usedPercent >= full ? PROGRESS_TONE.ATTENTION : PROGRESS_TONE.WORKING,
    stopAtPercent: stopsAt,
  };
}

export interface PlanUsageMeters {
  readonly rows: readonly UsageMeterRow[];
  readonly updated?: string;
  readonly heard?: string;
}

function updatedWords(heardAt: number, now: number): string {
  return now - heardAt < JUST_NOW_MS ? "Updated just now" : `Updated ${agoText(heardAt, now)}`;
}

export function planUsageMeters(
  plan: SubscriptionKeySummary,
  now: number,
): PlanUsageMeters | undefined {
  const windows = plan.usageWindows ?? (plan.usage === undefined ? [] : [plan.usage]);

  if (windows.length === 0) return undefined;
  const stopAt = plan.stopAtPercent ?? undefined;
  const rows = windows.map((window) => windowRow(window, stopAt));
  const heardAt = plan.usageHeardAt;

  if (heardAt === undefined) return { rows };
  const updated = updatedWords(heardAt, now);

  return now - heardAt > STALE_MS ? { rows, updated, heard: updated } : { rows, updated };
}
