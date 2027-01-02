import { selectSharesUsageData } from "@repo/host/app-state-reads";
import { hearScrolls } from "@repo/ui-native";
import { useEffect } from "react";
import { useHostCount } from "./host/host-provider.js";
import { useAppState } from "./host/use-app-state.js";
import { APP_BUILD, OTA_UPDATE_ID } from "./installed-build.js";
import { sinceLaunch } from "./launch-phases.js";
import { countScroll } from "./scroll-hitches.js";
import { sessionContext } from "./session-context.js";

export function useScrollHitchCount(): void {
  const count = useHostCount();
  const shares = useAppState(selectSharesUsageData) === true;

  useEffect(() => {
    if (!shares) return undefined;

    return hearScrolls((scroll) =>
      countScroll(scroll, performance.now(), count, {
        ...sessionContext(OTA_UPDATE_ID, sinceLaunch()),
        ...APP_BUILD,
      }),
    );
  }, [count, shares]);
}
