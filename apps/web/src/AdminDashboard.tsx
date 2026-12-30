import type { AdminMetricsWindow } from "@repo/features/admin-wire";
import { taskListFollowing } from "@repo/host/task-list-following";
import { forgetTabStores } from "@repo/host/web-store";
import type { AdminFixture } from "@repo/panel/admin/admin-fixture";
import { useAdminSignOut } from "@repo/panel/admin/admin-queries";
import { AdminViews } from "@repo/panel/admin/admin-views";
import { AdminShell } from "@repo/panel/admin/chrome/admin-shell";
import type { ViewerAccount } from "@repo/panel/admin/chrome/page-header";
import { SIDEBAR_HIDDEN, SIGN_IN_CHOSEN } from "@repo/panel/admin/prefs";
import {
  type AdminTab,
  type AdminView,
  viewFromLocation,
  viewHref,
  windowFromLocation,
  windowHref,
} from "@repo/panel/admin/routing";
import { PanelHostData } from "@repo/panel/host-data";
import { queryClient } from "@repo/panel/query-client";
import { useCallback, useEffect, useState } from "react";
import { SignInCard } from "./admin/chrome/gate-cards";
import { WebAdminDoors } from "./admin/web-admin-doors";
import { authClient } from "./auth-client";

const { collections: NO_TASK_LIST } = taskListFollowing();

export function AdminDashboard({
  fixture,
}: {
  fixture?: AdminFixture | undefined;
}): React.JSX.Element {
  return (
    <PanelHostData client={queryClient} taskList={NO_TASK_LIST}>
      <WebAdminDoors fixtureReads={fixture?.reads}>
        <AdminDashboardPage fixtureViewer={fixture?.viewer} />
      </WebAdminDoors>
    </PanelHostData>
  );
}

function AdminDashboardPage({
  fixtureViewer,
}: {
  fixtureViewer: ViewerAccount | undefined;
}): React.JSX.Element {
  const session = authClient.useSession();
  const account = session.data?.user;

  const [view, setView] = useState<AdminView>(viewFromLocation);
  const [windowDays, setWindowDays] = useState<AdminMetricsWindow>(windowFromLocation);
  useEffect(() => {
    const onPopState = () => {
      setView(viewFromLocation());
      setWindowDays(windowFromLocation());
    };

    window.addEventListener("popstate", onPopState);

    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const open = useCallback((next: AdminView) => {
    window.history.pushState(null, "", viewHref(next));
    setView(next);
  }, []);

  const changeWindow = useCallback((next: AdminMetricsWindow) => {
    setWindowDays((current) => {
      if (next === current) return current;
      window.history.pushState(null, "", windowHref(next));

      return next;
    });
  }, []);

  const [sidebarHidden, setSidebarHidden] = useState(SIDEBAR_HIDDEN.read);

  const toggleSidebar = () => {
    setSidebarHidden((current) => {
      SIDEBAR_HIDDEN.write(!current);

      return !current;
    });
  };

  const signOut = useCallback(async () => {
    if (fixtureViewer !== undefined) return;
    const { error } = await authClient.signOut();

    if (error) throw new Error("The sign-out was refused.");
    SIGN_IN_CHOSEN.write(false);

    if (typeof indexedDB !== "undefined") void forgetTabStores(indexedDB);
  }, [fixtureViewer]);

  const withdraw = useAdminSignOut(signOut);

  const [loggedOut, setLoggedOut] = useState(false);
  const withdrawSession = withdraw.mutateAsync;

  const signOutAndLeave = useCallback(async () => {
    await withdrawSession();
    setLoggedOut(true);
  }, [withdrawSession]);

  const viewer: ViewerAccount | undefined =
    fixtureViewer ??
    (account
      ? { name: account.name, email: account.email, image: account.image ?? undefined }
      : undefined);

  const shell = (tab: AdminTab, content: React.JSX.Element) => (
    <AdminShell
      active={tab}
      hidden={sidebarHidden}
      account={viewer}
      onToggleHidden={toggleSidebar}
      onNavigate={(next) => open({ kind: next })}
      onSignOut={signOutAndLeave}
    >
      {content}
    </AdminShell>
  );

  if (loggedOut) return <SignInCard />;

  return (
    <AdminViews
      view={view}
      onOpen={open}
      windowDays={windowDays}
      onWindowDaysChange={changeWindow}
      account={viewer}
      onSignOut={signOut}
      frame={shell}
    />
  );
}
