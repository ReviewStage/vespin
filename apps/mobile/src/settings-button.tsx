import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { selectAccount } from "@repo/host/app-state-reads";
import {
  AccountButton,
  type BarAccount,
  useColors,
  useSideRail,
  WorkspaceSwitcher,
  WorkspaceTitleLead,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { Stack, useRouter } from "expo-router";
import { type ReactElement, useCallback, useMemo } from "react";
import { appStateQuery } from "./host/app-state-query.js";
import { railSwitcher } from "./stack-bar-menu.js";
import type { SwitcherProps } from "./workspace-switcher.js";

const SETTINGS = "Settings";

export const SETTINGS_ROUTE = {
  MAIN: "/settings",
  ABOUT: "/settings/about",
  ACCOUNT: "/settings/account",
  AGENTS: "/settings/agents",
  BILLING: "/settings/billing",
  CLOUD_ENVIRONMENT: "/settings/cloud-environment",
  VARIABLE_VALUE: "/variable-value",
  GITHUB: "/settings/github",
  INTEGRATIONS: "/settings/integrations",
  INTEGRATION: "/settings/integration",
  MACHINES: "/settings/machines",
  MACHINE_CONNECT: "/settings/machine-connect",
  MCP: "/settings/mcp",
  MCP_APP: "/settings/mcp-app",
  MEMBER: "/settings/member",
  INVITATION: "/settings/invitation",
  NOTIFICATIONS: "/settings/notifications",
  PREFERENCES: "/settings/preferences",
  MEMORY: "/settings/memory",
  MEMORY_EDIT: "/settings/memory-edit",
  EXPERIMENTAL: "/settings/experimental",
  FEEDBACK: "/settings/feedback",
  SKILLS: "/settings/skills",
  SKILL: "/settings/skill",
  SKILL_EDIT: "/settings/skill-edit",
  WORKSPACE: "/settings/workspace",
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

  if (account?.status !== ACCOUNT_STATUS.SIGNED_IN) return undefined;

  return {
    name: account.name ?? account.email,
    picture: account.pictureUrl,
    label: SETTINGS,
    onPress: () => open(),
  };
}

export function SettingsBarButton({ switcher }: { readonly switcher?: SwitcherProps | undefined }) {
  const account = useSettingsAccount();
  const rail = useSideRail();

  const lead =
    switcher !== undefined ? (
      rail ? undefined : (
        <WorkspaceSwitcher {...switcher} />
      )
    ) : account !== undefined ? (
      <AccountButton {...account} />
    ) : undefined;

  if (lead === undefined) return null;

  return (
    <Stack.Toolbar placement="left">
      <Stack.Toolbar.View>{lead}</Stack.Toolbar.View>
    </Stack.Toolbar>
  );
}

export function TitledBarLead({
  title,
  switcher,
}: {
  readonly title: string;
  readonly switcher: SwitcherProps | undefined;
}) {
  const account = useSettingsAccount();
  const rail = useSideRail();

  return (
    <Stack.Toolbar placement="left">
      {switcher === undefined && account !== undefined ? (
        <Stack.Toolbar.View>
          <AccountButton {...account} />
        </Stack.Toolbar.View>
      ) : null}
      <Stack.Toolbar.View hidesSharedBackground>
        <WorkspaceTitleLead title={title} switcher={rail ? undefined : switcher} />
      </Stack.Toolbar.View>
    </Stack.Toolbar>
  );
}

export function useRailSwitcher(switcher: SwitcherProps | undefined): ReactElement | null {
  const rail = useSideRail();
  const attention = useColors().ATTENTION;

  return useMemo(
    () => (rail && switcher !== undefined ? railSwitcher(switcher, attention) : null),
    [rail, switcher, attention],
  );
}
