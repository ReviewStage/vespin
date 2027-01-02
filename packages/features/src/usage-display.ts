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

const HOUR_MINS = 60;

const DAY_MINS = 24 * HOUR_MINS;

const WEEK_MINS = 7 * DAY_MINS;

const FIVE_HOURS_MINS = 5 * HOUR_MINS;

const PINS_ON_ONE_LINE = 3;

const FULL_PERCENT = 100;

export const usageListJson = Schema.fromJsonString(
  Schema.Array(Schema.String.check(Schema.isMaxLength(USAGE_ID_MAX_CHARS))).check(
    Schema.isMaxLength(USAGE_LIST_MAX),
  ),
);

const decodeUsageList = Schema.decodeUnknownOption(usageListJson);

const encodeUsageList = Schema.encodeUnknownOption(usageListJson);

function usageListFrom(stored: UnparsedWireValue): readonly string[] | undefined {
  return Option.getOrUndefined(decodeUsageList(stored));
}

export interface StoredUsagePreferences {
  readonly usageInSidebar?: boolean | undefined;
  readonly usageDisplayMode?: UsageDisplayMode | undefined;
  readonly pinnedUsageWindows?: string | undefined;
  readonly usageProviderOrder?: string | undefined;
}

export interface UsageWindow {
  readonly id: string;
  readonly provider: CredentialProvider;
  readonly planId: string;
  readonly windowMins: number | undefined;
  readonly pinned: boolean;
  readonly unit: string;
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

function lengthUnit(windowMins: number | undefined): string {
  if (windowMins === undefined) return "limit";

  if (windowMins === WEEK_MINS) return "wk";

  if (windowMins % DAY_MINS === 0) return `${String(windowMins / DAY_MINS)}d`;

  if (windowMins % HOUR_MINS === 0) return `${String(windowMins / HOUR_MINS)}h`;

  return `${String(windowMins)}m`;
}

function windowUnit(plan: SubscriptionKeySummary, window: PlanUsage): string {
  const unit = lengthUnit(window.windowMins);

  return window.model === undefined || countsForPlan(plan, window)
    ? unit
    : `${window.model} ${unit}`;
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
      unit: windowUnit(plan, window),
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

export function usageSidebarLines({
  inSidebar,
  providers,
  windows,
}: Pick<UsageDisplay, "inSidebar" | "providers" | "windows">): readonly (readonly UsageWindow[])[] {
  const pins = inSidebar ? windows.filter((window) => window.pinned) : [];

  const lines =
    pins.length <= PINS_ON_ONE_LINE
      ? [pins]
      : providers.map((provider) => pins.filter((pin) => pin.provider === provider));

  return lines.filter((line) => line.length > 0);
}

export function usagePinToggled(
  display: Pick<UsageDisplay, "windows">,
  stored: StoredUsagePreferences,
  id: string,
): string | undefined {
  const pins =
    usageListFrom(stored.pinnedUsageWindows) ??
    display.windows.flatMap((window) => (window.pinned ? [window.id] : []));

  return Option.getOrUndefined(
    encodeUsageList(pins.includes(id) ? pins.filter((pin) => pin !== id) : [...pins, id]),
  );
}

export function usageProviderMoved(
  display: Pick<UsageDisplay, "providers">,
  shown: readonly CredentialProvider[],
  from: number,
  to: number,
): string | undefined {
  const moved = [...shown];
  const [provider] = moved.splice(from, 1);

  if (provider === undefined || to < 0 || to > moved.length) return undefined;
  moved.splice(to, 0, provider);

  const places = moved.values();

  return Option.getOrUndefined(
    encodeUsageList(
      display.providers.map((each) =>
        shown.includes(each) ? (places.next().value ?? each) : each,
      ),
    ),
  );
}

export function meterPercent(usedPercent: number, mode: UsageDisplayMode): number {
  return mode === USAGE_DISPLAY_MODE.REMAINING
    ? Math.max(0, FULL_PERCENT - Math.round(usedPercent))
    : usedPercent;
}

export function meterWords(usedPercent: number, mode: UsageDisplayMode): string {
  return percentWords(meterPercent(usedPercent, mode));
}
