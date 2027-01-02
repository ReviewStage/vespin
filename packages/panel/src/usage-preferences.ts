import {
  type StoredUsagePreferences,
  USAGE_PREFERENCE_DEFAULT,
  type UsageDisplayMode,
} from "@repo/features/usage-display";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { useMemo } from "react";
import { usePendingSettingWrites } from "./settings/pending-settings.js";
import { useAppStateSlice } from "./use-app-state.js";

const USAGE_FIELDS: ReadonlySet<string> = new Set<keyof StoredUsagePreferences>([
  "usageInSidebar",
  "usageDisplayMode",
  "pinnedUsageWindows",
  "usageProviderOrder",
]);

const selectStored = (state: AppStateSnapshot): StoredUsagePreferences | undefined =>
  state.settings?.stored;

export function useUsagePreferences(): StoredUsagePreferences {
  const stored = useAppStateSlice(selectStored);
  const pending = usePendingSettingWrites();

  return useMemo(() => {
    const preferences = { ...stored };

    for (const write of pending) {
      if (write !== undefined && USAGE_FIELDS.has(write.field)) {
        Object.assign(preferences, { [write.field]: write.value });
      }
    }

    return preferences;
  }, [stored, pending]);
}

export function useUsageDisplayMode(): UsageDisplayMode {
  return useUsagePreferences().usageDisplayMode ?? USAGE_PREFERENCE_DEFAULT.DISPLAY_MODE;
}
