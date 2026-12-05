import { useEffect } from "react";
import { sinceLaunch } from "../../../../../launch-phases.js";
import { InboxListScreen } from "../../../../../screens/inbox-screens.js";

export { ScreenBoundary as ErrorBoundary } from "../../../../../screen-boundary.js";

function useScreenLog() {
  useEffect(() => {
    console.log(`[tab-diag] %s screenMounted ${Math.round(sinceLaunch() ?? -1)}`, "inbox");

    return () =>
      console.log(`[tab-diag] %s screenUnmounted ${Math.round(sinceLaunch() ?? -1)}`, "inbox");
  }, []);
}

export default function InboxScreen() {
  useScreenLog();

  return <InboxListScreen />;
}
