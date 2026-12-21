import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { selectAccount } from "@repo/host/app-state-reads";
import {
  AccountButton,
  type BarAccount,
  BarLeadTitle,
  useColors,
  useSideRail,
  WorkspaceSwitcher,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { Stack, useRouter } from "expo-router";
import { type ReactElement, useCallback, useMemo } from "react";
import { appStateQuery } from "./host/app-state-query.js";
import { railSwitcher } from "./stack-bar-menu.js";
import type { SwitcherProps } from "./workspace-switcher.js";

const SETTINGS = "Settings";

const LEAD_KEY = { FACE: "face", TITLE: "title" } as const;

export const SETTINGS_ROUTE = {
  MAIN: "/settings",
  ABOUT: "/settings/about",
  ACCOUNT: "/settings/account",
  AGENTS: "/settings/agents",
  BILLING: "/settings/billing",
  CLOUD_ENVIRONMENT: "/settings/cloud-environment",
  VARIABLE_VALUE: "/variable-value",
  GITHUB: "/settings/github",
  CONNECTED_ACCOUNTS: "/settings/connected-accounts",
  INTEGRATION: "/settings/integration",
  MACHINES: "/settings/machines",
  MACHINE_CONNECT: "/settings/machine-connect",
  MCP: "/settings/mcp",
  MCP_APP: "/settings/mcp-app",
  MEMBER: "/settings/member",
  INVITATION: "/settings/invitation",
  NOTIFICATIONS: "/settings/notifications",
  GIT: "/settings/git",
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
  const signedIn = account?.status === ACCOUNT_STATUS.SIGNED_IN;
  const name = signedIn ? (account.name ?? account.email) : undefined;
  const picture = signedIn ? account.pictureUrl : undefined;

  return useMemo(
    () =>
      name === undefined ? undefined : { name, picture, label: SETTINGS, onPress: () => open() },
    [name, picture, open],
  );
}

function useBarLead(switcher: SwitcherProps | undefined): ReactElement | undefined {
  const account = useSettingsAccount();
  const rail = useSideRail();

  return useMemo(() => {
    if (switcher !== undefined) return rail ? undefined : <WorkspaceSwitcher {...switcher} />;

    return account === undefined ? undefined : <AccountButton {...account} />;
  }, [switcher, rail, account]);
}

export function SettingsBarButton({ switcher }: { readonly switcher?: SwitcherProps | undefined }) {
  const lead = useBarLead(switcher);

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
  const lead = useBarLead(switcher);
  const rail = useSideRail();
  const text = useColors().TEXT;

  const options = useMemo(
    () =>
      rail
        ? {
            title,
            headerTitle: title,
            headerLargeTitleEnabled: true,
            headerLargeTitleStyle: { color: text },
            headerLargeTitleShadowVisible: false,
          }
        : { title, headerTitle: "", headerLargeTitleEnabled: false },
    [title, rail, text],
  );

  const leading = useMemo(
    () => [
      lead === undefined ? null : (
        <Stack.Toolbar.View key={LEAD_KEY.FACE}>{lead}</Stack.Toolbar.View>
      ),
      rail ? null : (
        <Stack.Toolbar.View key={LEAD_KEY.TITLE} hidesSharedBackground>
          <BarLeadTitle title={title} />
        </Stack.Toolbar.View>
      ),
    ],
    [lead, rail, title],
  );

  return (
    <>
      <Stack.Screen options={options} />
      <Stack.Toolbar placement="left">{leading}</Stack.Toolbar>
    </>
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
