import { signedInAccountId } from "@repo/credentials/snapshot";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { selectAccount, selectAppSettingsView } from "@repo/host/app-state-reads";
import type { SettingsRowsInput } from "@repo/settings";

import { useAppState } from "./host/use-app-state.js";

const selectCapabilities = (state: AppStateSnapshot) => state.run.capabilities;

const NO_CAPABILITIES: ReturnType<typeof selectCapabilities> = [];

export function useSettingsRowsInput(): SettingsRowsInput | undefined {
  const settings = useAppState(selectAppSettingsView);
  const account = useAppState(selectAccount);
  const capabilities = useAppState(selectCapabilities) ?? NO_CAPABILITIES;

  return settings === undefined
    ? undefined
    : {
        settings,
        accountDrawn: account !== undefined && signedInAccountId(account) !== undefined,
        capabilities,
      };
}
