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
import { useQuery } from "@tanstack/react-query";
import { Stack, useRouter } from "expo-router";
import { type ReactElement, useCallback, useMemo } from "react";
import { appStateQuery } from "./host/app-state-query.js";
import { menuAddress, useMenuPictures } from "./menu-photos.js";
import { nativeAccount, nativeSwitcher } from "./stack-bar-menu.js";
import type { SwitcherProps } from "./workspace-switcher.js";

const SETTINGS = "Settings";

export const SETTINGS_ROUTE = {
  MAIN: "/settings",
  ABOUT: "/settings/about",
  ACCOUNT: "/settings/account",
  AGENTS: "/settings/agents",
  PLANS_AND_KEYS: "/settings/plans-and-keys",
  BILLING: "/settings/billing",
  CLOUD_ENVIRONMENT: "/settings/cloud-environment",
  SCRIPT: "/settings/script",
  VARIABLE: "/settings/variable",
  GITHUB: "/settings/github",
  GITHUB_ACCOUNT: "/settings/github-account",
  GITHUB_REPOSITORIES: "/settings/github-repositories",
  GITHUB_TOKEN: "/github-token",
  CONNECTED_ACCOUNTS: "/settings/connected-accounts",
  INTEGRATION: "/settings/integration",
  CUSTOM_MCP_SERVER: "/settings/custom-mcp-server",
  MACHINES: "/settings/machines",
  MACHINE: "/settings/machine",
  MACHINE_APPS: "/settings/machine-apps",
  MACHINE_ADD: "/settings/machine-add",
  MACHINE_CONNECT: "/settings/machine-connect",
  MCP: "/settings/mcp",
  MCP_APP: "/settings/mcp-app",
  MCP_CONNECT: "/settings/mcp-connect",
  MEMBER: "/settings/member",
  INVITATION: "/settings/invitation",
  INVITE_PEOPLE: "/invite-people",
  NOTIFICATIONS: "/settings/notifications",
  GIT: "/settings/git",
  PREFERENCES: "/settings/preferences",
  MEMORY: "/settings/memory",
  MEMORY_EDIT: "/settings/memory-edit",
  EXPERIMENTAL: "/settings/experimental",
  FEEDBACK: "/settings/feedback",
  SKILLS: "/settings/skills",
  SKILL: "/settings/skill",
  SKILL_EDIT: "/settings/skill-edit",
  VOICE: "/settings/voice",
  WORKSPACE: "/settings/workspace",
  WORKSPACE_SERVICE: "/settings/workspace-service",
  WORKSPACE_URL: "/settings/workspace-url",
} as const;

export const EDITABLE = "true";

export type SettingsRoute = (typeof SETTINGS_ROUTE)[keyof typeof SETTINGS_ROUTE];

export function useOpenSettings(): (route?: SettingsRoute) => void {
  const router = useRouter();

  return useCallback(
    (route: SettingsRoute = SETTINGS_ROUTE.MAIN) => router.push(route, { withAnchor: true }),
    [router],
  );
}

export function useSettingsAccount(): BarAccount | undefined {
  const open = useOpenSettings();
  const { data: account } = useQuery({ ...appStateQuery, select: selectAccount });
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
