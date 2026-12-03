/**
 * admin-views.tsx -- the admin screens by view: the one switch the web's standalone page and the app's Admin place both draw.
 *
 * Each caller brings its own frame, sign-out, history, and window: the web
 * page frames every screen in its sidebar and keeps the view and the window
 * in the address bar (`apps/web/src/AdminDashboard.tsx`); the app stands the
 * screens bare in its work column and keeps them in the window's history
 * (`admin-place.tsx`). Whether admins are counted is the same on both, kept
 * across launches (`prefs.ts`), so it is held here.
 */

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
  /** Opens another view: a section, or an account's, a workspace's, or a day's page under one. */
  readonly onOpen: (view: AdminView) => void;
  /** The window the windowed screens read, and the change of it, kept where the caller keeps it. */
  readonly windowDays: AdminMetricsWindow;
  readonly onWindowDaysChange: (windowDays: AdminMetricsWindow) => void;
  readonly account: ViewerAccount | undefined;
  readonly onSignOut: () => Promise<void>;
  /** Applied around every answer but the gate's own cards, given the section the view stands under. */
  readonly frame: (tab: AdminTab, content: React.JSX.Element) => React.JSX.Element;
}

/** The screen the view names, under the caller's frame, sign-out, and window. */
export function AdminViews({
  view,
  onOpen,
  windowDays,
  onWindowDaysChange,
  account,
  onSignOut,
  frame,
}: AdminViewsProps): React.JSX.Element {
  // Admin accounts are the maintainers' own; their traffic reads as noise in
  // every count, so admins start hidden and the toggle is the explicit ask to
  // include them, remembered across visits. The scope is the server's filter,
  // since aggregates cannot be unpicked client-side, so flipping it refetches.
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
