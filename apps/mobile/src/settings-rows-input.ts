import { signedInAccountId } from "@repo/credentials/snapshot";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { selectAccount, selectAppSettingsView } from "@repo/host/app-state-reads";
import type { SettingsRowsInput } from "@repo/settings";
import { useQuery } from "@tanstack/react-query";
import { appStateQuery } from "./host/app-state-query.js";

const selectCapabilities = (state: AppStateSnapshot) => state.run.capabilities;

export function useSettingsRowsInput(): SettingsRowsInput | undefined {
  const { data: settings } = useQuery({ ...appStateQuery, select: selectAppSettingsView });
  const { data: account } = useQuery({ ...appStateQuery, select: selectAccount });
  const { data: capabilities = [] } = useQuery({ ...appStateQuery, select: selectCapabilities });

  return settings === undefined
    ? undefined
    : {
        settings,
        accountDrawn: account !== undefined && signedInAccountId(account) !== undefined,
        capabilities,
      };
}
