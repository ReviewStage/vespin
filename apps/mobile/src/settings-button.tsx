import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { selectAccount } from "@repo/host/app-state-reads";
import {
  AccountButton,
  type BarAccount,
  MARK_SIZE,
  useColors,
  useSideRail,
  WorkspaceSwitcher,
} from "@repo/ui-native";

import { Stack, useRouter } from "expo-router";
import { type ReactElement, useCallback, useMemo } from "react";
import { useAppState } from "./host/use-app-state.js";
import { menuAddress, useMenuPictures } from "./menu-photos.js";
import { SETTINGS_ROUTE, type SettingsRoute } from "./settings-routes.js";
import { nativeAccount, nativeSwitcher } from "./stack-bar-menu.js";
import type { SwitcherProps } from "./workspace-switcher.js";

export { SETTINGS_ROUTE, type SettingsRoute } from "./settings-routes.js";

const SETTINGS = "Settings";

export const EDITABLE = "true";

export function useOpenSettings(): (route?: SettingsRoute) => void {
  const router = useRouter();

  return useCallback(
    (route: SettingsRoute = SETTINGS_ROUTE.MAIN) => router.push(route, { withAnchor: true }),
    [router],
  );
}

export function useSettingsAccount(): BarAccount | undefined {
  const open = useOpenSettings();
  const account = useAppState(selectAccount);
  const signedIn = account?.status === ACCOUNT_STATUS.SIGNED_IN;
  const name = signedIn ? (account.name ?? account.email) : undefined;
  const picture = signedIn ? account.pictureUrl : undefined;

  return useMemo(
    () =>
      name === undefined ? undefined : { name, picture, label: SETTINGS, onPress: () => open() },
    [name, picture, open],
  );
}

export function SwitcherBarLead({ switcher }: { readonly switcher: SwitcherProps | undefined }) {
  const rail = useSideRail();

  if (rail || switcher === undefined) return null;

  return (
    <Stack.Toolbar placement="left">
      <Stack.Toolbar.View>
        <WorkspaceSwitcher {...switcher} />
      </Stack.Toolbar.View>
    </Stack.Toolbar>
  );
}

export function useAccountBarItem(): ReactElement | null {
  const account = useSettingsAccount();
  const rail = useSideRail();
  const address = menuAddress(account?.picture, MARK_SIZE.ROW_MARK);
  const addresses = useMemo(() => (address === undefined ? [] : [address]), [address]);
  const { fileOf } = useMenuPictures(addresses);
  const photo = address === undefined ? undefined : fileOf(address);

  return useMemo(() => {
    if (account === undefined) return null;

    if (rail) return nativeAccount(account, photo);

    return (
      <Stack.Toolbar.View key={account.label}>
        <AccountButton {...account} />
      </Stack.Toolbar.View>
    );
  }, [account, rail, photo]);
}

export function useRailSwitcher(switcher: SwitcherProps | undefined): ReactElement | null {
  const rail = useSideRail();
  const attention = useColors().ATTENTION;

  return useMemo(
    () => (rail && switcher !== undefined ? nativeSwitcher(switcher, attention) : null),
    [rail, switcher, attention],
  );
}
