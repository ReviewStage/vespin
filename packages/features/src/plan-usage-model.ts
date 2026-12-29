import type { PlanUsage, ProviderKeysAnswer, SubscriptionKeySummary } from "./provider-key-wire.js";
import { agoText } from "./time-format.js";

export interface PlanUsageRow {
  readonly label: string;
  readonly usedPercent: number;
  readonly resetsAt?: number | undefined;
  readonly full?: boolean | undefined;
  readonly stopAtPercent?: number | undefined;
}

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

export function percentWords(usedPercent: number): string {
  return `${String(Math.round(usedPercent))}%`;
}

function windowRow(window: PlanUsage, stopAtPercent: number | undefined): PlanUsageRow {
  const stopsAt = window.model === undefined ? stopAtPercent : undefined;

  return {
    label: windowLabel(window),
    usedPercent: window.usedPercent,
    resetsAt: resetOf(window),
    full: window.usedPercent >= Math.min(stopsAt ?? FULL_PERCENT, FULL_PERCENT),
    stopAtPercent: stopsAt,
  };
}

export interface PlanUsageMeters {
  readonly rows: readonly PlanUsageRow[];
  readonly updated?: string;
  readonly heard?: string;
}

function updatedWords(heardAt: number, now: number): string {
  return now - heardAt < JUST_NOW_MS ? "Updated just now" : `Updated ${agoText(heardAt, now)}`;
}

function planWindows(plan: SubscriptionKeySummary): readonly PlanUsage[] {
  return plan.usageWindows ?? (plan.usage === undefined ? [] : [plan.usage]);
}

export function fullestPercent(plan: SubscriptionKeySummary, now: number): number | undefined {
  const used = planWindows(plan).flatMap(({ model, resetsAt, usedPercent }) => {
    if (model !== undefined) return [];

    return [resetsAt !== undefined && resetsAt <= now ? 0 : usedPercent];
  });

  return used.length === 0 ? undefined : Math.max(...used);
}

export function fullestLimitWords(plan: SubscriptionKeySummary): string | undefined {
  const [fullest] = planWindows(plan).toSorted((a, b) => b.usedPercent - a.usedPercent);

  if (fullest === undefined) return undefined;
  const { windowMins, model, usedPercent } = fullest;
  const length = windowMins === undefined ? "" : `${lengthLabel(windowMins).toLowerCase()} `;
  const on = model === undefined ? "" : `${model} `;

  return `${percentWords(usedPercent)} of ${length}${on}limit`;
}

export function usageHeardSince(
  answer: Pick<ProviderKeysAnswer, "subscriptions">,
  plan: Pick<SubscriptionKeySummary, "id" | "usageHeardAt">,
): boolean {
  const heardAt = answer.subscriptions?.find((one) => one.id === plan.id)?.usageHeardAt;

  return heardAt !== undefined && heardAt > (plan.usageHeardAt ?? Number.NEGATIVE_INFINITY);
}

export function planUsageMeters(
  plan: SubscriptionKeySummary,
  now: number,
): PlanUsageMeters | undefined {
  const windows = planWindows(plan);

  if (windows.length === 0) return undefined;
  const stopAt = plan.stopAtPercent ?? undefined;
  const rows = windows.map((window) => windowRow(window, stopAt));
  const heardAt = plan.usageHeardAt;

  if (heardAt === undefined) return { rows };
  const updated = updatedWords(heardAt, now);

  return now - heardAt > STALE_MS ? { rows, updated, heard: updated } : { rows, updated };
}
