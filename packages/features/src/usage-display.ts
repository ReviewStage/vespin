import type { UnparsedWireValue } from "@repo/wire";
import { Option, Schema } from "effect";
import { type CredentialProvider, HARNESSES_DRAWN } from "./agent-credentials-model.js";
import {
  countsForPlan,
  type PlanUsageRow,
  percentWords,
  planWindowRow,
  planWindows,
} from "./plan-usage-model.js";
import type { PlanUsage, ProviderKeysAnswer, SubscriptionKeySummary } from "./provider-key-wire.js";
import { planInUse } from "./provider-room-model.js";

export const USAGE_DISPLAY_MODE = {
  USED: "used",
  REMAINING: "remaining",
} as const;

export type UsageDisplayMode = (typeof USAGE_DISPLAY_MODE)[keyof typeof USAGE_DISPLAY_MODE];

export const USAGE_DISPLAY_MODE_LIST: readonly UsageDisplayMode[] = [
  USAGE_DISPLAY_MODE.USED,
  USAGE_DISPLAY_MODE.REMAINING,
];

export const USAGE_DISPLAY_MODE_LABEL = {
  [USAGE_DISPLAY_MODE.USED]: "Used",
  [USAGE_DISPLAY_MODE.REMAINING]: "Remaining",
} as const satisfies Record<UsageDisplayMode, string>;

export const USAGE_PREFERENCE_DEFAULT = {
  IN_SIDEBAR: true,
  DISPLAY_MODE: USAGE_DISPLAY_MODE.USED,
} as const;

const USAGE_LIST_MAX = 256;

const USAGE_ID_MAX_CHARS = 256;

const FIVE_HOURS_MINS = 5 * 60;

const FULL_PERCENT = 100;

export const usageListJson = Schema.fromJsonString(
  Schema.Array(Schema.String.check(Schema.isMaxLength(USAGE_ID_MAX_CHARS))).check(
    Schema.isMaxLength(USAGE_LIST_MAX),
  ),
);

const decodeUsageList = Schema.decodeUnknownOption(usageListJson);

function usageListFrom(stored: UnparsedWireValue): readonly string[] | undefined {
  return Option.getOrUndefined(decodeUsageList(stored));
}

export interface StoredUsagePreferences {
  readonly usageInSidebar?: boolean | undefined;
  readonly usageDisplayMode?: UsageDisplayMode | undefined;
  readonly pinnedUsageWindows?: string | undefined;
  readonly usageProviderOrder?: string | undefined;
}

interface UsageWindow {
  readonly id: string;
  readonly provider: CredentialProvider;
  readonly planId: string;
  readonly windowMins: number | undefined;
  readonly pinned: boolean;
  readonly row: PlanUsageRow;
}

export interface UsageDisplay {
  readonly inSidebar: boolean;
  readonly mode: UsageDisplayMode;
  readonly providers: readonly CredentialProvider[];
  readonly windows: readonly UsageWindow[];
}

function windowId(provider: CredentialProvider, { windowMins, model }: PlanUsage): string {
  return [provider, windowMins ?? "", ...(model === undefined ? [] : [model])].join(":");
}

function providersInOrder(stored: string | undefined): readonly CredentialProvider[] {
  const placed = (usageListFrom(stored) ?? []).flatMap(
    (id) => HARNESSES_DRAWN.find((provider) => provider === id) ?? [],
  );

  return [...new Set([...placed, ...HARNESSES_DRAWN])];
}

function providerWindows(
  plan: SubscriptionKeySummary,
  provider: CredentialProvider,
  pins: readonly string[] | undefined,
): readonly UsageWindow[] {
  const windows = planWindows(plan);

  const pinnedByDefault = windows.find(
    (window) => window.windowMins === FIVE_HOURS_MINS && countsForPlan(plan, window),
  );

  return windows.map((window) => {
    const id = windowId(provider, window);

    return {
      id,
      provider,
      planId: plan.id,
      windowMins: window.windowMins,
      pinned: pins === undefined ? window === pinnedByDefault : pins.includes(id),
      row: planWindowRow(plan, window),
    };
  });
}

export function usageDisplay(
  answer: Pick<ProviderKeysAnswer, "subscriptions">,
  stored: StoredUsagePreferences,
  now: number,
): UsageDisplay {
  const providers = providersInOrder(stored.usageProviderOrder);
  const pins = usageListFrom(stored.pinnedUsageWindows);

  return {
    inSidebar: stored.usageInSidebar ?? USAGE_PREFERENCE_DEFAULT.IN_SIDEBAR,
    mode: stored.usageDisplayMode ?? USAGE_PREFERENCE_DEFAULT.DISPLAY_MODE,
    providers,
    windows: providers.flatMap((provider) => {
      const plan = planInUse(answer, provider, now);

      return plan === undefined ? [] : providerWindows(plan, provider, pins);
    }),
  };
}

export function usagePinToggled(
  { windows }: Pick<UsageDisplay, "windows">,
  stored: string | undefined,
  id: string,
): string {
  const pins =
    usageListFrom(stored) ?? windows.flatMap((window) => (window.pinned ? [window.id] : []));

  return JSON.stringify(pins.includes(id) ? pins.filter((pin) => pin !== id) : [...pins, id]);
}

export const USAGE_MOVE = { UP: -1, DOWN: 1 } as const;

export type UsageMove = (typeof USAGE_MOVE)[keyof typeof USAGE_MOVE];

export function usageProviderMoved(
  { providers }: Pick<UsageDisplay, "providers">,
  shown: readonly CredentialProvider[],
  provider: CredentialProvider,
  move: UsageMove,
): string | undefined {
  const order = providers.filter((one) => shown.includes(one));
  const to = order[order.indexOf(provider) + move];

  if (to === undefined) return undefined;

  return JSON.stringify(
    providers.filter((one) => one !== provider).toSpliced(providers.indexOf(to), 0, provider),
  );
}

export function meterPercent(usedPercent: number, mode: UsageDisplayMode): number {
  return mode === USAGE_DISPLAY_MODE.REMAINING
    ? Math.max(0, FULL_PERCENT - Math.round(usedPercent))
    : usedPercent;
}

export function meterWords(usedPercent: number, mode: UsageDisplayMode): string {
  const words = percentWords(meterPercent(usedPercent, mode));

  return mode === USAGE_DISPLAY_MODE.REMAINING ? `${words} left` : words;
}
