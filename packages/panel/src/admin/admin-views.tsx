import type { AdminMetricsWindow } from "@repo/features/admin-wire";
import { useState } from "react";
import type { ViewerAccount } from "./chrome/page-header.js";
import { ADMINS_HIDDEN } from "./prefs.js";
import { ADMIN_PAGE, ADMIN_TAB, type AdminTab, type AdminView, adminSectionOf } from "./routing.js";
import { AccountScreen } from "./screens/account.js";
import { AgentsScreen } from "./screens/agents.js";
import { BillingScreen } from "./screens/billing.js";
import { CostScreen } from "./screens/cost.js";
import { DashboardScreen } from "./screens/dashboard.js";
import { DayScreen } from "./screens/day.js";
import { LimitsScreen } from "./screens/limits.js";
import { PromptsScreen } from "./screens/prompts.js";
import { ReliabilityScreen } from "./screens/reliability.js";
import { ToolsScreen } from "./screens/tools.js";
import { UsersScreen } from "./screens/users.js";
import { WorkspaceScreen } from "./screens/workspace.js";
import { WorkspacesScreen } from "./screens/workspaces.js";

export interface AdminViewsProps {
  readonly view: AdminView;
  readonly onOpen: (view: AdminView) => void;
  readonly windowDays: AdminMetricsWindow;
  readonly onWindowDaysChange: (windowDays: AdminMetricsWindow) => void;
  readonly account: ViewerAccount | undefined;
  readonly onSignOut: () => Promise<void>;
  readonly frame: (tab: AdminTab, content: React.JSX.Element) => React.JSX.Element;
}

export function AdminViews({
  view,
  onOpen,
  windowDays,
  onWindowDaysChange,
  account,
  onSignOut,
  frame,
}: AdminViewsProps): React.JSX.Element {
  const [hideAdmins, setHideAdmins] = useState(ADMINS_HIDDEN.read);

  const changeHideAdmins = (hide: boolean) => {
    ADMINS_HIDDEN.write(hide);
    setHideAdmins(hide);
  };

  const tab = adminSectionOf(view);
  const shared = { account, onSignOut, frame: (content: React.JSX.Element) => frame(tab, content) };
  const roster = { hideAdmins, onHideAdminsChange: changeHideAdmins };
  const windowed = { windowDays, onWindowDaysChange };
  const openAccount = (id: string) => onOpen({ kind: ADMIN_PAGE.ACCOUNT, id });
  const openWorkspace = (id: string) => onOpen({ kind: ADMIN_PAGE.WORKSPACE, id });
  const openDay = (day: string) => onOpen({ kind: ADMIN_PAGE.DAY, day });

  switch (view.kind) {
    case ADMIN_PAGE.ACCOUNT:
      return (
        <AccountScreen
          {...shared}
          {...windowed}
          id={view.id}
          onBack={() => onOpen({ kind: ADMIN_TAB.USERS })}
          onOpenWorkspace={openWorkspace}
        />
      );
    case ADMIN_PAGE.WORKSPACE:
      return (
        <WorkspaceScreen
          {...shared}
          id={view.id}
          onBack={() => onOpen({ kind: ADMIN_TAB.WORKSPACES })}
          onOpenAccount={openAccount}
        />
      );
    case ADMIN_PAGE.DAY:
      return (
        <DayScreen
          {...shared}
          {...roster}
          day={view.day}
          onBack={() => onOpen({ kind: ADMIN_TAB.DASHBOARD })}
          onOpenAccount={openAccount}
        />
      );
    case ADMIN_TAB.COST:
      return <CostScreen {...shared} {...roster} {...windowed} onOpenAccount={openAccount} />;
    case ADMIN_TAB.BILLING:
      return <BillingScreen {...shared} onOpenWorkspace={openWorkspace} />;
    case ADMIN_TAB.RELIABILITY:
      return (
        <ReliabilityScreen {...shared} {...roster} {...windowed} onOpenAccount={openAccount} />
      );
    case ADMIN_TAB.AGENTS:
      return <AgentsScreen {...shared} {...roster} {...windowed} />;
    case ADMIN_TAB.WORKSPACES:
      return (
        <WorkspacesScreen
          {...shared}
          {...roster}
          onOpenAccount={openAccount}
          onOpenWorkspace={openWorkspace}
        />
      );
    case ADMIN_TAB.USERS:
      return <UsersScreen {...shared} {...roster} {...windowed} onOpenAccount={openAccount} />;
    case ADMIN_TAB.LIMITS:
      return <LimitsScreen {...shared} />;
    case ADMIN_TAB.TOOLS:
      return <ToolsScreen {...shared} />;
    case ADMIN_TAB.PROMPTS:
      return <PromptsScreen {...shared} />;
    default:
      return (
        <DashboardScreen
          {...shared}
          {...roster}
          {...windowed}
          onOpenAccount={openAccount}
          onOpenDay={openDay}
        />
      );
  }
}
