import {
  type StoredUsagePreferences,
  USAGE_PREFERENCE_DEFAULT,
  type UsageDisplayMode,
} from "@repo/features/usage-display";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { useAppState } from "./host/use-app-state.js";

const selectStoredUsage = (state: AppStateSnapshot): StoredUsagePreferences | undefined =>
  state.settings?.stored;

const selectUsageInSidebar = (state: AppStateSnapshot) => selectStoredUsage(state)?.usageInSidebar;

const selectUsageDisplayMode = (state: AppStateSnapshot) =>
  selectStoredUsage(state)?.usageDisplayMode;

export function useStoredUsage(): StoredUsagePreferences | undefined {
  return useAppState(selectStoredUsage);
}

export function useUsageOnHome(): boolean {
  return useAppState(selectUsageInSidebar) ?? USAGE_PREFERENCE_DEFAULT.IN_SIDEBAR;
}

export function useUsageDisplayMode(): UsageDisplayMode {
  return useAppState(selectUsageDisplayMode) ?? USAGE_PREFERENCE_DEFAULT.DISPLAY_MODE;
}
