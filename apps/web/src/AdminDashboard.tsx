import type { AdminMetricsWindow } from "@repo/features/admin-wire";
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
import { useCallback, useEffect, useState } from "react";
import { SignInCard } from "./admin/chrome/gate-cards";
import { WebAdminDoors } from "./admin/web-admin-doors";
import { forgetTabStores } from "./app/web-local-store";
import { authClient } from "./auth-client";

/**
 * The standalone page: the dashboard under this page's own doors
 * (`web-admin-doors.tsx`), or, under a development tab's fixture, on its
 * staged reads with its admin signed in (`admin-fixture.ts`).
 */
export function AdminDashboard({
  fixture,
}: {
  fixture?: AdminFixture | undefined;
}): React.JSX.Element {
  return (
    <WebAdminDoors fixtureReads={fixture?.reads}>
      <AdminDashboardPage fixtureViewer={fixture?.viewer} />
    </WebAdminDoors>
  );
}

function AdminDashboardPage({
  fixtureViewer,
}: {
  fixtureViewer: ViewerAccount | undefined;
}): React.JSX.Element {
  const session = authClient.useSession();
  const account = session.data?.user;

  // The address bar owns which view is open — and which window it covers — so
  // a tab, an account or workspace page, or a 90-day view can be reloaded, shared, and left
  // with the browser's own back button.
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

  // Note that Better Auth answers a refused sign-out as a result rather than a
  // throw, so the refusal is thrown here: the session still stands, and
  // nothing past this may say it is gone. Each screen withdraws its reads
  // around it (`useAdminSignOut`). The fixture's admin holds no session, so
  // its Sign out ends none, leaving whatever session the tab holds standing.
  const signOut = useCallback(async () => {
    if (fixtureViewer !== undefined) return;
    const { error } = await authClient.signOut();

    if (error) throw new Error("The sign-out was refused.");
    SIGN_IN_CHOSEN.write(false);

    // Note that this page runs no host to delete the app's copy of the account (`web-local-store.ts`), so the sign-out deletes it here, not waited on, since an open app tab lets it go only as it hears it.
    if (typeof indexedDB !== "undefined") void forgetTabStores(indexedDB);
  }, [fixtureViewer]);

  const withdraw = useAdminSignOut(signOut);

  // Sign out in the sidebar's foot leaves whichever view stood for the sign-in
  // card. Note that the view is unmounted rather than told, because that drops
  // its read with it: an answer that left carrying the old cookie cannot then
  // put the page back up behind the sign-out.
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

  // The gate's cards — sign-in and the non-admin refusal — stand alone on
  // every view: navigation drawn beside a consent card would pose as
  // somewhere to go. Everything past the gate wears the sidebar, which is why
  // the screens below take the shell as a frame to apply themselves, only
  // around the answers that earn it.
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
