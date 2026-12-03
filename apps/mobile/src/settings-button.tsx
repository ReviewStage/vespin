// settings-button.tsx -- the one way Settings opens, and what leads each tab's root bar: the workspace switcher, whose list opens it, where the tab names its workspace, else the signed-in account's photo, the button that opens it.

import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { selectAccount } from "@repo/host/app-state-reads";
import {
  AccountButton,
  type BarAccount,
  useColors,
  useSideRail,
  WorkspaceSwitcher,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { Stack, useRouter } from "expo-router";
import { type ReactElement, useCallback } from "react";
import { appStateQuery } from "./host/app-state-query.js";
import { railSwitcher } from "./stack-bar-menu.js";
import type { SwitcherProps } from "./workspace-switcher.js";

/** What the photo is heard as: where it goes, as the gear it replaced was. */
const SETTINGS = "Settings";

/** Settings' routes: its main list, a sheet over the tabs and a form sheet in a regular window, and the pages a place elsewhere opens it on. */
export const SETTINGS_ROUTE = {
  MAIN: "/settings",
  ACCOUNT: "/settings/account",
  AGENTS: "/settings/agents",
  /** The cloud environment of the workspace the app works in: its sandbox, variables, and scripts. */
  CLOUD_ENVIRONMENT: "/settings/cloud-environment",
  /** A secret variable's value, typed for the `name` and `workspaceId` it is pushed with, as a sheet over Cloud environment. */
  VARIABLE_VALUE: "/variable-value",
  /** The GitHub of the workspace the app works in: what it reaches, and the install that adds more, as Settings › Workspace's GitHub row opens it. */
  GITHUB: "/settings/github",
  INTEGRATIONS: "/settings/integrations",
  /** One connection's own page, by the `connection` it is pushed with, as a connected row of Integrations opens it. */
  INTEGRATION: "/settings/integration",
  MACHINES: "/settings/machines",
  /** A machine's pairing, approved or denied by the `code` its link named. */
  MACHINE_CONNECT: "/settings/machine-connect",
  MCP: "/settings/mcp",
  /** One app the account let in over MCP, by the `client` it is pushed with, as a row of MCP & CLI opens it. */
  MCP_APP: "/settings/mcp-app",
  /** A member of the workspace the app works in, by the `userId` it is pushed with, as a row of Workspace's Members opens it. */
  MEMBER: "/settings/member",
  /** A pending invitation of the workspace the app works in, by the `invitation` id it is pushed with, as a row of Workspace's Invitations opens it. */
  INVITATION: "/settings/invitation",
  /** Notifications: how this phone's pushes fare, when it takes them, and iOS's own notification settings. */
  NOTIFICATIONS: "/settings/notifications",
  MEMORY: "/settings/memory",
  /** A memory's words, written anew or edited (`?memory=` its id), as Settings › Memory opens it. */
  MEMORY_EDIT: "/settings/memory-edit",
  /** The experiments the workspace the app works in and the account turn on. */
  EXPERIMENTAL: "/settings/experimental",
  /** Send feedback, as Settings' About and the iPad's Help menu open it. */
  FEEDBACK: "/settings/feedback",
  SKILLS: "/settings/skills",
  /** One skill's file, by the `skill` and `name` it is pushed with, and Edit in its bar where pushed `editable`. */
  SKILL: "/settings/skill",
  /** A skill written anew from Create skill, or one the reader manages edited (`?skill=` its id). */
  SKILL_EDIT: "/settings/skill-edit",
  /** The workspace the app works in, as the workspace switcher's Manage opens it. */
  WORKSPACE: "/settings/workspace",
} as const;

/** The `editable` a skill's page is pushed with where the reader may change the skill, which stands Edit in its bar. */
export const EDITABLE = "true";

export type SettingsRoute = (typeof SETTINGS_ROUTE)[keyof typeof SETTINGS_ROUTE];

/**
 * The one way to open Settings, from the workspace switcher's account, the
 * account's photo, the iPad's menu bar's ⌘, (`modules/menu-commands/`), or
 * anywhere else that offers it: on its main list, or on one of its pages.
 */
export function useOpenSettings(): (route?: SettingsRoute) => void {
  const router = useRouter();

  // Note that a page is pushed with its stack's anchor, so Settings opened on Workspace stands its main list under it and Back goes there.
  // Note that it is one function while the router stands, so a bar item handed it draws nothing anew when the screen around it does.
  return useCallback(
    (route: SettingsRoute = SETTINGS_ROUTE.MAIN) => router.push(route, { withAnchor: true }),
    [router],
  );
}

/** The signed-in account as its photo button, opening Settings as a sheet over the tabs; none while nobody is signed in. */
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

/**
 * The one item at the leading edge of a tab's root bar, in a stack's own
 * header: a compact window's, and a regular one's where the tab stands no
 * split view: the workspace switcher, whose list holds the account and
 * opens Settings, as Notion's one workspace button does, on every tab, since
 * each acts on the chosen workspace; the account's photo, opening Settings,
 * only before the account's workspaces are read. Where the window stands
 * a side rail, as the folded iPhone Duo's, the switcher stands in the bar's
 * trailing items instead (`useRailSwitcher`), so it draws nothing here. A
 * split view stands the switcher in its list column's bar instead
 * (`screens/app-sidebar.tsx`).
 */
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

/**
 * The workspace switcher as the bar's own menu, for a tab root's trailing
 * `Stack.Toolbar` to lead with where the window stands a side rail, as the
 * folded iPhone Duo's, whose rail keeps a bar's trailing items alone
 * (`railSwitcher`); none in every other window, where `SettingsBarButton`
 * leads the bar with it, or before the workspaces are read.
 */
export function useRailSwitcher(switcher: SwitcherProps | undefined): ReactElement | null {
  const rail = useSideRail();
  const colors = useColors();

  return rail && switcher !== undefined ? railSwitcher(switcher, colors.ATTENTION) : null;
}
