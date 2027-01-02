import type { KeyRing } from "@repo/database/models/provider-key-seal";
import {
  listAccountProviderKeyRows,
  type ProviderKeyRow,
} from "@repo/database/models/provider-key-store";
import { HARNESS_SPEC, harnessOfProvider } from "@repo/features/harness-spec";
import {
  CONNECTED_PROVIDER_KEY_STATUSES,
  PLAN_NAME,
  type PlanUsage,
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_STATUS,
  planLimitResetsAt,
  planStanding,
} from "@repo/features/provider-key-wire";
import { Clock, Effect, Result } from "effect";
import { hostedStoreOrUnavailable } from "../http/http-effect.js";
import { hostedKeyRing } from "../orpc/base.js";
import { retiredChatGptRow } from "./chatgpt-credentials.js";
import { openStoredProviderKey } from "./own-api-key.js";
import { refreshStalePlanUsage, usageDue } from "./plan-usage-refresh.js";
import type { SettingReach } from "./setting-writes.js";

export function usageOf(row: ProviderKeyRow, now: number): readonly PlanUsage[] {
  return (row.usageWindows ?? [])
    .filter((window) => window.resetsAt === undefined || window.resetsAt > now)
    .map((window) => ({
      ...window,
      usedPercent: Math.min(Math.max(window.usedPercent, 0), 100),
    }))
    .toSorted(
      (a, b) =>
        (a.windowMins ?? Infinity) - (b.windowMins ?? Infinity) ||
        Number(a.model !== undefined) - Number(b.model !== undefined),
    );
}

export function standingOf(ring: KeyRing, userId: string, row: ProviderKeyRow, now: number) {
  const readable = Result.isSuccess(openStoredProviderKey(ring, userId, row));

  return {
    status: readable ? planStanding(row, now) : PROVIDER_KEY_STATUS.UNREADABLE,
    limitResetsAt: readable ? planLimitResetsAt(row, now) : undefined,
  };
}

const isoOf = (at: number): string => new Date(at).toISOString();

function planReading(ring: KeyRing, userId: string, row: ProviderKeyRow, now: number) {
  const { status, limitResetsAt } = standingOf(ring, userId, row, now);

  return {
    id: row.id,
    provider: row.provider,
    kind: row.kind,
    ...(row.label === null ? undefined : { label: row.label }),
    ...(row.accountEmail === null ? undefined : { accountEmail: row.accountEmail }),
    status,
    forAgents: row.forAgents,
    ...(row.stopAtPercent === null ? undefined : { stopAtPercent: row.stopAtPercent }),
    ...(limitResetsAt === undefined ? undefined : { limitResetsAt: isoOf(limitResetsAt) }),
    usageWindows: usageOf(row, now).map(({ usedPercent, windowMins, model, resetsAt }) => ({
      usedPercent,
      ...(windowMins === undefined ? undefined : { windowMins }),
      ...(model === undefined ? undefined : { model }),
      ...(resetsAt === undefined ? undefined : { resetsAt: isoOf(resetsAt) }),
    })),
    ...(row.usageHeardAt === null ? undefined : { usageHeardAt: row.usageHeardAt.toISOString() }),
    ...(row.resetCredits === null ? undefined : { resetCredits: row.resetCredits.count }),
  };
}

export function plansNamed(rows: readonly ProviderKeyRow[], named: string) {
  const wanted = named.trim().toLowerCase();

  return rows.filter((row) =>
    [row.id, row.provider, planTitle(row)].some((each) => each.toLowerCase() === wanted),
  );
}

export function planTitle(row: ProviderKeyRow): string {
  return (
    row.label ??
    row.accountEmail ??
    (row.kind === PROVIDER_KEY_KIND.API_KEY
      ? HARNESS_SPEC[harnessOfProvider(row.provider)].keyName
      : PLAN_NAME[row.provider])
  );
}

export const connectedPlans = /* @__PURE__ */ Effect.fnUntraced(function* (reach: SettingReach) {
  const { userId } = reach.db;
  const ring = yield* hostedKeyRing;

  const rows = yield* hostedStoreOrUnavailable(
    listAccountProviderKeyRows(userId, reach.workspaceId),
  );

  return rows.filter(
    (row) => row.kind !== PROVIDER_KEY_KIND.CHATGPT_OAUTH || !retiredChatGptRow(ring, userId, row),
  );
});

export const planUsageRead = /* @__PURE__ */ Effect.fnUntraced(function* (reach: SettingReach) {
  const { userId } = reach.db;
  const ring = yield* hostedKeyRing;
  const stood = yield* connectedPlans(reach);
  const asking = yield* Clock.currentTimeMillis;

  const asked = yield* refreshStalePlanUsage(
    userId,
    stood.filter(
      (row) => CONNECTED_PROVIDER_KEY_STATUSES.includes(row.status) && usageDue(row, asking),
    ),
  );

  const rows = asked ? yield* connectedPlans(reach) : stood;
  const now = yield* Clock.currentTimeMillis;

  return rows.map((row) => planReading(ring, userId, row, now));
});
